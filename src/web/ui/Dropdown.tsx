import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./icons";
import { Pressable } from "./Pressable";
import { usePresence } from "./presence";

export interface DropdownOption<T extends string> {
  value: T;
  label: string;
  description?: string;
}

const EDGE = 8;
const COMFORTABLE = 160;

function fits(space: number, otherSpace: number): boolean {
  return space >= COMFORTABLE || space >= otherSpace;
}

function placeMenu(trigger: DOMRect, preferred: "up" | "down"): { style: CSSProperties; below: boolean } {
  const spaceBelow = window.innerHeight - trigger.bottom - EDGE;
  const spaceAbove = trigger.top - EDGE;
  const down = preferred === "down" ? fits(spaceBelow, spaceAbove) : !fits(spaceAbove, spaceBelow);
  const vertical: CSSProperties = down ? { top: trigger.bottom + 4, maxHeight: spaceBelow - 4 } : { bottom: window.innerHeight - trigger.top + 4, maxHeight: spaceAbove - 4 };
  const horizontal: CSSProperties = trigger.left + trigger.width / 2 > window.innerWidth / 2 ? { right: window.innerWidth - trigger.right } : { left: trigger.left };
  return { style: { position: "fixed", minWidth: trigger.width, ...vertical, ...horizontal }, below: down };
}

function useFloatingMenu(placement: "up" | "down") {
  const [open, setOpen] = useState(false);
  const [layout, setLayout] = useState<{ style: CSSProperties; below: boolean }>({ style: {}, below: false });
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const menu = usePresence(open);

  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      const target = event.target as Node;
      if (!root.current?.contains(target) && !list.current?.contains(target)) setOpen(false);
    };
    const dismiss = (event: Event) => {
      if (!list.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
    };
  }, [open]);

  const toggle = () => {
    if (!open && root.current) setLayout(placeMenu(root.current.getBoundingClientRect(), placement));
    setOpen(!open);
  };

  const openAt = (x: number, y: number) => {
    setLayout(placeMenu(new DOMRect(x, y, 0, 0), "down"));
    setOpen(true);
  };

  const render = (items: ReactNode) => {
    if (!menu.mounted) return null;
    const element = (
      <div ref={list} className={`dropdown-menu dropdown-floating${layout.below ? " is-below" : ""}${menu.visible ? " is-open" : ""}`} style={layout.style}>
        {items}
      </div>
    );
    const host = document.querySelector(".app");
    return host ? createPortal(element, host) : element;
  };

  return { root, toggle, openAt, close: () => setOpen(false), render };
}

export function Dropdown<T extends string>({ value, options, onChange, placement = "up", className = "" }: { value: T; options: DropdownOption<T>[]; onChange: (value: T) => void; placement?: "up" | "down"; className?: string }) {
  const floating = useFloatingMenu(placement);
  const current = options.find((option) => option.value === value);

  return (
    <div ref={floating.root} className={`dropdown ${className}`}>
      <Pressable className="dropdown-trigger" onPress={floating.toggle}>
        <span>{current?.label ?? value}</span>
        <Icon name="chevronDown" size={12} />
      </Pressable>
      {floating.render(
        options.map((option) => (
          <Pressable
            key={option.value}
            className={`dropdown-item${option.value === value ? " is-selected" : ""}`}
            onPress={() => {
              floating.close();
              onChange(option.value);
            }}
          >
            <span className="dropdown-item-text">
              <span>{option.label}</span>
              {option.description && <span className="dropdown-item-description">{option.description}</span>}
            </span>
            {option.value === value && <Icon name="check" size={12} />}
          </Pressable>
        )),
      )}
    </div>
  );
}

export interface MenuAction {
  label: string;
  danger?: boolean;
  onSelect: () => void;
}

function actionItems(actions: MenuAction[], close: () => void) {
  return actions.map((action) => (
    <Pressable
      key={action.label}
      className={`dropdown-item${action.danger ? " is-danger" : ""}`}
      onPress={() => {
        close();
        action.onSelect();
      }}
    >
      <span>{action.label}</span>
    </Pressable>
  ));
}

export function ActionMenu({ label, actions }: { label: string; actions: MenuAction[] }) {
  const floating = useFloatingMenu("down");
  return (
    <div ref={floating.root} className="dropdown">
      <Pressable className="icon-button" label={label} onPress={floating.toggle}>
        <Icon name="more" size={16} />
      </Pressable>
      {floating.render(actionItems(actions, floating.close))}
    </div>
  );
}

export function useContextMenu() {
  const floating = useFloatingMenu("down");
  const [actions, setActions] = useState<MenuAction[]>([]);
  const open = (event: MouseEvent, next: MenuAction[]) => {
    event.preventDefault();
    setActions(next);
    floating.openAt(event.clientX, event.clientY);
  };
  return { open, menu: floating.render(actionItems(actions, floating.close)) };
}
