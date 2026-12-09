import { toErrorPayload } from "../errors";
import { jsonError, jsonResult, type ToolOutcome } from "../types";

export async function runRead(work: () => unknown | Promise<unknown>): Promise<ToolOutcome> {
  try {
    return jsonResult(await work());
  } catch (error) {
    return jsonError(toErrorPayload(error));
  }
}
