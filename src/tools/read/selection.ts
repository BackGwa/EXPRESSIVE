import { captureContext } from "../../ae/context";
import description from "../../prompts/tools/get_selection.md";
import type { ToolDefinition } from "../types";
import { runRead } from "./run-read";

export const getSelection: ToolDefinition = {
  name: "get_selection",
  access: "read",
  description,
  inputSchema: { type: "object", properties: {} },
  summarize(_input, t) {
    return t("tool.get_selection");
  },
  execute() {
    return runRead(() => captureContext());
  },
};
