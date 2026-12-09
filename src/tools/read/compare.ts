import { checkTime, defaultTime, renderMediaFrame, resolveMedia, type MediaSource } from "../../ae/media";
import { inUndoGroup } from "../../ae/undo";
import description from "../../prompts/tools/compare_frames.md";
import { itemLabel } from "../describe";
import { ToolError, toErrorPayload } from "../errors";
import { has, num, obj, optNum, str, type Input } from "../input";
import { jsonError, jsonResult, type JsonSchema, type ToolDefinition } from "../types";

const frameSchema: JsonSchema = {
  type: "object",
  description: "{\"item_id\": composition or footage, \"time\": seconds} or {\"path\": image or video file, \"time\": seconds}. time defaults to the current time of a composition and to 0 for footage.",
  properties: { item_id: { type: "integer" }, path: { type: "string" }, time: { type: "number" } },
};

function sourceLabel(value: unknown): string {
  const source = (value ?? {}) as Record<string, unknown>;
  const name = typeof source.path === "string" ? source.path.split(/[\\/]/).pop() ?? "" : itemLabel(source.item_id);
  return typeof source.time === "number" ? `${name} ${source.time}s` : name;
}

async function render(source: Input) {
  const media: MediaSource = has(source, "item_id") ? { item_id: num(source, "item_id") } : { path: str(source, "path") };
  const { item } = resolveMedia(media);
  const time = optNum(source, "time") ?? defaultTime(item);
  checkTime(item, time);
  const image = await renderMediaFrame(item, time, null, false);
  return { item, time, image };
}

export const compareFrames: ToolDefinition = {
  name: "compare_frames",
  access: "read",
  stage: "compare",
  description,
  inputSchema: {
    type: "object",
    properties: {
      a: frameSchema,
      b: frameSchema,
      threshold: { type: "number", minimum: 0, maximum: 1, description: "Smallest per-channel difference, from 0 to 1, that counts as a change. Default 0.04." },
      show_image: { type: "boolean", description: "Return an image that marks the changed pixels. Default true." },
    },
    required: ["a", "b"],
  },
  summarize(input, t) {
    return t("tool.compare_frames", { a: sourceLabel(input.a), b: sourceLabel(input.b) });
  },
  async execute(input) {
    try {
      return await inUndoGroup("EXPRESSIVE: compare frames", async () => {
        const a = await render(obj(input, "a"));
        const b = await render(obj(input, "b"));
        if (a.item.width !== b.item.width || a.item.height !== b.item.height) {
          throw new ToolError("size_mismatch", `The frames have different sizes: ${a.item.width}x${a.item.height} and ${b.item.width}x${b.item.height}.`);
        }
        const describe = (frame: typeof a) => ({ item_id: frame.item.id, name: frame.item.name, time: frame.time });
        return jsonResult({ a_source: describe(a), b_source: describe(b), source_size: [a.item.width, a.item.height], a: a.image, b: b.image });
      });
    } catch (error) {
      return jsonError(toErrorPayload(error));
    }
  },
};
