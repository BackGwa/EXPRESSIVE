export type Platform = "darwin" | "win32";

type Key = "mod" | "shift" | "enter";

const MAC_KEYS: Record<Key, string> = { mod: "⌘", shift: "⇧", enter: "↩" };
const WINDOWS_KEYS: Record<Key, string> = { mod: "Ctrl", shift: "Shift", enter: "Enter" };

export function shortcutLabel(platform: Platform, keys: Key[]): string {
  return platform === "darwin" ? keys.map((key) => MAC_KEYS[key]).join("") : keys.map((key) => WINDOWS_KEYS[key]).join("+");
}
