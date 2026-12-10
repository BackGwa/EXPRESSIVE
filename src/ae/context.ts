import type { CompItem, Layer, PropertyBase, PropertyGroup } from "aftereffects";
import { isComp, itemKind, layerKind, project } from "./host";
import { isGroup, isProperty, owningLayer, pathOf, type PathSegment } from "./paths";
import { compTime, round, type TimeInfo } from "./time";
import { isUnappliedLayerStyle } from "./traverse";

export interface SelectedLayer {
  layer_id: number;
  name: string;
  kind: string;
  index: number;
}

export interface SelectedProperty {
  layer_id: number | null;
  display: string;
  path: PathSegment[];
  kind: "property" | "group";
  selected_key_times?: number[];
  has_expression?: boolean;
}

export interface SelectedItem {
  item_id: number;
  name: string;
  kind: string;
}

export interface ActiveComp {
  item_id: number;
  name: string;
  width: number;
  height: number;
  frame_rate: number;
  duration: number;
  duration_frames: number;
}

export interface ContextSnapshot {
  project: { name: string; saved: boolean; unsaved_changes: boolean };
  active_comp: ActiveComp | null;
  current_time: TimeInfo | null;
  work_area: { start: number; end: number } | null;
  selected_layers: SelectedLayer[];
  selected_properties: SelectedProperty[];
  selected_items: SelectedItem[];
}

export function projectName(): string {
  const file = project().file;
  if (!file) return "Untitled";
  return file.split(/[\\/]/).pop() ?? file;
}

export function captureContext(): ContextSnapshot {
  const current = project();
  const active = current.activeItem;
  const snapshot: ContextSnapshot = {
    project: { name: projectName(), saved: current.file !== "", unsaved_changes: current.dirty },
    active_comp: null,
    current_time: null,
    work_area: null,
    selected_layers: [],
    selected_properties: [],
    selected_items: [],
  };
  if (isComp(active)) {
    snapshot.active_comp = describeComp(active);
    snapshot.current_time = compTime(active, active.time);
    snapshot.work_area = { start: round(active.workAreaStart), end: round(active.workAreaStart + active.workAreaDuration) };
    snapshot.selected_layers = active.selectedLayers.map(describeLayer);
    snapshot.selected_properties = selectedProperties(active).map(describeSelectedProperty);
  } else {
    snapshot.selected_items = current.selection.map((item) => ({ item_id: item.id, name: item.name, kind: itemKind(item) }));
  }
  return snapshot;
}

function selectedProperties(comp: CompItem): PropertyBase[] {
  try {
    return comp.selectedProperties;
  } catch {
    return comp.selectedLayers.flatMap(selectedBelow);
  }
}

function selectedBelow(group: PropertyGroup): PropertyBase[] {
  const found: PropertyBase[] = [];
  for (let index = 1; index <= group.numProperties; index++) {
    const child = group.property(index);
    if (!child || isUnappliedLayerStyle(child, group)) continue;
    if (child.selected) found.push(child);
    if (isGroup(child)) found.push(...selectedBelow(child));
  }
  return found;
}

function describeComp(comp: CompItem): ActiveComp {
  return {
    item_id: comp.id,
    name: comp.name,
    width: comp.width,
    height: comp.height,
    frame_rate: round(comp.frameRate, 3),
    duration: round(comp.duration),
    duration_frames: Math.round(comp.duration * comp.frameRate),
  };
}

function describeLayer(layer: Layer): SelectedLayer {
  return { layer_id: layer.id, name: layer.name, kind: layerKind(layer), index: layer.index };
}

function describeSelectedProperty(node: PropertyBase): SelectedProperty {
  const layer = owningLayer(node);
  const selected: SelectedProperty = {
    layer_id: layer ? layer.id : null,
    display: displayChain(node),
    path: pathOf(node),
    kind: isProperty(node) ? "property" : "group",
  };
  if (isProperty(node)) {
    selected.selected_key_times = node.selectedKeys.map((key) => round(node.keyTime(key)));
    selected.has_expression = node.canSetExpression && node.expression !== "";
  }
  return selected;
}

function displayChain(node: PropertyBase): string {
  const names: string[] = [];
  let current: PropertyBase | null = node;
  while (current) {
    names.unshift(current.name);
    current = current.propertyDepth > 0 ? current.parentProperty : null;
  }
  return names.join(" › ");
}

export function renderContext(snapshot: ContextSnapshot): string {
  const lines = ["<ae_context>"];
  lines.push(`unsaved_changes: ${snapshot.project.unsaved_changes}`);
  const comp = snapshot.active_comp;
  if (comp) {
    lines.push(
      `active_comp: item ${comp.item_id} "${comp.name}" | ${comp.width}x${comp.height} | ${comp.frame_rate} fps | duration ${comp.duration}s (${comp.duration_frames}f)`,
    );
    if (snapshot.current_time) {
      const time = snapshot.current_time;
      lines.push(`current_time: ${time.seconds}s | frame ${time.frame} | ${time.timecode}`);
    }
    if (snapshot.work_area) lines.push(`work_area: ${snapshot.work_area.start}s – ${snapshot.work_area.end}s`);
    lines.push(...renderList("selected_layers", snapshot.selected_layers, (layer) => [`layer ${layer.layer_id} "${layer.name}" | ${layer.kind} | index ${layer.index}`]));
    lines.push(
      ...renderList("selected_properties", snapshot.selected_properties, (property) => {
        const entry = [`${property.layer_id !== null ? `layer ${property.layer_id} › ` : ""}${property.display} (${property.kind})`, `  path: ${JSON.stringify(property.path)}`];
        if (property.selected_key_times && property.selected_key_times.length > 0) {
          entry.push(`  selected_keys: [${property.selected_key_times.map((time) => `${time}s`).join(", ")}]`);
        }
        if (property.has_expression) entry.push("  has_expression: true");
        return entry;
      }),
    );
  } else {
    lines.push("active_comp: none");
    lines.push(...renderList("selected_items", snapshot.selected_items, (item) => [`item ${item.item_id} "${item.name}" | ${item.kind}`]));
  }
  lines.push("</ae_context>");
  return lines.join("\n");
}

function renderList<T>(label: string, items: T[], render: (item: T) => string[]): string[] {
  if (items.length === 0) return [`${label}: none`];
  const lines = [`${label} (${items.length}):`];
  for (const item of items) {
    const [first, ...rest] = render(item);
    lines.push(`  - ${first}`);
    for (const line of rest) lines.push(`  ${line}`);
  }
  return lines;
}
