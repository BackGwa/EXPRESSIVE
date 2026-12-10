import { checkTime, defaultTime, renderMediaFrame, resolveMedia, type MediaSource } from "../../ae/media";
import areasDescription from "../../prompts/tools/find_empty_areas.md";
import description from "../../prompts/tools/sample_colors.md";
import { itemLabel } from "../describe";
import { ToolError } from "../errors";
import { has, num, obj, optNum, str, type Input } from "../input";
import type { JsonSchema, ToolDefinition } from "../types";
import { runWrite } from "../write/run-write";

export const sourceSchema: JsonSchema = { type: "object", properties: { path: { type: "string" }, item_id: { type: "integer" } } };

export function sourceLabel(input: Input): string {
  const source = (input.source ?? {}) as Input;
  return typeof source.path === "string" ? (source.path.split(/[\\/]/).pop() ?? "") : itemLabel(source.item_id);
}

export async function frameForAnalysis(input: Input): Promise<Input> {
  const source = obj(input, "source");
  const media: MediaSource = has(source, "item_id") ? { item_id: num(source, "item_id") } : { path: str(source, "path") };
  const { item } = resolveMedia(media);
  const time = optNum(input, "time") ?? defaultTime(item);
  checkTime(item, time);
  const image = await renderMediaFrame(item, time, null, false);
  return { item_id: item.id, time, source_size: [item.width, item.height], image };
}

function isInside(area: Input, width: number, height: number): boolean {
  const x = num(area, "x");
  const y = num(area, "y");
  return x >= 0 && y >= 0 && x + (optNum(area, "width") ?? 1) <= width && y + (optNum(area, "height") ?? 1) <= height;
}

export const sampleColors: ToolDefinition = {
  name: "sample_colors",
  access: "read",
  stage: "colors",
  description,
  inputSchema: {
    type: "object",
    properties: {
      source: sourceSchema,
      time: { type: "number" },
      points: { type: "array", items: { type: "object", properties: { x: { type: "number" }, y: { type: "number" } }, required: ["x", "y"] } },
      regions: {
        type: "array",
        items: { type: "object", properties: { x: { type: "number" }, y: { type: "number" }, width: { type: "number" }, height: { type: "number" } }, required: ["x", "y", "width", "height"] },
      },
      palette: { type: "integer", minimum: 0, maximum: 12, description: "Also return this many dominant colors of the whole frame. Default 0." },
    },
    required: ["source"],
  },
  summarize(input, t) {
    return t("tool.sample_colors", { source: sourceLabel(input) });
  },
  execute(input) {
    return runWrite("EXPRESSIVE: sample colors", async () => {
      if (!Array.isArray(input.points) && !Array.isArray(input.regions) && !(optNum(input, "palette") ?? 0)) {
        throw new ToolError("invalid_input", "Give points, regions or palette.");
      }
      const frame = await frameForAnalysis(input);
      const [width, height] = frame.source_size as [number, number];
      const areas = [...((input.points ?? []) as Input[]), ...((input.regions ?? []) as Input[])];
      const outside = areas.find((area) => !isInside(area, width, height));
      if (outside) throw new ToolError("out_of_bounds", `${JSON.stringify(outside)} lies outside the ${width}x${height} frame.`);
      return frame;
    });
  },
};

export const findEmptyAreas: ToolDefinition = {
  name: "find_empty_areas",
  access: "read",
  stage: "areas",
  description: areasDescription,
  inputSchema: {
    type: "object",
    properties: {
      source: sourceSchema,
      time: { type: "number" },
      limit: { type: "integer", minimum: 1, maximum: 12, description: "Most areas to return, largest first. Default 5." },
      min_share: { type: "number", minimum: 0, maximum: 1, description: "Smallest area to report, as a share of the frame. Default 0.02." },
      tolerance: { type: "number", minimum: 0, maximum: 1, description: "How much local detail still counts as empty, from 0 to 1. Default 0.015." },
    },
    required: ["source"],
  },
  summarize(input, t) {
    return t("tool.find_empty_areas", { source: sourceLabel(input) });
  },
  execute(input) {
    return runWrite("EXPRESSIVE: find empty areas", () => frameForAnalysis(input));
  },
};
