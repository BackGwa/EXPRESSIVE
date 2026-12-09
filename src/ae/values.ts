import type { CharacterRange, MarkerValue, Property, Shape, TextDocument } from "aftereffects";
import { ToolError } from "../tools/errors";
import { ae, enumName } from "./host";
import { round } from "./time";

export type ValueType =
  | "number"
  | "vector2"
  | "vector3"
  | "color"
  | "shape"
  | "text_document"
  | "marker"
  | "layer_index"
  | "mask_index"
  | "custom"
  | "none";

const VALUE_TYPES: Record<string, ValueType> = {
  OneD: "number",
  TwoD: "vector2",
  TwoD_SPATIAL: "vector2",
  ThreeD: "vector3",
  ThreeD_SPATIAL: "vector3",
  COLOR: "color",
  SHAPE: "shape",
  TEXT_DOCUMENT: "text_document",
  MARKER: "marker",
  LAYER_INDEX: "layer_index",
  MASK_INDEX: "mask_index",
  CUSTOM_VALUE: "custom",
  NO_VALUE: "none",
};

export function valueType(property: Property): ValueType {
  const name = enumName(ae.PropertyValueType, property.propertyValueType);
  return (name && VALUE_TYPES[name]) || "custom";
}

export function toJson(property: Property, raw: unknown): unknown {
  switch (valueType(property)) {
    case "text_document":
      return textDocumentToJson(raw as TextDocument);
    case "marker":
      return markerToJson(raw as MarkerValue);
    case "shape":
      return shapeToJson(raw as Shape);
    case "custom":
    case "none":
      return null;
    default:
      return roundDeep(raw);
  }
}

export function fromJson(property: Property, input: unknown, base: unknown): unknown {
  const type = valueType(property);
  switch (type) {
    case "number":
    case "layer_index":
    case "mask_index":
      if (typeof input !== "number") throw invalidValue(property, "a number");
      return input;
    case "vector2":
    case "vector3":
    case "color":
      if (!Array.isArray(input) || !input.every((n) => typeof n === "number")) {
        throw invalidValue(property, type === "color" ? "an array [r, g, b] or [r, g, b, a] with components from 0 to 1" : "an array of numbers");
      }
      return input;
    case "text_document":
      return applyTextDocument(base as TextDocument, asObject(property, input));
    case "marker":
      return applyMarker(base as MarkerValue, asObject(property, input));
    case "shape":
      return applyShape(base as Shape, asObject(property, input));
    default:
      throw new ToolError("unsupported_value", `"${property.name}" holds a value that cannot be set through this tool.`, "Use run_script if this change is essential.");
  }
}

function asObject(property: Property, input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw invalidValue(property, "an object");
  return input as Record<string, unknown>;
}

function invalidValue(property: Property, expected: string): ToolError {
  return new ToolError("invalid_value", `"${property.name}" expects ${expected}.`);
}

function roundDeep(value: unknown): unknown {
  if (typeof value === "number") return round(value);
  if (Array.isArray(value)) return value.map(roundDeep);
  return value;
}

const TEXT_FIELDS: Array<[json: string, dom: keyof TextDocument]> = [
  ["text", "text"],
  ["font", "font"],
  ["font_size", "fontSize"],
  ["apply_fill", "applyFill"],
  ["fill_color", "fillColor"],
  ["apply_stroke", "applyStroke"],
  ["stroke_color", "strokeColor"],
  ["stroke_width", "strokeWidth"],
  ["tracking", "tracking"],
  ["leading", "leading"],
];

function textDocumentToJson(doc: TextDocument): Record<string, unknown> {
  const json: Record<string, unknown> = {};
  for (const [key, field] of TEXT_FIELDS) {
    try {
      json[key] = roundDeep(doc[field]);
    } catch {
    }
  }
  return json;
}

const CHARACTER_RANGE_FIELDS: Array<[json: string, dom: keyof CharacterRange]> = [
  ["font", "font"],
  ["font_size", "fontSize"],
  ["apply_fill", "applyFill"],
  ["fill_color", "fillColor"],
  ["apply_stroke", "applyStroke"],
  ["stroke_color", "strokeColor"],
  ["stroke_width", "strokeWidth"],
  ["tracking", "tracking"],
];

function assignFields<T extends object>(target: T, fields: Array<[json: string, dom: keyof T]>, input: Record<string, unknown>): T {
  for (const [key, field] of fields) {
    if (key in input) target[field] = input[key] as T[keyof T];
  }
  return target;
}

export function applyCharacterStyle(range: CharacterRange, input: Record<string, unknown>): void {
  assignFields(range, CHARACTER_RANGE_FIELDS, input);
}

function applyTextDocument(doc: TextDocument, input: Record<string, unknown>): TextDocument {
  return assignFields(doc, TEXT_FIELDS, input);
}

const MARKER_FIELDS: Array<[json: string, dom: keyof MarkerValue]> = [
  ["comment", "comment"],
  ["duration", "duration"],
  ["chapter", "chapter"],
  ["url", "url"],
  ["frame_target", "frameTarget"],
  ["cue_point_name", "cuePointName"],
  ["label", "label"],
  ["protected_region", "protectedRegion"],
];

function markerToJson(marker: MarkerValue): Record<string, unknown> {
  const json: Record<string, unknown> = {};
  for (const [key, field] of MARKER_FIELDS) {
    const value = marker[field];
    if (value !== "" && value !== false && value !== 0) json[key] = roundDeep(value);
  }
  return json;
}

function applyMarker(marker: MarkerValue, input: Record<string, unknown>): MarkerValue {
  return assignFields(marker, MARKER_FIELDS, input);
}

function shapeToJson(shape: Shape): Record<string, unknown> {
  return {
    vertices: roundDeep(shape.vertices),
    in_tangents: roundDeep(shape.inTangents),
    out_tangents: roundDeep(shape.outTangents),
    closed: shape.closed,
  };
}

function applyShape(shape: Shape, input: Record<string, unknown>): Shape {
  if ("vertices" in input) {
    shape.vertices = input.vertices as number[][];
    const zeros = () => shape.vertices.map(() => [0, 0]);
    shape.inTangents = "in_tangents" in input ? (input.in_tangents as number[][]) : zeros();
    shape.outTangents = "out_tangents" in input ? (input.out_tangents as number[][]) : zeros();
  } else {
    if ("in_tangents" in input) shape.inTangents = input.in_tangents as number[][];
    if ("out_tangents" in input) shape.outTangents = input.out_tangents as number[][];
  }
  if ("closed" in input) shape.closed = Boolean(input.closed);
  return shape;
}
