import { ae } from "../ae/host";
import { inUndoGroup } from "../ae/undo";
import description from "../prompts/tools/run_script.md";
import { toErrorPayload } from "./errors";
import { str } from "./input";
import { jsonError, jsonResult, type ToolDefinition } from "./types";

const MAX_RESULT_LENGTH = 20000;

function serialize(value: unknown): unknown {
  if (value === undefined) return null;
  const seen = new WeakSet<object>();
  const text = JSON.stringify(value, (_key, item: unknown) => {
    if (item && typeof item === "object") {
      if (seen.has(item)) return "[circular]";
      seen.add(item);
    }
    if (typeof item === "function") return "[function]";
    return item;
  });
  if (text === undefined) return String(value);
  return text.length > MAX_RESULT_LENGTH ? `${text.slice(0, MAX_RESULT_LENGTH)}… [truncated]` : JSON.parse(text);
}

export const runScript: ToolDefinition = {
  name: "run_script",
  access: "write",
  feature: "script",
  description,
  inputSchema: {
    type: "object",
    properties: {
      summary: { type: "string", description: "One sentence, in the user's language, saying what the script does." },
      code: { type: "string", description: "Body of an async function receiving ae, app and project. Use return to send a JSON-serializable result back." },
    },
    required: ["summary", "code"],
  },
  summarize(input, t) {
    return t("tool.run_script", { summary: String(input.summary ?? "") });
  },
  describeChanges(input) {
    return [String(input.summary ?? ""), String(input.code ?? "")];
  },
  async execute(input) {
    try {
      const code = str(input, "code");
      const body = new Function("ae", "app", "project", `return (async () => {\n${code}\n})();`) as (...args: unknown[]) => Promise<unknown>;
      const result = await inUndoGroup("EXPRESSIVE: script", () => body(ae, ae.app, ae.app.project));
      return jsonResult({ result: serialize(result) });
    } catch (error) {
      return jsonError(toErrorPayload(error));
    }
  },
};
