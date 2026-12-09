import type { ToolOutcome } from "../../tools/types";
import { loadPixels } from "./colors";

interface Prepared {
  a: { base64: string; width: number; height: number };
  b: { base64: string; width: number; height: number };
  source_size: number[];
  [key: string]: unknown;
}

const GRID = 4;

function round(value: number, digits = 3): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function diffImage(base: Uint8ClampedArray, changed: Uint8Array, width: number, height: number): string {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  const image = context.createImageData(width, height);
  for (let pixel = 0; pixel < width * height; pixel++) {
    const offset = pixel * 4;
    const gray = (base[offset]! * 0.3 + base[offset + 1]! * 0.59 + base[offset + 2]! * 0.11) * 0.35;
    image.data[offset] = changed[pixel] ? 255 : gray;
    image.data[offset + 1] = changed[pixel] ? 40 : gray;
    image.data[offset + 2] = changed[pixel] ? 40 : gray;
    image.data[offset + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL("image/png").split(",")[1]!;
}

export async function compareImages(prepared: Record<string, unknown>, input: Record<string, unknown>): Promise<ToolOutcome> {
  const data = prepared as Prepared;
  const a = await loadPixels(data.a.base64);
  const b = await loadPixels(data.b.base64);
  if (a.width !== b.width || a.height !== b.height) throw new Error(`The frames have different sizes (${a.width}x${a.height} and ${b.width}x${b.height}).`);
  const threshold = Math.round((typeof input.threshold === "number" ? input.threshold : 0.04) * 255);
  const { width, height } = a;
  const scale = data.source_size[0]! / width;
  const changed = new Uint8Array(width * height);
  const cells = new Array<number>(GRID * GRID).fill(0);
  let count = 0;
  let total = 0;
  let maximum = 0;
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      const difference = Math.max(Math.abs(a.data[offset]! - b.data[offset]!), Math.abs(a.data[offset + 1]! - b.data[offset + 1]!), Math.abs(a.data[offset + 2]! - b.data[offset + 2]!));
      total += difference;
      maximum = Math.max(maximum, difference);
      if (difference <= threshold) continue;
      changed[y * width + x] = 1;
      count += 1;
      cells[Math.min(GRID - 1, Math.floor((y / height) * GRID)) * GRID + Math.min(GRID - 1, Math.floor((x / width) * GRID))]! += 1;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  const cellArea = (width / GRID) * (height / GRID);
  const result = {
    a: prepared.a_source,
    b: prepared.b_source,
    source_size: data.source_size,
    changed_fraction: round(count / (width * height), 4),
    mean_difference: round(total / (width * height) / 255, 4),
    max_difference: round(maximum / 255),
    changed_bounds: count === 0 ? null : { x: Math.round(left * scale), y: Math.round(top * scale), width: Math.round((right - left + 1) * scale), height: Math.round((bottom - top + 1) * scale) },
    changed_cells: cells.flatMap((cell, index) =>
      cell / cellArea < 0.005
        ? []
        : [{ x: Math.round(((index % GRID) * width * scale) / GRID), y: Math.round((Math.floor(index / GRID) * height * scale) / GRID), width: Math.round((width * scale) / GRID), height: Math.round((height * scale) / GRID), changed_fraction: round(cell / cellArea) }],
    ),
  };
  const text = { type: "text" as const, text: JSON.stringify(result) };
  if (input.show_image === false || count === 0) return { content: [text], isError: false };
  return { content: [text, { type: "image", mediaType: "image/png", base64: diffImage(b.data, changed, width, height) }], isError: false };
}
