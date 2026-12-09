import type { Layer, PropertyGroup } from "aftereffects";
import { ae, findComp, layerKind, project } from "../../ae/host";
import { allComps } from "../../ae/traverse";
import { round } from "../../ae/time";
import fontsDescription from "../../prompts/tools/get_used_fonts.md";
import findDescription from "../../prompts/tools/find_layers.md";
import { optBool, optNum, optStr } from "../input";
import type { ToolDefinition } from "../types";
import { runRead } from "./run-read";

function effectMatchNames(layer: Layer): string[] {
  const effects = layer.property("ADBE Effect Parade") as PropertyGroup | null;
  if (!effects) return [];
  const names: string[] = [];
  for (let i = 1; i <= effects.numProperties; i++) names.push(effects.property(i)!.matchName);
  return names;
}

export const findLayers: ToolDefinition = {
  name: "find_layers",
  access: "read",
  description: findDescription,
  inputSchema: {
    type: "object",
    properties: {
      name: { type: "string", description: "Case-insensitive part of the layer name." },
      kind: { type: "string", description: "Layer kind as get_comp reports it, such as text, shape, solid, null or precomp." },
      effect: { type: "string", description: "Only layers with an effect whose match name or name contains this text." },
      comp_id: { type: "integer", description: "Search only this composition." },
      limit: { type: "integer", minimum: 1, maximum: 500, description: "Default 100." },
    },
  },
  summarize(input, t) {
    return t("tool.find_layers", { query: String(input.name ?? input.kind ?? input.effect ?? "") });
  },
  execute(input) {
    return runRead(() => {
      const name = optStr(input, "name")?.toLowerCase();
      const kind = optStr(input, "kind");
      const effect = optStr(input, "effect")?.toLowerCase();
      const limit = optNum(input, "limit") ?? 100;
      const compId = optNum(input, "comp_id");
      const comps = compId === undefined ? allComps() : [findComp(compId)];
      const found: Array<Record<string, unknown>> = [];
      let total = 0;
      for (const comp of comps) {
        for (let i = 1; i <= comp.numLayers; i++) {
          const layer = comp.layer(i);
          if (name && !layer.name.toLowerCase().includes(name)) continue;
          if (kind && layerKind(layer) !== kind) continue;
          const effects = effect ? effectMatchNames(layer) : [];
          if (effect && !effects.some((matchName) => matchName.toLowerCase().includes(effect))) continue;
          total += 1;
          if (found.length < limit) {
            found.push({ layer_id: layer.id, name: layer.name, kind: layerKind(layer), index: layer.index, comp_id: comp.id, comp_name: comp.name, in_point: round(layer.inPoint), out_point: round(layer.outPoint) });
          }
        }
      }
      return { total_matches: total, layers: found, truncated: total > found.length };
    });
  },
};

export const getUsedFonts: ToolDefinition = {
  name: "get_used_fonts",
  access: "read",
  description: fontsDescription,
  inputSchema: { type: "object", properties: { include_layers: { type: "boolean", description: "List the layers that use each font. Default true." } } },
  summarize(_input, t) {
    return t("tool.get_used_fonts");
  },
  execute(input) {
    return runRead(() => {
      const includeLayers = optBool(input, "include_layers") ?? true;
      const missing = new Set(ae.app.fonts.missingOrSubstitutedFonts.map((font) => font.postScriptName));
      return {
        fonts: project().usedFonts.map(({ font, usedAt }) => ({
          postscript_name: font.postScriptName,
          family: font.familyName,
          style: font.styleName,
          missing_or_substituted: missing.has(font.postScriptName),
          ...(includeLayers ? { layer_ids: [...new Set(usedAt.map((use) => use.layerID))] } : {}),
        })),
        missing_or_substituted: [...missing],
      };
    });
  },
};
