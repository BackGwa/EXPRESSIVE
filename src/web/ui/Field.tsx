import { useLayoutEffect, useRef, type KeyboardEvent, type MutableRefObject, type RefObject } from "react";

interface FieldProps {
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  autoGrow?: boolean;
  password?: boolean;
  placeholder?: string;
  className?: string;
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
  onBlur?: () => void;
  areaRef?: MutableRefObject<HTMLTextAreaElement | null>;
  inputRef?: RefObject<HTMLInputElement | null>;
}

export function Field({ value, onChange, multiline = false, autoGrow = false, password = false, placeholder, className, onKeyDown, onBlur, areaRef, inputRef }: FieldProps) {
  const area = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const node = area.current;
    if (!node || !autoGrow) return;
    node.style.height = "auto";
    node.style.height = `${node.scrollHeight}px`;
  }, [value, autoGrow]);

  if (multiline) {
    return (
      <textarea
        ref={(node) => {
          area.current = node;
          if (areaRef) areaRef.current = node;
        }}
        className={className}
        rows={1}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
      />
    );
  }
  return (
    <input
      ref={inputRef}
      className={className}
      type={password ? "password" : "text"}
      placeholder={placeholder}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
    />
  );
}
