import type { CompItem, Property } from "aftereffects";
import { pathOf, resolveProperty, targetComp } from "../../ae/paths";
import { compTime, halfFrame, round } from "../../ae/time";
import description from "../../prompts/tools/retime_keyframes.md";
import { propertyLabel } from "../describe";
import { ToolError } from "../errors";
import { list, optNum, path, type Input } from "../input";
import { readTarget } from "../read/properties";
import type { ToolDefinition } from "../types";
import { runWrite } from "./run-write";

interface Ease {
  speed: number;
  influence: number;
}

interface KeySnapshot {
  value: unknown;
  inType: number;
  outType: number;
  inEase: Ease[];
  outEase: Ease[];
  tangents: { in: number[]; out: number[] } | null;
  roving: boolean;
  continuous: boolean;
  autoBezier: boolean;
  label: number;
}

interface RetimePlan {
  prop: Property;
  comp: CompItem;
  indices: number[];
  times: number[];
  snapshots: KeySnapshot[];
}

interface Timing {
  from: number;
  to: number;
  scale: number;
  offset: number;
  anchor: number | undefined;
}

function snapshot(prop: Property, index: number): KeySnapshot {
  const copy = (eases: Ease[]) => eases.map((ease) => ({ speed: ease.speed, influence: ease.influence }));
  return {
    value: prop.keyValue(index),
    inType: prop.keyInInterpolationType(index),
    outType: prop.keyOutInterpolationType(index),
    inEase: copy(prop.keyInTemporalEase(index)),
    outEase: copy(prop.keyOutTemporalEase(index)),
    tangents: prop.isSpatial ? { in: prop.keyInSpatialTangent(index), out: prop.keyOutSpatialTangent(index) } : null,
    roving: prop.isSpatial && prop.keyRoving(index),
    continuous: prop.keyTemporalContinuous(index),
    autoBezier: prop.keyTemporalAutoBezier(index),
    label: prop.keyLabel(index),
  };
}

interface KeyTime {
  index: number;
  time: number;
}

interface Selection {
  prop: Property;
  comp: CompItem;
  tolerance: number;
  all: KeyTime[];
  inside: KeyTime[];
}

function select(entry: Input, timing: Timing): Selection {
  const target = readTarget(entry);
  const prop = resolveProperty(target, path(entry));
  const comp = targetComp(target);
  const tolerance = halfFrame(comp);
  const all = Array.from({ length: prop.numKeys }, (_, index) => ({ index: index + 1, time: prop.keyTime(index + 1) }));
  const inside = all.filter((key) => key.time >= timing.from - tolerance && key.time <= timing.to + tolerance);
  if (inside.length === 0) throw new ToolError("no_keyframes", `"${prop.name}" has no keyframes between ${timing.from}s and ${timing.to}s.`, "Call get_keyframes to see the keyframe times.");
  return { prop, comp, tolerance, all, inside };
}

function plan({ prop, comp, tolerance, all, inside }: Selection, timing: Timing, anchor: number): RetimePlan {
  const times = inside.map((key) => anchor + (key.time - anchor) * timing.scale + timing.offset);
  const before = all.filter((key) => key.index < inside[0]!.index).map((key) => key.time);
  const after = all.filter((key) => key.index > inside[inside.length - 1]!.index).map((key) => key.time);
  if ((before.length > 0 && times[0]! <= Math.max(...before) + tolerance) || (after.length > 0 && times[times.length - 1]! >= Math.min(...after) - tolerance)) {
    throw new ToolError("keyframes_would_cross", `Retiming "${prop.name}" would move keyframes onto or past keyframes outside the range.`, "Widen the range, or use a smaller offset or scale.");
  }
  if (times.some((time, index) => index > 0 && time - times[index - 1]! <= tolerance)) {
    throw new ToolError("keyframes_would_merge", `Retiming "${prop.name}" would put two keyframes within the same frame.`, "Use a larger scale.");
  }
  return { prop, comp, indices: inside.map((key) => key.index), times, snapshots: inside.map((key) => snapshot(prop, key.index)) };
}

function restore(prop: Property, index: number, key: KeySnapshot, scale: number): void {
  const scaled = (current: Ease[], saved: Ease[]) =>
    current.map((ease, dimension) => {
      ease.speed = saved[dimension]!.speed / scale;
      ease.influence = saved[dimension]!.influence;
      return ease;
    });
  prop.setTemporalEaseAtKey(index, scaled(prop.keyInTemporalEase(index), key.inEase), scaled(prop.keyOutTemporalEase(index), key.outEase));
  prop.setInterpolationTypeAtKey(index, key.inType, key.outType);
  if (key.continuous) prop.setTemporalContinuousAtKey(index, true);
  if (key.autoBezier) prop.setTemporalAutoBezierAtKey(index, true);
  if (key.tangents) prop.setSpatialTangentsAtKey(index, key.tangents.in, key.tangents.out);
  if (key.label) prop.setLabelAtKey(index, key.label);
}

function apply(retime: RetimePlan, scale: number): Record<string, unknown> {
  const { prop, comp, indices, times, snapshots } = retime;
  for (const index of [...indices].reverse()) prop.removeKey(index);
  times.forEach((time, position) => prop.setValueAtKey(prop.addKey(time), snapshots[position]!.value));
  times.forEach((time, position) => restore(prop, prop.nearestKeyIndex(time), snapshots[position]!, scale));
  times.forEach((time, position) => {
    if (snapshots[position]!.roving) prop.setRovingAtKey(prop.nearestKeyIndex(time), true);
  });
  return { path: pathOf(prop), name: prop.name, keyframes: times.map((time) => compTime(comp, time)) };
}

function timing(input: Input): Timing {
  const scale = optNum(input, "scale") ?? 1;
  const offset = optNum(input, "offset") ?? 0;
  if (scale <= 0) throw new ToolError("invalid_input", `"scale" must be greater than 0.`);
  if (scale === 1 && offset === 0) throw new ToolError("invalid_input", `Give "scale", "offset" or both.`);
  return { from: optNum(input, "from") ?? -Infinity, to: optNum(input, "to") ?? Infinity, scale, offset, anchor: optNum(input, "anchor") };
}

function changeText(input: Record<string, unknown>): string {
  const parts: string[] = [];
  if (typeof input.scale === "number" && input.scale !== 1) parts.push(`×${round(input.scale, 3)}`);
  if (typeof input.offset === "number" && input.offset !== 0) parts.push(`${input.offset > 0 ? "+" : ""}${round(input.offset, 3)}s`);
  return parts.join(", ");
}

export const retimeKeyframes: ToolDefinition = {
  name: "retime_keyframes",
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
      from: { type: "number", description: "Only keyframes at or after this time in seconds. Default the first keyframe." },
      to: { type: "number", description: "Only keyframes at or before this time in seconds. Default the last keyframe." },
      scale: { type: "number", description: "Time stretch factor; 2 makes the animation twice as long, 0.5 twice as fast. Default 1." },
      anchor: { type: "number", description: "Time in seconds that stays fixed while scaling. Defaults to the earliest keyframe in the range across all the given properties." },
      offset: { type: "number", description: "Seconds to move the keyframes after scaling; negative moves them earlier. Default 0." },
    },
    required: ["properties"],
  },
  summarize(input, t) {
    return t("tool.retime_keyframes", { count: Array.isArray(input.properties) ? input.properties.length : 0, change: changeText(input) });
  },
  describeChanges(input, t) {
    const entries = Array.isArray(input.properties) ? (input.properties as Input[]) : [];
    return entries.map((entry) => t("op.retime_keyframes", { property: propertyLabel(entry.target, entry.path), change: changeText(input) }));
  },
  execute(input) {
    return runWrite("EXPRESSIVE: retime keyframes", () => {
      const settings = timing(input);
      const selections = (list(input, "properties") as Input[]).map((entry) => select(entry, settings));
      const anchor = settings.anchor ?? Math.min(...selections.map((selection) => selection.inside[0]!.time));
      const plans = selections.map((selection) => plan(selection, settings, anchor));
      return { scale: settings.scale, offset: settings.offset, properties: plans.map((retime) => apply(retime, settings.scale)) };
    });
  },
};
