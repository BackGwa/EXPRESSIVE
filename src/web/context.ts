import type { ContextBreakdown } from "../providers/provider";

export function contextUsed(parts: ContextBreakdown | null, contextTokens: number): number {
  const fixed = parts ? parts.system + parts.instructions + parts.tools : 0;
  return Math.max(contextTokens, fixed);
}
