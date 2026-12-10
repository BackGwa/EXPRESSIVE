import type { Layer, Property, PropertyBase, PropertyGroup } from "aftereffects";
import type { storage } from "uxp";
import { ae, findLayer } from "../../ae/host";
import { isGroup, isProperty, resolvePath, type PathSegment } from "../../ae/paths";
import description from "../../prompts/tools/set_gradient.md";
import { buildGradientPreset, type GradientStop, type PresetPathSegment } from "../../util/gradient-preset";
import { propertyLabel } from "../describe";
import { ToolError } from "../errors";
import { list, num, numbers, optNum, path as readPath, type Input } from "../input";
import type { ToolDefinition } from "../types";
import { runWrite } from "./run-write";

const uxp = require("uxp");

const GRADIENT_GROUPS = ["ADBE Vector Graphic - G-Fill", "ADBE Vector Graphic - G-Stroke"];
const CONTENTS = "ADBE Root Vectors Group";

interface Saved {
  matchName: string;
  value?: unknown;
  expression?: string;
  children?: Saved[];
}

function readStops(input: Input): GradientStop[] {
  const stops = (list(input, "stops") as Input[]).map((entry) => {
    const color = numbers(entry, "color");
    const position = num(entry, "position");
    const midpoint = optNum(entry, "midpoint") ?? 0.5;
    if (color.length !== 3 && color.length !== 4) throw new ToolError("invalid_input", `"color" must be [r, g, b] or [r, g, b, a].`);
    if ([...color, position, midpoint].some((value) => value < 0 || value > 1)) throw new ToolError("invalid_input", "Stop positions, midpoints and color components must be between 0 and 1.");
    return { position, midpoint, color: color.slice(0, 3), opacity: color[3] ?? 1 };
  });
  if (stops.length < 2) throw new ToolError("invalid_input", "A gradient needs at least two stops.");
  return stops.sort((a, b) => a.position - b.position);
}

function gradientGroup(layer: Layer, path: PathSegment[]): PropertyGroup {
  const node = resolvePath({ layer_id: layer.id }, path);
  if (!GRADIENT_GROUPS.includes(node.matchName)) {
    throw new ToolError("not_a_gradient", `"${node.name}" is not a gradient fill or gradient stroke.`, "Give the path of a Gradient Fill or Gradient Stroke group of a shape layer, as get_properties returns it.");
  }
  return node as PropertyGroup;
}

function capture(group: PropertyGroup): Saved[] {
  const saved: Saved[] = [];
  for (let index = 1; index <= group.numProperties; index++) {
    const child = group.property(index)!;
    if (isGroup(child)) {
      saved.push({ matchName: child.matchName, children: capture(child) });
      continue;
    }
    const property = child as Property;
    if (property.propertyValueType === ae.PropertyValueType.NO_VALUE) continue;
    if (property.numKeys > 0) {
      throw new ToolError("keyframed_gradient", `"${property.name}" has keyframes, which setting the colors would remove.`, "Remove the keyframes first and add them again afterwards.");
    }
    saved.push({ matchName: property.matchName, value: property.value, ...(property.canSetExpression && property.expression ? { expression: property.expression } : {}) });
  }
  return saved;
}

function restore(group: PropertyGroup, saved: Saved[]): void {
  for (const entry of saved) {
    const child: PropertyBase | null = group.property(entry.matchName) ?? (group.canAddProperty(entry.matchName) ? group.addProperty(entry.matchName) : null);
    if (!child) continue;
    if (entry.children) {
      restore(child as PropertyGroup, entry.children);
      continue;
    }
    if (!isProperty(child)) continue;
    if (JSON.stringify(child.value) !== JSON.stringify(entry.value)) child.setValue(entry.value);
    if (entry.expression) child.expression = entry.expression;
  }
}

function presetPath(group: PropertyGroup): PresetPathSegment[] {
  const segments: PresetPathSegment[] = [];
  for (let node: PropertyBase = group; node.propertyDepth > 0; node = node.parentProperty!) {
    const indexed = node.parentProperty!.propertyType === ae.PropertyType.INDEXED_GROUP;
    segments.unshift({ matchName: node.matchName, index: indexed ? node.propertyIndex - 1 : null });
  }
  return segments;
}

async function writePreset(bytes: Uint8Array): Promise<storage.File> {
  const folder = await uxp.storage.localFileSystem.getTemporaryFolder();
  const file = (await folder.createFile(`expressive-gradient-${Date.now()}.ffx`, { overwrite: true })) as storage.File;
  await file.write(bytes.buffer as ArrayBuffer, { format: uxp.storage.formats.binary });
  return file;
}

function selectOnly(layer: Layer, group: PropertyGroup): void {
  const comp = layer.containingComp;
  for (let index = 1; index <= comp.numLayers; index++) comp.layer(index).selected = false;
  layer.selected = true;
  group.selected = true;
}

export const setGradient: ToolDefinition = {
  name: "set_gradient",
  access: "write",
  description,
  inputSchema: {
    type: "object",
    properties: {
      layer_id: { type: "integer" },
      path: { type: "array", items: { type: ["string", "integer"] }, description: "Path of a Gradient Fill or Gradient Stroke group, as get_properties returns it." },
      stops: {
        type: "array",
        minItems: 2,
        items: {
          type: "object",
          properties: {
            position: { type: "number", minimum: 0, maximum: 1 },
            color: { type: "array", items: { type: "number" }, minItems: 3, maxItems: 4, description: "[r, g, b] or [r, g, b, a], each between 0 and 1." },
            midpoint: { type: "number", minimum: 0, maximum: 1, description: "Where the blend toward the next stop is half way. Default 0.5." },
          },
          required: ["position", "color"],
        },
      },
    },
    required: ["layer_id", "path", "stops"],
  },
  summarize(input, t) {
    return t("tool.set_gradient", { property: propertyLabel({ layer_id: input.layer_id }, input.path) });
  },
  describeChanges(input, t) {
    return [t("op.set_gradient", { property: propertyLabel({ layer_id: input.layer_id }, input.path), count: Array.isArray(input.stops) ? input.stops.length : 0 })];
  },
  execute(input) {
    return runWrite("EXPRESSIVE: set gradient", async () => {
      const layer = findLayer(num(input, "layer_id"));
      const path = readPath(input);
      const stops = readStops(input);
      const group = gradientGroup(layer, path);
      const saved = capture(group);
      const contents = layer.property(CONTENTS) as PropertyGroup;
      const groupCount = contents.numProperties;
      const file = await writePreset(buildGradientPreset(presetPath(group), group.name, stops));
      try {
        selectOnly(layer, group);
        layer.applyPreset!(file.nativePath);
      } finally {
        await file.delete();
      }
      if (contents.numProperties !== groupCount) {
        while (contents.numProperties > groupCount) contents.property(contents.numProperties)!.remove();
        throw new ToolError("gradient_failed", "After Effects did not apply the colors to this gradient.");
      }
      const applied = gradientGroup(layer, path);
      applied.selected = false;
      restore(applied, saved);
      return { layer_id: layer.id, path, stops: stops.map((stop) => ({ position: stop.position, midpoint: stop.midpoint, color: [...stop.color, stop.opacity] })) };
    });
  },
};
