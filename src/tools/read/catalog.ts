import type { Font } from "aftereffects";
import { ae, enumName, project } from "../../ae/host";
import effectsDescription from "../../prompts/tools/list_effects.md";
import glyphsDescription from "../../prompts/tools/check_glyphs.md";
import fontsDescription from "../../prompts/tools/list_fonts.md";
import queueDescription from "../../prompts/tools/get_render_queue.md";
import { ToolError } from "../errors";
import { optNum, optStr, str } from "../input";
import type { ToolDefinition } from "../types";
import { runRead } from "./run-read";

function matches(query: string | undefined, ...fields: string[]): boolean {
  if (!query) return true;
  const needle = query.toLowerCase();
  return fields.some((field) => field.toLowerCase().includes(needle));
}

export const listEffects: ToolDefinition = {
  name: "list_effects",
  access: "read",
  description: effectsDescription,
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string", description: "Case-insensitive text matched against display name, match name and category." },
      category: { type: "string", description: "Only effects in this category." },
      limit: { type: "integer", minimum: 1, maximum: 500, description: "Default 60." },
    },
  },
  summarize(input, t) {
    return t("tool.list_effects", { query: String(input.query ?? input.category ?? "") });
  },
  execute(input) {
    return runRead(() => {
      const query = optStr(input, "query");
      const category = optStr(input, "category");
      const limit = optNum(input, "limit") ?? 60;
      const found = ae.app.effects.filter((effect) => matches(query, effect.displayName, effect.matchName, effect.category) && (!category || effect.category.toLowerCase() === category.toLowerCase()));
      return {
        total_matches: found.length,
        effects: found.slice(0, limit).map((effect) => ({ name: effect.displayName, match_name: effect.matchName, category: effect.category })),
        truncated: found.length > limit,
      };
    });
  },
};

export const listFonts: ToolDefinition = {
  name: "list_fonts",
  access: "read",
  description: fontsDescription,
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string", description: "Case-insensitive text matched against family, style and PostScript name." },
      limit: { type: "integer", minimum: 1, maximum: 500, description: "Default 60." },
    },
  },
  summarize(input, t) {
    return t("tool.list_fonts", { query: String(input.query ?? "") });
  },
  execute(input) {
    return runRead(() => {
      const query = optStr(input, "query");
      const limit = optNum(input, "limit") ?? 60;
      const found = ae.app.fonts.allFonts.flat().filter((font) => matches(query, font.familyName, font.styleName, font.postScriptName, font.nativeFamilyName, font.nativeStyleName));
      return {
        total_matches: found.length,
        fonts: found.slice(0, limit).map(fontInfo),
        truncated: found.length > limit,
      };
    });
  },
};

export function fontInfo(font: Font) {
  return { postscript_name: font.postScriptName, family: font.familyName, style: font.styleName };
}

export const checkGlyphs: ToolDefinition = {
  name: "check_glyphs",
  access: "read",
  description: glyphsDescription,
  inputSchema: {
    type: "object",
    properties: {
      text: { type: "string" },
      fonts: { type: "array", items: { type: "string" }, description: "PostScript names of the fonts to check. Omit to search the installed fonts." },
      query: { type: "string", description: "When searching, case-insensitive text matched against family, style and PostScript name." },
      limit: { type: "integer", minimum: 1, maximum: 200, description: "When searching, default 30." },
    },
    required: ["text"],
  },
  summarize(_input, t) {
    return t("tool.check_glyphs");
  },
  execute(input) {
    return runRead(() => {
      const characters = [...new Set(Array.from(str(input, "text")).filter((character) => !/\s/.test(character)))];
      if (characters.length === 0) throw new ToolError("empty_text", "The text has no characters to check other than spaces and line breaks.");
      const text = characters.join("");
      const names = Array.isArray(input.fonts) ? input.fonts.map(String) : null;
      if (names) {
        return {
          characters_checked: characters.length,
          fonts: names.map((name) => {
            const font = ae.app.fonts.getFontsByPostScriptName(name)[0];
            if (!font) return { postscript_name: name, found: false };
            const supportsAll = font.hasGlyphsFor(text);
            return { ...fontInfo(font), supports_all: supportsAll, ...(supportsAll ? {} : { missing: characters.filter((character) => !font.hasGlyphsFor(character)) }) };
          }),
        };
      }
      const query = optStr(input, "query");
      const limit = optNum(input, "limit") ?? 30;
      const found = ae.app.fonts.allFonts.flat().filter((font) => matches(query, font.familyName, font.styleName, font.postScriptName, font.nativeFamilyName, font.nativeStyleName) && font.hasGlyphsFor(text));
      return {
        characters_checked: characters.length,
        total_matches: found.length,
        fonts: found.slice(0, limit).map(fontInfo),
        truncated: found.length > limit,
      };
    });
  },
};

export const getRenderQueue: ToolDefinition = {
  name: "get_render_queue",
  access: "read",
  description: queueDescription,
  inputSchema: { type: "object", properties: {} },
  summarize(_input, t) {
    return t("tool.get_render_queue");
  },
  execute() {
    return runRead(() => {
      const queue = project().renderQueue;
      const items = [];
      for (let index = 1; index <= queue.numItems; index++) {
        const item = queue.item(index);
        const modules = [];
        for (let m = 1; m <= item.numOutputModules; m++) {
          const module = item.outputModule(m);
          modules.push({ module_index: m, template: module.name, file: module.file });
        }
        items.push({ index, comp_id: item.comp.id, comp_name: item.comp.name, status: enumName(ae.RQItemStatus, item.status) ?? item.status, output_modules: modules });
      }
      const first = queue.numItems > 0 ? queue.item(1) : null;
      return {
        items,
        render_settings_templates: first ? first.templates : [],
        output_module_templates: first && first.numOutputModules > 0 ? first.outputModule(1).templates : [],
      };
    });
  },
};
