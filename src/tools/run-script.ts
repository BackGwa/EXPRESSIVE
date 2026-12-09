import description from "../prompts/tools/run_script.md";
import { str } from "./input";
import { runAeScript } from "./script-runner";
import type { ToolDefinition } from "./types";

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
  execute(input) {
    return runAeScript(str(input, "code"), "EXPRESSIVE: script");
  },
};
