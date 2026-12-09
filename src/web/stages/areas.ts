import { describe, loadPixels } from "./colors";
import { round } from "./round";

const COLUMNS = 48;
const DEFAULT_LIMIT = 5;
const DEFAULT_MIN_SHARE = 0.02;
const DEFAULT_TOLERANCE = 0.015;

interface Cell {
  detail: number;
  color: number[];
}

interface CellRect {
  column: number;
  row: number;
  columns: number;
  rows: number;
}

function luminance(data: Uint8ClampedArray, offset: number): number {
  return (0.2126 * data[offset]! + 0.7152 * data[offset + 1]! + 0.0722 * data[offset + 2]!) / 255;
}

function measureCells(data: Uint8ClampedArray, width: number, height: number, columns: number, rows: number): Cell[][] {
  const cells: Cell[][] = [];
  for (let row = 0; row < rows; row++) {
    const y0 = Math.floor((row * height) / rows);
    const y1 = Math.floor(((row + 1) * height) / rows);
    const line: Cell[] = [];
    for (let column = 0; column < columns; column++) {
      const x0 = Math.floor((column * width) / columns);
      const x1 = Math.floor(((column + 1) * width) / columns);
      const sum = [0, 0, 0];
      let change = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const offset = (y * width + x) * 4;
          const here = luminance(data, offset);
          if (x + 1 < width) change += Math.abs(luminance(data, offset + 4) - here);
          if (y + 1 < height) change += Math.abs(luminance(data, offset + width * 4) - here);
          sum[0]! += data[offset]!;
          sum[1]! += data[offset + 1]!;
          sum[2]! += data[offset + 2]!;
        }
      }
      const count = Math.max(1, (x1 - x0) * (y1 - y0));
      line.push({ detail: change / count, color: sum.map((value) => value / count) });
    }
    cells.push(line);
  }
  return cells;
}

function largestRectangle(empty: boolean[][]): CellRect | null {
  const columns = empty[0]!.length;
  const heights = new Array<number>(columns).fill(0);
  let best: CellRect | null = null;
  for (const [row, line] of empty.entries()) {
    for (let column = 0; column < columns; column++) heights[column] = line[column] ? heights[column]! + 1 : 0;
    const open: number[] = [];
    for (let column = 0; column <= columns; column++) {
      const height = column < columns ? heights[column]! : 0;
      while (open.length > 0 && heights[open[open.length - 1]!]! >= height) {
        const tall = heights[open.pop()!]!;
        const left = open.length > 0 ? open[open.length - 1]! + 1 : 0;
        const span = column - left;
        if (tall > 0 && (!best || tall * span > best.rows * best.columns)) best = { column: left, row: row - tall + 1, columns: span, rows: tall };
      }
      open.push(column);
    }
  }
  return best;
}

function averageColor(cells: Cell[][], rect: CellRect): number[] {
  const sum = [0, 0, 0];
  for (let row = rect.row; row < rect.row + rect.rows; row++) {
    for (let column = rect.column; column < rect.column + rect.columns; column++) {
      const color = cells[row]![column]!.color;
      sum[0]! += color[0]!;
      sum[1]! += color[1]!;
      sum[2]! += color[2]!;
    }
  }
  return sum.map((value) => value / (rect.rows * rect.columns));
}

export async function findEmptyAreas(prepared: Record<string, unknown>, input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const image = prepared.image as { base64: string };
  const [sourceWidth, sourceHeight] = prepared.source_size as [number, number];
  const { data, width, height } = await loadPixels(image.base64);
  const columns = Math.min(COLUMNS, width);
  const rows = Math.max(1, Math.min(height, Math.round((columns * height) / width)));
  const limit = typeof input.limit === "number" ? input.limit : DEFAULT_LIMIT;
  const minShare = typeof input.min_share === "number" ? input.min_share : DEFAULT_MIN_SHARE;
  const tolerance = typeof input.tolerance === "number" ? input.tolerance : DEFAULT_TOLERANCE;

  const cells = measureCells(data, width, height, columns, rows);
  const empty = cells.map((line) => line.map((cell) => cell.detail <= tolerance));
  const cellWidth = sourceWidth / columns;
  const cellHeight = sourceHeight / rows;
  const areas: Array<Record<string, unknown>> = [];
  while (areas.length < limit) {
    const rect = largestRectangle(empty);
    if (!rect || (rect.rows * rect.columns) / (rows * columns) < minShare) break;
    const color = averageColor(cells, rect);
    areas.push({
      x: Math.round(rect.column * cellWidth),
      y: Math.round(rect.row * cellHeight),
      width: Math.round(rect.columns * cellWidth),
      height: Math.round(rect.rows * cellHeight),
      share: round((rect.rows * rect.columns) / (rows * columns)),
      average: describe(color),
      luminance: round((0.2126 * color[0]! + 0.7152 * color[1]! + 0.0722 * color[2]!) / 255),
    });
    for (let row = rect.row; row < rect.row + rect.rows; row++) empty[row]!.fill(false, rect.column, rect.column + rect.columns);
  }
  return { item_id: prepared.item_id, time: prepared.time, source_size: [sourceWidth, sourceHeight], areas };
}
