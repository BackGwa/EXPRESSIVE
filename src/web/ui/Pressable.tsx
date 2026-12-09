import type { KeyboardEvent, ReactNode } from "react";

export function Pressable({ className, onPress, disabled = false, label, children }: { className: string; onPress: () => void; disabled?: boolean; label?: string; children?: ReactNode }) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    onPress();
  };
  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-disabled={disabled}
      className={disabled ? `${className} is-disabled` : className}
      onClick={disabled ? undefined : onPress}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  );
}
