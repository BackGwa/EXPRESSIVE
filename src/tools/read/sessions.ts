import type { TranscriptItem } from "../../agent/transcript";
import listDescription from "../../prompts/tools/list_sessions.md";
import readDescription from "../../prompts/tools/read_session.md";
import searchDescription from "../../prompts/tools/search_sessions.md";
import type { SessionRecord } from "../../shared/protocol";
import { readProjectId } from "../../storage/project-meta";
import { activeSessionId, listAllSessions, loadSession } from "../../storage/sessions";
import type { SessionSearchResult, SessionSummary } from "../../shared/protocol";
import { ToolError } from "../errors";
import { optNum, optStr, str } from "../input";
import type { ToolDefinition } from "../types";
import { runRead } from "./run-read";

const DEFAULT_READ_COUNT = 24;
const MESSAGE_LIMIT = 4000;
const SEARCH_LIMIT = 30;
const EXCERPT_RADIUS = 80;
const UI_EXCERPT_RADIUS = 24;

interface SessionMessage {
  role: "user" | "assistant";
  text: string;
}

function messagesOf(transcript: TranscriptItem[]): SessionMessage[] {
  const messages: SessionMessage[] = [];
  const append = (line: string) => {
    const last = messages[messages.length - 1];
    if (last?.role === "assistant") last.text = last.text ? `${last.text}\n${line}` : line;
    else messages.push({ role: "assistant", text: line });
  };
  for (const item of transcript) {
    if (item.kind === "user") messages.push({ role: "user", text: item.text });
    else if (item.kind === "text" && item.text.trim()) append(item.text.trim());
    else if (item.kind === "tool") append(`[tool] ${item.summary}${item.status === "done" ? "" : ` (${item.status})`}`);
  }
  return messages;
}

async function requireSession(id: string): Promise<{ summary: SessionSummary; session: SessionRecord }> {
  const summary = (await listAllSessions()).find((entry) => entry.id === id);
  const session = summary ? await loadSession(summary.projectId, id) : null;
  if (!summary || !session) throw new ToolError("session_not_found", `There is no conversation ${id}.`, "Call list_sessions to see the saved conversations.");
  return { summary, session };
}

function projectOf(summary: SessionSummary, currentProject: string | null) {
  return { project: summary.projectName ?? "Untitled project", ...(summary.projectId === currentProject ? { current_project: true } : {}) };
}

function excerpt(text: string, at: number, length: number, radius = EXCERPT_RADIUS): string {
  const start = Math.max(0, at - radius);
  const end = Math.min(text.length, at + length + radius);
  return `${start > 0 ? "…" : ""}${text.slice(start, end).replace(/\s+/g, " ")}${end < text.length ? "…" : ""}`;
}

export async function findSessions(query: string, limit: number): Promise<SessionSearchResult[]> {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const results: SessionSearchResult[] = [];
  for (const summary of await listAllSessions()) {
    if (results.length === limit) break;
    if (summary.title.toLowerCase().includes(needle)) {
      results.push({ session: summary, excerpt: null });
      continue;
    }
    const session = await loadSession(summary.projectId, summary.id);
    const message = session ? messagesOf(session.transcript).find((entry) => entry.text.toLowerCase().includes(needle)) : undefined;
    if (message) results.push({ session: summary, excerpt: excerpt(message.text, message.text.toLowerCase().indexOf(needle), needle.length, UI_EXCERPT_RADIUS) });
  }
  return results;
}

export const listSessionsTool: ToolDefinition = {
  name: "list_sessions",
  access: "read",
  feature: "sessions",
  description: listDescription,
  inputSchema: { type: "object", properties: {} },
  summarize(_input, t) {
    return t("tool.list_sessions");
  },
  execute() {
    return runRead(async () => {
      const currentProject = readProjectId();
      const sessions = [];
      for (const summary of await listAllSessions()) {
        const session = await loadSession(summary.projectId, summary.id);
        if (!session) continue;
        sessions.push({
          session_id: session.id,
          title: session.title,
          ...projectOf(summary, currentProject),
          created_at: new Date(session.createdAt).toISOString(),
          updated_at: new Date(session.updatedAt).toISOString(),
          total_messages: messagesOf(session.transcript).length,
          ...(session.id === activeSessionId() ? { current: true } : {}),
        });
      }
      return { sessions };
    });
  },
};

export const searchSessions: ToolDefinition = {
  name: "search_sessions",
  access: "read",
  feature: "sessions",
  description: searchDescription,
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string" },
      session_id: { type: "string", description: "Search only this conversation." },
    },
    required: ["query"],
  },
  summarize(input, t) {
    return t("tool.search_sessions", { query: String(input.query ?? "") });
  },
  execute(input) {
    return runRead(async () => {
      const query = str(input, "query").trim();
      if (!query) throw new ToolError("empty_query", "The query is empty.");
      const currentProject = readProjectId();
      const only = optStr(input, "session_id");
      const summaries = only ? [(await requireSession(only)).summary] : await listAllSessions();
      const needle = query.toLowerCase();
      const matches = [];
      let truncated = false;
      for (const summary of summaries) {
        const session = await loadSession(summary.projectId, summary.id);
        if (!session) continue;
        const messages = messagesOf(session.transcript);
        for (const [index, message] of messages.entries()) {
          const at = message.text.toLowerCase().indexOf(needle);
          if (at < 0) continue;
          if (matches.length === SEARCH_LIMIT) {
            truncated = true;
            break;
          }
          matches.push({
            session_id: session.id,
            title: session.title,
            ...projectOf(summary, currentProject),
            index: index + 1,
            total_messages: messages.length,
            role: message.role,
            excerpt: excerpt(message.text, at, query.length),
          });
        }
        if (truncated) break;
      }
      return { query, matches, ...(truncated ? { truncated: true } : {}) };
    });
  },
};

export const readSession: ToolDefinition = {
  name: "read_session",
  access: "read",
  feature: "sessions",
  description: readDescription,
  inputSchema: {
    type: "object",
    properties: {
      session_id: { type: "string" },
      from: { type: "integer", minimum: 1, description: "First message index, counted from 1." },
      to: { type: "integer", minimum: 1, description: "Last message index, included." },
    },
    required: ["session_id"],
  },
  summarize(_input, t) {
    return t("tool.read_session");
  },
  execute(input) {
    return runRead(async () => {
      const { summary, session } = await requireSession(str(input, "session_id"));
      const messages = messagesOf(session.transcript);
      const total = messages.length;
      const requestedFrom = optNum(input, "from");
      const requestedTo = optNum(input, "to");
      const to = Math.min(total, requestedTo ?? total);
      const from = Math.max(1, requestedFrom ?? (requestedTo !== undefined ? to - DEFAULT_READ_COUNT + 1 : total - DEFAULT_READ_COUNT + 1));
      if (total > 0 && from > to) throw new ToolError("invalid_range", `The range ${from} to ${to} is empty; the conversation has ${total} messages.`);
      return {
        session_id: session.id,
        title: session.title,
        ...projectOf(summary, readProjectId()),
        total_messages: total,
        from: total === 0 ? 0 : from,
        to,
        messages: messages.slice(from - 1, to).map((message, offset) => ({
          index: from + offset,
          role: message.role,
          text: message.text.length > MESSAGE_LIMIT ? `${message.text.slice(0, MESSAGE_LIMIT)}…` : message.text,
          ...(message.text.length > MESSAGE_LIMIT ? { truncated: true } : {}),
        })),
      };
    });
  },
};
