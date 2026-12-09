import type { ContextSnapshot } from "../ae/context";
import type { Attachment, ContextChips, TranscriptItem } from "../agent/transcript";
import type { Language } from "../i18n";
import type { HistoryEntry, ToolSpec } from "../providers/provider";
import type { ToolAccess, ToolOutcome, ToolStage } from "../tools/types";
import type { Effort } from "../providers/provider";
import type { Settings } from "./settings";

export interface HostTool extends ToolSpec {
  access: ToolAccess;
  stage?: ToolStage;
}

export interface HostTheme {
  background: string;
  text: string;
  textSecondary: string;
  border: string;
  accent: string;
  accentHover: string;
}

export interface CapturedContext {
  text: string;
  chips: ContextChips;
}

export interface ProjectInfo {
  id: string | null;
  name: string;
}

export interface SessionSummary {
  id: string;
  title: string;
  updatedAt: number;
}

export type EnvironmentValues = Record<string, string>;

export interface StorageCheck {
  data: string | null;
  output: string | null;
  outputPath: string;
}

export interface MentionItem {
  kind: "layer" | "composition" | "footage";
  id: number;
  name: string;
  detail: string;
  group: string;
  reference: string;
}

export interface MemoryFile {
  path: string;
  modified: number;
}

export interface SessionUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  requests: number;
}

export interface SessionRecord {
  id: string;
  projectId: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  providerId: string;
  model: string;
  effort: Effort;
  systemPrompt: string;
  tools: ToolSpec[];
  baseInstructions: string | null;
  appliedInstructions: string | null;
  baseEnvironment: EnvironmentValues | null;
  appliedEnvironment: EnvironmentValues | null;
  history: HistoryEntry[];
  transcript: TranscriptItem[];
  contextTokens: number;
  usage?: SessionUsage;
}

export interface HostApi {
  hello(): { locale: string; tools: HostTool[]; theme: HostTheme };
  theme(): HostTheme;
  captureContext(): CapturedContext | null;
  contextSnapshot(): ContextSnapshot;
  checkStorage(): StorageCheck;
  captureEnvironment(): EnvironmentValues;
  listMentionables(query: string): MentionItem[];
  describeTool(params: { name: string; input: Record<string, unknown>; language: Language }): { summary: string; changes: string[] };
  runTool(params: { name: string; input: Record<string, unknown> }): ToolOutcome;
  loadSettings(): Settings;
  saveSettings(settings: Settings): void;
  loadApiKey(): string | null;
  saveApiKey(key: string): void;
  removeApiKey(): void;
  readProject(): ProjectInfo;
  ensureProjectId(): string;
  listSessions(projectId: string): SessionSummary[];
  loadSession(params: { projectId: string; id: string }): SessionRecord | null;
  saveSession(session: SessionRecord): void;
  deleteSession(params: { projectId: string; id: string }): void;
  pickFiles(): Attachment[];
  listMemory(): MemoryFile[];
  readMemory(path: string): string;
  saveMemory(params: { path: string; text: string }): void;
  deleteMemory(path: string): void;
}

export type HostMethod = keyof HostApi;
export type HostParams<M extends HostMethod> = Parameters<HostApi[M]> extends [infer P] ? P : undefined;
export type HostResult<M extends HostMethod> = ReturnType<HostApi[M]>;

export type HostRequest = { kind: "request"; id: number; method: HostMethod; params: unknown };
export type HostResponse = { kind: "response"; id: number; ok: true; result: unknown } | { kind: "response"; id: number; ok: false; error: string };
export type HostEvent = { kind: "event"; name: "panel_shown" };
