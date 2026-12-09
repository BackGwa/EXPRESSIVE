import type { Layer } from "aftereffects";
import { ToolError } from "../tools/errors";
import { round } from "./time";

export interface CompBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
  center: number[];
}

export function layerRect(layer: Layer, includeExtents: boolean) {
  if (!layer.sourceRectAtTime || !layer.sourcePointToComp) {
    throw new ToolError("no_bounds", `Layer ${layer.id} ("${layer.name}") has no visual bounds; cameras and lights cannot be measured.`);
  }
  return layer.sourceRectAtTime(layer.containingComp.time, includeExtents);
}

export function compBounds(layer: Layer, includeExtents: boolean): CompBounds {
  const rect = layerRect(layer, includeExtents);
  const corners = [
    [rect.left, rect.top],
    [rect.left + rect.width, rect.top],
    [rect.left + rect.width, rect.top + rect.height],
    [rect.left, rect.top + rect.height],
  ].map((point) => layer.sourcePointToComp!(point));
  const xs = corners.map((point) => point[0]!);
  const ys = corners.map((point) => point[1]!);
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);
  return {
    left: round(left, 2),
    top: round(top, 2),
    right: round(right, 2),
    bottom: round(bottom, 2),
    width: round(right - left, 2),
    height: round(bottom - top, 2),
    center: [round((left + right) / 2, 2), round((top + bottom) / 2, 2)],
  };
}
