import type { EnvironmentValues } from "../shared/protocol";
import { projectName } from "./context";
import { ae, project } from "./host";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function localDate(now: Date): string {
  const offset = -now.getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const zone = `UTC${sign}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} (${WEEKDAYS[now.getDay()]}), ${zone}`;
}

export function captureEnvironment(): EnvironmentValues {
  const app = ae.app;
  const current = project();
  const system = require("os").platform() === "win32" ? "Windows" : "macOS";
  return {
    date: localDate(new Date()),
    application: `After Effects${app.isBeta ? " (Beta)" : ""} ${app.version} | ${system} | UI language ${app.isoLanguage}`,
    project: `"${projectName()}"${current.file ? "" : " (never saved)"}`,
    project_settings: `${current.bitsPerChannel} bpc | working space ${current.workingSpace || "none"} | linear blending ${current.linearBlending} | expressions ${current.expressionEngine}`,
  };
}
