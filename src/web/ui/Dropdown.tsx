import { useEffect, useRef, useState, type CSSProperties } from "react";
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

function placeMenu(trigger: DOMRect, preferred: "up" | "down"): { style: CSSProperties; below: boolean } {
  const below = window.innerHeight - trigger.bottom - EDGE;
  const above = trigger.top - EDGE;
  const down = preferred === "down" ? below >= COMFORTABLE || below >= above : !(above >= COMFORTABLE || above >= below);
  const vertical: CSSProperties = down ? { top: trigger.bottom + 4, maxHeight: below - 4 } : { bottom: window.innerHeight - trigger.top + 4, maxHeight: above - 4 };
  const horizontal: CSSProperties = trigger.left + trigger.width / 2 > window.innerWidth / 2 ? { right: window.innerWidth - trigger.right } : { left: trigger.left };
  return { style: { position: "fixed", minWidth: trigger.width, ...vertical, ...horizontal }, below: down };
}

export function Dropdown<T extends string>({ value, options, onChange, placement = "up", className = "" }: { value: T; options: DropdownOption<T>[]; onChange: (value: T) => void; placement?: "up" | "down"; className?: string }) {
  const [open, setOpen] = useState(false);
  const [layout, setLayout] = useState<{ style: CSSProperties; below: boolean }>({ style: {}, below: false });
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const current = options.find((option) => option.value === value);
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

  const host = document.querySelector(".app");
  const menuElement = menu.mounted && (
    <div ref={list} className={`dropdown-menu dropdown-floating${layout.below ? " is-below" : ""}${menu.visible ? " is-open" : ""}`} style={layout.style}>
      {options.map((option) => (
        <Pressable
          key={option.value}
          className={`dropdown-item${option.value === value ? " is-selected" : ""}`}
          onPress={() => {
            setOpen(false);
            onChange(option.value);
          }}
        >
          <span className="dropdown-item-text">
            <span>{option.label}</span>
            {option.description && <span className="dropdown-item-description">{option.description}</span>}
          </span>
          {option.value === value && <Icon name="check" size={12} />}
        </Pressable>
      ))}
    </div>
  );

  return (
    <div ref={root} className={`dropdown ${className}`}>
      <Pressable className="dropdown-trigger" onPress={toggle}>
        <span>{current?.label ?? value}</span>
        <Icon name="chevronDown" size={12} />
      </Pressable>
      {menuElement && (host ? createPortal(menuElement, host) : menuElement)}
    </div>
  );
}
