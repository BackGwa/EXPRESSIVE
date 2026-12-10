import type { CompItem, Layer, Property, PropertyGroup } from "aftereffects";
import type { storage } from "uxp";
import { compBounds } from "../../ae/bounds";
import { ae, enumValue, findComp, findLayer, importFile, isComp } from "../../ae/host";
import { transformProperty } from "../../ae/paths";
import { parseSvgPath, type PathShape } from "../../ae/svg-path";
import { fromJson } from "../../ae/values";
import description from "../../prompts/tools/draw_shape.md";
import { dataFolder } from "../../storage/files";
import { randomId } from "../../util/id";
import { itemLabel, layerLabel } from "../describe";
import { ToolError } from "../errors";
import { has, list, num, numbers, obj, oneOf, optBool, optNum, optStr, type Input } from "../input";
import type { ToolDefinition } from "../types";
import { runWrite } from "./run-write";

const uxp = require("uxp");

const DEFAULT_FILL = [1, 1, 1];
const DEFAULT_STROKE_WIDTH = 4;
const GRADIENT_TYPES = ["linear", "radial"] as const;

interface GradientStop {
  position: number;
  color: number[];
  opacity: number;
}

interface Gradient {
  type: (typeof GRADIENT_TYPES)[number];
  start: number[];
  end: number[];
  stops: GradientStop[];
}

type Paint = number[] | Gradient;

export interface Drawing {
  name: string;
  paths: PathShape[];
  fill: Paint | null;
  stroke: { paint: Paint; width: number } | null;
}

function pointsShape(entry: Input): PathShape {
  const vertices = list(entry, "points").map((point) => {
    if (!Array.isArray(point) || point.length < 2) throw new ToolError("invalid_input", `Every point must be [x, y].`);
    return [Number(point[0]), Number(point[1])] as [number, number];
  });
  if (vertices.length < 2) throw new ToolError("invalid_input", "A shape needs at least two points.");
  const tangents = (field: string) => {
    if (!has(entry, field)) return vertices.map(() => [0, 0] as [number, number]);
    const given = list(entry, field) as Array<[number, number]>;
    if (given.length !== vertices.length) throw new ToolError("invalid_input", `"${field}" needs one [x, y] for each of the ${vertices.length} points.`);
    return given;
  };
  return { vertices, in_tangents: tangents("in_tangents"), out_tangents: tangents("out_tangents"), closed: optBool(entry, "closed") ?? true };
}

function pathsOf(entry: Input): PathShape[] {
  if (has(entry, "svg_path")) return parseSvgPath(String(entry.svg_path));
  if (has(entry, "points")) return [pointsShape(entry)];
  throw new ToolError("invalid_input", `Each shape needs "svg_path" or "points".`);
}

function gradientOf(input: Input): Gradient {
  const stops = list(input, "stops").map((entry) => {
    const stop = entry as Input;
    const position = num(stop, "position");
    if (position < 0 || position > 1) throw new ToolError("invalid_input", "A gradient stop position must be between 0 and 1.");
    return { position, color: numbers(stop, "color"), opacity: optNum(stop, "opacity") ?? 100 };
  });
  if (stops.length < 2) throw new ToolError("invalid_input", "A gradient needs at least two stops.");
  return { type: oneOf(input, "type", GRADIENT_TYPES), start: numbers(input, "start", 2), end: numbers(input, "end", 2), stops: stops.sort((a, b) => a.position - b.position) };
}

function strokeOf(entry: Input): Drawing["stroke"] {
  if (!has(entry, "stroke")) return null;
  const stroke = obj(entry, "stroke");
  const gradient = has(stroke, "gradient");
  if (gradient === has(stroke, "color")) throw new ToolError("invalid_input", `A stroke needs either "color" or "gradient".`);
  return { paint: gradient ? gradientOf(obj(stroke, "gradient")) : numbers(stroke, "color"), width: optNum(stroke, "width") ?? DEFAULT_STROKE_WIDTH };
}

function fillOf(entry: Input, hasStroke: boolean): Paint | null {
  if (entry.fill === null) return null;
  if (entry.fill === undefined) return hasStroke ? null : DEFAULT_FILL;
  return Array.isArray(entry.fill) ? numbers(entry, "fill") : gradientOf(obj(entry, "fill"));
}

function drawingOf(entry: Input, index: number): Drawing {
  const stroke = strokeOf(entry);
  return { name: optStr(entry, "name") ?? `Shape ${index + 1}`, paths: pathsOf(entry), fill: fillOf(entry, stroke !== null), stroke };
}

function isGradient(paint: Paint | null | undefined): paint is Gradient {
  return !!paint && !Array.isArray(paint);
}

function usesGradient(drawing: Drawing): boolean {
  return isGradient(drawing.fill) || isGradient(drawing.stroke?.paint);
}

function setChild(group: PropertyGroup, matchName: string, value: unknown): void {
  const prop = group.property(matchName) as Property;
  prop.setValue(fromJson(prop, value, prop.value));
}

function contentsOf(layer: Layer): PropertyGroup {
  return layer.property("ADBE Root Vectors Group") as PropertyGroup;
}

export function addShapeGroup(layer: Layer, drawing: Drawing): Record<string, unknown> {
  const contents = contentsOf(layer);
  const group = contents.addProperty("ADBE Vector Group") as PropertyGroup;
  const position = group.propertyIndex;
  group.name = drawing.name;
  const vectors = () => (contents.property(position) as PropertyGroup).property("ADBE Vectors Group") as PropertyGroup;
  for (const path of drawing.paths) {
    const pathGroup = vectors().addProperty("ADBE Vector Shape - Group") as PropertyGroup;
    setChild(pathGroup, "ADBE Vector Shape", path);
  }
  if (drawing.stroke) {
    const strokeGroup = vectors().addProperty("ADBE Vector Graphic - Stroke") as PropertyGroup;
    setChild(strokeGroup, "ADBE Vector Stroke Color", drawing.stroke.paint);
    setChild(strokeGroup, "ADBE Vector Stroke Width", drawing.stroke.width);
  }
  if (drawing.fill) setChild(vectors().addProperty("ADBE Vector Graphic - Fill") as PropertyGroup, "ADBE Vector Fill Color", drawing.fill);
  return { name: (contents.property(position) as PropertyGroup).name, content_index: position, path_count: drawing.paths.length };
}

function decimal(value: number): string {
  return String(Math.round(value * 1000) / 1000);
}

function pathData(paths: PathShape[]): string {
  return paths
    .map((path) => {
      const point = (index: number) => path.vertices[index]!;
      const handle = (index: number, tangents: Array<[number, number]>) => `${decimal(point(index)[0] + tangents[index]![0])} ${decimal(point(index)[1] + tangents[index]![1])}`;
      const curve = (from: number, to: number) => `C${handle(from, path.out_tangents)} ${handle(to, path.in_tangents)} ${decimal(point(to)[0])} ${decimal(point(to)[1])}`;
      const segments = path.vertices.slice(1).map((_, index) => curve(index, index + 1));
      if (path.closed) segments.push(curve(path.vertices.length - 1, 0), "Z");
      return `M${decimal(point(0)[0])} ${decimal(point(0)[1])}${segments.join("")}`;
    })
    .join("");
}

function hex(color: number[]): string {
  return `#${color
    .slice(0, 3)
    .map((channel) =>
      Math.round(Math.min(1, Math.max(0, channel)) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

function gradientElement(id: string, gradient: Gradient): string {
  const [x1, y1] = gradient.start.map(decimal);
  const [x2, y2] = gradient.end.map(decimal);
  const stops = gradient.stops.map((stop) => `<stop offset="${decimal(stop.position)}" stop-color="${hex(stop.color)}" stop-opacity="${decimal(Math.min(100, Math.max(0, stop.opacity)) / 100)}"/>`).join("");
  if (gradient.type === "linear") return `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops}</linearGradient>`;
  const radius = Math.hypot(gradient.end[0]! - gradient.start[0]!, gradient.end[1]! - gradient.start[1]!);
  return `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${x1}" cy="${y1}" r="${decimal(radius)}">${stops}</radialGradient>`;
}

function svgDocument(comp: CompItem, drawings: Drawing[]): string {
  const definitions: string[] = [];
  const paint = (value: Paint | null | undefined, id: string): string => {
    if (!value) return "none";
    if (!isGradient(value)) return hex(value);
    definitions.push(gradientElement(id, value));
    return `url(#${id})`;
  };
  const elements = drawings.map((drawing, index) => {
    const stroke = drawing.stroke ? ` stroke="${paint(drawing.stroke.paint, `stroke${index}`)}" stroke-width="${decimal(drawing.stroke.width)}"` : "";
    return `<path d="${pathData(drawing.paths)}" fill="${paint(drawing.fill, `fill${index}`)}"${stroke}/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${comp.width}" height="${comp.height}" viewBox="0 0 ${comp.width} ${comp.height}"><defs>${definitions.join("")}</defs>${elements.reverse().join("")}</svg>`;
}

function importShapeLayer(comp: CompItem, path: string): Layer {
  const options = new ae.ImportOptions(path);
  const asComp = enumValue(ae.ImportAsType, "COMP_CROPPED_LAYERS", "import type");
  if (!options.canImportAs(asComp)) throw new ToolError("gradients_unsupported", "This version of After Effects cannot import a drawing as shape layers, which gradients need.");
  options.importAs = asComp;
  const known = new Set(Array.from({ length: comp.numLayers }, (_, index) => comp.layer(index + 1).id));
  const imported = importFile(options);
  try {
    if (!isComp(imported) || imported.numLayers !== 1 || !imported.layer(1).property("ADBE Root Vectors Group")) {
      throw new ToolError("gradient_failed", "After Effects did not turn the drawing into a shape layer.");
    }
    imported.layer(1).copyToComp(comp);
  } finally {
    imported.remove();
  }
  for (let index = 1; index <= comp.numLayers; index++) {
    const layer = comp.layer(index);
    if (!known.has(layer.id)) return layer;
  }
  throw new ToolError("gradient_failed", "The drawn layer could not be copied into the composition.");
}

async function drawWithGradients(comp: CompItem, drawings: Drawing[], layerName: string): Promise<{ layer: Layer; groups: Record<string, unknown>[] }> {
  const folder = await dataFolder(["shapes"]);
  const file = (await folder.createFile(`${randomId()}.svg`, { overwrite: true })) as storage.File;
  let layer: Layer;
  try {
    await file.write(svgDocument(comp, drawings), { format: uxp.storage.formats.utf8 });
    layer = importShapeLayer(comp, file.nativePath);
  } finally {
    await file.delete();
  }
  placeAtOrigin(layer, layerName);
  const contents = contentsOf(layer);
  const matched = contents.numProperties === drawings.length;
  const groups: Record<string, unknown>[] = [];
  for (let index = 1; index <= contents.numProperties; index++) {
    if (matched) (contents.property(index) as PropertyGroup).name = drawings[index - 1]!.name;
    groups.push({ name: (contents.property(index) as PropertyGroup).name, content_index: index, ...(matched ? { path_count: drawings[index - 1]!.paths.length } : {}) });
  }
  return { layer, groups };
}

function placeAtOrigin(layer: Layer, name: string): void {
  layer.name = name;
  transformProperty(layer, "ADBE Anchor Point").setValue([0, 0, 0]);
  transformProperty(layer, "ADBE Position").setValue([0, 0, 0]);
}

function existingShapeLayer(input: Input): Layer {
  const layer = findLayer(num(input, "layer_id"));
  if (!layer.property("ADBE Root Vectors Group")) throw new ToolError("not_a_shape_layer", `Layer ${layer.id} ("${layer.name}") is not a shape layer.`);
  return layer;
}

export function newShapeLayer(comp: CompItem, name: string): Layer {
  const layer = comp.layers.addShape();
  placeAtOrigin(layer, name);
  return layer;
}

const colorSchema = { type: "array", items: { type: "number" } };
const pointSchema = { type: "array", items: { type: "number" }, minItems: 2, maxItems: 2 };
const gradientSchema = {
  type: "object",
  properties: {
    type: { type: "string", enum: [...GRADIENT_TYPES] },
    start: pointSchema,
    end: pointSchema,
    stops: {
      type: "array",
      minItems: 2,
      items: {
        type: "object",
        properties: { position: { type: "number", minimum: 0, maximum: 1 }, color: colorSchema, opacity: { type: "number", minimum: 0, maximum: 100, description: "Default 100." } },
        required: ["position", "color"],
      },
    },
  },
  required: ["type", "start", "end", "stops"],
};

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
            fill: { type: ["array", "object", "null"], items: { type: "number" }, properties: gradientSchema.properties, description: "Fill color as an array, a gradient as an object, or null for no fill." },
            stroke: { type: "object", properties: { color: colorSchema, gradient: gradientSchema, width: { type: "number" } }, description: "Give either color or gradient." },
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
    return runWrite("EXPRESSIVE: draw shape", async () => {
      if (has(input, "layer_id") === has(input, "comp_id")) throw new ToolError("invalid_input", `Give either "comp_id" or "layer_id".`);
      const drawings = (list(input, "shapes") as Input[]).map(drawingOf);
      if (!drawings.some(usesGradient)) {
        const layer = has(input, "layer_id") ? existingShapeLayer(input) : newShapeLayer(findComp(num(input, "comp_id")), optStr(input, "layer_name") ?? "Shape Layer");
        const groups = drawings.map((drawing) => addShapeGroup(layer, drawing));
        return { layer_id: layer.id, name: layer.name, groups, comp_bounds: compBounds(layer, true) };
      }
      if (has(input, "layer_id")) {
        throw new ToolError("gradient_needs_new_layer", "Shapes with a gradient can only be drawn as a new layer.", `Give "comp_id" instead of "layer_id".`);
      }
      const { layer, groups } = await drawWithGradients(findComp(num(input, "comp_id")), drawings, optStr(input, "layer_name") ?? "Shape Layer");
      return { layer_id: layer.id, name: layer.name, groups, comp_bounds: compBounds(layer, false) };
    });
  },
};
