import type { TextDocument } from "aftereffects";
import { ae, enumName, enumValue, findComp, findFolder, findFootage, findLayer } from "../../ae/host";
import { resolveProperty } from "../../ae/paths";
import { round } from "../../ae/time";
import { applyCharacterStyle, toJson } from "../../ae/values";
import presetDescription from "../../prompts/tools/apply_preset.md";
import duplicateDescription from "../../prompts/tools/duplicate_comp.md";
import footageDescription from "../../prompts/tools/edit_footage.md";
import paragraphsDescription from "../../prompts/tools/edit_paragraphs.md";
import { itemLabel, layerLabel } from "../describe";
import { ToolError } from "../errors";
import { has, list, num, numbers, optBool, optNum, optStr, str, type Input } from "../input";
import type { ToolDefinition } from "../types";
import { runWrite } from "./run-write";

export const applyPreset: ToolDefinition = {
  name: "apply_preset",
  access: "write",
  description: presetDescription,
  inputSchema: {
    type: "object",
    properties: {
      layer_ids: { type: "array", items: { type: "integer" }, minItems: 1 },
      preset_path: { type: "string", description: "Absolute path of an .ffx file, as list_presets returns it." },
    },
    required: ["layer_ids", "preset_path"],
  },
  summarize(input, t) {
    return t("tool.apply_preset", { preset: String(input.preset_path ?? "").split(/[\\/]/).pop() ?? "" });
  },
  describeChanges(input, t) {
    const ids = Array.isArray(input.layer_ids) ? input.layer_ids : [];
    return [t("op.apply_preset", { preset: String(input.preset_path ?? "").split(/[\\/]/).pop() ?? "", layers: ids.map(layerLabel).join(", ") })];
  },
  execute(input) {
    return runWrite("EXPRESSIVE: apply preset", () => {
      const layers = list(input, "layer_ids").map((id) => findLayer(Number(id)));
      const comp = layers[0]!.containingComp;
      if (layers.some((layer) => layer.containingComp.id !== comp.id)) throw new ToolError("mixed_comps", "All layers must be in the same composition.");
      const path = str(input, "preset_path");
      if (!path.toLowerCase().endsWith(".ffx")) throw new ToolError("not_a_preset", "The preset path must point to an .ffx file.");
      for (let i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
      for (const layer of layers) layer.selected = true;
      if (!layers[0]!.applyPreset || !layers[0]!.applyPreset(path)) throw new ToolError("preset_failed", `After Effects could not apply ${path}.`);
      return { applied: path, layer_ids: layers.map((layer) => layer.id) };
    });
  },
};

export const duplicateComp: ToolDefinition = {
  name: "duplicate_comp",
  access: "write",
  description: duplicateDescription,
  inputSchema: {
    type: "object",
    properties: { comp_id: { type: "integer" }, name: { type: "string" }, folder_id: { type: "integer" } },
    required: ["comp_id"],
  },
  summarize(input, t) {
    return t("tool.duplicate_comp", { comp: itemLabel(input.comp_id) });
  },
  describeChanges(input, t) {
    return [t("op.duplicate_comp", { comp: itemLabel(input.comp_id), name: String(input.name ?? "") })];
  },
  execute(input) {
    return runWrite("EXPRESSIVE: duplicate composition", () => {
      const copy = findComp(num(input, "comp_id")).duplicate();
      const name = optStr(input, "name");
      if (name !== undefined) copy.name = name;
      const folderId = optNum(input, "folder_id");
      if (folderId !== undefined) copy.parentFolder = findFolder(folderId);
      return { comp_id: copy.id, name: copy.name };
    });
  },
};

export const editFootage: ToolDefinition = {
  name: "edit_footage",
  access: "write",
  description: footageDescription,
  inputSchema: {
    type: "object",
    properties: {
      item_id: { type: "integer" },
      conform_frame_rate: { type: "number", description: "0 uses the native frame rate." },
      alpha_mode: { type: "string", description: "AlphaMode name, such as IGNORE, STRAIGHT or PREMULTIPLIED." },
      invert_alpha: { type: "boolean" },
      premul_color: { type: "array", items: { type: "number" } },
      loop: { type: "integer", minimum: 1 },
      field_separation: { type: "string", description: "FieldSeparationType name, such as OFF, UPPER_FIELD_FIRST or LOWER_FIELD_FIRST." },
      proxy_path: { type: ["string", "null"], description: "File to use as proxy, or null to remove the proxy." },
      use_proxy: { type: "boolean" },
    },
    required: ["item_id"],
  },
  summarize(input, t) {
    return t("tool.edit_footage", { item: itemLabel(input.item_id) });
  },
  describeChanges(input, t) {
    return [t("op.edit_footage", { item: itemLabel(input.item_id), fields: Object.keys(input).filter((key) => key !== "item_id" && key !== "summary").join(", ") })];
  },
  execute(input) {
    return runWrite("EXPRESSIVE: interpret footage", () => {
      const footage = findFootage(num(input, "item_id"));
      const source = footage.mainSource;
      const rate = optNum(input, "conform_frame_rate");
      if (rate !== undefined) source.conformFrameRate = rate;
      if (has(input, "alpha_mode")) source.alphaMode = enumValue(ae.AlphaMode, str(input, "alpha_mode"), "alpha mode");
      const invert = optBool(input, "invert_alpha");
      if (invert !== undefined) source.invertAlpha = invert;
      if (has(input, "premul_color")) source.premulColor = numbers(input, "premul_color").slice(0, 3);
      const loop = optNum(input, "loop");
      if (loop !== undefined) source.loop = loop;
      if (has(input, "field_separation")) source.fieldSeparationType = enumValue(ae.FieldSeparationType, str(input, "field_separation"), "field separation type");
      if (input.proxy_path === null) footage.setProxyToNone();
      else if (has(input, "proxy_path")) footage.setProxy(str(input, "proxy_path"));
      const useProxy = optBool(input, "use_proxy");
      if (useProxy !== undefined) footage.useProxy = useProxy;
      return {
        item_id: footage.id,
        name: footage.name,
        conform_frame_rate: round(source.conformFrameRate, 3),
        native_frame_rate: round(source.nativeFrameRate, 3),
        loop: source.loop,
        use_proxy: footage.useProxy,
      };
    });
  },
};

const PARAGRAPH_NUMBERS: Array<[json: string, dom: "spaceBefore" | "spaceAfter" | "firstLineIndent" | "startIndent" | "endIndent"]> = [
  ["space_before", "spaceBefore"],
  ["space_after", "spaceAfter"],
  ["first_line_indent", "firstLineIndent"],
  ["start_indent", "startIndent"],
  ["end_indent", "endIndent"],
];

const PARAGRAPH_FLAGS: Array<[json: string, dom: "autoLeading" | "everyLineComposer" | "hangingRoman"]> = [
  ["auto_leading", "autoLeading"],
  ["every_line_composer", "everyLineComposer"],
  ["hanging_roman", "hangingRoman"],
];

function paragraphSettings(doc: TextDocument): Input {
  const settings: Input = {
    justification: enumName(ae.ParagraphJustification, doc.justification),
    leading_type: enumName(ae.LeadingType, doc.leadingType),
    direction: enumName(ae.ParagraphDirection, doc.direction),
  };
  for (const [key, field] of PARAGRAPH_NUMBERS) settings[key] = round(doc[field]);
  for (const [key, field] of PARAGRAPH_FLAGS) settings[key] = doc[field];
  if (doc.boxText) settings.box_size = doc.boxTextSize;
  return settings;
}

export const editParagraphs: ToolDefinition = {
  name: "edit_paragraphs",
  access: "write",
  description: paragraphsDescription,
  inputSchema: {
    type: "object",
    properties: {
      layer_id: { type: "integer" },
      time: { type: "number", description: "Edit the text at this time when Source Text is animated." },
      justification: { type: "string", description: "ParagraphJustification name, such as LEFT_JUSTIFY, CENTER_JUSTIFY, RIGHT_JUSTIFY or FULL_JUSTIFY_LASTLINE_LEFT." },
      leading_type: { type: "string", description: "LeadingType name." },
      direction: { type: "string", description: "ParagraphDirection name." },
      space_before: { type: "number" },
      space_after: { type: "number" },
      first_line_indent: { type: "number" },
      start_indent: { type: "number" },
      end_indent: { type: "number" },
      auto_leading: { type: "boolean" },
      every_line_composer: { type: "boolean" },
      hanging_roman: { type: "boolean" },
      box_size: { type: "array", items: { type: "number" }, minItems: 2, maxItems: 2 },
      paragraphs: {
        type: "array",
        description: "Character styling for whole paragraphs, by zero-based paragraph index.",
        items: { type: "object", properties: { index: { type: "integer", minimum: 0 } }, required: ["index"] },
      },
    },
    required: ["layer_id"],
  },
  summarize(input, t) {
    return t("tool.edit_paragraphs", { target: layerLabel(input.layer_id) });
  },
  describeChanges(input, t) {
    return [t("op.edit_paragraphs", { layer: layerLabel(input.layer_id), fields: Object.keys(input).filter((key) => key !== "layer_id" && key !== "summary").join(", ") })];
  },
  execute(input) {
    return runWrite("EXPRESSIVE: edit paragraphs", () => {
      const layer = findLayer(num(input, "layer_id"));
      const prop = resolveProperty({ layer_id: layer.id }, ["ADBE Text Properties", "ADBE Text Document"]);
      const time = optNum(input, "time");
      if (time === undefined && prop.numKeys > 0) throw new ToolError("has_keyframes", `The text of "${layer.name}" is animated, so a change needs a time.`, "Pass time to set or create a keyframe.");
      const doc = (time === undefined ? prop.value : prop.valueAtTime(time, true)) as TextDocument;
      if (has(input, "justification")) doc.justification = enumValue(ae.ParagraphJustification, str(input, "justification"), "paragraph justification");
      if (has(input, "leading_type")) doc.leadingType = enumValue(ae.LeadingType, str(input, "leading_type"), "leading type");
      if (has(input, "direction")) doc.direction = enumValue(ae.ParagraphDirection, str(input, "direction"), "paragraph direction");
      for (const [key, field] of PARAGRAPH_NUMBERS) {
        if (has(input, key)) doc[field] = num(input, key);
      }
      for (const [key, field] of PARAGRAPH_FLAGS) {
        if (has(input, key)) doc[field] = Boolean(input[key]);
      }
      if (has(input, "box_size")) {
        if (!doc.boxText) throw new ToolError("not_box_text", `"${layer.name}" is point text, which has no box size.`);
        doc.boxTextSize = numbers(input, "box_size", 2);
      }
      if (has(input, "paragraphs")) {
        for (const entry of list(input, "paragraphs") as Input[]) {
          const index = num(entry, "index");
          if (index < 0 || index >= doc.paragraphCount) throw new ToolError("paragraph_not_found", `The text has ${doc.paragraphCount} paragraphs; index ${index} does not exist.`);
          applyCharacterStyle(doc.paragraphRange(index).characterRange(), entry);
        }
      }
      if (time === undefined) prop.setValue(doc);
      else prop.setValueAtTime(time, doc);
      const applied = (time === undefined ? prop.value : prop.valueAtTime(time, true)) as TextDocument;
      return { layer_id: layer.id, paragraph_count: applied.paragraphCount, text_document: toJson(prop, applied), paragraph: paragraphSettings(applied) };
    });
  },
};
