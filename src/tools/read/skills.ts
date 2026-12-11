import description from "../../prompts/tools/read_skill.md";
import { loadSettings } from "../../storage/settings";
import { kindOf, readSkillFile, skillFilePath } from "../../storage/skills";
import { ToolError } from "../errors";
import { optStr, str } from "../input";
import type { ToolDefinition } from "../types";
import { runRead } from "./run-read";

export async function requireEnabledSkill(skill: string): Promise<void> {
  if ((await loadSettings()).disabledSkills.includes(skill)) throw new ToolError("skill_disabled", `The skill ${skill} is turned off.`);
}

export const readSkill: ToolDefinition = {
  name: "read_skill",
  access: "read",
  feature: "skills",
  description,
  inputSchema: {
    type: "object",
    properties: {
      skill: { type: "string", description: "Name of the skill." },
      path: { type: "string", description: "File inside the skill folder. Defaults to SKILL.md." },
    },
    required: ["skill"],
  },
  summarize(input, t) {
    return t("tool.read_skill", { skill: String(input.skill ?? "") });
  },
  execute(input) {
    return runRead(async () => {
      const skill = str(input, "skill");
      const path = optStr(input, "path") ?? "SKILL.md";
      await requireEnabledSkill(skill);
      if (kindOf(path) === "resource") return { skill, path, file: await skillFilePath(skill, path) };
      return { skill, path, text: await readSkillFile(skill, path) };
    });
  },
};
