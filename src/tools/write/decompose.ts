import type { Layer, Property, PropertyGroup, TextDocument } from "aftereffects";
import { ae, findLayer, layerKind } from "../../ae/host";
import splitDescription from "../../prompts/tools/split_text.md";
import shapesDescription from "../../prompts/tools/text_to_shapes.md";
import { layerLabel } from "../describe";
import { ToolError } from "../errors";
import { list, num, oneOf, optBool } from "../input";
import type { ToolDefinition } from "../types";
import { runWrite } from "./run-write";

const CREATE_SHAPES_FROM_TEXT = 3781;
const MAX_UNITS = 200;
const UNITS = ["character", "word", "line", "segments"] as const;
type Unit = (typeof UNITS)[number];
const CHARACTERS_EXCLUDING_SPACES = 2;
const WORDS = 3;
const LINES = 4;

interface Part {
  text: string;
  basedOn: number;
  start: number;
  end: number;
}

function textLayer(id: number): Layer {
  const layer = findLayer(id);
  if (layerKind(layer) !== "text") throw new ToolError("not_a_text_layer", `Layer ${layer.id} ("${layer.name}") is not a text layer.`);
  return layer;
}

function visible(text: string): string[] {
  return [...text].filter((char) => !/\s/.test(char));
}

function indexed(parts: string[], basedOn: number): Part[] {
  return parts.map((text, index) => ({ text, basedOn, start: index, end: index + 1 })).filter((part) => part.text.trim() !== "");
}

function customParts(text: string, segments: string[]): Part[] {
  if (visible(segments.join("")).join("") !== visible(text).join("")) {
    throw new ToolError("segments_mismatch", "The segments must contain exactly the characters of the text, in order, apart from spaces and line breaks.", "Read the text with get_properties and split it again.");
  }
  let cursor = 0;
  return segments.flatMap((segment) => {
    const length = visible(segment).length;
    const part = { text: segment.trim(), basedOn: CHARACTERS_EXCLUDING_SPACES, start: cursor, end: cursor + length };
    cursor += length;
    return length > 0 ? [part] : [];
  });
}

function partsOf(text: string, unit: Unit, segments: string[]): Part[] {
  if (unit === "character") return indexed(visible(text), CHARACTERS_EXCLUDING_SPACES);
  if (unit === "word") return indexed(text.split(/\s+/).filter(Boolean), WORDS);
  if (unit === "line") return indexed(text.split(/\r\n|\r|\n|\u0003/), LINES);
  return customParts(text, segments);
}

function isolate(layer: Layer, part: Part): void {
  const animators = (layer.property("ADBE Text Properties") as PropertyGroup).property("ADBE Text Animators") as PropertyGroup;
  const position = animators.addProperty("ADBE Text Animator").propertyIndex;
  const animator = () => animators.property(position) as PropertyGroup;
  animator().name = "EXPRESSIVE split";
  const opacity = (animator().property("ADBE Text Animator Properties") as PropertyGroup).addProperty("ADBE Text Opacity") as Property;
  opacity.setValue(0);
  const selectors = () => animator().property("ADBE Text Selectors") as PropertyGroup;
  selectors().addProperty("ADBE Text Selector");
  const keep = selectors().addProperty("ADBE Text Selector") as PropertyGroup;
  const advanced = keep.property("ADBE Text Range Advanced") as PropertyGroup;
  (advanced.property("ADBE Text Range Units") as Property).setValue(2);
  (advanced.property("ADBE Text Range Type2") as Property).setValue(part.basedOn);
  (advanced.property("ADBE Text Selector Mode") as Property).setValue(2);
  (keep.property("ADBE Text Index Start") as Property).setValue(part.start);
  (keep.property("ADBE Text Index End") as Property).setValue(part.end);
}

export const splitText: ToolDefinition = {
  name: "split_text",
  access: "write",
  description: splitDescription,
  inputSchema: {
    type: "object",
    properties: {
      layer_id: { type: "integer" },
      by: { type: "string", enum: [...UNITS] },
      segments: { type: "array", items: { type: "string" }, description: "For by segments: the text split into consecutive pieces, in order." },
      delete_original: { type: "boolean", description: "Delete the original layer instead of turning it off. Default false." },
    },
    required: ["layer_id", "by"],
  },
  summarize(input, t) {
    return t("tool.split_text", { target: layerLabel(input.layer_id), unit: String(input.by ?? "") });
  },
  describeChanges(input, t) {
    return [t("op.split_text", { target: layerLabel(input.layer_id), unit: String(input.by ?? "") })];
  },
  execute(input) {
    return runWrite("EXPRESSIVE: split text", () => {
      const original = textLayer(num(input, "layer_id"));
      const unit = oneOf(input, "by", UNITS);
      const document = (original.property("ADBE Text Properties") as PropertyGroup).property("ADBE Text Document") as Property;
      if (unit === "segments" && !Array.isArray(input.segments)) throw new ToolError("invalid_input", `"segments" is required when "by" is segments.`);
      const units = partsOf((document.value as TextDocument).text, unit, Array.isArray(input.segments) ? input.segments.map(String) : []);
      if (units.length === 0) throw new ToolError("no_text", `"${original.name}" has no ${unit}s to split.`);
      if (units.length > MAX_UNITS) throw new ToolError("too_many_parts", `Splitting "${original.name}" by ${unit} would create ${units.length} layers, more than ${MAX_UNITS}.`, "Split by word or line instead.");
      const created = units.map((part) => {
        const copy = original.duplicate();
        copy.name = part.text.slice(0, 60);
        isolate(copy, part);
        return { layer_id: copy.id, name: copy.name, text: part.text };
      });
      const deleteOriginal = optBool(input, "delete_original") ?? false;
      const originalId = original.id;
      if (deleteOriginal) original.remove();
      else original.enabled = false;
      return { original_layer_id: originalId, original: deleteOriginal ? "deleted" : "turned_off", layers: created };
    });
  },
};

export const textToShapes: ToolDefinition = {
  name: "text_to_shapes",
  access: "write",
  description: shapesDescription,
  inputSchema: {
    type: "object",
    properties: {
      layer_ids: { type: "array", items: { type: "integer" }, minItems: 1 },
      delete_original: { type: "boolean", description: "Delete the original text layers instead of leaving them turned off. Default false." },
    },
    required: ["layer_ids"],
  },
  summarize(input, t) {
    const ids = Array.isArray(input.layer_ids) ? input.layer_ids : [];
    return t("tool.text_to_shapes", { target: ids.length === 1 ? layerLabel(ids[0]) : String(ids.length) });
  },
  describeChanges(input, t) {
    const ids = Array.isArray(input.layer_ids) ? input.layer_ids : [];
    return [t("op.text_to_shapes", { layers: ids.map(layerLabel).join(", ") })];
  },
  execute(input) {
    return runWrite("EXPRESSIVE: text to shapes", () => {
      const layers = list(input, "layer_ids").map((id) => textLayer(Number(id)));
      const comp = layers[0]!.containingComp;
      if (layers.some((layer) => layer.containingComp.id !== comp.id)) throw new ToolError("mixed_comps", "All layers must be in the same composition.");
      comp.openInViewer();
      const before = new Set<number>();
      for (let i = 1; i <= comp.numLayers; i++) {
        const layer = comp.layer(i);
        before.add(layer.id);
        layer.selected = false;
      }
      for (const layer of layers) layer.selected = true;
      if (!ae.app.executeCommand(CREATE_SHAPES_FROM_TEXT)) throw new ToolError("command_failed", "After Effects did not run Create Shapes from Text.");
      const created: Array<{ layer_id: number; name: string }> = [];
      for (let i = 1; i <= comp.numLayers; i++) {
        const layer = comp.layer(i);
        if (!before.has(layer.id)) created.push({ layer_id: layer.id, name: layer.name });
      }
      if (created.length === 0) throw new ToolError("command_failed", "Create Shapes from Text ran but produced no shape layers.");
      const deleteOriginal = optBool(input, "delete_original") ?? false;
      if (deleteOriginal) layers.forEach((layer) => layer.remove());
      return { shape_layers: created, originals: deleteOriginal ? "deleted" : "turned_off" };
    });
  },
};
