import type { CompItem, FolderItem, FootageItem, ImportOptions, Item, Layer, Project } from "aftereffects";
import { ToolError } from "../tools/errors";

export const ae = require("aftereffects");

export function project(): Project {
  return ae.app.project;
}

export function isComp(item: Item | null | undefined): item is CompItem {
  return !!item && "numLayers" in item && "layers" in item;
}

export function isFolder(item: Item | null | undefined): item is FolderItem {
  return !!item && "numItems" in item && !("numLayers" in item);
}

export function isFootage(item: Item | null | undefined): item is FootageItem {
  return !!item && "mainSource" in item;
}

export type ItemKind = "composition" | "folder" | "footage" | "solid" | "placeholder" | "item";

export function itemKind(item: Item): ItemKind {
  if (isComp(item)) return "composition";
  if (isFolder(item)) return "folder";
  if (isFootage(item)) {
    const source = item.mainSource;
    if (source && "color" in source) return "solid";
    if (source && !("file" in source)) return "placeholder";
    return "footage";
  }
  return "item";
}

export function findItem(id: number): Item {
  let item: Item | null = null;
  try {
    item = project().itemByID(id);
  } catch {
    item = null;
  }
  if (!item) {
    throw new ToolError("item_not_found", `No project item has id ${id}.`, "Call get_project to list the current items and their ids.");
  }
  return item;
}

export function findComp(id: number): CompItem {
  const item = findItem(id);
  if (!isComp(item)) {
    throw new ToolError("not_a_composition", `Item ${id} ("${item.name}") is not a composition.`, "Use the id of a composition from get_project.");
  }
  return item;
}

export function findFolder(id: number): FolderItem {
  const item = findItem(id);
  if (!isFolder(item)) {
    throw new ToolError("not_a_folder", `Item ${id} ("${item.name}") is not a folder.`, "Use the id of a folder from get_project.");
  }
  return item;
}

export function findFootage(id: number): FootageItem {
  const item = findItem(id);
  if (!isFootage(item)) {
    throw new ToolError("not_footage", `Item ${id} ("${item.name}") is not a footage item.`, "Use the id of a footage item from get_project.");
  }
  return item;
}

export function findLayer(id: number): Layer {
  let layer: Layer | null = null;
  try {
    layer = project().layerByID(id);
  } catch {
    layer = null;
  }
  if (!layer) {
    throw new ToolError("layer_not_found", `No layer has id ${id}.`, "The layer may have been deleted; call get_comp to list the current layers.");
  }
  return layer;
}

const LAYER_KINDS: Record<string, string> = {
  "ADBE Text Layer": "text",
  "ADBE Vector Layer": "shape",
  "ADBE Camera Layer": "camera",
  "ADBE Light Layer": "light",
  "ADBE 3D Model Layer": "model",
};

export function layerKind(layer: Layer): string {
  const known = LAYER_KINDS[layer.matchName];
  if (known) return known;
  if (layer.nullLayer) return "null";
  const source = layer.source ?? null;
  if (isComp(source)) return "precomp";
  if (source && isFootage(source)) {
    const kind = itemKind(source);
    return kind === "solid" && layer.adjustmentLayer ? "adjustment" : kind;
  }
  return layer.matchName;
}

export function enumName(table: Record<string, number>, value: number | undefined): string | undefined {
  if (value === undefined) return undefined;
  return Object.keys(table).find((key) => table[key] === value);
}

export function enumValue(table: Record<string, number>, name: string, what: string): number {
  const value = table[name];
  if (value === undefined) {
    throw new ToolError("invalid_enum", `"${name}" is not a valid ${what}.`, `Valid values are: ${Object.keys(table).join(", ")}.`);
  }
  return value;
}

export function importFile(options: ImportOptions): Item {
  const current = project();
  const known = new Set(Array.from({ length: current.numItems }, (_, index) => current.item(index + 1).id));
  const imported = current.importFile(options) as Item | undefined;
  if (imported) return imported;
  for (let index = 1; index <= current.numItems; index++) {
    const item = current.item(index);
    if (!known.has(item.id) && isComp(item)) return item;
  }
  throw new ToolError("import_failed", "After Effects imported the file without adding an item to the project.");
}
