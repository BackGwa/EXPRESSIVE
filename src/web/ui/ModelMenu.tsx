import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { MessageKey } from "../../i18n";
import type { ModelOption } from "../../providers/provider";
import type { Effort } from "../../providers/provider";
import { effectiveEffort } from "../../shared/settings";
import { Icon } from "./icons";
import { usePresence } from "./presence";
import { Pressable } from "./Pressable";
import { useAppState, useController, useT } from "./store";

type Submenu = "effort" | "more";

const SUBMENU_ROOM = 180;
const EDGE = 8;

function submenuPlacement(row: DOMRect): CSSProperties {
  const bottom = Math.max(EDGE, window.innerHeight - row.bottom - 4);
  const maxHeight = window.innerHeight - bottom - EDGE;
  if (window.innerWidth - row.right - EDGE >= SUBMENU_ROOM) return { position: "fixed", left: row.right + 4, bottom, maxHeight };
  if (row.left - EDGE >= SUBMENU_ROOM) return { position: "fixed", right: window.innerWidth - row.left + 4, bottom, maxHeight };
  return { position: "fixed", right: EDGE, bottom, maxHeight, maxWidth: window.innerWidth - EDGE * 2 };
}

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
  const [sub, setSub] = useState<{ name: Submenu; rect: DOMRect } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const menu = usePresence(open);
  const model = app.models.find((option) => option.id === app.settings.model) ?? null;
  const { primary, more } = splitModels(app.models);
  const effortLabel = (effort: Effort) => t(`effort.${effort}` as MessageKey);
  const currentEffort = effectiveEffort(model, app.settings.effort);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const toggle = () => {
    setSub(null);
    setOpen(!open);
  };
  const chooseModel = (id: string) => {
    setOpen(false);
    void controller.updateSettings({ model: id });
  };
  const chooseEffort = (effort: Effort) => {
    setOpen(false);
    void controller.updateSettings({ effort });
  };
  const openSub = (name: Submenu, element: HTMLElement) => setSub({ name, rect: element.getBoundingClientRect() });

  const modelRow = (option: ModelOption, hoverCloses: boolean) => (
    <div key={option.id} onMouseEnter={hoverCloses ? () => setSub(null) : undefined}>
      <Pressable className={`dropdown-item${option.id === model?.id ? " is-selected" : ""}`} onPress={() => chooseModel(option.id)}>
        <span className="grow">{option.label}</span>
        {option.deprecated && <span className="dropdown-item-value">{t("ui.model.deprecated")}</span>}
        {option.id === model?.id && <Icon name="check" size={12} />}
      </Pressable>
    </div>
  );
  const subRow = (name: Submenu, label: string, value?: string) => (
    <div onMouseEnter={(event) => openSub(name, event.currentTarget)} onClick={(event) => openSub(name, event.currentTarget)}>
      <Pressable className={`dropdown-item${sub?.name === name ? " is-active" : ""}`} onPress={() => undefined}>
        <span className="grow">{label}</span>
        {value && <span className="dropdown-item-value">{value}</span>}
        <Icon name="chevronRight" size={12} />
      </Pressable>
    </div>
  );
  const showEffort = model !== null && model.efforts.length > 0;

  return (
    <div ref={root} className="dropdown">
      <Pressable className="dropdown-trigger" onPress={toggle}>
        <span>{model?.label ?? ""}</span>
        {currentEffort && <span className="dropdown-trigger-value">{effortLabel(currentEffort)}</span>}
        <Icon name="chevronDown" size={12} />
      </Pressable>
      {menu.mounted && (
        <div className={`dropdown-menu dropdown-up model-menu${menu.visible ? " is-open" : ""}`}>
          {primary.map((option) => modelRow(option, true))}
          {(showEffort || more.length > 0) && <div className="dropdown-separator" />}
          {showEffort && currentEffort && subRow("effort", t("ui.effort"), effortLabel(currentEffort))}
          {more.length > 0 && subRow("more", t("ui.moreModels"))}
        </div>
      )}
      {open && sub && (
        <div className="dropdown-menu model-menu model-submenu is-open" style={submenuPlacement(sub.rect)}>
          {sub.name === "effort" && model
            ? model.efforts.map((effort) => (
                <Pressable key={effort} className={`dropdown-item${effort === currentEffort ? " is-selected" : ""}`} onPress={() => chooseEffort(effort)}>
                  <span className="grow">{effortLabel(effort)}</span>
                  {effort === currentEffort && <Icon name="check" size={12} />}
                </Pressable>
              ))
            : more.map((option) => modelRow(option, false))}
        </div>
      )}
    </div>
  );
}
