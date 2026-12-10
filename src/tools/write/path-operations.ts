import type { Layer, Property, PropertyGroup, Shape } from "aftereffects";
import { compBounds } from "../../ae/bounds";
import { findLayer } from "../../ae/host";
import type { PathShape } from "../../ae/svg-path";
import description from "../../prompts/tools/path_operations.md";
import { layerLabel } from "../describe";
import { ToolError } from "../errors";
import { has, list, num, oneOf, optBool, optNum } from "../input";
import { runRead } from "../read/run-read";
import type { ToolDefinition, ToolOutcome } from "../types";
import { addShapeGroup, newShapeLayer, type Drawing } from "./draw-shape";
import { runWrite } from "./run-write";

export const PATH_OPERATIONS = ["union", "subtract", "intersect", "exclude", "offset", "outline_stroke"] as const;
export const PATH_JOINS = ["miter", "round", "bevel"] as const;
export const PATH_CAPS = ["butt", "round"] as const;
export type PathOperation = (typeof PATH_OPERATIONS)[number];
export type FillRule = "nonzero" | "evenodd";

export interface PathOperand {
  layer_id: number;
  label: string;
  items: Array<{ paths: PathShape[]; fill_rule: FillRule }>;
}

export interface PathPaint {
  fill: number[] | null;
  stroke: { color: number[]; width: number } | null;
}

export interface PreparedPathOperation {
  comp_id: number;
  layer_ids: number[];
  result_name: string;
  operands: PathOperand[];
  paint: PathPaint;
  ignored_modifiers: string[];
}

export interface PathOperationWrite {
  operation: PathOperation;
  layer_ids: number[];
  result_name: string;
  paths: PathShape[];
  paint: PathPaint;
  delete_original: boolean;
  ignored_modifiers: string[];
  skipped_open_paths: number;
}

type Matrix = [number, number, number, number, number, number];

const CONTENTS = "ADBE Root Vectors Group";
const GROUP = "ADBE Vector Group";
const VECTORS = "ADBE Vectors Group";
const GROUP_TRANSFORM = "ADBE Vector Transform Group";
const PATH = "ADBE Vector Shape - Group";
const RECT = "ADBE Vector Shape - Rect";
const ELLIPSE = "ADBE Vector Shape - Ellipse";
const STAR = "ADBE Vector Shape - Star";
const FILL = "ADBE Vector Graphic - Fill";
const STROKE = "ADBE Vector Graphic - Stroke";
const MODIFIER_PREFIX = "ADBE Vector Filter";
const REVERSED_DIRECTION = 3;
const EVEN_ODD = 2;
const POLYGON = 2;
const KAPPA = 0.5519150244935105;
const SAMPLE = 1000;
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

function value<T>(group: PropertyGroup, matchName: string): T {
  return (group.property(matchName) as Property).value as T;
}

function multiply(m: Matrix, n: Matrix): Matrix {
  return [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
}

function applyPoint(m: Matrix, p: number[]): [number, number] {
  return [m[0] * p[0]! + m[2] * p[1]! + m[4], m[1] * p[0]! + m[3] * p[1]! + m[5]];
}

function applyVector(m: Matrix, v: number[]): [number, number] {
  return [m[0] * v[0]! + m[2] * v[1]!, m[1] * v[0]! + m[3] * v[1]!];
}

function transformShape(m: Matrix, shape: PathShape): PathShape {
  return { vertices: shape.vertices.map((p) => applyPoint(m, p)), in_tangents: shape.in_tangents.map((t) => applyVector(m, t)), out_tangents: shape.out_tangents.map((t) => applyVector(m, t)), closed: shape.closed };
}

function layerMatrix(layer: Layer): Matrix {
  const origin = layer.sourcePointToComp!([0, 0]);
  const x = layer.sourcePointToComp!([SAMPLE, 0]);
  const y = layer.sourcePointToComp!([0, SAMPLE]);
  return [(x[0]! - origin[0]!) / SAMPLE, (x[1]! - origin[1]!) / SAMPLE, (y[0]! - origin[0]!) / SAMPLE, (y[1]! - origin[1]!) / SAMPLE, origin[0]!, origin[1]!];
}

function groupMatrix(group: PropertyGroup, owner: string): Matrix {
  const transform = group.property(GROUP_TRANSFORM) as PropertyGroup;
  if (value<number>(transform, "ADBE Vector Skew") !== 0) {
    throw new ToolError("unsupported_skew", `The group "${group.name}" in "${owner}" has a skew, which path_operations cannot reproduce.`, "Set its Skew to 0 first.");
  }
  const anchor = value<number[]>(transform, "ADBE Vector Anchor");
  const position = value<number[]>(transform, "ADBE Vector Position");
  const scale = value<number[]>(transform, "ADBE Vector Scale");
  const angle = (value<number>(transform, "ADBE Vector Rotation") * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const sx = scale[0]! / 100;
  const sy = scale[1]! / 100;
  const linear: Matrix = [cos * sx, sin * sx, -sin * sy, cos * sy, 0, 0];
  const origin = applyVector(linear, anchor);
  return [linear[0], linear[1], linear[2], linear[3], position[0]! - origin[0], position[1]! - origin[1]];
}

function reversed(shape: PathShape): PathShape {
  const order = shape.vertices.map((_, index) => index).reverse();
  return { vertices: order.map((i) => shape.vertices[i]!), in_tangents: order.map((i) => shape.out_tangents[i]!), out_tangents: order.map((i) => shape.in_tangents[i]!), closed: shape.closed };
}

function rectShape(item: PropertyGroup): PathShape {
  const [width, height] = value<number[]>(item, "ADBE Vector Rect Size");
  const [x, y] = value<number[]>(item, "ADBE Vector Rect Position");
  const w = width! / 2;
  const h = height! / 2;
  const r = Math.max(0, Math.min(w, h, value<number>(item, "ADBE Vector Rect Roundness")));
  const corners: Array<[number, number]> = [
    [x! + w, y! - h],
    [x! + w, y! + h],
    [x! - w, y! + h],
    [x! - w, y! - h],
  ];
  const leaving: Array<[number, number]> = [
    [0, 1],
    [-1, 0],
    [0, -1],
    [1, 0],
  ];
  const shape: PathShape = { vertices: [], in_tangents: [], out_tangents: [], closed: true };
  corners.forEach((corner, index) => {
    if (r === 0) {
      shape.vertices.push(corner);
      shape.in_tangents.push([0, 0]);
      shape.out_tangents.push([0, 0]);
      return;
    }
    const arriving = leaving[(index + 3) % 4]!;
    const out = leaving[index]!;
    shape.vertices.push([corner[0] - arriving[0] * r, corner[1] - arriving[1] * r], [corner[0] + out[0] * r, corner[1] + out[1] * r]);
    shape.in_tangents.push([0, 0], [-out[0] * r * KAPPA, -out[1] * r * KAPPA]);
    shape.out_tangents.push([arriving[0] * r * KAPPA, arriving[1] * r * KAPPA], [0, 0]);
  });
  return shape;
}

function ellipseShape(item: PropertyGroup): PathShape {
  const [width, height] = value<number[]>(item, "ADBE Vector Ellipse Size");
  const [x, y] = value<number[]>(item, "ADBE Vector Ellipse Position");
  const w = width! / 2;
  const h = height! / 2;
  const kw = w * KAPPA;
  const kh = h * KAPPA;
  return {
    vertices: [
      [x!, y! - h],
      [x! + w, y!],
      [x!, y! + h],
      [x! - w, y!],
    ],
    in_tangents: [
      [-kw, 0],
      [0, -kh],
      [kw, 0],
      [0, kh],
    ],
    out_tangents: [
      [kw, 0],
      [0, kh],
      [-kw, 0],
      [0, -kh],
    ],
    closed: true,
  };
}

function starShape(item: PropertyGroup): PathShape {
  const polygon = value<number>(item, "ADBE Vector Star Type") === POLYGON;
  const points = Math.floor(value<number>(item, "ADBE Vector Star Points"));
  const [x, y] = value<number[]>(item, "ADBE Vector Star Position");
  const outerRadius = value<number>(item, "ADBE Vector Star Outer Radius");
  const outerRoundness = value<number>(item, "ADBE Vector Star Outer Roundess") / 100;
  const innerRadius = polygon ? 0 : value<number>(item, "ADBE Vector Star Inner Radius");
  const innerRoundness = polygon ? 0 : value<number>(item, "ADBE Vector Star Inner Roundess") / 100;
  const count = polygon ? points : points * 2;
  const step = (Math.PI * 2) / count;
  const perimeterDivisor = polygon ? count * 4 : count * 2;
  let angle = -Math.PI / 2 + (value<number>(item, "ADBE Vector Star Rotation") * Math.PI) / 180;
  const shape: PathShape = { vertices: [], in_tangents: [], out_tangents: [], closed: true };
  for (let i = 0; i < count; i++) {
    const outer = polygon || i % 2 === 0;
    const radius = outer ? outerRadius : innerRadius;
    const handle = ((2 * Math.PI * radius) / perimeterDivisor) * (outer ? outerRoundness : innerRoundness);
    const px = radius * Math.cos(angle);
    const py = radius * Math.sin(angle);
    const length = Math.hypot(px, py);
    const ox = length === 0 ? 0 : py / length;
    const oy = length === 0 ? 0 : -px / length;
    shape.vertices.push([x! + px, y! + py]);
    shape.in_tangents.push([ox * handle, oy * handle]);
    shape.out_tangents.push([-ox * handle, -oy * handle]);
    angle += step;
  }
  return shape;
}

function primitiveShape(item: PropertyGroup): PathShape | null {
  let shape: PathShape;
  if (item.matchName === PATH) {
    const raw = value<Shape>(item, "ADBE Vector Shape");
    shape = { vertices: raw.vertices as Array<[number, number]>, in_tangents: raw.inTangents as Array<[number, number]>, out_tangents: raw.outTangents as Array<[number, number]>, closed: raw.closed };
  } else if (item.matchName === RECT) shape = rectShape(item);
  else if (item.matchName === ELLIPSE) shape = ellipseShape(item);
  else if (item.matchName === STAR) shape = starShape(item);
  else return null;
  if (shape.vertices.length === 0) return null;
  const direction = item.property("ADBE Vector Shape Direction") as Property | null;
  return direction?.value === REVERSED_DIRECTION ? reversed(shape) : shape;
}

function enabledChildren(group: PropertyGroup): PropertyGroup[] {
  const children: PropertyGroup[] = [];
  for (let i = 1; i <= group.numProperties; i++) {
    const child = group.property(i) as PropertyGroup;
    if (child.enabled) children.push(child);
  }
  return children;
}

function fillRuleOf(vectors: PropertyGroup, inherited: FillRule): FillRule {
  const fill = enabledChildren(vectors).find((child) => child.matchName === FILL);
  if (!fill) return inherited;
  return value<number>(fill, "ADBE Vector Fill Rule") === EVEN_ODD ? "evenodd" : "nonzero";
}

class OperandReader {
  readonly ignored: string[] = [];
  readonly paint: PathPaint = { fill: null, stroke: null };

  constructor(private readonly layer: Layer) {}

  items(entries: PropertyGroup[], matrix: Matrix, fillRule: FillRule): PathOperand["items"] {
    const paths: PathShape[] = [];
    const nested: PathOperand["items"] = [];
    for (const entry of entries) {
      if (entry.matchName === GROUP) {
        const vectors = entry.property(VECTORS) as PropertyGroup;
        nested.push(...this.items(enabledChildren(vectors), multiply(matrix, groupMatrix(entry, this.layer.name)), fillRuleOf(vectors, fillRule)));
      } else if (entry.matchName.startsWith(MODIFIER_PREFIX)) {
        this.ignored.push(`${this.layer.name} › ${entry.name}`);
      } else if (entry.matchName === FILL) {
        this.paint.fill ??= value<number[]>(entry, "ADBE Vector Fill Color").slice(0, 3);
      } else if (entry.matchName === STROKE) {
        this.paint.stroke ??= { color: value<number[]>(entry, "ADBE Vector Stroke Color").slice(0, 3), width: value<number>(entry, "ADBE Vector Stroke Width") * Math.sqrt(Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2])) };
      } else {
        const shape = primitiveShape(entry);
        if (shape) paths.push(transformShape(matrix, shape));
      }
    }
    return paths.length > 0 ? [{ paths, fill_rule: fillRule }, ...nested] : nested;
  }
}

function shapeLayer(id: number): Layer {
  const layer = findLayer(id);
  if (!layer.property(CONTENTS) || !layer.sourcePointToComp) throw new ToolError("not_a_shape_layer", `Layer ${layer.id} ("${layer.name}") is not a shape layer.`, "Convert text with text_to_shapes first.");
  if (layer.threeDLayer) throw new ToolError("unsupported_3d_layer", `Layer ${layer.id} ("${layer.name}") is a 3D layer, whose outline on screen depends on the camera.`, "Turn off 3D for the layer first.");
  return layer;
}

function operandsOf(layers: Layer[]): { operands: PathOperand[]; paint: PathPaint; ignored: string[] } {
  const ignored: string[] = [];
  let paint: PathPaint | null = null;
  const operands: PathOperand[] = [];
  const read = (layer: Layer, entries: PropertyGroup[], label: string) => {
    const reader = new OperandReader(layer);
    const items = reader.items(entries, layerMatrix(layer), fillRuleOf(layer.property(CONTENTS) as PropertyGroup, "nonzero"));
    ignored.push(...reader.ignored);
    paint ??= reader.paint;
    if (items.length === 0) throw new ToolError("no_paths", `"${label}" has no visible path, rectangle, ellipse or star.`);
    operands.push({ layer_id: layer.id, label, items });
  };
  if (layers.length === 1) {
    const layer = layers[0]!;
    const root = enabledChildren(layer.property(CONTENTS) as PropertyGroup);
    ignored.push(...root.filter((entry) => entry.matchName.startsWith(MODIFIER_PREFIX)).map((entry) => `${layer.name} › ${entry.name}`));
    const entries = root.filter((entry) => entry.matchName === GROUP || primitiveShape(entry) !== null);
    for (const entry of entries) read(layer, [entry], `${layer.name} › ${entry.name}`);
  } else {
    for (const layer of layers) read(layer, enabledChildren(layer.property(CONTENTS) as PropertyGroup), layer.name);
  }
  return { operands, paint: paint ?? { fill: null, stroke: null }, ignored };
}

function layerIds(input: Record<string, unknown>): number[] {
  const ids = list(input, "layer_ids");
  if (ids.length === 0 || !ids.every((id) => typeof id === "number")) throw new ToolError("invalid_input", `"layer_ids" must list at least one layer id.`);
  if (new Set(ids).size !== ids.length) throw new ToolError("invalid_input", `"layer_ids" lists a layer more than once.`);
  return ids as number[];
}

function validateOptions(input: Record<string, unknown>, operation: PathOperation): void {
  if (operation === "offset" && optNum(input, "distance") === undefined) throw new ToolError("invalid_input", `"offset" needs "distance".`);
  if (operation === "outline_stroke" && !((optNum(input, "width") ?? 0) > 0)) throw new ToolError("invalid_input", `"outline_stroke" needs a "width" greater than 0.`);
  if (has(input, "join")) oneOf(input, "join", PATH_JOINS);
  if (has(input, "cap")) oneOf(input, "cap", PATH_CAPS);
  optNum(input, "miter_limit");
  optBool(input, "delete_original");
}

function prepare(input: Record<string, unknown>): PreparedPathOperation {
  const operation = oneOf(input, "operation", PATH_OPERATIONS);
  validateOptions(input, operation);
  const layers = layerIds(input).map(shapeLayer);
  const comp = layers[0]!.containingComp;
  if (layers.some((layer) => layer.containingComp.id !== comp.id)) throw new ToolError("different_compositions", "All layers must be in the same composition.");
  const { operands, paint, ignored } = operandsOf(layers);
  const boolean = operation !== "offset" && operation !== "outline_stroke";
  if (boolean && operands.length < 2) {
    throw new ToolError("too_few_operands", `"${operation}" needs at least two shapes, but there is only "${operands[0]!.label}".`, "Give several layers, or one layer with several groups in its Contents.");
  }
  return { comp_id: comp.id, layer_ids: layers.map((layer) => layer.id), result_name: `${layers[0]!.name} ${operation}`, operands, paint, ignored_modifiers: ignored };
}

function drawingOf(write: PathOperationWrite): Drawing {
  const { fill, stroke } = write.paint;
  if (write.operation === "outline_stroke") return { name: write.result_name, paths: write.paths, fill: stroke?.color ?? fill ?? [1, 1, 1], stroke: null };
  return { name: write.result_name, paths: write.paths, fill: fill ?? (stroke ? null : [1, 1, 1]), stroke: stroke ? { paint: stroke.color, width: stroke.width } : null };
}

export function writePathOperation(write: PathOperationWrite): Promise<ToolOutcome> {
  return runWrite("EXPRESSIVE: path operation", () => {
    const originals = write.layer_ids.map(shapeLayer);
    const base = originals[0]!;
    const layer = newShapeLayer(base.containingComp, write.result_name);
    layer.moveBefore(base);
    addShapeGroup(layer, drawingOf(write));
    for (const original of originals) {
      if (write.delete_original) original.remove();
      else original.enabled = false;
    }
    return {
      layer_id: layer.id,
      name: layer.name,
      path_count: write.paths.length,
      comp_bounds: compBounds(layer, true),
      originals: write.delete_original ? "deleted" : "turned_off",
      original_layer_ids: write.layer_ids,
      ...(write.ignored_modifiers.length > 0 ? { ignored_modifiers: write.ignored_modifiers } : {}),
      ...(write.skipped_open_paths > 0 ? { skipped_open_paths: write.skipped_open_paths } : {}),
    };
  });
}

function targets(input: Record<string, unknown>): string {
  return Array.isArray(input.layer_ids) ? input.layer_ids.map(layerLabel).join(", ") : "?";
}

export const pathOperations: ToolDefinition = {
  name: "path_operations",
  access: "write",
  stage: "paths",
  description,
  inputSchema: {
    type: "object",
    properties: {
      operation: { type: "string", enum: [...PATH_OPERATIONS] },
      layer_ids: { type: "array", items: { type: "integer" }, minItems: 1, description: "Shape layers in one composition. The first is the base. With a single layer, the groups at the top of its Contents are the shapes." },
      distance: { type: "number", description: "For offset: composition pixels, positive to grow and negative to shrink." },
      width: { type: "number", description: "For outline_stroke: stroke width in composition pixels." },
      join: { type: "string", enum: [...PATH_JOINS], description: "Corner joins for offset and outline_stroke. Default miter." },
      cap: { type: "string", enum: [...PATH_CAPS], description: "Ends of open paths for outline_stroke. Default butt." },
      miter_limit: { type: "number", description: "Default 4." },
      delete_original: { type: "boolean", description: "Delete the original layers instead of turning them off. Default false." },
    },
    required: ["operation", "layer_ids"],
  },
  summarize(input, t) {
    return t("tool.path_operations", { target: targets(input), operation: String(input.operation ?? "") });
  },
  describeChanges(input, t) {
    return [t("op.path_operations", { target: targets(input), operation: String(input.operation ?? "") })];
  },
  execute(input) {
    return runRead(() => prepare(input));
  },
};
