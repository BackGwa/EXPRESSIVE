import type { Property } from "aftereffects";
import { ae } from "../../ae/host";
import { pathOf, resolveProperty, targetComp } from "../../ae/paths";
import { compTime, halfFrame } from "../../ae/time";
import { valueType } from "../../ae/values";
import description from "../../prompts/tools/set_ease_curve.md";
import { propertyLabel } from "../describe";
import { ToolError } from "../errors";
import { list, numbers, optNum, path, type Input } from "../input";
import { readTarget } from "../read/properties";
import type { ToolDefinition } from "../types";
import { runWrite } from "./run-write";

const MIN_INFLUENCE = 0.1;

interface Curve {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function readCurve(input: Input): Curve {
  const [x1, y1, x2, y2] = numbers(input, "curve", 4);
  if (x1! < 0 || x1! > 1 || x2! < 0 || x2! > 1) throw new ToolError("invalid_curve", "The x values of the curve must be between 0 and 1.");
  return { x1: x1!, y1: y1!, x2: x2!, y2: y2! };
}

const COLOR_SPEED_SCALE = 255;

function changes(prop: Property, from: unknown, to: unknown): number[] {
  if (typeof from === "number" && typeof to === "number") return [to - from];
  const a = from as number[];
  const b = to as number[];
  const distance = Math.sqrt(a.reduce((sum, value, index) => sum + (b[index]! - value) ** 2, 0));
  if (prop.isSpatial) return [distance];
  if (valueType(prop) === "color") return [distance * COLOR_SPEED_SCALE];
  return a.map((value, index) => b[index]! - value);
}

function segmentKeys(prop: Property, from: number, to: number, tolerance: number): number[] {
  const keys: number[] = [];
  for (let index = 1; index < prop.numKeys; index++) {
    if (prop.keyTime(index) >= from - tolerance && prop.keyTime(index + 1) <= to + tolerance) keys.push(index);
  }
  return keys;
}

function applySegment(prop: Property, index: number, curve: Curve): void {
  const duration = prop.keyTime(index + 1) - prop.keyTime(index);
  const deltas = changes(prop, prop.keyValue(index), prop.keyValue(index + 1));
  const outInfluence = Math.max(MIN_INFLUENCE, curve.x1 * 100);
  const inInfluence = Math.max(MIN_INFLUENCE, (1 - curve.x2) * 100);
  const bezier = ae.KeyframeInterpolationType.BEZIER!;
  prop.setInterpolationTypeAtKey(index, prop.keyInInterpolationType(index), bezier);
  prop.setInterpolationTypeAtKey(index + 1, bezier, prop.keyOutInterpolationType(index + 1));
  prop.setTemporalContinuousAtKey(index, false);
  prop.setTemporalContinuousAtKey(index + 1, false);
  const outEase = prop.keyOutTemporalEase(index).map((ease, dimension) => {
    ease.speed = (curve.y1 * deltas[dimension]!) / (duration * (outInfluence / 100));
    ease.influence = outInfluence;
    return ease;
  });
  const inEase = prop.keyInTemporalEase(index + 1).map((ease, dimension) => {
    ease.speed = ((1 - curve.y2) * deltas[dimension]!) / (duration * (inInfluence / 100));
    ease.influence = inInfluence;
    return ease;
  });
  prop.setTemporalEaseAtKey(index, prop.keyInTemporalEase(index), outEase);
  prop.setTemporalEaseAtKey(index + 1, inEase, prop.keyOutTemporalEase(index + 1));
}

function curveText(input: Record<string, unknown>): string {
  return Array.isArray(input.curve) ? `cubic-bezier(${input.curve.join(", ")})` : "";
}

export const setEaseCurve: ToolDefinition = {
  name: "set_ease_curve",
  access: "write",
  description,
  inputSchema: {
    type: "object",
    properties: {
      properties: {
        type: "array",
        minItems: 1,
        items: {
          type: "object",
          properties: {
            target: { type: "object", properties: { layer_id: { type: "integer" }, comp_id: { type: "integer" } } },
            path: { type: "array", items: { type: ["string", "integer"] } },
          },
          required: ["target", "path"],
        },
      },
      curve: { type: "array", items: { type: "number" }, minItems: 4, maxItems: 4, description: "x1, y1, x2, y2 of a cubic-bezier timing curve, as in CSS." },
      from: { type: "number", description: "Only segments that start at or after this time in seconds." },
      to: { type: "number", description: "Only segments that end at or before this time in seconds." },
    },
    required: ["properties", "curve"],
  },
  summarize(input, t) {
    return t("tool.set_ease_curve", { count: Array.isArray(input.properties) ? input.properties.length : 0, curve: curveText(input) });
  },
  describeChanges(input, t) {
    const entries = Array.isArray(input.properties) ? (input.properties as Input[]) : [];
    return entries.map((entry) => t("op.set_ease_curve", { property: propertyLabel(entry.target, entry.path), curve: curveText(input) }));
  },
  execute(input) {
    return runWrite("EXPRESSIVE: set ease curve", () => {
      const curve = readCurve(input);
      const from = optNum(input, "from") ?? -Infinity;
      const to = optNum(input, "to") ?? Infinity;
      const plans = (list(input, "properties") as Input[]).map((entry) => {
        const target = readTarget(entry);
        const prop = resolveProperty(target, path(entry));
        const comp = targetComp(target);
        const type = valueType(prop);
        if (type === "custom" || type === "none" || type === "text_document" || type === "marker" || type === "shape") {
          throw new ToolError("not_easeable", `"${prop.name}" holds ${type} values, whose speed cannot follow a curve.`);
        }
        if ((prop.isSpatial || type === "color") && (curve.y1 < 0 || curve.y2 > 1)) {
          throw new ToolError("overshoot_not_possible", `"${prop.name}" moves along a single path, so its speed cannot go backwards to anticipate or overshoot.`, "Keep y1 at 0 or above and y2 at 1 or below, or separate the dimensions of a position first.");
        }
        const keys = segmentKeys(prop, from, to, halfFrame(comp));
        if (keys.length === 0) throw new ToolError("no_segments", `"${prop.name}" has no pair of keyframes in that range.`, "Call get_keyframes to see the keyframe times.");
        return { prop, comp, keys };
      });
      return {
        curve: [curve.x1, curve.y1, curve.x2, curve.y2],
        properties: plans.map(({ prop, comp, keys }) => {
          keys.forEach((index) => applySegment(prop, index, curve));
          return { path: pathOf(prop), name: prop.name, segments: keys.map((index) => ({ from: compTime(comp, prop.keyTime(index)), to: compTime(comp, prop.keyTime(index + 1)) })) };
        }),
      };
    });
  },
};
