import type { EnvironmentValues } from "../shared/protocol";

export function renderEnvironment(values: EnvironmentValues, keys: string[] = Object.keys(values)): string {
  return `<environment>\n${keys.map((key) => `${key}: ${values[key]}`).join("\n")}\n</environment>`;
}

export function changedKeys(next: EnvironmentValues, applied: EnvironmentValues | null): string[] {
  return Object.keys(next).filter((key) => next[key] !== applied?.[key]);
}
