import { pathOf, resolveProperty, targetComp } from "../../ae/paths";
import { toJson, valueType } from "../../ae/values";
import { compTime, round } from "../../ae/time";
import description from "../../prompts/tools/sample_property.md";
import { propertyLabel } from "../describe";
import { ToolError } from "../errors";
import { optBool, optNum, path } from "../input";
import type { ToolDefinition } from "../types";
import { readTarget } from "./properties";
import { runRead } from "./run-read";

const MAX_SAMPLES = 300;

function magnitude(a: unknown, b: unknown): number | null {
  if (typeof a === "number" && typeof b === "number") return Math.abs(b - a);
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
    return Math.sqrt(a.reduce((sum: number, value, index) => sum + ((b[index] as number) - (value as number)) ** 2, 0));
  }
  return null;
}

export const sampleProperty: ToolDefinition = {
  name: "sample_property",
  access: "read",
  description,
  inputSchema: {
    type: "object",
    properties: {
      target: { type: "object", properties: { layer_id: { type: "integer" }, comp_id: { type: "integer" } } },
      path: { type: "array", items: { type: ["string", "integer"] } },
      from: { type: "number" },
      to: { type: "number" },
      step: { type: "number", description: "Seconds between samples. Defaults to one frame." },
      count: { type: "integer", minimum: 2, maximum: MAX_SAMPLES, description: "Number of evenly spaced samples, used instead of step." },
      pre_expression: { type: "boolean", description: "Sample keyframed values without the expression. Default false." },
    },
    required: ["target", "path"],
  },
  summarize(input, t) {
    return t("tool.sample_property", { property: propertyLabel(input.target, input.path) });
  },
  execute(input) {
    return runRead(() => {
      const target = readTarget(input);
      const prop = resolveProperty(target, path(input));
      const type = valueType(prop);
      if (type === "custom" || type === "none" || type === "text_document" || type === "marker") {
        throw new ToolError("not_sampleable", `"${prop.name}" holds ${type} values, which cannot be sampled over time.`);
      }
      const comp = targetComp(target);
      const from = optNum(input, "from") ?? 0;
      const to = optNum(input, "to") ?? comp.duration;
      if (to <= from) throw new ToolError("invalid_range", `"to" must be greater than "from".`);
      const count = optNum(input, "count");
      const step = count ? (to - from) / (count - 1) : (optNum(input, "step") ?? comp.frameDuration);
      if ((to - from) / step + 1 > MAX_SAMPLES) {
        throw new ToolError("too_many_samples", `That range produces more than ${MAX_SAMPLES} samples.`, "Use a larger step, a smaller range, or count.");
      }
      const preExpression = optBool(input, "pre_expression") ?? false;
      const samples: Array<Record<string, unknown>> = [];
      let previous: unknown = null;
      for (let time = from; time <= to + 1e-9; time += step) {
        const value = toJson(prop, prop.valueAtTime(time, preExpression));
        const distance = previous === null ? null : magnitude(previous, value);
        samples.push({ ...compTime(comp, time), value, ...(distance === null ? {} : { speed: round(distance / step, 3) }) });
        previous = value;
      }
      return { path: pathOf(prop), name: prop.name, value_type: type, step: round(step, 4), samples };
    });
  },
};
