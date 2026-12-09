import type { Layer, Property, PropertyGroup, Shape } from "aftereffects";
import { groupContours, type Contour } from "../../ae/contours";
import { findLayer } from "../../ae/host";
import { transformProperty } from "../../ae/paths";
import description from "../../prompts/tools/split_shapes.md";
import { layerLabel } from "../describe";
import { ToolError } from "../errors";
import { num, optBool } from "../input";
import type { ToolDefinition } from "../types";
import { runWrite } from "./run-write";

const MAX_PARTS = 300;
const CONTENTS = "ADBE Root Vectors Group";
const GROUP = "ADBE Vector Group";
const VECTORS = "ADBE Vectors Group";
const PATH = "ADBE Vector Shape - Group";

interface PathEntry {
  chain: number[];
  contour: Contour;
}

interface Piece {
  group: number;
  groupName: string;
  chains: number[][];
}

function contents(layer: Layer): PropertyGroup {
  return layer.property(CONTENTS) as PropertyGroup;
}

function collectPaths(group: PropertyGroup, prefix: number[], into: PathEntry[]): void {
  for (let i = 1; i <= group.numProperties; i++) {
    const item = group.property(i)!;
    if (item.matchName === PATH) {
      const shape = (item as PropertyGroup).property("ADBE Vector Shape") as Property;
      const value = shape.value as Shape;
      into.push({ chain: [...prefix, i], contour: { vertices: value.vertices, inTangents: value.inTangents, outTangents: value.outTangents, closed: value.closed } });
    } else if (item.matchName === GROUP) {
      collectPaths((item as PropertyGroup).property(VECTORS) as PropertyGroup, [...prefix, i], into);
    }
  }
}

function piecesOf(layer: Layer): Piece[] {
  const root = contents(layer);
  const pieces: Piece[] = [];
  for (let g = 1; g <= root.numProperties; g++) {
    const group = root.property(g)!;
    if (group.matchName !== GROUP) continue;
    const paths: PathEntry[] = [];
    collectPaths((group as PropertyGroup).property(VECTORS) as PropertyGroup, [], paths);
    if (paths.length === 0) {
      pieces.push({ group: g, groupName: group.name, chains: [] });
      continue;
    }
    for (const members of groupContours(paths.map((path) => path.contour))) {
      pieces.push({ group: g, groupName: group.name, chains: members.map((index) => paths[index]!.chain) });
    }
  }
  return pieces;
}

function compareDescending(a: number[], b: number[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return b[i]! - a[i]!;
  return b.length - a.length;
}

function keepOnly(layer: Layer, piece: Piece, allChains: number[][]): void {
  const root = contents(layer);
  let kept = piece.group;
  for (let i = root.numProperties; i >= 1; i--) {
    if (i === piece.group || root.property(i)!.matchName !== GROUP) continue;
    root.property(i)!.remove();
    if (i < piece.group) kept -= 1;
  }
  const keep = new Set(piece.chains.map((chain) => chain.join(".")));
  const vectors = () => (contents(layer).property(kept) as PropertyGroup).property(VECTORS) as PropertyGroup;
  for (const chain of [...allChains].sort(compareDescending)) {
    if (keep.has(chain.join("."))) continue;
    let node: PropertyGroup = vectors();
    for (const index of chain.slice(0, -1)) node = (node.property(index) as PropertyGroup).property(VECTORS) as PropertyGroup;
    node.property(chain[chain.length - 1]!)!.remove();
  }
}

function centerAnchor(layer: Layer): void {
  const anchor = transformProperty(layer, "ADBE Anchor Point");
  const position = transformProperty(layer, "ADBE Position");
  if (layer.parent || position.dimensionsSeparated || anchor.numKeys > 0 || position.numKeys > 0 || !layer.sourceRectAtTime || !layer.sourcePointToComp) return;
  const rect = layer.sourceRectAtTime(layer.containingComp.time, false);
  const center = [rect.left + rect.width / 2, rect.top + rect.height / 2];
  const target = layer.sourcePointToComp(center);
  const anchorValue = anchor.value as number[];
  const positionValue = position.value as number[];
  anchor.setValue([center[0]!, center[1]!, ...anchorValue.slice(2)]);
  position.setValue([target[0]!, target[1]!, ...positionValue.slice(2)]);
}

export const splitShapes: ToolDefinition = {
  name: "split_shapes",
  access: "write",
  description,
  inputSchema: {
    type: "object",
    properties: {
      layer_id: { type: "integer" },
      center_anchor: { type: "boolean", description: "Move each new layer's anchor point to the center of its piece without moving it. Default true." },
      delete_original: { type: "boolean", description: "Delete the original layer instead of turning it off. Default false." },
    },
    required: ["layer_id"],
  },
  summarize(input, t) {
    return t("tool.split_shapes", { target: layerLabel(input.layer_id) });
  },
  describeChanges(input, t) {
    return [t("op.split_shapes", { target: layerLabel(input.layer_id) })];
  },
  execute(input) {
    return runWrite("EXPRESSIVE: split shapes", () => {
      const original = findLayer(num(input, "layer_id"));
      if (!original.property(CONTENTS)) throw new ToolError("not_a_shape_layer", `Layer ${original.id} ("${original.name}") is not a shape layer.`, "Convert text with text_to_shapes first.");
      const pieces = piecesOf(original);
      if (pieces.length === 0) throw new ToolError("no_paths", `"${original.name}" has no path groups to split.`);
      if (pieces.length > MAX_PARTS) throw new ToolError("too_many_parts", `Splitting "${original.name}" would create ${pieces.length} layers, more than ${MAX_PARTS}.`);
      const chainsByGroup = new Map<number, number[][]>();
      for (const piece of pieces) chainsByGroup.set(piece.group, [...(chainsByGroup.get(piece.group) ?? []), ...piece.chains]);
      const center = optBool(input, "center_anchor") ?? true;
      const counters = new Map<number, number>();
      const created = pieces.map((piece) => {
        const copy = original.duplicate();
        keepOnly(copy, piece, chainsByGroup.get(piece.group)!);
        const number = (counters.get(piece.group) ?? 0) + 1;
        counters.set(piece.group, number);
        copy.name = `${piece.groupName} ${number}`;
        if (center) centerAnchor(copy);
        return { layer_id: copy.id, name: copy.name, group: piece.groupName, path_count: piece.chains.length };
      });
      const deleteOriginal = optBool(input, "delete_original") ?? false;
      const originalId = original.id;
      if (deleteOriginal) original.remove();
      else original.enabled = false;
      return { original_layer_id: originalId, original: deleteOriginal ? "deleted" : "turned_off", layers: created };
    });
  },
};
