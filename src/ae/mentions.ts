import type { FolderItem, Item } from "aftereffects";
import type { MentionItem } from "../shared/protocol";
import { isComp, isFolder, isFootage, itemKind, layerKind, project } from "./host";

const LIMIT = 15;

function matches(name: string, query: string): boolean {
  return query === "" || name.toLowerCase().includes(query);
}

function walk(folder: FolderItem, visit: (item: Item, folder: FolderItem) => void): void {
  for (let i = 1; i <= folder.numItems; i++) {
    const item = folder.item(i);
    if (isFolder(item)) walk(item, visit);
    else visit(item, folder);
  }
}

export function listMentionables(rawQuery: string): MentionItem[] {
  const query = rawQuery.toLowerCase();
  const current = project();
  const items: MentionItem[] = [];
  const active = current.activeItem;
  if (isComp(active)) {
    for (let i = 1; i <= active.numLayers && items.length < LIMIT; i++) {
      const layer = active.layer(i);
      if (!matches(layer.name, query)) continue;
      const kind = layerKind(layer);
      items.push({ kind: "layer", id: layer.id, name: layer.name, detail: kind, group: active.name, reference: `layer ${layer.id} "${layer.name}" (${kind}) in composition ${active.id} "${active.name}"` });
    }
  }
  const comps: MentionItem[] = [];
  const footage: MentionItem[] = [];
  walk(current.rootFolder, (item, folder) => {
    if (!matches(item.name, query)) return;
    if (isComp(item) && comps.length < LIMIT) {
      comps.push({ kind: "composition", id: item.id, name: item.name, detail: `${item.width}×${item.height}`, group: "", reference: `composition item ${item.id} "${item.name}"` });
    } else if (isFootage(item) && itemKind(item) !== "solid" && footage.length < LIMIT) {
      footage.push({ kind: "footage", id: item.id, name: item.name, detail: folder === current.rootFolder ? "" : folder.name, group: "", reference: `footage item ${item.id} "${item.name}"` });
    }
  });
  return [...items, ...comps, ...footage];
}
