import type { LanguageSetting } from "../i18n";
import { EFFORTS, type Effort, type ModelOption } from "../providers/provider";

export type PermissionMode = "ask" | "bypass";

export type ActivityDisplay = "detailed" | "compact";

export type ThemeSetting = "system" | "light" | "dark";

export type TextSize = "default" | "large";

export type SendKey = "enter" | "modEnter";

export interface ConnectorConfig {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
}

export interface Settings {
  model: string;
  effort: Effort;
  compactionRatio: number;
  memoryEnabled: boolean;
  sessionReference: boolean;
  webAccess: boolean;
  rendering: boolean;
  scriptExecution: boolean;
  permissionMode: PermissionMode;
  language: LanguageSetting;
  theme: ThemeSetting;
  textSize: TextSize;
  sendKey: SendKey;
  globalInstructions: string;
  activityDisplay: ActivityDisplay;
  connectors: ConnectorConfig[];
  disabledSkills: string[];
  collapsedProjects: string[];
}

export const DEFAULT_SETTINGS: Settings = {
  model: "",
  effort: "medium",
  compactionRatio: 0.5,
  memoryEnabled: true,
  sessionReference: true,
  webAccess: false,
  rendering: false,
  scriptExecution: false,
  permissionMode: "ask",
  language: "system",
  theme: "system",
  textSize: "default",
  sendKey: "enter",
  globalInstructions: "",
  activityDisplay: "compact",
  connectors: [],
  disabledSkills: [],
  collapsedProjects: [],
};

export const COMPACTION_RATIOS = [0.5, 0.7, 0.9] as const;
const MINIMUM_TRIGGER = 50000;

export function compactionTrigger(model: ModelOption | null | undefined, ratio: number): number | null {
  if (!model?.compaction || !model.contextWindow) return null;
  return Math.max(MINIMUM_TRIGGER, Math.floor(model.contextWindow * ratio));
}

export function effectiveEffort(model: ModelOption | null | undefined, preferred: Effort): Effort | null {
  if (!model || model.efforts.length === 0) return null;
  if (model.efforts.includes(preferred)) return preferred;
  const target = EFFORTS.indexOf(preferred);
  return [...model.efforts].sort((a, b) => Math.abs(EFFORTS.indexOf(a) - target) - Math.abs(EFFORTS.indexOf(b) - target) || EFFORTS.indexOf(a) - EFFORTS.indexOf(b))[0]!;
}
