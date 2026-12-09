import type { LanguageSetting } from "../i18n";
import { EFFORTS, type Effort, type ModelOption } from "../providers/provider";

export type PermissionMode = "ask" | "bypass";

export type ActivityDisplay = "detailed" | "compact";

export interface Settings {
  model: string;
  effort: Effort;
  permissionMode: PermissionMode;
  language: LanguageSetting;
  globalInstructions: string;
  activityDisplay: ActivityDisplay;
}

export const DEFAULT_SETTINGS: Settings = {
  model: "",
  effort: "medium",
  permissionMode: "ask",
  language: "system",
  globalInstructions: "",
  activityDisplay: "compact",
};

export function effectiveEffort(model: ModelOption | null | undefined, preferred: Effort): Effort | null {
  if (!model || model.efforts.length === 0) return null;
  if (model.efforts.includes(preferred)) return preferred;
  const target = EFFORTS.indexOf(preferred);
  return [...model.efforts].sort((a, b) => Math.abs(EFFORTS.indexOf(a) - target) - Math.abs(EFFORTS.indexOf(b) - target) || EFFORTS.indexOf(a) - EFFORTS.indexOf(b))[0]!;
}
