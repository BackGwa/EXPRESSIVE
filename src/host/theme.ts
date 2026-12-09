import type { HostTheme } from "../shared/protocol";
import type { ThemeSetting } from "../shared/settings";
import { ae } from "../ae/host";

const VARIABLES: Record<keyof HostTheme, string> = {
  background: "--uxp-host-background-color",
  text: "--uxp-host-text-color",
  textSecondary: "--uxp-host-text-color-secondary",
  border: "--uxp-host-border-color",
  accent: "--uxp-host-link-text-color",
  accentHover: "--uxp-host-link-hover-text-color",
};

const PALETTES: Record<"darwin" | "win32", Record<string, HostTheme>> = {
  darwin: {
    darkest: { background: "#1d1d1d", text: "#d0d0d0", textSecondary: "#b0b0b0", border: "#303030", accent: "#4096f3", accentHover: "#5eaaf7" },
    dark: { background: "#323232", text: "#d1d1d1", textSecondary: "#b2b2b2", border: "#3f3f3f", accent: "#54a3f6", accentHover: "#72b7f9" },
    light: { background: "#f8f8f8", text: "#464646", textSecondary: "#6d6d6d", border: "#e6e6e6", accent: "#147af3", accentHover: "#0265dc" },
  },
  win32: {
    darkest: { background: "#1d1d1d", text: "#d0d0d0", textSecondary: "#b0b0b0", border: "#303030", accent: "#0098fa", accentHover: "#3dacfe" },
    dark: { background: "#323232", text: "#d1d1d1", textSecondary: "#b2b2b2", border: "#3f3f3f", accent: "#2da5fd", accentHover: "#57aff0" },
    light: { background: "#f8f8f8", text: "#464646", textSecondary: "#6d6d6d", border: "#e6e6e6", accent: "#0067e4", accentHover: "#0056bd" },
  },
};

function fromVariables(): HostTheme | null {
  const style = getComputedStyle(document.documentElement);
  const theme = {} as HostTheme;
  for (const [key, variable] of Object.entries(VARIABLES) as Array<[keyof HostTheme, string]>) {
    const value = style.getPropertyValue(variable).trim();
    if (!value) return null;
    theme[key] = value;
  }
  return theme.background.toLowerCase() === theme.text.toLowerCase() ? null : theme;
}

function fromAppTheme(): HostTheme {
  const platform = require("os").platform() === "win32" ? "win32" : "darwin";
  const palettes = PALETTES[platform];
  return palettes[ae.app.getAppTheme] ?? palettes.darkest!;
}

export function readHostTheme(): HostTheme {
  return fromVariables() ?? fromAppTheme();
}

export function themeFor(mode: ThemeSetting): HostTheme {
  if (mode === "system") return readHostTheme();
  const platform = require("os").platform() === "win32" ? "win32" : "darwin";
  return PALETTES[platform][mode === "light" ? "light" : "darkest"]!;
}
