import description from "../prompts/tools/ask_user.md";
import type { ToolDefinition } from "./types";

export interface Question {
  question: string;
  header: string;
  options: Array<{ label: string; description: string }>;
  multi_select: boolean;
}

export interface Answer {
  question: string;
  selected: string[];
  text?: string;
}

export function readQuestions(input: Record<string, unknown>): Question[] {
  const questions = Array.isArray(input.questions) ? input.questions : [];
  return questions.slice(0, 4).map((entry) => {
    const question = (entry ?? {}) as Record<string, unknown>;
    const options = Array.isArray(question.options) ? question.options : [];
    return {
      question: String(question.question ?? ""),
      header: String(question.header ?? ""),
      options: options.slice(0, 4).map((option) => {
        const fields = (option ?? {}) as Record<string, unknown>;
        return { label: String(fields.label ?? ""), description: String(fields.description ?? "") };
      }),
      multi_select: question.multi_select === true,
    };
  });
}

export const askUser: ToolDefinition = {
  name: "ask_user",
  access: "interaction",
  description,
  inputSchema: {
    type: "object",
    properties: {
      questions: {
        type: "array",
        minItems: 1,
        maxItems: 4,
        items: {
          type: "object",
          properties: {
            question: { type: "string", description: "The full question, in the user's language." },
            header: { type: "string", description: "A label of at most three words." },
            options: {
              type: "array",
              minItems: 2,
              maxItems: 4,
              items: {
                type: "object",
                properties: { label: { type: "string" }, description: { type: "string" } },
                required: ["label", "description"],
              },
            },
            multi_select: { type: "boolean" },
          },
          required: ["question", "header", "options"],
        },
      },
    },
    required: ["questions"],
  },
  summarize(_input, t) {
    return t("tool.ask_user");
  },
};
