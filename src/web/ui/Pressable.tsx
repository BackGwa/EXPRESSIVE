import type { KeyboardEvent, MouseEvent, ReactNode } from "react";

export function Pressable({ className, onPress, onContextMenu, disabled = false, label, title, children }: { className: string; onPress: () => void; onContextMenu?: (event: MouseEvent<HTMLDivElement>) => void; disabled?: boolean; label?: string; title?: string; children?: ReactNode }) {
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
      title={title}
      aria-disabled={disabled}
      className={disabled ? `${className} is-disabled` : className}
      onClick={disabled ? undefined : onPress}
      onContextMenu={onContextMenu}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  );
}
