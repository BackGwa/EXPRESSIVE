import type { CompItem, FolderItem, Item, Layer, Property, PropertyBase } from "aftereffects";
import { findComp, findLayer, isComp, isFolder, project } from "./host";
import { isGroup, isProperty } from "./paths";

export function allComps(folder: FolderItem = project().rootFolder, into: CompItem[] = []): CompItem[] {
  for (let i = 1; i <= folder.numItems; i++) {
    const item: Item = folder.item(i);
    if (isComp(item)) into.push(item);
    else if (isFolder(item)) allComps(item, into);
  }
  return into;
}

export function layersInScope(compId: number | undefined, layerIds: number[] | undefined): Layer[] {
  if (layerIds) return layerIds.map(findLayer);
  const comps = compId === undefined ? allComps() : [findComp(compId)];
  return comps.flatMap((comp) => Array.from({ length: comp.numLayers }, (_, index) => comp.layer(index + 1)));
}

export function forEachProperty(node: PropertyBase, visit: (prop: Property) => void): void {
  if (isProperty(node)) {
    visit(node);
    return;
  }
  if (!isGroup(node)) return;
  for (let i = 1; i <= node.numProperties; i++) {
    const child = node.property(i);
    if (child) forEachProperty(child, visit);
  }
}
