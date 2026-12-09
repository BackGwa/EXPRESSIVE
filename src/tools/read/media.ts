import { checkRegion, checkTime, mediaInfo, renderMediaFrame, renderMediaGrid, resolveMedia, sampleTimes, type MediaSource, type Region } from "../../ae/media";
import { inUndoGroup } from "../../ae/undo";
import infoDescription from "../../prompts/tools/get_media_info.md";
import frameDescription from "../../prompts/tools/get_media_frame.md";
import framesDescription from "../../prompts/tools/get_media_frames.md";
import { itemLabel } from "../describe";
import { ToolError, toErrorPayload } from "../errors";
import { has, num, obj, optBool, optNum, str, type Input } from "../input";
import { jsonError, type JsonSchema, type ToolDefinition, type ToolOutcome } from "../types";

const sourceSchema: JsonSchema = {
  type: "object",
  description: "{\"path\": absolute file path} for a file, or {\"item_id\": n} for footage or a composition already in the project.",
  properties: { path: { type: "string" }, item_id: { type: "integer" } },
};

function readSource(input: Input): MediaSource {
  const source = obj(input, "source");
  if (has(source, "item_id")) return { item_id: num(source, "item_id") };
  if (has(source, "path")) return { path: str(source, "path") };
  throw new ToolError("invalid_input", `"source" must contain path or item_id.`);
}

function sourceLabel(input: Input): string {
  const source = input.source as Input | undefined;
  if (!source) return "?";
  if (typeof source.path === "string") return source.path.split(/[\\/]/).pop() ?? source.path;
  return itemLabel(source.item_id);
}

async function inspect(work: () => Promise<ToolOutcome>): Promise<ToolOutcome> {
  try {
    return await inUndoGroup("EXPRESSIVE: inspect media", work);
  } catch (error) {
    return jsonError(toErrorPayload(error));
  }
}

function imageOutcome(base64: string, details: Record<string, unknown>): ToolOutcome {
  return { content: [{ type: "image", mediaType: "image/png", base64 }, { type: "text", text: JSON.stringify(details) }], isError: false };
}

export const getMediaInfo: ToolDefinition = {
  name: "get_media_info",
  access: "read",
  description: infoDescription,
  inputSchema: { type: "object", properties: { source: sourceSchema }, required: ["source"] },
  summarize(input, t) {
    return t("tool.get_media_info", { source: sourceLabel(input) });
  },
  execute(input) {
    return inspect(async () => {
      const { item, imported } = resolveMedia(readSource(input));
      return { content: [{ type: "text", text: JSON.stringify({ ...mediaInfo(item), imported }) }], isError: false };
    });
  },
};

export const getMediaFrame: ToolDefinition = {
  name: "get_media_frame",
  access: "read",
  description: frameDescription,
  inputSchema: {
    type: "object",
    properties: {
      source: sourceSchema,
      time: { type: "number", description: "Time in seconds within the source. Ignored for still images. Default 0." },
      crop: {
        type: "object",
        description: "Region of the source frame in its own pixels to enlarge.",
        properties: { x: { type: "number" }, y: { type: "number" }, width: { type: "number" }, height: { type: "number" } },
        required: ["x", "y", "width", "height"],
      },
      draft: { type: "boolean", description: "Render compositions at draft quality for speed. Default false." },
    },
    required: ["source"],
  },
  summarize(input, t) {
    return t(has(input, "crop") ? "tool.get_media_frame_crop" : "tool.get_media_frame", { source: sourceLabel(input), time: String(input.time ?? 0) });
  },
  execute(input) {
    return inspect(async () => {
      const { item, imported } = resolveMedia(readSource(input));
      const time = optNum(input, "time") ?? 0;
      checkTime(item, time);
      let crop: Region | null = null;
      if (has(input, "crop")) {
        const region = obj(input, "crop");
        crop = { x: num(region, "x"), y: num(region, "y"), width: num(region, "width"), height: num(region, "height") };
        checkRegion(item, crop);
      }
      const image = await renderMediaFrame(item, time, crop, optBool(input, "draft") ?? false);
      return imageOutcome(image.base64, { item_id: item.id, name: item.name, time, crop, output_size: [image.width, image.height], source_size: [item.width, item.height], imported });
    });
  },
};

export const getMediaFrames: ToolDefinition = {
  name: "get_media_frames",
  access: "read",
  description: framesDescription,
  inputSchema: {
    type: "object",
    properties: {
      source: sourceSchema,
      times: { type: "array", items: { type: "number" }, maxItems: 36, description: "Exact times in seconds. Overrides start, end, interval and count." },
      start: { type: "number", description: "Range start in seconds. Default 0." },
      end: { type: "number", description: "Range end in seconds. Default the last frame." },
      interval: { type: "number", description: "Seconds between samples inside the range." },
      count: { type: "integer", minimum: 1, maximum: 36, description: "Evenly spaced samples inside the range when no interval is given. Default 9." },
      columns: { type: "integer", minimum: 1, maximum: 12, description: "Grid columns. Default close to a square." },
    },
    required: ["source"],
  },
  summarize(input, t) {
    return t("tool.get_media_frames", { source: sourceLabel(input) });
  },
  execute(input) {
    return inspect(async () => {
      const { item, imported } = resolveMedia(readSource(input));
      const times = sampleTimes(item, {
        times: Array.isArray(input.times) ? (input.times as number[]) : undefined,
        start: optNum(input, "start"),
        end: optNum(input, "end"),
        interval: optNum(input, "interval"),
        count: optNum(input, "count"),
      });
      if (times.length > 36) throw new ToolError("too_many_frames", `That selects ${times.length} frames; the limit is 36.`, "Use a longer interval or a shorter range.");
      for (const time of times) checkTime(item, time);
      const image = await renderMediaGrid(item, times, optNum(input, "columns"));
      return imageOutcome(image.base64, { item_id: item.id, name: item.name, cells: times.map((time, index) => ({ cell: index + 1, time })), output_size: [image.width, image.height], imported });
    });
  },
};
