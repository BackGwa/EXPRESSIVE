import type { PropertyBase } from "aftereffects";
import { findItem, findLayer } from "../ae/host";
import { resolvePath, type PathSegment } from "../ae/paths";

export function layerLabel(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value !== "number") return "?";
  try {
    return findLayer(value).name;
  } catch {
    return `#${value}`;
  }
}

export function itemLabel(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value !== "number") return "?";
  try {
    return findItem(value).name;
  } catch {
    return `#${value}`;
  }
}

export function targetLabel(target: unknown): string {
  if (!target || typeof target !== "object") return "?";
  const fields = target as Record<string, unknown>;
  return fields.layer_id !== undefined ? layerLabel(fields.layer_id) : itemLabel(fields.comp_id);
}

export function propertyLabel(target: unknown, path: unknown): string {
  const owner = targetLabel(target);
  if (!Array.isArray(path) || path.length === 0) return owner;
  const segments = path as PathSegment[];
  const head = segments[0];
  if (typeof head === "string" && head.startsWith("$")) return `${head} › ${segments.slice(1).join(" › ")}`;
  try {
    const fields = target as Record<string, number>;
    const node = resolvePath(fields.layer_id !== undefined ? { layer_id: fields.layer_id } : { comp_id: fields.comp_id! }, segments);
    return `${owner} › ${shortChain(node)}`;
  } catch {
    return `${owner} › ${String(segments[segments.length - 1])}`;
  }
}

function shortChain(node: PropertyBase): string {
  const names: string[] = [];
  let current: PropertyBase | null = node;
  while (current && current.propertyDepth > 0 && names.length < 2) {
    names.unshift(current.name);
    current = current.parentProperty;
  }
  return names.join(" › ");
}

export function formatValue(value: unknown): string {
  if (typeof value === "number") return String(Math.round(value * 1000) / 1000);
  if (Array.isArray(value)) return `[${value.map(formatValue).join(", ")}]`;
  if (typeof value === "string") return JSON.stringify(value.length > 40 ? `${value.slice(0, 40)}…` : value);
  if (value && typeof value === "object") return "{…}";
  return String(value);
}
