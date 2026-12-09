import { useEffect, useRef, useState } from "react";
import type { MessageKey } from "../../i18n";
import type { ModelOption } from "../../providers/provider";
import type { EffortSetting } from "../../shared/settings";
import { Icon } from "./icons";
import { usePresence } from "./presence";
import { Pressable } from "./Pressable";
import { useAppState, useController, useT } from "./store";

type View = "main" | "effort" | "more";

function splitModels(models: ModelOption[]): { primary: ModelOption[]; more: ModelOption[] } {
  const lines = new Set<string>();
  const primary: ModelOption[] = [];
  const more: ModelOption[] = [];
  for (const model of models) {
    if (model.line && !lines.has(model.line)) {
      lines.add(model.line);
      primary.push(model);
    } else {
      more.push(model);
    }
  }
  return { primary, more };
}

export function ModelMenu() {
  const t = useT();
  const controller = useController();
  const app = useAppState();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("main");
  const root = useRef<HTMLDivElement>(null);
  const menu = usePresence(open);
  const model = app.models.find((option) => option.id === app.settings.model) ?? null;
  const { primary, more } = splitModels(app.models);
  const effortLabel = (effort: EffortSetting) => t(`effort.${effort}` as MessageKey);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const toggle = () => {
    setView("main");
    setOpen(!open);
  };
  const chooseModel = (id: string) => {
    setOpen(false);
    void controller.updateSettings({ model: id });
  };
  const chooseEffort = (effort: EffortSetting) => {
    setOpen(false);
    void controller.updateSettings({ effort });
  };

  const modelRow = (option: ModelOption) => (
    <Pressable key={option.id} className={`dropdown-item${option.id === model?.id ? " is-selected" : ""}`} onPress={() => chooseModel(option.id)}>
      <span>{option.label}</span>
      {option.id === model?.id && <Icon name="check" size={12} />}
    </Pressable>
  );
  const back = (label: string) => (
    <Pressable className="dropdown-item dropdown-back" onPress={() => setView("main")}>
      <Icon name="back" size={12} />
      <span className="grow">{label}</span>
    </Pressable>
  );
  const showEffort = model !== null && model.efforts.length > 0;

  return (
    <div ref={root} className="dropdown">
      <Pressable className="dropdown-trigger" onPress={toggle}>
        <span>{model?.label ?? ""}</span>
        {showEffort && app.settings.effort !== "default" && <span className="dropdown-trigger-value">{effortLabel(app.settings.effort)}</span>}
        <Icon name="chevronDown" size={12} />
      </Pressable>
      {menu.mounted && (
        <div className={`dropdown-menu dropdown-up model-menu${menu.visible ? " is-open" : ""}`}>
          {view === "main" && (
            <>
              {primary.map(modelRow)}
              {(showEffort || more.length > 0) && <div className="dropdown-separator" />}
              {showEffort && (
                <Pressable className="dropdown-item" onPress={() => setView("effort")}>
                  <span className="grow">{t("ui.effort")}</span>
                  <span className="dropdown-item-value">{effortLabel(app.settings.effort)}</span>
                  <Icon name="chevronRight" size={12} />
                </Pressable>
              )}
              {more.length > 0 && (
                <Pressable className="dropdown-item" onPress={() => setView("more")}>
                  <span className="grow">{t("ui.moreModels")}</span>
                  <Icon name="chevronRight" size={12} />
                </Pressable>
              )}
            </>
          )}
          {view === "effort" && model && (
            <>
              {back(t("ui.effort"))}
              {(["default", ...model.efforts] as EffortSetting[]).map((effort) => (
                <Pressable key={effort} className={`dropdown-item${effort === app.settings.effort ? " is-selected" : ""}`} onPress={() => chooseEffort(effort)}>
                  <span>{effortLabel(effort)}</span>
                  {effort === app.settings.effort && <Icon name="check" size={12} />}
                </Pressable>
              ))}
            </>
          )}
          {view === "more" && (
            <>
              {back(t("ui.moreModels"))}
              <div className="model-menu-scroll">{more.map(modelRow)}</div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
