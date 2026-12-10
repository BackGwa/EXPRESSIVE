import { compBounds, layerRect } from "../../ae/bounds";
import type { Layer } from "aftereffects";
import { findLayer } from "../../ae/host";
import { worldCorners, type Vector } from "../../ae/scene";
import { round } from "../../ae/time";
import boundsDescription from "../../prompts/tools/get_layer_bounds.md";
import cornerDescription from "../../prompts/tools/corner_pin_from_points.md";
import { layerLabel } from "../describe";
import { ToolError } from "../errors";
import { has, list, num, numbers, oneOf, optBool } from "../input";
import type { ToolDefinition } from "../types";
import { runWrite } from "../write/run-write";
import { runRead } from "./run-read";

const BOUNDS_SPACES = ["comp", "world"] as const;

async function worldCornersById(layers: Layer[], includeExtents: boolean): Promise<Map<number, Vector[]>> {
  const corners = new Map<number, Vector[]>();
  const comps = new Map(layers.map((layer) => [layer.containingComp.id, layer.containingComp]));
  for (const comp of comps.values()) {
    const inComp = layers.filter((layer) => layer.containingComp.id === comp.id);
    (await worldCorners(comp, inComp, includeExtents)).forEach((points, index) => corners.set(inComp[index]!.id, points));
  }
  return corners;
}

function measure(layer: Layer, includeExtents: boolean): Record<string, unknown> {
  const rect = layerRect(layer, includeExtents);
  return {
    layer_id: layer.id,
    name: layer.name,
    time: round(layer.containingComp.time),
    source_rect: { left: round(rect.left, 2), top: round(rect.top, 2), width: round(rect.width, 2), height: round(rect.height, 2) },
    comp_bounds: compBounds(layer, includeExtents),
    comp_size: [layer.containingComp.width, layer.containingComp.height],
  };
}

const point = { type: "array", items: { type: "number" }, minItems: 2, maxItems: 2 };

export const getLayerBounds: ToolDefinition = {
  name: "get_layer_bounds",
  access: "read",
  description: boundsDescription,
  inputSchema: {
    type: "object",
    properties: {
      layer_ids: { type: "array", items: { type: "integer" }, minItems: 1 },
      include_extents: { type: "boolean", description: "Include stroke and shape extents. Default true." },
      space: { type: "string", enum: [...BOUNDS_SPACES], description: "\"world\" also returns each layer's corners in the composition's 3D space. Default \"comp\"." },
    },
    required: ["layer_ids"],
  },
  summarize(input, t) {
    const ids = Array.isArray(input.layer_ids) ? input.layer_ids : [];
    return t("tool.get_layer_bounds", { target: ids.length === 1 ? layerLabel(ids[0]) : String(ids.length) });
  },
  execute(input) {
    const extents = optBool(input, "include_extents") ?? true;
    const layers = () => list(input, "layer_ids").map((id) => findLayer(Number(id)));
    if (!has(input, "space") || oneOf(input, "space", BOUNDS_SPACES) === "comp") {
      return runRead(() => ({ layers: layers().map((layer) => measure(layer, extents)) }));
    }
    return runWrite("EXPRESSIVE: inspect scene", async () => {
      const measured = layers();
      const bounds = measured.map((layer) => measure(layer, extents));
      const corners = await worldCornersById(measured, extents);
      return {
        layers: measured.map((layer, index) => ({
          ...bounds[index],
          three_d: layer.threeDLayer === true,
          world_corners: corners.get(layer.id)!.map((corner) => corner.map((value) => round(value, 2))),
        })),
      };
    });
  },
};

export const cornerPinFromPoints: ToolDefinition = {
  name: "corner_pin_from_points",
  access: "read",
  description: cornerDescription,
  inputSchema: {
    type: "object",
    properties: { layer_id: { type: "integer" }, top_left: point, top_right: point, bottom_right: point },
    required: ["layer_id", "top_left", "top_right", "bottom_right"],
  },
  summarize(input, t) {
    return t("tool.corner_pin_from_points", { target: layerLabel(input.layer_id) });
  },
  execute(input) {
    return runRead(() => {
      const layer = findLayer(num(input, "layer_id"));
      if (!layer.calculateTransformFromPoints) throw new ToolError("not_supported", `${layer.name} cannot compute a transform from points.`);
      const result = layer.calculateTransformFromPoints(numbers(input, "top_left", 2), numbers(input, "top_right", 2), numbers(input, "bottom_right", 2));
      const r = (values: number[]) => values.map((value) => round(value, 3));
      return {
        layer_id: layer.id,
        transform: {
          anchor_point: r(result.anchorPoint),
          position: r(result.position),
          scale: r(result.scale),
          x_rotation: round(result.xRotation, 3),
          y_rotation: round(result.yRotation, 3),
          z_rotation: round(result.zRotation, 3),
        },
      };
    });
  },
};
