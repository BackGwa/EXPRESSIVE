import type { MessageKey, Translate } from "../i18n";
import type { Effort } from "../providers/provider";
import { COMPACTION_RATIOS, effectiveEffort, type PermissionMode } from "../shared/settings";
import type { Controller } from "./controller";

export interface CommandOption {
  value: string;
  label: string;
  detail?: string;
  selected?: boolean;
}

export interface CommandContext {
  controller: Controller;
  t: Translate;
  language: string;
}

export interface Command {
  name: string;
  description: MessageKey;
  available?(context: CommandContext): boolean;
  prepare?(context: CommandContext): Promise<void>;
  options?(context: CommandContext): CommandOption[];
  run(context: CommandContext, value: string | null): void | Promise<void>;
}

const clear: Command = {
  name: "clear",
  description: "command.clear",
  available: ({ controller }) => !controller.agent.getState().running,
  run: ({ controller }) => controller.newChat(),
};

const model: Command = {
  name: "model",
  description: "command.model",
  options: ({ controller, t }) => {
    const { models, settings } = controller.getState();
    return models.map((option) => ({ value: option.id, label: option.label, detail: option.deprecated ? t("ui.model.deprecated") : undefined, selected: option.id === settings.model }));
  },
  run: ({ controller }, value) => {
    if (value) void controller.updateSettings({ model: value });
  },
};

const effort: Command = {
  name: "effort",
  description: "command.effort",
  available: ({ controller }) => {
    const { models, settings } = controller.getState();
    return (models.find((option) => option.id === settings.model)?.efforts.length ?? 0) > 0;
  },
  options: ({ controller, t }) => {
    const { models, settings } = controller.getState();
    const model = models.find((option) => option.id === settings.model);
    const current = effectiveEffort(model, settings.effort);
    return (model?.efforts ?? []).map((level) => ({ value: level, label: t(`effort.${level}` as MessageKey), selected: level === current }));
  },
  run: ({ controller }, value) => {
    if (value) void controller.updateSettings({ effort: value as Effort });
  },
};

export function ratioLabel(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

const autocompact: Command = {
  name: "autocompact",
  description: "command.autocompact",
  options: ({ controller }) => {
    const current = controller.getState().settings.compactionRatio;
    return COMPACTION_RATIOS.map((ratio) => ({ value: String(ratio), label: ratioLabel(ratio), selected: ratio === current }));
  },
  run: ({ controller }, value) => {
    const ratio = Number(value);
    if ((COMPACTION_RATIOS as readonly number[]).includes(ratio)) void controller.updateSettings({ compactionRatio: ratio });
  },
};

const PERMISSION_ARGUMENTS: Record<string, PermissionMode> = { approval: "ask", bypass: "bypass" };

const permission: Command = {
  name: "permission",
  description: "command.permission",
  options: ({ controller, t }) => {
    const current = controller.getState().settings.permissionMode;
    return Object.entries(PERMISSION_ARGUMENTS).map(([value, mode]) => ({ value, label: value, detail: t(`ui.mode.${mode}`), selected: mode === current }));
  },
  run: ({ controller }, value) => {
    const mode = value ? PERMISSION_ARGUMENTS[value] : undefined;
    if (mode) void controller.updateSettings({ permissionMode: mode });
  },
};

const resume: Command = {
  name: "resume",
  description: "command.resume",
  available: ({ controller }) => !controller.agent.getState().running,
  prepare: ({ controller }) => controller.refreshProject(),
  options: ({ controller, language }) => {
    const current = controller.agent.getState().session?.id;
    const projectId = controller.getState().project.id;
    return controller.getState().sessions.filter((session) => session.projectId === projectId).map((session) => ({
      value: session.id,
      label: session.title,
      detail: new Date(session.updatedAt).toLocaleDateString(language, { month: "short", day: "numeric" }),
      selected: session.id === current,
    }));
  },
  run: ({ controller }, value) => {
    const summary = controller.getState().sessions.find((session) => session.id === value);
    if (summary) void controller.openSession(summary);
  },
};

const settings: Command = {
  name: "settings",
  description: "command.settings",
  run: ({ controller }) => controller.setView("settings"),
};

const key: Command = {
  name: "key",
  description: "command.key",
  run: ({ controller }) => controller.setDialog("key"),
};

const dialogCommand = (name: "context" | "doctor"): Command => ({
  name,
  description: `command.${name}` as MessageKey,
  run: ({ controller }) => controller.setDialog(name),
});

export const COMMANDS: readonly Command[] = [clear, resume, model, effort, permission, dialogCommand("context"), autocompact, key, dialogCommand("doctor"), settings];

export function findCommand(name: string): Command | undefined {
  return COMMANDS.find((command) => command.name === name.toLowerCase());
}

export function matchOption(options: CommandOption[], query: string): CommandOption[] {
  const needle = query.trim().toLowerCase();
  return options.filter((option) => !needle || option.label.toLowerCase().includes(needle) || option.value.toLowerCase().includes(needle));
}
