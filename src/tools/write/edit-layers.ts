import type { CompItem, Layer, Property, PropertyGroup } from "aftereffects";
import { ae, enumValue, layerKind } from "../../ae/host";
import { transformProperty } from "../../ae/paths";
import { focalLengthToZoom } from "../../ae/scene";
import { round } from "../../ae/time";
import description from "../../prompts/tools/edit_layers.md";
import { runOperations, type Operation } from "../batch";
import { itemLabel, layerLabel } from "../describe";
import { ToolError } from "../errors";
import { bool, has, list, numbers, obj, oneOf, optBool, optNum, optStr, str, type Input } from "../input";
import type { ToolDefinition } from "../types";

const CAMERA_TYPES = ["one_node", "two_node"] as const;
const LAYER_KINDS = ["solid", "adjustment", "text", "box_text", "shape", "null", "camera", "light", "item"] as const;

type SwitchField = "threeDLayer" | "adjustmentLayer" | "guideLayer" | "shy" | "solo" | "enabled" | "motionBlur" | "collapseTransformation" | "timeRemapEnabled";

const SWITCHES: Record<string, SwitchField> = {
  three_d: "threeDLayer",
  adjustment: "adjustmentLayer",
  guide: "guideLayer",
  shy: "shy",
  solo: "solo",
  enabled: "enabled",
  motion_blur: "motionBlur",
  collapse: "collapseTransformation",
  time_remap: "timeRemapEnabled",
};

function layersOf(comp: CompItem): Layer[] {
  return Array.from({ length: comp.numLayers }, (_, index) => comp.layer(index + 1));
}

function describeLayer(layer: Layer): Input {
  return { layer_id: layer.id, name: layer.name, kind: layerKind(layer), index: layer.index };
}

function setLightType(layer: Layer, op: Input): void {
  if (layerKind(layer) !== "light") throw new ToolError("not_a_light", `light_type only applies to lights; "${layer.name}" is a ${layerKind(layer)} layer.`);
  layer.lightType = enumValue(ae.LightType, str(op, "light_type"), "light type");
}

function centerLight(light: Layer, center: number[]): void {
  const position = transformProperty(light, "ADBE Position");
  position.setValue([center[0]!, center[1]!, (position.value as number[])[2]!]);
}

function setCameraOptions(camera: Layer, comp: CompItem, center: number[], op: Input): void {
  if (has(op, "camera_type") && oneOf(op, "camera_type", CAMERA_TYPES) === "one_node") camera.autoOrient = enumValue(ae.AutoOrientType, "NO_AUTO_ORIENT", "auto-orient type");
  const zoom = (camera.property("ADBE Camera Options Group") as PropertyGroup).property("ADBE Camera Zoom") as Property;
  const focalLength = optNum(op, "focal_length");
  if (focalLength !== undefined) zoom.setValue(focalLengthToZoom(comp, focalLength));
  transformProperty(camera, "ADBE Position").setValue([center[0]!, center[1]!, -(zoom.value as number)]);
}

const create: Operation = {
  check(op, scope) {
    scope.checkComp(op.comp_id, "comp_id");
    const kind = oneOf(op, "kind", LAYER_KINDS);
    optStr(op, "name");
    if (has(op, "color")) numbers(op, "color");
    if (has(op, "size")) numbers(op, "size", 2);
    if (has(op, "center")) numbers(op, "center", 2);
    optStr(op, "text");
    if (kind === "box_text") numbers(op, "size", 2);
    if (kind === "item") scope.checkItem(op.item_id, "item_id");
    if (has(op, "light_type")) {
      if (kind !== "light") throw new ToolError("invalid_input", `"light_type" only applies when kind is "light".`);
      enumValue(ae.LightType, str(op, "light_type"), "light type");
    }
    if (has(op, "camera_type") || has(op, "focal_length")) {
      if (kind !== "camera") throw new ToolError("invalid_input", `"camera_type" and "focal_length" only apply when kind is "camera".`);
      if (has(op, "camera_type")) oneOf(op, "camera_type", CAMERA_TYPES);
      if ((optNum(op, "focal_length") ?? 1) <= 0) throw new ToolError("invalid_input", `"focal_length" must be greater than 0.`);
    }
    scope.declare(op, "layer");
  },
  run(op, scope) {
    const comp = scope.comp(op.comp_id, "comp_id");
    const kind = oneOf(op, "kind", LAYER_KINDS);
    const name = optStr(op, "name");
    const size = has(op, "size") ? numbers(op, "size", 2) : [comp.width, comp.height];
    const center = has(op, "center") ? numbers(op, "center", 2) : [comp.width / 2, comp.height / 2];
    let layer: Layer;
    switch (kind) {
      case "solid":
      case "adjustment": {
        const color = has(op, "color") ? numbers(op, "color").slice(0, 3) : kind === "adjustment" ? [1, 1, 1] : [0.5, 0.5, 0.5];
        layer = comp.layers.addSolid(color, name ?? (kind === "adjustment" ? "Adjustment Layer" : "Solid"), size[0]!, size[1]!, comp.pixelAspect, comp.duration);
        if (kind === "adjustment") layer.adjustmentLayer = true;
        break;
      }
      case "text":
        layer = comp.layers.addText(optStr(op, "text") ?? "");
        break;
      case "box_text":
        layer = comp.layers.addBoxText(numbers(op, "size", 2), optStr(op, "text") ?? "");
        break;
      case "shape":
        layer = comp.layers.addShape();
        break;
      case "null":
        layer = comp.layers.addNull(comp.duration);
        break;
      case "camera":
        layer = comp.layers.addCamera(name ?? "Camera", center);
        setCameraOptions(layer, comp, center, op);
        break;
      case "light":
        layer = comp.layers.addLight(name ?? "Light", center);
        centerLight(layer, center);
        if (has(op, "light_type")) setLightType(layer, op);
        break;
      case "item":
        layer = comp.layers.add(scope.item(op.item_id, "item_id"));
        break;
    }
    if (name !== undefined) layer.name = name;
    scope.bindLayer(op, layer);
    return describeLayer(layer);
  },
};

const remove: Operation = {
  check(op, scope) {
    scope.checkLayer(op.layer_id, "layer_id");
  },
  run(op, scope) {
    const layer = scope.layer(op.layer_id, "layer_id");
    const removed = describeLayer(layer);
    layer.remove();
    return { removed };
  },
};

const duplicate: Operation = {
  check(op, scope) {
    scope.checkLayer(op.layer_id, "layer_id");
    optStr(op, "name");
    scope.declare(op, "layer");
  },
  run(op, scope) {
    const copy = scope.layer(op.layer_id, "layer_id").duplicate();
    const name = optStr(op, "name");
    if (name !== undefined) copy.name = name;
    scope.bindLayer(op, copy);
    return describeLayer(copy);
  },
};

const reorder: Operation = {
  check(op, scope) {
    scope.checkLayer(op.layer_id, "layer_id");
    if (has(op, "before_id")) scope.checkLayer(op.before_id, "before_id");
    else if (has(op, "after_id")) scope.checkLayer(op.after_id, "after_id");
    else oneOf(op, "to", ["top", "bottom"] as const);
  },
  run(op, scope) {
    const layer = scope.layer(op.layer_id, "layer_id");
    if (has(op, "before_id")) layer.moveBefore(scope.layer(op.before_id, "before_id"));
    else if (has(op, "after_id")) layer.moveAfter(scope.layer(op.after_id, "after_id"));
    else if (oneOf(op, "to", ["top", "bottom"] as const) === "top") layer.moveToBeginning();
    else layer.moveToEnd();
    return describeLayer(layer);
  },
};

function checkAttributes(op: Input): void {
  optStr(op, "name");
  for (const field of ["in_point", "out_point", "start_time", "stretch", "label"]) optNum(op, field);
  optStr(op, "comment");
  if (has(op, "blending_mode")) enumValue(ae.BlendingMode, str(op, "blending_mode"), "blending mode");
  if (has(op, "quality")) enumValue(ae.LayerQuality, str(op, "quality"), "layer quality");
  if (has(op, "auto_orient")) enumValue(ae.AutoOrientType, str(op, "auto_orient"), "auto-orient type");
  if (has(op, "light_type")) enumValue(ae.LightType, str(op, "light_type"), "light type");
  if (has(op, "switches")) {
    const switches = obj(op, "switches");
    for (const key of Object.keys(switches)) {
      if (key !== "locked" && !(key in SWITCHES)) {
        throw new ToolError("invalid_input", `Unknown switch "${key}".`, `Valid switches are: locked, ${Object.keys(SWITCHES).join(", ")}.`);
      }
      bool(switches, key);
    }
  }
}

const setAttributes: Operation = {
  check(op, scope) {
    scope.checkLayer(op.layer_id, "layer_id");
    if (has(op, "parent_id")) scope.checkLayer(op.parent_id, "parent_id");
    checkAttributes(op);
  },
  run(op, scope) {
    const layer = scope.layer(op.layer_id, "layer_id");
    const switches = has(op, "switches") ? obj(op, "switches") : {};
    if (switches.locked === false) layer.locked = false;
    const name = optStr(op, "name");
    if (name !== undefined) layer.name = name;
    if (op.parent_id === null) layer.parent = null;
    else if (has(op, "parent_id")) layer.parent = scope.layer(op.parent_id, "parent_id");
    const startTime = optNum(op, "start_time");
    if (startTime !== undefined) layer.startTime = startTime;
    const stretch = optNum(op, "stretch");
    if (stretch !== undefined) layer.stretch = stretch;
    const inPoint = optNum(op, "in_point");
    if (inPoint !== undefined) layer.inPoint = inPoint;
    const outPoint = optNum(op, "out_point");
    if (outPoint !== undefined) layer.outPoint = outPoint;
    const label = optNum(op, "label");
    if (label !== undefined) layer.label = label;
    const comment = optStr(op, "comment");
    if (comment !== undefined) layer.comment = comment;
    if (has(op, "blending_mode")) layer.blendingMode = enumValue(ae.BlendingMode, str(op, "blending_mode"), "blending mode");
    if (has(op, "quality")) layer.quality = enumValue(ae.LayerQuality, str(op, "quality"), "layer quality");
    if (has(op, "auto_orient")) layer.autoOrient = enumValue(ae.AutoOrientType, str(op, "auto_orient"), "auto-orient type");
    if (has(op, "light_type")) setLightType(layer, op);
    for (const [key, field] of Object.entries(SWITCHES)) {
      if (switches[key] === undefined) continue;
      if (!(field in layer)) throw new ToolError("switch_not_available", `The ${key} switch does not exist on ${layerKind(layer)} layers.`);
      layer[field] = switches[key] as boolean;
    }
    if (switches.locked === true) layer.locked = true;
    return { ...describeLayer(layer), in_point: round(layer.inPoint), out_point: round(layer.outPoint), parent_id: layer.parent ? layer.parent.id : null };
  },
};

const setTrackMatte: Operation = {
  check(op, scope) {
    scope.checkLayer(op.layer_id, "layer_id");
    if (op.matte_layer_id !== null) {
      scope.checkLayer(op.matte_layer_id, "matte_layer_id");
      enumValue(ae.TrackMatteType, str(op, "type"), "track matte type");
    }
  },
  run(op, scope) {
    const layer = scope.layer(op.layer_id, "layer_id");
    if (!layer.setTrackMatte || !layer.removeTrackMatte) throw new ToolError("no_track_matte", `${layerKind(layer)} layers cannot use a track matte.`);
    if (op.matte_layer_id === null) {
      layer.removeTrackMatte();
      return { ...describeLayer(layer), track_matte: null };
    }
    const matte = scope.layer(op.matte_layer_id, "matte_layer_id");
    layer.setTrackMatte(matte, enumValue(ae.TrackMatteType, str(op, "type"), "track matte type"));
    return { ...describeLayer(layer), track_matte: { layer_id: matte.id, type: str(op, "type") } };
  },
};

const precompose: Operation = {
  check(op, scope) {
    scope.checkComp(op.comp_id, "comp_id");
    const ids = list(op, "layer_ids");
    if (ids.length === 0) throw new ToolError("invalid_input", `"layer_ids" is empty.`);
    for (const id of ids) scope.checkLayer(id, "layer_ids");
    str(op, "name");
    optBool(op, "move_all_attributes");
    scope.declare(op, "item");
  },
  run(op, scope) {
    const comp = scope.comp(op.comp_id, "comp_id");
    const layers = list(op, "layer_ids").map((id) => scope.layer(id, "layer_ids"));
    for (const layer of layers) {
      if (layer.containingComp.id !== comp.id) throw new ToolError("wrong_comp", `Layer ${layer.id} is not in composition ${comp.id}.`);
    }
    const indices = layers.map((layer) => layer.index).sort((a, b) => a - b);
    const created = comp.layers.precompose(indices, str(op, "name"), optBool(op, "move_all_attributes") ?? true);
    scope.bindItem(op, created);
    return { comp_id: created.id, name: created.name, layer: describeLayer(comp.layer(indices[0]!)) };
  },
};

const copyToComp: Operation = {
  check(op, scope) {
    scope.checkLayer(op.layer_id, "layer_id");
    scope.checkComp(op.comp_id, "comp_id");
    scope.declare(op, "layer");
  },
  run(op, scope) {
    const layer = scope.layer(op.layer_id, "layer_id");
    const comp = scope.comp(op.comp_id, "comp_id");
    const existing = new Set(layersOf(comp).map((other) => other.id));
    layer.copyToComp(comp);
    const copy = layersOf(comp).find((other) => !existing.has(other.id));
    if (!copy) throw new ToolError("copy_failed", `"${layer.name}" could not be copied into "${comp.name}".`);
    scope.bindLayer(op, copy);
    return { copied_into: comp.id, new_layer: describeLayer(copy) };
  },
};

const OPERATIONS: Record<string, Operation> = {
  create,
  delete: remove,
  duplicate,
  reorder,
  set_attributes: setAttributes,
  set_track_matte: setTrackMatte,
  precompose,
  copy_to_comp: copyToComp,
};

const idOrRef = { type: ["integer", "string"] };

export const editLayers: ToolDefinition = {
  name: "edit_layers",
  access: "write",
  description,
  inputSchema: {
    type: "object",
    properties: {
      operations: {
        type: "array",
        minItems: 1,
        items: {
          type: "object",
          properties: {
            op: { type: "string", enum: Object.keys(OPERATIONS) },
            comp_id: idOrRef,
            layer_id: idOrRef,
            kind: { type: "string", enum: [...LAYER_KINDS] },
            name: { type: "string" },
            text: { type: "string" },
            color: { type: "array", items: { type: "number" } },
            size: { type: "array", items: { type: "number" } },
            center: { type: "array", items: { type: "number" } },
            item_id: idOrRef,
            before_id: idOrRef,
            after_id: idOrRef,
            to: { type: "string", enum: ["top", "bottom"] },
            parent_id: { type: ["integer", "string", "null"] },
            in_point: { type: "number" },
            out_point: { type: "number" },
            start_time: { type: "number" },
            stretch: { type: "number" },
            label: { type: "integer", minimum: 0, maximum: 16 },
            comment: { type: "string" },
            blending_mode: { type: "string" },
            quality: { type: "string" },
            auto_orient: { type: "string" },
            light_type: { type: "string" },
            camera_type: { type: "string", enum: [...CAMERA_TYPES] },
            focal_length: { type: "number" },
            switches: {
              type: "object",
              properties: Object.fromEntries(["locked", ...Object.keys(SWITCHES)].map((key) => [key, { type: "boolean" }])),
            },
            matte_layer_id: { type: ["integer", "string", "null"] },
            type: { type: "string" },
            layer_ids: { type: "array", items: idOrRef },
            move_all_attributes: { type: "boolean" },
            ref: { type: "string" },
          },
          required: ["op"],
        },
      },
    },
    required: ["operations"],
  },
  summarize(input, t) {
    return t("tool.edit_layers", { count: Array.isArray(input.operations) ? input.operations.length : 0 });
  },
  describeChanges(input, t) {
    const ops = Array.isArray(input.operations) ? (input.operations as Input[]) : [];
    return ops.map((op) => {
      switch (op.op) {
        case "create":
          return t("op.create_layer", { kind: String(op.kind), name: op.name === undefined ? "" : String(op.name), comp: itemLabel(op.comp_id) });
        case "delete":
          return t("op.delete_layer", { layer: layerLabel(op.layer_id) });
        case "duplicate":
          return t("op.duplicate_layer", { layer: layerLabel(op.layer_id) });
        case "reorder":
          return t("op.reorder_layer", { layer: layerLabel(op.layer_id) });
        case "set_attributes": {
          const fields = Object.keys(op).filter((key) => !["op", "layer_id"].includes(key));
          return t("op.set_layer_attributes", { layer: layerLabel(op.layer_id), fields: fields.join(", ") });
        }
        case "set_track_matte":
          return op.matte_layer_id === null
            ? t("op.remove_track_matte", { layer: layerLabel(op.layer_id) })
            : t("op.set_track_matte", { layer: layerLabel(op.layer_id), matte: layerLabel(op.matte_layer_id) });
        case "precompose":
          return t("op.precompose", { count: Array.isArray(op.layer_ids) ? op.layer_ids.length : 0, name: String(op.name) });
        case "copy_to_comp":
          return t("op.copy_to_comp", { layer: layerLabel(op.layer_id), comp: itemLabel(op.comp_id) });
        default:
          return String(op.op);
      }
    });
  },
  execute(input) {
    return runOperations(input, "EXPRESSIVE: edit layers", OPERATIONS);
  },
};
