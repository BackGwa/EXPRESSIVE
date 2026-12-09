import type { CompItem } from "aftereffects";
import { findComp, isComp } from "../../ae/host";
import { round } from "../../ae/time";
import { allComps } from "../../ae/traverse";
import description from "../../prompts/tools/get_comp_hierarchy.md";
import { itemLabel } from "../describe";
import { optNum } from "../input";
import type { ToolDefinition } from "../types";
import { runRead } from "./run-read";

interface Nested {
  comp: CompItem;
  layerIds: number[];
}

function nestedComps(comp: CompItem): Nested[] {
  const byComp = new Map<number, Nested>();
  for (let i = 1; i <= comp.numLayers; i++) {
    const layer = comp.layer(i);
    const source = layer.source ?? null;
    if (!isComp(source)) continue;
    const entry = byComp.get(source.id) ?? { comp: source, layerIds: [] };
    entry.layerIds.push(layer.id);
    byComp.set(source.id, entry);
  }
  return [...byComp.values()];
}

function describe(comp: CompItem, depth: number, maxDepth: number, path: Set<number>): Record<string, unknown> {
  const node: Record<string, unknown> = {
    comp_id: comp.id,
    name: comp.name,
    size: [comp.width, comp.height],
    frame_rate: round(comp.frameRate, 3),
    duration: round(comp.duration),
    layer_count: comp.numLayers,
  };
  const nested = nestedComps(comp);
  if (nested.length === 0) return node;
  if (depth >= maxDepth) return { ...node, nested_count: nested.length, truncated: true };
  const inner = new Set(path).add(comp.id);
  node.nested = nested.map(({ comp: child, layerIds }) => ({
    ...(inner.has(child.id) ? { comp_id: child.id, name: child.name, cycle: true } : describe(child, depth + 1, maxDepth, inner)),
    used_by_layer_ids: layerIds,
  }));
  return node;
}

export const getCompHierarchy: ToolDefinition = {
  name: "get_comp_hierarchy",
  access: "read",
  description,
  inputSchema: {
    type: "object",
    properties: {
      comp_id: { type: "integer", description: "Start from this composition. Defaults to every composition that is not nested in another one." },
      depth: { type: "integer", minimum: 1, maximum: 20, description: "How many levels of nesting to show. Default 10." },
    },
  },
  summarize(input, t) {
    return t("tool.get_comp_hierarchy", { comp: input.comp_id === undefined ? "" : itemLabel(input.comp_id) });
  },
  execute(input) {
    return runRead(() => {
      const maxDepth = optNum(input, "depth") ?? 10;
      const compId = optNum(input, "comp_id");
      if (compId !== undefined) return { roots: [describe(findComp(compId), 1, maxDepth, new Set())] };
      const comps = allComps();
      const nestedIds = new Set(comps.flatMap((comp) => nestedComps(comp).map(({ comp: child }) => child.id)));
      const roots = comps.filter((comp) => !nestedIds.has(comp.id));
      return { comp_count: comps.length, roots: roots.map((comp) => describe(comp, 1, maxDepth, new Set())) };
    });
  },
};
