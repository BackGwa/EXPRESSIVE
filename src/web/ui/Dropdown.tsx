import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import { Pressable } from "./Pressable";
import { usePresence } from "./presence";

export interface DropdownOption<T extends string> {
  value: T;
  label: string;
  description?: string;
}

export function Dropdown<T extends string>({ value, options, onChange, placement = "up", className = "" }: { value: T; options: DropdownOption<T>[]; onChange: (value: T) => void; placement?: "up" | "down"; className?: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const current = options.find((option) => option.value === value);
  const menu = usePresence(open);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  return (
    <div ref={root} className={`dropdown ${className}`}>
      <Pressable className="dropdown-trigger" onPress={() => setOpen(!open)}>
        <span>{current?.label ?? value}</span>
        <Icon name="chevronDown" size={12} />
      </Pressable>
      {menu.mounted && (
        <div className={`dropdown-menu dropdown-${placement}${menu.visible ? " is-open" : ""}`}>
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
      )}
    </div>
  );
}
