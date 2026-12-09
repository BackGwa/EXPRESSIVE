import type { MessageKey, Translate } from "../i18n";
import type { Effort } from "../providers/provider";
import { COMPACTION_RATIOS, effectiveEffort, selectedModel, type PermissionMode } from "../shared/settings";
import type { Controller, PanelDialog } from "./controller";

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

const clearCommand: Command = {
  name: "clear",
  description: "command.clear",
  available: ({ controller }) => !controller.agent.getState().running,
  run: ({ controller }) => controller.newChat(),
};

const modelCommand: Command = {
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

const effortCommand: Command = {
  name: "effort",
  description: "command.effort",
  available: ({ controller }) => {
    const { models, settings } = controller.getState();
    return (selectedModel(models, settings)?.efforts.length ?? 0) > 0;
  },
  options: ({ controller, t }) => {
    const { models, settings } = controller.getState();
    const model = selectedModel(models, settings);
    const current = effectiveEffort(model, settings.effort);
    return (model?.efforts ?? []).map((level) => ({ value: level, label: t(`effort.${level}`), selected: level === current }));
  },
  run: ({ controller }, value) => {
    if (value) void controller.updateSettings({ effort: value as Effort });
  },
};

export function ratioLabel(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

const autocompactCommand: Command = {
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

const permissionCommand: Command = {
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

const resumeCommand: Command = {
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

const settingsCommand: Command = {
  name: "settings",
  description: "command.settings",
  run: ({ controller }) => controller.setView("settings"),
};

const dialogCommand = (name: PanelDialog): Command => ({
  name,
  description: `command.${name}`,
  run: ({ controller }) => controller.setDialog(name),
});

export const COMMANDS: readonly Command[] = [clearCommand, resumeCommand, modelCommand, effortCommand, permissionCommand, dialogCommand("context"), autocompactCommand, dialogCommand("key"), dialogCommand("doctor"), settingsCommand];

export function findCommand(name: string): Command | undefined {
  return COMMANDS.find((command) => command.name === name.toLowerCase());
}

export function matchOptions(options: CommandOption[], query: string): CommandOption[] {
  const needle = query.trim().toLowerCase();
  return options.filter((option) => !needle || option.label.toLowerCase().includes(needle) || option.value.toLowerCase().includes(needle));
}
