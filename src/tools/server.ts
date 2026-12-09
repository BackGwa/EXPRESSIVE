import type { Translate } from "../i18n";

export const SERVER_TOOL_SUMMARIES: Record<string, (input: Record<string, unknown>, t: Translate) => string> = {
  web_search: (input, t) => t("tool.web_search", { query: String(input.query ?? "") }),
  web_fetch: (input, t) => t("tool.web_fetch", { url: String(input.url ?? "") }),
  code_execution: (_input, t) => t("tool.code_execution"),
};
