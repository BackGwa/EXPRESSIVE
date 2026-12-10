import { findComp } from "../../ae/host";
import description from "../../prompts/tools/trace_image.md";
import { itemLabel } from "../describe";
import { num, optStr } from "../input";
import { frameForAnalysis, sourceLabel, sourceSchema } from "../read/colors";
import type { ToolDefinition } from "../types";
import { runWrite } from "./run-write";

export const traceImage: ToolDefinition = {
  name: "trace_image",
  access: "write",
  stage: "trace",
  description,
  inputSchema: {
    type: "object",
    properties: {
      source: sourceSchema,
      time: { type: "number" },
      comp_id: { type: "integer", description: "Composition that receives the new shape layer." },
      layer_name: { type: "string", description: "Name of the new shape layer." },
      colors: { type: "integer", minimum: 1, maximum: 8, description: "How many flat colors to reduce the image to; each becomes one group. 1 traces only the silhouette of the opaque area. Default 2." },
      tolerance: { type: "number", minimum: 0, description: "How far, in source pixels, an outline may stray from the pixels to stay simple. Default 1." },
      min_share: { type: "number", minimum: 0, maximum: 1, description: "Smallest patch or hole to keep, as a share of the image. Default 0.0002." },
      curves: { type: "boolean", description: "Round the outlines into curves where they turn gently. Default true." },
    },
    required: ["source", "comp_id"],
  },
  summarize(input, t) {
    return t("tool.trace_image", { source: sourceLabel(input) });
  },
  describeChanges(input, t) {
    return [t("op.trace_image", { source: sourceLabel(input), comp: itemLabel(input.comp_id) })];
  },
  execute(input) {
    return runWrite("EXPRESSIVE: inspect media", async () => {
      const comp = findComp(num(input, "comp_id"));
      return { ...(await frameForAnalysis(input)), comp_id: comp.id, layer_name: optStr(input, "layer_name") ?? "Trace" };
    });
  },
};
