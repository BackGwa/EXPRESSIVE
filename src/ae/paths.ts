import type { CompItem, Layer, Property, PropertyBase, PropertyGroup } from "aftereffects";
import { ToolError } from "../tools/errors";
import { ae, findComp, findLayer } from "./host";

export type PathSegment = string | number;
export type PropertyTarget = { layer_id: number } | { comp_id: number };

const COMP_MARKER = "ADBE Marker";

export function isGroup(node: PropertyBase): node is PropertyGroup {
  return node.propertyType !== ae.PropertyType.PROPERTY;
}

export function isProperty(node: PropertyBase): node is Property {
  return node.propertyType === ae.PropertyType.PROPERTY;
}

export function targetComp(target: PropertyTarget): CompItem {
  return "layer_id" in target ? findLayer(target.layer_id).containingComp : findComp(target.comp_id);
}

export function resolvePath(target: PropertyTarget, path: PathSegment[]): PropertyBase {
  let node: PropertyBase;
  let segments = path;
  if ("layer_id" in target) {
    node = findLayer(target.layer_id);
  } else {
    const comp = findComp(target.comp_id);
    if (path[0] !== COMP_MARKER) {
      throw new ToolError(
        "invalid_path",
        `A composition target only has the marker track; its path must start with "${COMP_MARKER}".`,
        "Target a layer with layer_id to reach layer properties.",
      );
    }
    node = comp.markerProperty;
    segments = path.slice(1);
  }

  for (const [index, segment] of segments.entries()) {
    if (!isGroup(node)) {
      throw new ToolError(
        "invalid_path",
        `Path step ${index + 1} (${JSON.stringify(segment)}) goes below "${node.name}", which is a property and has no children.`,
      );
    }
    const child = node.property(segment);
    if (!child) {
      throw new ToolError(
        "property_not_found",
        `"${node.name}" has no child ${typeof segment === "number" ? `at position ${segment}` : `named ${JSON.stringify(segment)}`}.`,
        `Its children are: ${describeChildren(node)}. Call get_properties to see the full tree.`,
      );
    }
    node = child;
  }
  return node;
}

export function resolveProperty(target: PropertyTarget, path: PathSegment[]): Property {
  const node = resolvePath(target, path);
  if (!isProperty(node)) {
    throw new ToolError("not_a_property", `"${node.name}" is a property group, not a property with a value.`, "Extend the path to one of its children.");
  }
  return node;
}

export function transformProperty(layer: Layer, matchName: string): Property {
  const group = layer.property("ADBE Transform Group") as PropertyGroup;
  return group.property(matchName) as Property;
}

export function pathOf(node: PropertyBase): PathSegment[] {
  const segments: PathSegment[] = [];
  let current: PropertyBase | null = node;
  while (current && current.propertyDepth > 0) {
    const parent: PropertyGroup | null = current.parentProperty;
    if (!parent) break;
    segments.unshift(parent.propertyType === ae.PropertyType.INDEXED_GROUP ? current.propertyIndex : current.matchName);
    current = parent;
  }
  if (segments.length === 0 && node.propertyDepth === 0 && !("id" in node)) {
    segments.push(node.matchName);
  }
  return segments;
}

export function owningLayer(node: PropertyBase): Layer | null {
  let current: PropertyBase | null = node;
  while (current && current.propertyDepth > 0) current = current.parentProperty;
  return current && "id" in current ? (current as Layer) : null;
}

function describeChildren(group: PropertyGroup): string {
  const indexed = group.propertyType === ae.PropertyType.INDEXED_GROUP;
  const names: string[] = [];
  const count = Math.min(group.numProperties, 40);
  for (let i = 1; i <= count; i++) {
    const child = group.property(i);
    if (child) names.push(indexed ? `${i} (${child.name})` : `${JSON.stringify(child.matchName)} (${child.name})`);
  }
  if (group.numProperties > count) names.push(`… ${group.numProperties - count} more`);
  return names.length > 0 ? names.join(", ") : "none";
}
