import type { KeyframeEase } from "aftereffects";
import { ae, enumName } from "../../ae/host";
import { pathOf, resolveProperty, targetComp } from "../../ae/paths";
import { toJson } from "../../ae/values";
import { compTime, halfFrame, round } from "../../ae/time";
import description from "../../prompts/tools/get_keyframes.md";
import { propertyLabel } from "../describe";
import { optNum, path } from "../input";
import type { ToolDefinition } from "../types";
import { readTarget } from "./properties";
import { runRead } from "./run-read";

function interpolationName(value: number): string {
  return (enumName(ae.KeyframeInterpolationType, value) ?? String(value)).toLowerCase();
}

export const getKeyframes: ToolDefinition = {
  name: "get_keyframes",
  access: "read",
  description,
  inputSchema: {
    type: "object",
    properties: {
      target: { type: "object", properties: { layer_id: { type: "integer" }, comp_id: { type: "integer" } } },
      path: { type: "array", items: { type: ["string", "integer"] } },
      from: { type: "number", description: "Only keyframes at or after this time in seconds." },
      to: { type: "number", description: "Only keyframes at or before this time in seconds." },
    },
    required: ["target", "path"],
  },
  summarize(input, t) {
    return t("tool.get_keyframes", { property: propertyLabel(input.target, input.path) });
  },
  execute(input) {
    return runRead(() => {
      const target = readTarget(input);
      const prop = resolveProperty(target, path(input));
      const comp = targetComp(target);
      const tolerance = halfFrame(comp);
      const from = (optNum(input, "from") ?? -Infinity) - tolerance;
      const to = (optNum(input, "to") ?? Infinity) + tolerance;
      const selected = new Set(prop.selectedKeys);
      const describeEase = (ease: KeyframeEase) => ({ speed: round(ease.speed), influence: round(ease.influence) });
      const keys: Record<string, unknown>[] = [];
      for (let index = 1; index <= prop.numKeys; index++) {
        const time = prop.keyTime(index);
        if (time < from || time > to) continue;
        const key: Record<string, unknown> = {
          index,
          ...compTime(comp, time),
          value: toJson(prop, prop.keyValue(index)),
          interpolation: { in: interpolationName(prop.keyInInterpolationType(index)), out: interpolationName(prop.keyOutInterpolationType(index)) },
          ease: {
            in: prop.keyInTemporalEase(index).map(describeEase),
            out: prop.keyOutTemporalEase(index).map(describeEase),
          },
        };
        if (prop.isSpatial) {
          key.spatial_tangents = { in: prop.keyInSpatialTangent(index).map((n) => round(n)), out: prop.keyOutSpatialTangent(index).map((n) => round(n)) };
          if (prop.keyRoving(index)) key.roving = true;
        }
        if (prop.keyTemporalContinuous(index)) key.continuous = true;
        const label = prop.keyLabel(index);
        if (label) key.label = label;
        if (selected.has(index)) key.selected = true;
        keys.push(key);
      }
      return { path: pathOf(prop), name: prop.name, keyframe_count: prop.numKeys, keys };
    });
  },
};
