import type { Layer, Property, PropertyGroup } from "aftereffects";
import { compBounds, type CompBounds } from "../../ae/bounds";
import { findLayer } from "../../ae/host";
import description from "../../prompts/tools/align_layers.md";
import { layerLabel } from "../describe";
import { ToolError } from "../errors";
import { list, oneOf, optBool } from "../input";
import type { ToolDefinition } from "../types";
import { runWrite } from "./run-write";

const MODES = ["left", "center", "right", "top", "middle", "bottom", "distribute_horizontal", "distribute_vertical"] as const;
type Mode = (typeof MODES)[number];

function positionProperties(layer: Layer): Array<{ prop: Property; axis: number | null }> {
  const transform = layer.property("ADBE Transform Group") as PropertyGroup;
  const position = transform.property("ADBE Position") as Property & { dimensionsSeparated?: boolean };
  if (!position.dimensionsSeparated) return [{ prop: position, axis: null }];
  return [
    { prop: transform.property("ADBE Position_0") as Property, axis: 0 },
    { prop: transform.property("ADBE Position_1") as Property, axis: 1 },
  ];
}

function shifted(value: unknown, delta: number[], axis: number | null): unknown {
  if (axis !== null) return (value as number) + delta[axis]!;
  return (value as number[]).map((component, index) => component + (delta[index] ?? 0));
}

function moveLayer(layer: Layer, delta: number[]): void {
  if (delta[0] === 0 && delta[1] === 0) return;
  for (const { prop, axis } of positionProperties(layer)) {
    if (prop.numKeys === 0) {
      prop.setValue(shifted(prop.value, delta, axis));
      continue;
    }
    for (let key = 1; key <= prop.numKeys; key++) prop.setValueAtKey(key, shifted(prop.keyValue(key), delta, axis));
  }
}

function deltas(mode: Mode, bounds: CompBounds[], reference: { left: number; top: number; right: number; bottom: number }): number[][] {
  const centerX = (reference.left + reference.right) / 2;
  const centerY = (reference.top + reference.bottom) / 2;
  switch (mode) {
    case "left":
      return bounds.map((b) => [reference.left - b.left, 0]);
    case "center":
      return bounds.map((b) => [centerX - b.center[0]!, 0]);
    case "right":
      return bounds.map((b) => [reference.right - b.right, 0]);
    case "top":
      return bounds.map((b) => [0, reference.top - b.top]);
    case "middle":
      return bounds.map((b) => [0, centerY - b.center[1]!]);
    case "bottom":
      return bounds.map((b) => [0, reference.bottom - b.bottom]);
    case "distribute_horizontal":
    case "distribute_vertical": {
      const horizontal = mode === "distribute_horizontal";
      const order = bounds.map((b, index) => ({ b, index })).sort((x, y) => (horizontal ? x.b.left - y.b.left : x.b.top - y.b.top));
      const total = order.reduce((sum, entry) => sum + (horizontal ? entry.b.width : entry.b.height), 0);
      const span = horizontal ? reference.right - reference.left : reference.bottom - reference.top;
      const gap = order.length > 1 ? (span - total) / (order.length - 1) : 0;
      const result: number[][] = bounds.map(() => [0, 0]);
      let cursor = horizontal ? reference.left : reference.top;
      for (const { b, index } of order) {
        result[index] = horizontal ? [cursor - b.left, 0] : [0, cursor - b.top];
        cursor += (horizontal ? b.width : b.height) + gap;
      }
      return result;
    }
  }
}

export const alignLayers: ToolDefinition = {
  name: "align_layers",
  access: "write",
  description,
  inputSchema: {
    type: "object",
    properties: {
      layer_ids: { type: "array", items: { type: "integer" }, minItems: 1 },
      mode: { type: "string", enum: [...MODES] },
      relative_to: { type: "string", enum: ["composition", "selection"], description: "Align to the composition frame or to the combined bounds of the given layers. Default composition." },
      include_extents: { type: "boolean", description: "Measure shapes including stroke extents. Default true." },
    },
    required: ["layer_ids", "mode"],
  },
  summarize(input, t) {
    return t("tool.align_layers", { mode: String(input.mode ?? ""), count: Array.isArray(input.layer_ids) ? input.layer_ids.length : 0 });
  },
  describeChanges(input, t) {
    const ids = Array.isArray(input.layer_ids) ? input.layer_ids : [];
    return [t("op.align_layers", { mode: String(input.mode ?? ""), layers: ids.map(layerLabel).join(", ") })];
  },
  execute(input) {
    return runWrite("EXPRESSIVE: align layers", () => {
      const mode = oneOf(input, "mode", MODES);
      const layers = list(input, "layer_ids").map((id) => findLayer(Number(id)));
      const comp = layers[0]!.containingComp;
      for (const layer of layers) {
        if (layer.containingComp.id !== comp.id) throw new ToolError("mixed_comps", "All layers must be in the same composition.");
        if (layer.parent) throw new ToolError("parented_layer", `Layer ${layer.id} ("${layer.name}") has a parent, so its position is not in composition space.`, "Unparent it first, or move it with edit_properties.");
      }
      if (mode.startsWith("distribute") && layers.length < 3) throw new ToolError("too_few_layers", "Distributing needs at least three layers.");
      const extents = optBool(input, "include_extents") ?? true;
      const bounds = layers.map((layer) => compBounds(layer, extents));
      const relative = input.relative_to === "selection" || mode.startsWith("distribute") ? "selection" : "composition";
      const reference =
        relative === "composition"
          ? { left: 0, top: 0, right: comp.width, bottom: comp.height }
          : { left: Math.min(...bounds.map((b) => b.left)), top: Math.min(...bounds.map((b) => b.top)), right: Math.max(...bounds.map((b) => b.right)), bottom: Math.max(...bounds.map((b) => b.bottom)) };
      const moves = deltas(mode, bounds, reference);
      layers.forEach((layer, index) => moveLayer(layer, moves[index]!));
      return { mode, relative_to: relative, layers: layers.map((layer) => ({ layer_id: layer.id, name: layer.name, comp_bounds: compBounds(layer, extents) })) };
    });
  },
};
