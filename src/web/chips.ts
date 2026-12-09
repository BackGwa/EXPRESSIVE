import type { ContextChips } from "../agent/transcript";

export function chipText(chips: ContextChips): string {
  const layers = chips.layers.length > 2 ? [...chips.layers.slice(0, 2), `+${chips.layers.length - 2}`] : chips.layers;
  return [chips.comp, ...layers, chips.time].filter(Boolean).join(" · ");
}
