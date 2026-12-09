import { ae } from "../ae/host";
import { inUndoGroup } from "../ae/undo";
import { toErrorPayload } from "./errors";
import { jsonError, jsonResult, type ToolOutcome } from "./types";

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

export async function runAeScript(code: string, undoName: string, inputs: Record<string, unknown> = {}): Promise<ToolOutcome> {
  try {
    const names = ["ae", "app", "project", ...Object.keys(inputs)];
    const body = new Function(...names, `return (async () => {\n${code}\n})();`) as (...args: unknown[]) => Promise<unknown>;
    const result = await inUndoGroup(undoName, () => body(ae, ae.app, ae.app.project, ...Object.values(inputs)));
    return jsonResult({ result: serialize(result) });
  } catch (error) {
    return jsonError(toErrorPayload(error));
  }
}
