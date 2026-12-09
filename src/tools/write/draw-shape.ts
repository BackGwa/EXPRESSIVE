import type { Layer, Property, PropertyGroup } from "aftereffects";
import { compBounds } from "../../ae/bounds";
import { findComp, findLayer } from "../../ae/host";
import { parseSvgPath, type PathShape } from "../../ae/svg-path";
import { fromJson } from "../../ae/values";
import description from "../../prompts/tools/draw_shape.md";
import { itemLabel, layerLabel } from "../describe";
import { ToolError } from "../errors";
import { has, list, num, numbers, obj, optBool, optNum, optStr, type Input } from "../input";
import type { ToolDefinition } from "../types";
import { runWrite } from "./run-write";

const DEFAULT_FILL = [1, 1, 1];

function pointsShape(entry: Input): PathShape {
  const vertices = list(entry, "points").map((point) => {
    if (!Array.isArray(point) || point.length < 2) throw new ToolError("invalid_input", `Every point must be [x, y].`);
    return [Number(point[0]), Number(point[1])] as [number, number];
  });
  if (vertices.length < 2) throw new ToolError("invalid_input", "A shape needs at least two points.");
  const tangents = (field: string) => (has(entry, field) ? (list(entry, field) as Array<[number, number]>) : vertices.map(() => [0, 0] as [number, number]));
  return { vertices, in_tangents: tangents("in_tangents"), out_tangents: tangents("out_tangents"), closed: optBool(entry, "closed") ?? true };
}

function pathsOf(entry: Input): PathShape[] {
  if (has(entry, "svg_path")) return parseSvgPath(String(entry.svg_path));
  if (has(entry, "points")) return [pointsShape(entry)];
  throw new ToolError("invalid_input", `Each shape needs "svg_path" or "points".`);
}

function setChild(group: PropertyGroup, matchName: string, value: unknown): void {
  const prop = group.property(matchName) as Property;
  prop.setValue(fromJson(prop, value, prop.value));
}

function addShapeGroup(layer: Layer, entry: Input, index: number): Record<string, unknown> {
  const paths = pathsOf(entry);
  const contents = layer.property("ADBE Root Vectors Group") as PropertyGroup;
  const group = contents.addProperty("ADBE Vector Group") as PropertyGroup;
  const position = group.propertyIndex;
  group.name = optStr(entry, "name") ?? `Shape ${index + 1}`;
  const vectors = () => (contents.property(position) as PropertyGroup).property("ADBE Vectors Group") as PropertyGroup;
  for (const path of paths) {
    const pathGroup = vectors().addProperty("ADBE Vector Shape - Group") as PropertyGroup;
    setChild(pathGroup, "ADBE Vector Shape", path);
  }
  const stroke = has(entry, "stroke") ? obj(entry, "stroke") : null;
  if (stroke) {
    const strokeGroup = vectors().addProperty("ADBE Vector Graphic - Stroke") as PropertyGroup;
    setChild(strokeGroup, "ADBE Vector Stroke Color", numbers(stroke, "color"));
    setChild(strokeGroup, "ADBE Vector Stroke Width", optNum(stroke, "width") ?? 4);
  }
  const fill = has(entry, "fill") ? (entry.fill === null ? null : numbers(entry, "fill")) : stroke ? null : DEFAULT_FILL;
  if (fill) setChild(vectors().addProperty("ADBE Vector Graphic - Fill") as PropertyGroup, "ADBE Vector Fill Color", fill);
  return { name: (contents.property(position) as PropertyGroup).name, content_index: position, path_count: paths.length };
}

function targetLayer(input: Input): Layer {
  if (has(input, "layer_id")) {
    const layer = findLayer(num(input, "layer_id"));
    if (!layer.property("ADBE Root Vectors Group")) throw new ToolError("not_a_shape_layer", `Layer ${layer.id} ("${layer.name}") is not a shape layer.`);
    return layer;
  }
  const layer = findComp(num(input, "comp_id")).layers.addShape();
  layer.name = optStr(input, "layer_name") ?? "Shape Layer";
  const transform = layer.property("ADBE Transform Group") as PropertyGroup;
  (transform.property("ADBE Anchor Point") as Property).setValue([0, 0, 0]);
  (transform.property("ADBE Position") as Property).setValue([0, 0, 0]);
  return layer;
}

export const drawShape: ToolDefinition = {
  name: "draw_shape",
  access: "write",
  description,
  inputSchema: {
    type: "object",
    properties: {
      comp_id: { type: "integer", description: "Create a new shape layer in this composition; points are then in composition pixels." },
      layer_id: { type: "integer", description: "Add to this existing shape layer instead; points are then in the layer's own space." },
      layer_name: { type: "string", description: "Name of the new layer." },
      shapes: {
        type: "array",
        minItems: 1,
        items: {
          type: "object",
          properties: {
            name: { type: "string" },
            svg_path: { type: "string", description: "SVG path data using M, L, H, V, C, S, Q, T and Z, absolute or relative." },
            points: { type: "array", items: { type: "array", items: { type: "number" } } },
            in_tangents: { type: "array", items: { type: "array", items: { type: "number" } } },
            out_tangents: { type: "array", items: { type: "array", items: { type: "number" } } },
            closed: { type: "boolean", description: "For points. Default true." },
            fill: { type: ["array", "null"], items: { type: "number" }, description: "Fill color, or null for no fill." },
            stroke: { type: "object", properties: { color: { type: "array", items: { type: "number" } }, width: { type: "number" } }, required: ["color"] },
          },
        },
      },
    },
    required: ["shapes"],
  },
  summarize(input, t) {
    return t("tool.draw_shape", { target: input.layer_id !== undefined ? layerLabel(input.layer_id) : itemLabel(input.comp_id), count: Array.isArray(input.shapes) ? input.shapes.length : 0 });
  },
  describeChanges(input, t) {
    return [t("op.draw_shape", { target: input.layer_id !== undefined ? layerLabel(input.layer_id) : itemLabel(input.comp_id), count: Array.isArray(input.shapes) ? input.shapes.length : 0 })];
  },
  execute(input) {
    return runWrite("EXPRESSIVE: draw shape", () => {
      if (has(input, "layer_id") === has(input, "comp_id")) throw new ToolError("invalid_input", `Give either "comp_id" or "layer_id".`);
      const shapes = list(input, "shapes") as Input[];
      shapes.forEach(pathsOf);
      const layer = targetLayer(input);
      const groups = shapes.map((entry, index) => addShapeGroup(layer, entry, index));
      return { layer_id: layer.id, name: layer.name, groups, comp_bounds: compBounds(layer, true) };
    });
  },
};
