import { jsonResult, type ToolOutcome } from "../../tools/types";
import { describe, loadPixels } from "./colors";
import { round } from "./round";

type Point = [number, number];

export interface TraceOptions {
  colors: number;
  tolerance: number;
  minArea: number;
  curves: boolean;
}

export interface TracedRegion {
  color: number[];
  share: number;
  loops: Point[][];
}

interface Prepared {
  comp_id: number;
  layer_name: string;
  source_size: [number, number];
  image: { base64: string };
}

type RunTool = (name: string, input: Record<string, unknown>) => Promise<ToolOutcome>;

const TRANSPARENT = 255;
const ALPHA_THRESHOLD = 128;
const PALETTE_SAMPLES = 20000;
const PALETTE_ROUNDS = 10;
const MAX_PATHS = 600;
const CORNER_COSINE = Math.cos((50 * Math.PI) / 180);
const SHARP_RUN = 3;
const DEFAULT_COLORS = 2;
const DEFAULT_TOLERANCE = 1;
const DEFAULT_MIN_SHARE = 0.0002;

function distance(data: Uint8ClampedArray, offset: number, color: number[]): number {
  const r = data[offset]! - color[0]!;
  const g = data[offset + 1]! - color[1]!;
  const b = data[offset + 2]! - color[2]!;
  return r * r + g * g + b * b;
}

function nearest(data: Uint8ClampedArray, offset: number, palette: number[][]): number {
  let best = 0;
  let bestDistance = Infinity;
  for (let index = 0; index < palette.length; index++) {
    const candidate = distance(data, offset, palette[index]!);
    if (candidate < bestDistance) {
      bestDistance = candidate;
      best = index;
    }
  }
  return best;
}

function mean(data: Uint8ClampedArray, offsets: number[]): number[] {
  const sum = [0, 0, 0];
  for (const offset of offsets) for (let channel = 0; channel < 3; channel++) sum[channel]! += data[offset + channel]!;
  return sum.map((value) => value / Math.max(1, offsets.length));
}

function buildPalette(data: Uint8ClampedArray, pixelCount: number, colors: number): number[][] {
  const step = Math.max(1, Math.floor(pixelCount / PALETTE_SAMPLES));
  const samples: number[] = [];
  for (let pixel = 0; pixel < pixelCount; pixel += step) if (data[pixel * 4 + 3]! >= ALPHA_THRESHOLD) samples.push(pixel * 4);
  if (samples.length === 0) return [];
  const palette = [mean(data, samples)];
  while (palette.length < colors) {
    let farthest = samples[0]!;
    let farthestDistance = -1;
    for (const offset of samples) {
      const candidate = distance(data, offset, palette[nearest(data, offset, palette)]!);
      if (candidate > farthestDistance) {
        farthestDistance = candidate;
        farthest = offset;
      }
    }
    if (farthestDistance <= 0) break;
    palette.push([data[farthest]!, data[farthest + 1]!, data[farthest + 2]!]);
  }
  for (let round = 0; round < PALETTE_ROUNDS; round++) {
    const members: number[][] = palette.map(() => []);
    for (const offset of samples) members[nearest(data, offset, palette)]!.push(offset);
    members.forEach((offsets, index) => {
      if (offsets.length > 0) palette[index] = mean(data, offsets);
    });
  }
  return palette;
}

function traceLoops(labels: Uint8Array, width: number, height: number, label: number): Point[][] {
  const stride = width + 1;
  const vertexCount = stride * (height + 1);
  const next = new Int32Array(vertexCount * 2).fill(-1);
  const heading = new Int8Array(vertexCount * 2);
  const shared = new Uint8Array(vertexCount);
  const addEdge = (from: number, to: number, direction: number): void => {
    const taken = next[from * 2] !== -1;
    const slot = taken ? from * 2 + 1 : from * 2;
    if (taken) shared[from] = 1;
    next[slot] = to;
    heading[slot] = direction;
  };
  const inside = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height && labels[y * width + x] === label;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (labels[y * width + x] !== label) continue;
      const corner = y * stride + x;
      if (!inside(x, y - 1)) addEdge(corner, corner + 1, 0);
      if (!inside(x + 1, y)) addEdge(corner + 1, corner + 1 + stride, 1);
      if (!inside(x, y + 1)) addEdge(corner + 1 + stride, corner + stride, 2);
      if (!inside(x - 1, y)) addEdge(corner + stride, corner, 3);
    }
  }
  const openSlot = (vertex: number): number => (next[vertex * 2] !== -1 ? vertex * 2 : next[vertex * 2 + 1] !== -1 ? vertex * 2 + 1 : -1);
  const continuing = (vertex: number, incoming: number): number => {
    if (!shared[vertex]) return openSlot(vertex);
    const turn = (incoming + 1) % 4;
    for (const slot of [vertex * 2, vertex * 2 + 1]) if (next[slot] !== -1 && heading[slot] === turn) return slot;
    return -1;
  };
  const loops: Point[][] = [];
  for (let start = 0; start < vertexCount; start++) {
    for (let slot = openSlot(start); slot !== -1; slot = openSlot(start)) {
      const loop: Point[] = [];
      let incoming = -1;
      while (slot !== -1) {
        const vertex = slot >> 1;
        if (heading[slot] !== incoming) loop.push([vertex % stride, Math.floor(vertex / stride)]);
        incoming = heading[slot]!;
        const reached = next[slot]!;
        next[slot] = -1;
        slot = continuing(reached, incoming);
      }
      if (loop.length >= 3) loops.push(loop);
    }
  }
  return loops;
}

function soften(loop: Point[]): Point[] {
  const corners = loop.filter((point, index) => {
    const before = loop[(index + loop.length - 1) % loop.length]!;
    const after = loop[(index + 1) % loop.length]!;
    return (point[0] - before[0]) * (after[1] - point[1]) !== (point[1] - before[1]) * (after[0] - point[0]);
  });
  const run = (index: number): number => {
    const from = corners[(index + corners.length) % corners.length]!;
    const to = corners[(index + 1) % corners.length]!;
    return Math.abs(to[0] - from[0]) + Math.abs(to[1] - from[1]);
  };
  return corners.flatMap((corner, index) => {
    const after = corners[(index + 1) % corners.length]!;
    const middle: Point = [(corner[0] + after[0]) / 2, (corner[1] + after[1]) / 2];
    return run(index - 1) >= SHARP_RUN && run(index) >= SHARP_RUN ? [corner, middle] : [middle];
  });
}

function signedArea(loop: Point[]): number {
  let area = 0;
  for (let index = 0; index < loop.length; index++) {
    const [x0, y0] = loop[index]!;
    const [x1, y1] = loop[(index + 1) % loop.length]!;
    area += x0 * y1 - x1 * y0;
  }
  return area / 2;
}

function offLine(point: Point, from: Point, to: Point): number {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const length = Math.hypot(dx, dy);
  if (length === 0) return Math.hypot(point[0] - from[0], point[1] - from[1]);
  return Math.abs(dy * (point[0] - from[0]) - dx * (point[1] - from[1])) / length;
}

function reduce(points: Point[], tolerance: number): Point[] {
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const ranges: Array<[number, number]> = [[0, points.length - 1]];
  while (ranges.length > 0) {
    const [from, to] = ranges.pop()!;
    let farthest = -1;
    let farthestDistance = tolerance;
    for (let index = from + 1; index < to; index++) {
      const candidate = offLine(points[index]!, points[from]!, points[to]!);
      if (candidate > farthestDistance) {
        farthestDistance = candidate;
        farthest = index;
      }
    }
    if (farthest === -1) continue;
    keep[farthest] = 1;
    ranges.push([from, farthest], [farthest, to]);
  }
  return points.filter((_, index) => keep[index] === 1);
}

function simplify(loop: Point[], tolerance: number): Point[] {
  let opposite = 0;
  let span = -1;
  for (let index = 1; index < loop.length; index++) {
    const candidate = Math.hypot(loop[index]![0] - loop[0]![0], loop[index]![1] - loop[0]![1]);
    if (candidate > span) {
      span = candidate;
      opposite = index;
    }
  }
  const there = reduce(loop.slice(0, opposite + 1), tolerance);
  const back = reduce([...loop.slice(opposite), loop[0]!], tolerance);
  return [...there.slice(0, -1), ...back.slice(0, -1)];
}

export function traceRegions(data: Uint8ClampedArray, width: number, height: number, options: TraceOptions): TracedRegion[] {
  const pixelCount = width * height;
  const palette = buildPalette(data, pixelCount, options.colors);
  const labels = new Uint8Array(pixelCount).fill(TRANSPARENT);
  const counts = palette.map(() => 0);
  for (let pixel = 0; pixel < pixelCount; pixel++) {
    if (data[pixel * 4 + 3]! < ALPHA_THRESHOLD) continue;
    const label = nearest(data, pixel * 4, palette);
    labels[pixel] = label;
    counts[label]! += 1;
  }
  return palette.map((color, label) => ({
    color: color.map(Math.round),
    share: counts[label]! / pixelCount,
    loops: traceLoops(labels, width, height, label)
      .filter((loop) => Math.abs(signedArea(loop)) >= options.minArea)
      .map((loop) => simplify(soften(loop), options.tolerance))
      .filter((loop) => loop.length >= 3),
  }));
}

function handles(loop: Point[], index: number, curves: boolean): { into: Point; out: Point } {
  const flat = { into: [0, 0] as Point, out: [0, 0] as Point };
  if (!curves) return flat;
  const point = loop[index]!;
  const before = loop[(index + loop.length - 1) % loop.length]!;
  const after = loop[(index + 1) % loop.length]!;
  const arriving = Math.hypot(point[0] - before[0], point[1] - before[1]);
  const leaving = Math.hypot(after[0] - point[0], after[1] - point[1]);
  const along = Math.hypot(after[0] - before[0], after[1] - before[1]);
  if (arriving === 0 || leaving === 0 || along === 0) return flat;
  const cosine = ((point[0] - before[0]) * (after[0] - point[0]) + (point[1] - before[1]) * (after[1] - point[1])) / (arriving * leaving);
  if (cosine < CORNER_COSINE) return flat;
  const unit: Point = [(after[0] - before[0]) / along, (after[1] - before[1]) / along];
  const reachIn = Math.min(along / 6, arriving / 3);
  const reachOut = Math.min(along / 6, leaving / 3);
  return { into: [-unit[0] * reachIn, -unit[1] * reachIn], out: [unit[0] * reachOut, unit[1] * reachOut] };
}

function pathData(loops: Point[][], scale: number, curves: boolean): string {
  const number = (value: number) => String(Math.round(value * scale * 10) / 10);
  return loops
    .map((loop) => {
      const tangents = loop.map((_, index) => handles(loop, index, curves));
      const segments = loop.map((point, index) => {
        const target = loop[(index + 1) % loop.length]!;
        const { out } = tangents[index]!;
        const { into } = tangents[(index + 1) % loop.length]!;
        return `C${number(point[0] + out[0])} ${number(point[1] + out[1])} ${number(target[0] + into[0])} ${number(target[1] + into[1])} ${number(target[0])} ${number(target[1])}`;
      });
      return `M${number(loop[0]![0])} ${number(loop[0]![1])}${segments.join("")}Z`;
    })
    .join("");
}

function optionsOf(input: Record<string, unknown>, pixelCount: number, scale: number): TraceOptions {
  const numberOr = (value: unknown, fallback: number) => (typeof value === "number" ? value : fallback);
  return {
    colors: numberOr(input.colors, DEFAULT_COLORS),
    tolerance: numberOr(input.tolerance, DEFAULT_TOLERANCE) / scale,
    minArea: numberOr(input.min_share, DEFAULT_MIN_SHARE) * pixelCount,
    curves: input.curves !== false,
  };
}

export async function traceImage(preparedJson: Record<string, unknown>, input: Record<string, unknown>, runTool: RunTool): Promise<ToolOutcome> {
  const prepared = preparedJson as unknown as Prepared;
  const { data, width, height } = await loadPixels(prepared.image.base64);
  const scale = prepared.source_size[0] / width;
  const options = optionsOf(input, width * height, scale);
  const regions = traceRegions(data, width, height, options).filter((region) => region.loops.length > 0);
  if (regions.length === 0) throw new Error("Nothing could be traced: the image is empty or every region is smaller than min_share.");
  const pathCount = regions.reduce((sum, region) => sum + region.loops.length, 0);
  if (pathCount > MAX_PATHS) {
    throw new Error(`The image breaks into ${pathCount} separate outlines, above the limit of ${MAX_PATHS}. Use fewer colors or a larger min_share; photographs and noisy images do not trace well.`);
  }
  const named = regions.map((region) => ({ ...region, ...describe(region.color) }));
  const drawn = await runTool("draw_shape", {
    comp_id: prepared.comp_id,
    layer_name: prepared.layer_name,
    shapes: named.map((region) => ({ name: region.hex, svg_path: pathData(region.loops, scale, options.curves), fill: region.rgb })),
  });
  if (drawn.isError) return drawn;
  const text = drawn.content.find((part) => part.type === "text");
  return jsonResult({
    ...(text ? (JSON.parse(text.text) as Record<string, unknown>) : {}),
    regions: named.map((region) => ({
      name: region.hex,
      color: region.rgb,
      share: round(region.share),
      path_count: region.loops.length,
      vertex_count: region.loops.reduce((sum, loop) => sum + loop.length, 0),
    })),
  });
}
