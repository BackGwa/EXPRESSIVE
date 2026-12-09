import type { PathSegment } from "../ae/paths";
import { ToolError } from "./errors";

export type Input = Record<string, unknown>;

function fail(field: string, expected: string): never {
  throw new ToolError("invalid_input", `"${field}" must be ${expected}.`);
}

export function has(input: Input, field: string): boolean {
  return input[field] !== undefined && input[field] !== null;
}

export function num(input: Input, field: string): number {
  const value = input[field];
  if (typeof value !== "number" || !Number.isFinite(value)) fail(field, "a number");
  return value;
}

export function optNum(input: Input, field: string): number | undefined {
  return has(input, field) ? num(input, field) : undefined;
}

export function str(input: Input, field: string): string {
  const value = input[field];
  if (typeof value !== "string") fail(field, "a string");
  return value;
}

export function optStr(input: Input, field: string): string | undefined {
  return has(input, field) ? str(input, field) : undefined;
}

export function bool(input: Input, field: string): boolean {
  const value = input[field];
  if (typeof value !== "boolean") fail(field, "true or false");
  return value;
}

export function optBool(input: Input, field: string): boolean | undefined {
  return has(input, field) ? bool(input, field) : undefined;
}

export function numbers(input: Input, field: string, length?: number): number[] {
  const value = input[field];
  if (!Array.isArray(value) || !value.every((n) => typeof n === "number") || (length !== undefined && value.length !== length)) {
    fail(field, length === undefined ? "an array of numbers" : `an array of ${length} numbers`);
  }
  return value as number[];
}

export function obj(input: Input, field: string): Input {
  const value = input[field];
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(field, "an object");
  return value as Input;
}

export function list(input: Input, field: string): unknown[] {
  const value = input[field];
  if (!Array.isArray(value)) fail(field, "an array");
  return value;
}

export function path(input: Input, field = "path"): PathSegment[] {
  const value = input[field];
  if (!Array.isArray(value) || !value.every((segment) => typeof segment === "string" || typeof segment === "number")) {
    fail(field, "an array of match names and 1-based positions");
  }
  return value as PathSegment[];
}

export function oneOf<T extends string>(input: Input, field: string, options: readonly T[]): T {
  const value = str(input, field);
  if (!options.includes(value as T)) fail(field, `one of ${options.join(", ")}`);
  return value as T;
}
