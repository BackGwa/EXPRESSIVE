import { round } from "./round";

interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
}

function hex(rgb: number[]): string {
  return `#${rgb.map((value) => Math.round(value).toString(16).padStart(2, "0")).join("")}`;
}

export function describe(rgb: number[]): { hex: string; rgb: number[] } {
  return { hex: hex(rgb), rgb: rgb.map((value) => round(value / 255)) };
}

export async function loadPixels(base64: string): Promise<{ data: Uint8ClampedArray; width: number; height: number }> {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext("2d")!;
  context.drawImage(bitmap, 0, 0);
  return { data: context.getImageData(0, 0, bitmap.width, bitmap.height).data, width: bitmap.width, height: bitmap.height };
}

function average(data: Uint8ClampedArray, width: number, height: number, region: Region): number[] {
  const x0 = Math.max(0, Math.floor(region.x));
  const y0 = Math.max(0, Math.floor(region.y));
  const x1 = Math.min(width, Math.ceil(region.x + region.width));
  const y1 = Math.min(height, Math.ceil(region.y + region.height));
  const sum = [0, 0, 0];
  let count = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const offset = (y * width + x) * 4;
      sum[0]! += data[offset]!;
      sum[1]! += data[offset + 1]!;
      sum[2]! += data[offset + 2]!;
      count += 1;
    }
  }
  return count === 0 ? [0, 0, 0] : sum.map((value) => value / count);
}

function palette(data: Uint8ClampedArray, size: number): Array<Record<string, unknown>> {
  const buckets = new Map<number, { sum: number[]; count: number }>();
  const step = Math.max(1, Math.floor(data.length / 4 / 40000));
  for (let i = 0; i < data.length; i += 4 * step) {
    const key = ((data[i]! >> 4) << 8) | ((data[i + 1]! >> 4) << 4) | (data[i + 2]! >> 4);
    const bucket = buckets.get(key) ?? { sum: [0, 0, 0], count: 0 };
    bucket.sum[0]! += data[i]!;
    bucket.sum[1]! += data[i + 1]!;
    bucket.sum[2]! += data[i + 2]!;
    bucket.count += 1;
    buckets.set(key, bucket);
  }
  const total = [...buckets.values()].reduce((sum, bucket) => sum + bucket.count, 0);
  return [...buckets.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, size)
    .map((bucket) => ({ ...describe(bucket.sum.map((value) => value / bucket.count)), share: round(bucket.count / total) }));
}

export async function sampleImageColors(prepared: Record<string, unknown>, input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const image = prepared.image as { base64: string; width: number; height: number };
  const [sourceWidth, sourceHeight] = prepared.source_size as number[];
  const { data, width, height } = await loadPixels(image.base64);
  const scaleX = width / sourceWidth!;
  const scaleY = height / sourceHeight!;
  const points = Array.isArray(input.points) ? (input.points as Array<{ x: number; y: number }>) : [];
  const regions = Array.isArray(input.regions) ? (input.regions as Region[]) : [];
  const paletteSize = typeof input.palette === "number" ? input.palette : 0;
  return {
    item_id: prepared.item_id,
    time: prepared.time,
    points: points.map((point) => ({ x: point.x, y: point.y, ...describe(average(data, width, height, { x: point.x * scaleX, y: point.y * scaleY, width: 1, height: 1 })) })),
    regions: regions.map((region) => ({
      ...region,
      average: describe(average(data, width, height, { x: region.x * scaleX, y: region.y * scaleY, width: region.width * scaleX, height: region.height * scaleY })),
    })),
    ...(paletteSize > 0 ? { palette: palette(data, paletteSize) } : {}),
  };
}
