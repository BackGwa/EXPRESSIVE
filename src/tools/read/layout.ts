import { compBounds, layerRect } from "../../ae/bounds";
import { findLayer } from "../../ae/host";
import { round } from "../../ae/time";
import boundsDescription from "../../prompts/tools/get_layer_bounds.md";
import cornerDescription from "../../prompts/tools/corner_pin_from_points.md";
import { layerLabel } from "../describe";
import { ToolError } from "../errors";
import { list, num, numbers, optBool } from "../input";
import type { ToolDefinition } from "../types";
import { runRead } from "./run-read";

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
    },
    required: ["layer_ids"],
  },
  summarize(input, t) {
    const ids = Array.isArray(input.layer_ids) ? input.layer_ids : [];
    return t("tool.get_layer_bounds", { target: ids.length === 1 ? layerLabel(ids[0]) : String(ids.length) });
  },
  execute(input) {
    return runRead(() => {
      const extents = optBool(input, "include_extents") ?? true;
      return {
        layers: list(input, "layer_ids").map((id) => {
          const layer = findLayer(Number(id));
          const rect = layerRect(layer, extents);
          return {
            layer_id: layer.id,
            name: layer.name,
            time: round(layer.containingComp.time),
            source_rect: { left: round(rect.left, 2), top: round(rect.top, 2), width: round(rect.width, 2), height: round(rect.height, 2) },
            comp_bounds: compBounds(layer, extents),
            comp_size: [layer.containingComp.width, layer.containingComp.height],
          };
        }),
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
