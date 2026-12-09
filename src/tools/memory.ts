import description from "../prompts/tools/memory.md";
import { createMemory, deleteMemory, insertIntoMemory, MemoryError, renameMemory, replaceInMemory, viewMemory } from "../storage/memory";
import type { MessageKey } from "../i18n";
import { num, str, type Input } from "./input";
import type { ToolDefinition, ToolOutcome } from "./types";

const COMMANDS = ["view", "create", "str_replace", "insert", "delete", "rename"] as const;

function run(input: Input): Promise<string> {
  switch (input.command) {
    case "view":
      return viewMemory(str(input, "path"), Array.isArray(input.view_range) ? input.view_range.map(Number) : undefined);
    case "create":
      return createMemory(str(input, "path"), str(input, "file_text"));
    case "str_replace":
      return replaceInMemory(str(input, "path"), str(input, "old_str"), typeof input.new_str === "string" ? input.new_str : "");
    case "insert":
      return insertIntoMemory(str(input, "path"), num(input, "insert_line"), str(input, "insert_text"));
    case "delete":
      return deleteMemory(str(input, "path"));
    case "rename":
      return renameMemory(str(input, "old_path"), str(input, "new_path"));
    default:
      throw new MemoryError(`Unknown command ${String(input.command)}. Use one of: ${COMMANDS.join(", ")}.`);
  }
}

export const memory: ToolDefinition = {
  name: "memory",
  access: "memory",
  native: "memory",
  description,
  inputSchema: {
    type: "object",
    properties: {
      command: { type: "string", enum: [...COMMANDS] },
      path: { type: "string" },
      view_range: { type: "array", items: { type: "integer" } },
      file_text: { type: "string" },
      old_str: { type: "string" },
      new_str: { type: "string" },
      insert_line: { type: "integer" },
      insert_text: { type: "string" },
      old_path: { type: "string" },
      new_path: { type: "string" },
    },
    required: ["command"],
  },
  summarize(input, t) {
    const command = COMMANDS.includes(input.command as (typeof COMMANDS)[number]) ? String(input.command) : "view";
    return t(`tool.memory.${command}` as MessageKey, { path: String(input.path ?? input.old_path ?? "") });
  },
  async execute(input): Promise<ToolOutcome> {
    try {
      return { content: [{ type: "text", text: await run(input) }], isError: false };
    } catch (error) {
      return { content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }], isError: true };
    }
  },
};
