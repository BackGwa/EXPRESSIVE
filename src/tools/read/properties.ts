import type { Property, PropertyBase, PropertyGroup } from "aftereffects";
import { ae } from "../../ae/host";
import { isGroup, pathOf, resolvePath, type PropertyTarget } from "../../ae/paths";
import { isUnappliedLayerStyle } from "../../ae/traverse";
import { toJson, valueType } from "../../ae/values";
import { round } from "../../ae/time";
import description from "../../prompts/tools/get_properties.md";
import { propertyLabel, targetLabel } from "../describe";
import { ToolError } from "../errors";
import { has, obj, optBool, optNum, path, type Input } from "../input";
import type { ToolDefinition } from "../types";
import { runRead } from "./run-read";

export function readTarget(input: Input): PropertyTarget {
  const target = obj(input, "target");
  if (has(target, "layer_id")) return { layer_id: Number(target.layer_id) };
  if (has(target, "comp_id")) return { comp_id: Number(target.comp_id) };
  throw new ToolError("invalid_input", `"target" must contain layer_id or comp_id.`);
}

function describeProperty(prop: Property): Record<string, unknown> {
  const type = valueType(prop);
  const entry: Record<string, unknown> = { value_type: type };
  if (type !== "none" && type !== "custom") entry.value = toJson(prop, prop.value);
  if (prop.numKeys > 0) entry.keyframe_count = prop.numKeys;
  if (prop.canSetExpression && prop.expression !== "") {
    entry.expression = { text: prop.expression, enabled: prop.expressionEnabled, ...(prop.expressionError ? { error: prop.expressionError } : {}) };
  }
  if (prop.unitsText) entry.units = prop.unitsText;
  if (prop.hasMin) entry.min = round(prop.minValue);
  if (prop.hasMax) entry.max = round(prop.maxValue);
  if (!prop.canVaryOverTime) entry.animatable = false;
  return entry;
}

function describeNode(node: PropertyBase, depth: number, includeHidden: boolean): Record<string, unknown> {
  const entry: Record<string, unknown> = { path: pathOf(node), name: node.name, match_name: node.matchName };
  if (node.canSetEnabled && !node.enabled) entry.enabled = false;
  if (isGroup(node)) {
    entry.kind = node.propertyType === ae.PropertyType.INDEXED_GROUP ? "indexed_group" : "group";
    entry.child_count = node.numProperties;
    if (depth > 0) entry.children = childrenOf(node, depth - 1, includeHidden);
  } else {
    entry.kind = "property";
    Object.assign(entry, describeProperty(node as Property));
  }
  return entry;
}

const ANIMATOR_PROPERTIES = "ADBE Text Animator Properties";
const ANIMATOR_GROUPS = ["ADBE Text Animators", "ADBE Text Selectors", ANIMATOR_PROPERTIES];

function isHidden(node: PropertyBase, parent: PropertyGroup): boolean {
  if (parent.matchName === ANIMATOR_PROPERTIES) return !isChanged(node);
  if (ANIMATOR_GROUPS.includes(node.matchName)) return (node as PropertyGroup).numProperties === 0;
  if (isUnappliedLayerStyle(node, parent)) return true;
  return node.elided;
}

function isChanged(node: PropertyBase): boolean {
  if (node.isModified || isGroup(node)) return true;
  const prop = node as Property;
  return prop.numKeys > 0 || (prop.canSetExpression && prop.expression !== "");
}

function childrenOf(group: PropertyGroup, depth: number, includeHidden: boolean): Record<string, unknown>[] {
  const entries: Record<string, unknown>[] = [];
  for (let i = 1; i <= group.numProperties; i++) {
    const child = group.property(i);
    if (!child || !child.matchName || (!includeHidden && isHidden(child, group))) continue;
    entries.push(describeNode(child, depth, includeHidden));
  }
  return entries;
}

export const getProperties: ToolDefinition = {
  name: "get_properties",
  access: "read",
  description,
  inputSchema: {
    type: "object",
    properties: {
      target: {
        type: "object",
        properties: { layer_id: { type: "integer" }, comp_id: { type: "integer" } },
        description: "{\"layer_id\": n} for a layer, or {\"comp_id\": n} for a composition's marker track.",
      },
      path: { type: "array", items: { type: ["string", "integer"] }, description: "Start below this path instead of at the layer. Omit for the whole layer." },
      depth: { type: "integer", minimum: 0, maximum: 12, description: "Levels to expand below the start. Default 2." },
      include_hidden: { type: "boolean", description: "Also list what is left out by default: groups After Effects marks as hidden, layer styles that are not applied, empty text animator groups, and the animator properties that still have their default value. Default false." },
    },
    required: ["target"],
  },
  summarize(input, t) {
    return t("tool.get_properties", { target: has(input, "path") ? propertyLabel(input.target, input.path) : targetLabel(input.target) });
  },
  execute(input) {
    return runRead(() => {
      const target = readTarget(input);
      const includeHidden = optBool(input, "include_hidden") ?? false;
      const depth = optNum(input, "depth") ?? 2;
      if (has(input, "path")) {
        return { nodes: [describeNode(resolvePath(target, path(input)), depth, includeHidden)] };
      }
      if ("comp_id" in target) {
        return { nodes: [describeNode(resolvePath(target, ["ADBE Marker"]), depth, includeHidden)] };
      }
      const layer = resolvePath(target, []) as PropertyGroup;
      return { layer_id: target.layer_id, name: layer.name, nodes: childrenOf(layer, depth, includeHidden) };
    });
  },
};
