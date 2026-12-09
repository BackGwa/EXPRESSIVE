import type { Layer, Property } from "aftereffects";
import { pathOf } from "../../ae/paths";
import { compTime } from "../../ae/time";
import { forEachProperty, layersInScope } from "../../ae/traverse";
import errorsDescription from "../../prompts/tools/find_expression_errors.md";
import propertiesDescription from "../../prompts/tools/find_properties.md";
import { optBool, optNum, optStr, type Input } from "../input";
import type { JsonSchema, ToolDefinition } from "../types";
import { runRead } from "./run-read";
import { errorMessage } from "../../util/error";

const MARKER = "ADBE Marker";

const scopeProperties: Record<string, JsonSchema> = {
  comp_id: { type: "integer", description: "Search only this composition." },
  layer_ids: { type: "array", items: { type: "integer" }, description: "Search only these layers." },
  limit: { type: "integer", minimum: 1, maximum: 500, description: "Default 100." },
};

function scope(input: Input): Layer[] {
  const layerIds = Array.isArray(input.layer_ids) ? input.layer_ids.map(Number) : undefined;
  return layersInScope(optNum(input, "comp_id"), layerIds);
}

function location(layer: Layer, prop: Property): Record<string, unknown> {
  return { layer_id: layer.id, layer_name: layer.name, comp_id: layer.containingComp.id, comp_name: layer.containingComp.name, path: pathOf(prop), name: prop.name };
}

function hasExpression(prop: Property): boolean {
  return prop.canSetExpression && prop.expression !== "";
}

export const findProperties: ToolDefinition = {
  name: "find_properties",
  access: "read",
  description: propertiesDescription,
  inputSchema: {
    type: "object",
    properties: {
      name: { type: "string", description: "Case-insensitive part of the property name as shown in the Timeline." },
      match_name: { type: "string", description: "Case-insensitive part of the property match name." },
      animated: { type: "boolean", description: "true for properties with keyframes, false for properties without." },
      has_expression: { type: "boolean", description: "true for properties with an expression, false for properties without." },
      ...scopeProperties,
    },
  },
  summarize(input, t) {
    return t("tool.find_properties", { query: String(input.name ?? input.match_name ?? "") });
  },
  execute(input) {
    return runRead(() => {
      const name = optStr(input, "name")?.toLowerCase();
      const matchName = optStr(input, "match_name")?.toLowerCase();
      const animated = optBool(input, "animated");
      const expression = optBool(input, "has_expression");
      const limit = optNum(input, "limit") ?? 100;
      const found: Array<Record<string, unknown>> = [];
      let total = 0;
      for (const layer of scope(input)) {
        forEachProperty(layer, (prop) => {
          if (name && !prop.name.toLowerCase().includes(name)) return;
          if (matchName && !prop.matchName.toLowerCase().includes(matchName)) return;
          if (animated !== undefined && (prop.numKeys > 0 && prop.matchName !== MARKER) !== animated) return;
          if (expression !== undefined && hasExpression(prop) !== expression) return;
          total += 1;
          if (found.length >= limit) return;
          found.push({
            ...location(layer, prop),
            keyframe_count: prop.numKeys,
            ...(hasExpression(prop) ? { expression_enabled: prop.expressionEnabled } : {}),
          });
        });
      }
      return { total_matches: total, properties: found, truncated: total > found.length };
    });
  },
};

function evaluationError(prop: Property, time: number): string {
  try {
    prop.valueAtTime(time, false);
  } catch (error) {
    return errorMessage(error);
  }
  return prop.expressionError;
}

export const findExpressionErrors: ToolDefinition = {
  name: "find_expression_errors",
  access: "read",
  description: errorsDescription,
  inputSchema: {
    type: "object",
    properties: {
      time: { type: "number", description: "Evaluate expressions at this time in seconds. Defaults to each composition's current time." },
      ...scopeProperties,
    },
  },
  summarize(_input, t) {
    return t("tool.find_expression_errors");
  },
  execute(input) {
    return runRead(() => {
      const time = optNum(input, "time");
      const limit = optNum(input, "limit") ?? 100;
      const errors: Array<Record<string, unknown>> = [];
      let checked = 0;
      let total = 0;
      for (const layer of scope(input)) {
        const comp = layer.containingComp;
        const at = time ?? comp.time;
        forEachProperty(layer, (prop) => {
          if (!hasExpression(prop)) return;
          checked += 1;
          const error = evaluationError(prop, at);
          if (!error) return;
          total += 1;
          if (errors.length >= limit) return;
          errors.push({ ...location(layer, prop), evaluated_at: compTime(comp, at), expression_enabled: prop.expressionEnabled, error, expression: prop.expression });
        });
      }
      return { expressions_checked: checked, error_count: total, errors, truncated: total > errors.length };
    });
  },
};
