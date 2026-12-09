import type { LanguageSetting } from "../i18n";
import type { Effort } from "../providers/provider";

export type PermissionMode = "ask" | "bypass";

export type EffortSetting = Effort | "default";

export type ActivityDisplay = "detailed" | "compact";

export interface Settings {
  model: string;
  effort: EffortSetting;
  permissionMode: PermissionMode;
  language: LanguageSetting;
  globalInstructions: string;
  activityDisplay: ActivityDisplay;
}

export const DEFAULT_SETTINGS: Settings = {
  model: "",
  effort: "default",
  permissionMode: "ask",
  language: "system",
  globalInstructions: "",
  activityDisplay: "compact",
};
