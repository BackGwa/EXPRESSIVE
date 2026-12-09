import type { ContextBreakdown } from "../providers/provider";

export function compactNumber(language: string): (value: number) => string {
  const format = new Intl.NumberFormat(language, { notation: "compact", maximumFractionDigits: 1 });
  return (value) => format.format(value);
}

export function contextUsed(parts: ContextBreakdown | null, contextTokens: number): number {
  const fixed = parts ? parts.system + parts.instructions + parts.tools : 0;
  return Math.max(contextTokens, fixed);
}
