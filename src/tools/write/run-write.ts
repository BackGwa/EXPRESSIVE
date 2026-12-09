import { inUndoGroup } from "../../ae/undo";
import { toErrorPayload } from "../errors";
import { jsonError, jsonResult, type ToolOutcome } from "../types";

export async function runWrite(undoName: string, work: () => unknown | Promise<unknown>): Promise<ToolOutcome> {
  try {
    return jsonResult(await inUndoGroup(undoName, work));
  } catch (error) {
    return jsonError(toErrorPayload(error));
  }
}
