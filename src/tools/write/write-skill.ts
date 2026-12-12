import type { storage } from "uxp";
import { entryAt } from "../../host/files";
import description from "../../prompts/tools/write_skill.md";
import { createSkill, type NewSkillFile } from "../../storage/skills";
import { toErrorPayload, ToolError } from "../errors";
import { list, str } from "../input";
import { jsonError, jsonResult, type ToolDefinition } from "../types";

interface FileInput {
  path: string;
  text?: string;
  source?: string;
}

function fileInputs(input: Record<string, unknown>): FileInput[] {
  if (input.files === undefined) return [];
  return list(input, "files").map((item) => {
    const file = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const path = str(file, "path");
    const hasText = typeof file.text === "string";
    const hasSource = typeof file.source === "string";
    if (hasText === hasSource) throw new ToolError("invalid_file", `The file ${path} needs either text or source, not both.`);
    return hasText ? { path, text: file.text as string } : { path, source: file.source as string };
  });
}

async function resolve(file: FileInput): Promise<NewSkillFile> {
  if (file.text !== undefined) return { path: file.path, text: file.text };
  const entry = await entryAt(file.source!);
  if (!entry.isFile) throw new ToolError("not_a_file", `${file.source} is a folder, not a file.`);
  return { path: file.path, source: entry as storage.File };
}

export const writeSkill: ToolDefinition = {
  name: "write_skill",
  access: "write",
  description,
  inputSchema: {
    type: "object",
    properties: {
      name: { type: "string", description: "Name of the new skill: lowercase letters, numbers and hyphens, up to 64 characters." },
      description: { type: "string", description: "When the skill applies." },
      instructions: { type: "string", description: "Body of SKILL.md." },
      files: {
        type: "array",
        description: "Other files of the skill. Each has path and either text or source.",
        items: {
          type: "object",
          properties: {
            path: { type: "string", description: "Path inside the skill folder, such as scripts/apply.js or references/palette.png." },
            text: { type: "string", description: "Content to write." },
            source: { type: "string", description: "Absolute path of a file on disk to copy." },
          },
          required: ["path"],
        },
      },
    },
    required: ["name", "description", "instructions"],
  },
  summarize(input, t) {
    return t("tool.write_skill", { skill: String(input.name ?? "") });
  },
  describeChanges(input, t) {
    const files = Array.isArray(input.files) ? (input.files as Array<Record<string, unknown>>) : [];
    return [
      t("op.write_skill", { skill: String(input.name ?? "") }),
      String(input.description ?? ""),
      "SKILL.md",
      ...files.map((file) => (typeof file.source === "string" ? `${String(file.path ?? "")} ← ${file.source}` : String(file.path ?? ""))),
    ];
  },
  async execute(input) {
    try {
      const files = await Promise.all(fileInputs(input).map(resolve));
      const skill = await createSkill(str(input, "name"), str(input, "description"), str(input, "instructions"), files);
      return jsonResult({ created: skill.name, files: skill.files });
    } catch (error) {
      return jsonError(toErrorPayload(error));
    }
  },
};
