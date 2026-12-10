import { findComp, findItem, findLayer, isComp, layerKind } from "../../ae/host";
import { checkRegion, checkTime, defaultTime, mediaInfo, renderMediaFrame, renderMediaGrid, resolveMedia, sampleTimes, type MediaItem, type MediaSource, type Region } from "../../ae/media";
import { round } from "../../ae/time";
import { inUndoGroup } from "../../ae/undo";
import infoDescription from "../../prompts/tools/get_media_info.md";
import frameDescription from "../../prompts/tools/get_media_frame.md";
import framesDescription from "../../prompts/tools/get_media_frames.md";
import layerFrameDescription from "../../prompts/tools/get_layer_frame.md";
import { itemLabel } from "../describe";
import { ToolError, toErrorPayload } from "../errors";
import { has, list, num, obj, oneOf, optBool, optNum, str, type Input } from "../input";
import { jsonError, type JsonSchema, type ToolDefinition, type ToolOutcome } from "../types";

const sourceSchema: JsonSchema = {
  type: "object",
  description: "{\"path\": absolute file path} for a file, or {\"item_id\": n} for footage or a composition already in the project.",
  properties: { path: { type: "string" }, item_id: { type: "integer" } },
};

const cropSchema: JsonSchema = {
  type: "object",
  description: "Region of the source frame in its own pixels to enlarge.",
  properties: { x: { type: "number" }, y: { type: "number" }, width: { type: "number" }, height: { type: "number" } },
  required: ["x", "y", "width", "height"],
};

function readCrop(input: Input, item: MediaItem): Region | null {
  if (!has(input, "crop")) return null;
  const region = obj(input, "crop");
  const crop = { x: num(region, "x"), y: num(region, "y"), width: num(region, "width"), height: num(region, "height") };
  checkRegion(item, crop);
  return crop;
}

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

function timeLabel(input: Input): string {
  if (typeof input.time === "number") return String(input.time);
  const source = (input.source ?? {}) as Input;
  try {
    const item = findItem(Number(source.item_id));
    return isComp(item) ? String(round(item.time, 3)) : "0";
  } catch {
    return "0";
  }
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
      time: { type: "number", description: "Time in seconds within the source. Ignored for still images. Default the current time of a composition, 0 for footage." },
      crop: cropSchema,
      draft: { type: "boolean", description: "Render compositions at draft quality for speed. Default false." },
    },
    required: ["source"],
  },
  summarize(input, t) {
    return t(has(input, "crop") ? "tool.get_media_frame_crop" : "tool.get_media_frame", { source: sourceLabel(input), time: timeLabel(input) });
  },
  execute(input) {
    return inspect(async () => {
      const { item, imported } = resolveMedia(readSource(input));
      const time = optNum(input, "time") ?? defaultTime(item);
      checkTime(item, time);
      const crop = readCrop(input, item);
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

const LAYER_FRAME_MODES = ["only", "without"] as const;
const VIEW_LAYER_KINDS = ["camera", "light"];

export const getLayerFrame: ToolDefinition = {
  name: "get_layer_frame",
  access: "read",
  description: layerFrameDescription,
  inputSchema: {
    type: "object",
    properties: {
      comp_id: { type: "integer" },
      layer_ids: { type: "array", items: { type: "integer" }, minItems: 1, description: "Layers of this composition to show or to leave out. Leave out to draw every layer." },
      camera_id: { type: "integer", description: "Camera layer of this composition to look through instead of the active camera." },
      mode: { type: "string", enum: [...LAYER_FRAME_MODES], description: "\"only\" shows just these layers; \"without\" shows everything except them. Default \"only\"." },
      time: { type: "number", description: "Time in seconds within the composition. Default its current time." },
      crop: cropSchema,
      draft: { type: "boolean", description: "Render at draft quality for speed. Default false." },
    },
    required: ["comp_id"],
  },
  summarize(input, t) {
    return t("tool.get_layer_frame", { comp: itemLabel(input.comp_id) });
  },
  execute(input) {
    return inspect(async () => {
      const comp = findComp(num(input, "comp_id"));
      const mode = has(input, "mode") ? oneOf(input, "mode", LAYER_FRAME_MODES) : "only";
      if (!has(input, "layer_ids") && !has(input, "camera_id")) throw new ToolError("invalid_input", "Give layer_ids, camera_id or both.");
      const chosen = has(input, "layer_ids") ? list(input, "layer_ids").map((id) => findLayer(Number(id))) : [];
      const camera = has(input, "camera_id") ? findLayer(num(input, "camera_id")) : null;
      const outsider = [...chosen, ...(camera ? [camera] : [])].find((layer) => layer.containingComp.id !== comp.id);
      if (outsider) throw new ToolError("layer_not_in_comp", `Layer ${outsider.id} ("${outsider.name}") is not in "${comp.name}".`);
      if (camera && layerKind(camera) !== "camera") throw new ToolError("not_a_camera", `Layer ${camera.id} ("${camera.name}") is not a camera.`);
      const time = optNum(input, "time") ?? comp.time;
      checkTime(comp, time);
      if (camera && (time < camera.inPoint || time >= camera.outPoint)) {
        throw new ToolError("camera_not_active", `Camera "${camera.name}" does not exist at ${time}s; it runs from ${round(camera.inPoint)}s to ${round(camera.outPoint)}s.`);
      }
      const crop = readCrop(input, comp);
      const chosenIndexes = new Set(chosen.map((layer) => layer.index));
      const copy = comp.duplicate();
      try {
        for (let index = 1; index <= copy.numLayers; index++) {
          const layer = copy.layer(index);
          const kind = layerKind(layer);
          const chosenLayer = chosenIndexes.has(index);
          const unused = chosen.length > 0 && (mode === "only" ? !chosenLayer && !VIEW_LAYER_KINDS.includes(kind) : chosenLayer);
          const otherCamera = camera !== null && kind === "camera" && index !== camera.index;
          layer.locked = false;
          layer.solo = false;
          if (unused || otherCamera) layer.enabled = false;
          else if (camera && index === camera.index) layer.enabled = true;
        }
        const image = await renderMediaFrame(copy, time, crop, optBool(input, "draft") ?? false);
        return imageOutcome(image.base64, {
          comp_id: comp.id,
          name: comp.name,
          ...(chosen.length > 0 ? { mode, layers: chosen.map((layer) => ({ layer_id: layer.id, name: layer.name })) } : {}),
          ...(camera ? { camera: { layer_id: camera.id, name: camera.name } } : {}),
          time,
          crop,
          output_size: [image.width, image.height],
          source_size: [comp.width, comp.height],
        });
      } finally {
        copy.remove();
      }
    });
  },
};
