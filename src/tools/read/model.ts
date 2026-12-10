import type { storage } from "uxp";
import { findFootage } from "../../ae/host";
import { entryAt } from "../../host/files";
import description from "../../prompts/tools/get_model_info.md";
import { readModelInfo } from "../../util/gltf";
import { errorMessage } from "../../util/error";
import { itemLabel } from "../describe";
import { ToolError } from "../errors";
import { has, num, obj, str, type Input } from "../input";
import type { ToolDefinition } from "../types";
import { runRead } from "./run-read";

const uxp = require("uxp");

const MODEL_EXTENSIONS = ["glb", "gltf"];

function modelPath(input: Input): string {
  const source = obj(input, "source");
  if (has(source, "path")) return str(source, "path");
  const item = findFootage(num(source, "item_id"));
  if (!item.file) throw new ToolError("no_file", `"${item.name}" has no file behind it.`);
  return item.file;
}

export const getModelInfo: ToolDefinition = {
  name: "get_model_info",
  access: "read",
  description,
  inputSchema: {
    type: "object",
    properties: {
      source: {
        type: "object",
        description: "{\"path\": absolute file path} for a model file, or {\"item_id\": n} for a model already imported into the project.",
        properties: { path: { type: "string" }, item_id: { type: "integer" } },
      },
    },
    required: ["source"],
  },
  summarize(input, t) {
    const source = (input.source ?? {}) as Input;
    return t("tool.get_model_info", { source: typeof source.path === "string" ? (source.path.split(/[\\/]/).pop() ?? "") : itemLabel(source.item_id) });
  },
  execute(input) {
    return runRead(async () => {
      const path = modelPath(input);
      const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
      if (!MODEL_EXTENSIONS.includes(extension)) {
        throw new ToolError("unsupported_model", `Only GLB and glTF files can be read; "${path.split(/[\\/]/).pop()}" is not one.`);
      }
      const entry = await entryAt(path);
      if (!entry.isFile) throw new ToolError("not_a_file", `${path} is a folder.`);
      const bytes = (await (entry as storage.File).read({ format: uxp.storage.formats.binary })) as ArrayBuffer;
      try {
        return { path, name: entry.name, size_bytes: bytes.byteLength, ...readModelInfo(bytes) };
      } catch (error) {
        throw new ToolError("unreadable_model", `${entry.name} could not be read as a glTF model: ${errorMessage(error)}`);
      }
    });
  },
};
