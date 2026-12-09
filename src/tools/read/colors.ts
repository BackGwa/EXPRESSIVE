import { checkTime, renderMediaFrame, resolveMedia, type MediaSource } from "../../ae/media";
import { inUndoGroup } from "../../ae/undo";
import description from "../../prompts/tools/sample_colors.md";
import { itemLabel } from "../describe";
import { ToolError, toErrorPayload } from "../errors";
import { has, num, obj, optNum, str } from "../input";
import { jsonError, jsonResult, type ToolDefinition } from "../types";

export const sampleColors: ToolDefinition = {
  name: "sample_colors",
  access: "read",
  stage: "colors",
  description,
  inputSchema: {
    type: "object",
    properties: {
      source: { type: "object", properties: { path: { type: "string" }, item_id: { type: "integer" } } },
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
    const source = (input.source ?? {}) as Record<string, unknown>;
    const label = typeof source.path === "string" ? source.path.split(/[\\/]/).pop() ?? "" : itemLabel(source.item_id);
    return t("tool.sample_colors", { source: label });
  },
  async execute(input) {
    try {
      return await inUndoGroup("EXPRESSIVE: sample colors", async () => {
        const source = obj(input, "source");
        const media: MediaSource = has(source, "item_id") ? { item_id: num(source, "item_id") } : { path: str(source, "path") };
        const { item } = resolveMedia(media);
        const time = optNum(input, "time") ?? 0;
        checkTime(item, time);
        if (!Array.isArray(input.points) && !Array.isArray(input.regions) && !(optNum(input, "palette") ?? 0)) {
          throw new ToolError("invalid_input", "Give points, regions or palette.");
        }
        const image = await renderMediaFrame(item, time, null, false);
        return jsonResult({ item_id: item.id, time, source_size: [item.width, item.height], image: { base64: image.base64, width: image.width, height: image.height } });
      });
    } catch (error) {
      return jsonError(toErrorPayload(error));
    }
  },
};
