import type { CompItem, FolderItem, FootageItem, Item, Property, PropertyGroup, TextDocument } from "aftereffects";
import { ToolError } from "../tools/errors";
import { ae, findItem, isComp, isFolder, isFootage, itemKind, project } from "./host";
import { transformProperty } from "./paths";
import { renderCompFrame, type RenderedImage } from "./render";
import { round } from "./time";

const MAX_EDGE = 1568;
const LABEL_BAND = 26;

export type MediaSource = { path: string } | { item_id: number };
export type MediaItem = CompItem | FootageItem;

export interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function resolveMedia(source: MediaSource): { item: MediaItem; imported: boolean } {
  if ("item_id" in source) {
    const item = findItem(source.item_id);
    if (!isComp(item) && !isFootage(item)) {
      throw new ToolError("not_media", `Item ${source.item_id} ("${item.name}") is a folder, not footage or a composition.`);
    }
    return { item, imported: false };
  }
  const existing = findFootageByPath(source.path);
  if (existing) return { item: existing, imported: false };
  const item = project().importFile(new ae.ImportOptions(source.path));
  return { item, imported: true };
}

function samePath(a: string, b: string): boolean {
  const normalize = (value: string) => value.replace(/\\/g, "/").toLowerCase();
  return normalize(a) === normalize(b);
}

function findFootageByPath(path: string): FootageItem | null {
  const visit = (folder: FolderItem): FootageItem | null => {
    for (let i = 1; i <= folder.numItems; i++) {
      const item: Item = folder.item(i);
      if (isFootage(item) && item.file && samePath(item.file, path)) return item;
      if (isFolder(item)) {
        const found = visit(item);
        if (found) return found;
      }
    }
    return null;
  };
  return visit(project().rootFolder);
}

export function isStill(item: MediaItem): boolean {
  return !isComp(item) && item.duration === 0;
}

export function mediaInfo(item: MediaItem): Record<string, unknown> {
  const info: Record<string, unknown> = {
    item_id: item.id,
    name: item.name,
    kind: itemKind(item),
    width: item.width,
    height: item.height,
    still: isStill(item),
  };
  if (!isStill(item)) {
    info.duration = round(item.duration);
    info.frame_rate = round(item.frameRate, 3);
    info.frame_count = Math.round(item.duration * item.frameRate);
  }
  if (isFootage(item)) {
    if (item.file) info.file = item.file;
    info.has_video = item.hasVideo;
    info.has_audio = item.hasAudio;
    if (item.footageMissing) info.missing = true;
  } else {
    info.layer_count = item.numLayers;
  }
  return info;
}

export function checkTime(item: MediaItem, seconds: number): void {
  if (isStill(item)) return;
  if (seconds < 0 || seconds > item.duration) {
    throw new ToolError("time_out_of_range", `Time ${seconds}s is outside "${item.name}" (0s to ${round(item.duration)}s).`);
  }
}

export function checkRegion(item: MediaItem, region: Region): void {
  const inside = region.x >= 0 && region.y >= 0 && region.width > 0 && region.height > 0 && region.x + region.width <= item.width && region.y + region.height <= item.height;
  if (!inside) {
    throw new ToolError("crop_out_of_bounds", `The crop must lie inside the ${item.width}x${item.height} frame.`);
  }
}

function setVector(prop: Property, values: number[], fill: number): void {
  const current = prop.value as number[];
  prop.setValue(current.map((_, index) => values[index] ?? fill));
}

export function defaultTime(item: MediaItem): number {
  return isComp(item) ? item.time : 0;
}

function renderableTime(item: MediaItem, seconds: number): number {
  if (isStill(item)) return 0;
  return Math.min(seconds, item.duration - 1 / item.frameRate);
}

function place(comp: CompItem, item: MediaItem, sourceTime: number, region: Region, box: Region): void {
  const layer = comp.layers.add(item);
  layer.startTime = -renderableTime(item, sourceTime);
  const scale = (box.width / region.width) * 100;
  setVector(transformProperty(layer, "ADBE Anchor Point"), [region.x, region.y], 0);
  setVector(transformProperty(layer, "ADBE Position"), [box.x, box.y], 0);
  setVector(transformProperty(layer, "ADBE Scale"), [scale, scale], 100);
}

function label(comp: CompItem, text: string, x: number, y: number): void {
  const layer = comp.layers.addText(text);
  const source = (layer.property("ADBE Text Properties") as PropertyGroup).property("ADBE Text Document") as Property;
  const doc = source.value as TextDocument;
  doc.fontSize = 16;
  doc.fillColor = [1, 1, 1];
  doc.applyStroke = false;
  source.setValue(doc);
  setVector(transformProperty(layer, "ADBE Position"), [x, y], 0);
}

async function renderComposite(name: string, width: number, height: number, source: MediaItem, draft: boolean, build: (comp: CompItem) => void): Promise<RenderedImage> {
  const comp = project().items.addComp(name, Math.max(4, Math.round(width)), Math.max(4, Math.round(height)), 1, 1, source.frameRate > 0 ? source.frameRate : 30);
  comp.bgColor = [0, 0, 0];
  try {
    build(comp);
    return await renderCompFrame(comp, 0, draft);
  } finally {
    comp.remove();
  }
}

export async function renderMediaFrame(item: MediaItem, seconds: number, crop: Region | null, draft: boolean): Promise<RenderedImage> {
  const region = crop ?? { x: 0, y: 0, width: item.width, height: item.height };
  const fit = MAX_EDGE / Math.max(region.width, region.height);
  const scale = crop ? Math.min(fit, 8) : Math.min(fit, 1);
  if (isComp(item) && !crop && scale === 1) return renderCompFrame(item, renderableTime(item, seconds), draft);
  const width = region.width * scale;
  const height = region.height * scale;
  return renderComposite("EXPRESSIVE frame", width, height, item, draft, (comp) => {
    place(comp, item, seconds, region, { x: 0, y: 0, width, height });
  });
}

export function sampleTimes(item: MediaItem, options: { times?: number[]; start?: number; end?: number; interval?: number; count?: number }): number[] {
  if (options.times && options.times.length > 0) return options.times;
  if (isStill(item)) return [0];
  const frame = 1 / item.frameRate;
  const start = Math.max(0, options.start ?? 0);
  const end = Math.min(item.duration - frame, options.end ?? item.duration - frame);
  if (end < start) throw new ToolError("invalid_range", `The range ${start}s to ${end}s is empty.`);
  if (options.interval !== undefined) {
    if (options.interval <= 0) throw new ToolError("invalid_input", `"interval" must be greater than 0.`);
    const times: number[] = [];
    for (let time = start; time <= end + 1e-6; time += options.interval) times.push(round(time));
    return times;
  }
  const count = options.count ?? 9;
  if (count === 1) return [round(start)];
  return Array.from({ length: count }, (_, index) => round(start + ((end - start) * index) / (count - 1)));
}

export async function renderMediaGrid(item: MediaItem, times: number[], columns?: number): Promise<RenderedImage> {
  const cols = Math.max(1, Math.min(columns ?? Math.ceil(Math.sqrt(times.length)), times.length));
  const rows = Math.ceil(times.length / cols);
  const aspect = item.height / item.width;
  const cellWidth = Math.floor(Math.min(MAX_EDGE / cols, (MAX_EDGE / rows - LABEL_BAND) / aspect, item.width));
  const cellHeight = Math.round(cellWidth * aspect);
  const full = { x: 0, y: 0, width: item.width, height: item.height };
  return renderComposite("EXPRESSIVE grid", cols * cellWidth, rows * (cellHeight + LABEL_BAND), item, false, (comp) => {
    times.forEach((time, index) => {
      const x = (index % cols) * cellWidth;
      const y = Math.floor(index / cols) * (cellHeight + LABEL_BAND);
      place(comp, item, time, full, { x, y, width: cellWidth, height: cellHeight });
      label(comp, `${index + 1} · ${round(time, 2)}s`, x + 6, y + cellHeight + LABEL_BAND - 7);
    });
  });
}
