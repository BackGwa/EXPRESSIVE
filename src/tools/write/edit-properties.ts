import type { KeyframeEase, Property, TextDocument } from "aftereffects";
import { ae, enumValue } from "../../ae/host";
import { isGroup, isProperty, pathOf, targetComp } from "../../ae/paths";
import { applyCharacterStyle, fromJson, toJson, valueType } from "../../ae/values";
import { halfFrame, round } from "../../ae/time";
import description from "../../prompts/tools/edit_properties.md";
import { runOperations, type Operation, type Scope } from "../batch";
import { formatValue, propertyLabel } from "../describe";
import { ToolError } from "../errors";
import { bool, has, list, num, numbers, obj, optBool, optNum, optStr, str, type Input } from "../input";
import type { ToolDefinition } from "../types";

const TEXT_DOCUMENT_PATH = ["ADBE Text Properties", "ADBE Text Document"];

interface KeyedProperty {
  prop: Property;
  tolerance: number;
}

function keyedProperty(op: Input, scope: Scope): KeyedProperty {
  const { target, node } = scope.node(op);
  if (!isProperty(node)) throw new ToolError("not_a_property", `"${node.name}" is a group; extend the path to a property inside it.`);
  return { prop: node, tolerance: halfFrame(targetComp(target)) };
}

function property(op: Input, scope: Scope): Property {
  return keyedProperty(op, scope).prop;
}

function keyIndexAt({ prop, tolerance }: KeyedProperty, time: number): number | null {
  if (prop.numKeys === 0) return null;
  const index = prop.nearestKeyIndex(time);
  return Math.abs(prop.keyTime(index) - time) <= tolerance ? index : null;
}

function requireKeyAt(keyed: KeyedProperty, time: number): number {
  const { prop } = keyed;
  const index = keyIndexAt(keyed, time);
  if (index === null) {
    throw new ToolError("keyframe_not_found", `"${prop.name}" has no keyframe at ${time}s.`, "Call get_keyframes to see the exact keyframe times.");
  }
  return index;
}

function interpolationType(name: unknown, field: string): number {
  if (typeof name !== "string") throw new ToolError("invalid_input", `"${field}" must be "linear", "bezier" or "hold".`);
  return enumValue(ae.KeyframeInterpolationType, name.toUpperCase(), "interpolation type");
}

function applyEase(current: KeyframeEase[], input: unknown, field: string): KeyframeEase[] {
  if (!Array.isArray(input) || input.length === 0) throw new ToolError("invalid_input", `"${field}" must be a non-empty array of {speed, influence}.`);
  return current.map((ease, dimension) => {
    const source = (input[Math.min(dimension, input.length - 1)] ?? {}) as Input;
    if (has(source, "speed")) ease.speed = num(source, "speed");
    if (has(source, "influence")) ease.influence = Math.min(100, Math.max(0.1, num(source, "influence")));
    return ease;
  });
}

function applyKeyOptions(prop: Property, index: number, options: Input): void {
  if (has(options, "interpolation")) {
    const interpolation = obj(options, "interpolation");
    const inType = interpolationType(interpolation.in, "interpolation.in");
    const outType = interpolation.out === undefined ? inType : interpolationType(interpolation.out, "interpolation.out");
    prop.setInterpolationTypeAtKey(index, inType, outType);
  }
  if (has(options, "ease")) {
    const ease = obj(options, "ease");
    const inEase = ease.in === undefined ? prop.keyInTemporalEase(index) : applyEase(prop.keyInTemporalEase(index), ease.in, "ease.in");
    const outEase = ease.out === undefined ? prop.keyOutTemporalEase(index) : applyEase(prop.keyOutTemporalEase(index), ease.out, "ease.out");
    prop.setTemporalEaseAtKey(index, inEase, outEase);
  }
  if (has(options, "spatial_tangents")) {
    const tangents = obj(options, "spatial_tangents");
    const currentIn = prop.keyInSpatialTangent(index);
    const currentOut = prop.keyOutSpatialTangent(index);
    const inTangent = has(tangents, "in") ? currentIn.map((_, axis) => numbers(tangents, "in")[axis] ?? 0) : currentIn;
    const outTangent = has(tangents, "out") ? currentOut.map((_, axis) => numbers(tangents, "out")[axis] ?? 0) : currentOut;
    prop.setSpatialTangentsAtKey(index, inTangent, outTangent);
  }
  const roving = optBool(options, "roving");
  if (roving !== undefined) prop.setRovingAtKey(index, roving);
  const continuous = optBool(options, "continuous");
  if (continuous !== undefined) prop.setTemporalContinuousAtKey(index, continuous);
  const label = optNum(options, "label");
  if (label !== undefined) prop.setLabelAtKey(index, label);
}

function checkKeyOptions(options: Input): void {
  if (has(options, "interpolation")) {
    const interpolation = obj(options, "interpolation");
    interpolationType(interpolation.in, "interpolation.in");
    if (interpolation.out !== undefined) interpolationType(interpolation.out, "interpolation.out");
  }
  if (has(options, "spatial_tangents")) {
    const tangents = obj(options, "spatial_tangents");
    if (!has(tangents, "in") && !has(tangents, "out")) throw new ToolError("invalid_input", `"spatial_tangents" needs "in", "out" or both.`);
    if (has(tangents, "in")) numbers(tangents, "in");
    if (has(tangents, "out")) numbers(tangents, "out");
  }
  if (has(options, "ease")) obj(options, "ease");
  optBool(options, "roving");
  optBool(options, "continuous");
  optNum(options, "label");
}

function writeKey(keyed: KeyedProperty, time: number, value: unknown): number {
  const { prop } = keyed;
  if (valueType(prop) === "marker") {
    const index = keyIndexAt(keyed, time) ?? prop.addKey(time);
    prop.setValueAtKey(index, fromJson(prop, value, prop.keyValue(index)));
    return index;
  }
  prop.setValueAtTime(time, fromJson(prop, value, prop.valueAtTime(time, true)));
  return requireKeyAt(keyed, time);
}

const setValue: Operation = {
  check(op, scope) {
    scope.checkNode(op);
    if (op.value === undefined) throw new ToolError("invalid_input", `"value" is required.`);
    optNum(op, "time");
  },
  run(op, scope) {
    const keyed = keyedProperty(op, scope);
    const { prop } = keyed;
    const time = optNum(op, "time");
    if (time === undefined) {
      if (prop.numKeys > 0) {
        throw new ToolError("has_keyframes", `"${prop.name}" is animated, so a value needs a time.`, "Pass time to set or create a keyframe, or remove the keyframes first.");
      }
      prop.setValue(fromJson(prop, op.value, prop.value));
      return { path: pathOf(prop), value: toJson(prop, prop.value) };
    }
    writeKey(keyed, time, op.value);
    return { path: pathOf(prop), time: round(time), value: toJson(prop, prop.valueAtTime(time, true)) };
  },
};

const addKeyframes: Operation = {
  check(op, scope) {
    scope.checkNode(op);
    const keys = list(op, "keys") as Input[];
    if (keys.length === 0) throw new ToolError("invalid_input", `"keys" is empty.`);
    for (const key of keys) {
      num(key, "time");
      if (key.value === undefined) throw new ToolError("invalid_input", `Every key needs a "value".`);
      checkKeyOptions(key);
    }
  },
  run(op, scope) {
    const keyed = keyedProperty(op, scope);
    const { prop } = keyed;
    if (!prop.canVaryOverTime) throw new ToolError("not_animatable", `"${prop.name}" cannot be animated.`);
    const keys = list(op, "keys") as Input[];
    const written = keys.map((key) => {
      const time = num(key, "time");
      writeKey(keyed, time, key.value);
      return time;
    });
    for (const [position, key] of keys.entries()) applyKeyOptions(prop, requireKeyAt(keyed, written[position]!), key);
    return { path: pathOf(prop), keyframe_count: prop.numKeys, times: written.map((time) => round(time)) };
  },
};

const KEYFRAME_FIELDS = ["value", "interpolation", "ease", "spatial_tangents", "roving", "continuous", "label"];

const setKeyframe: Operation = {
  check(op, scope) {
    scope.checkNode(op);
    num(op, "time");
    checkKeyOptions(op);
    if (!KEYFRAME_FIELDS.some((field) => has(op, field))) {
      throw new ToolError("invalid_input", "Give at least one of value, interpolation, ease, spatial_tangents, roving, continuous or label.");
    }
  },
  run(op, scope) {
    const keyed = keyedProperty(op, scope);
    const { prop } = keyed;
    const time = num(op, "time");
    const index = requireKeyAt(keyed, time);
    if (op.value !== undefined) prop.setValueAtKey(index, fromJson(prop, op.value, prop.keyValue(index)));
    applyKeyOptions(prop, index, op);
    return { path: pathOf(prop), time: round(prop.keyTime(index)) };
  },
};

const removeKeyframes: Operation = {
  check(op, scope) {
    scope.checkNode(op);
    if (op.all !== true) {
      const times = list(op, "times");
      if (!times.every((time) => typeof time === "number")) throw new ToolError("invalid_input", `"times" must be an array of seconds, or set "all": true.`);
    }
  },
  run(op, scope) {
    const keyed = keyedProperty(op, scope);
    const { prop } = keyed;
    const indices = op.all === true
      ? Array.from({ length: prop.numKeys }, (_, i) => i + 1)
      : (list(op, "times") as number[]).map((time) => requireKeyAt(keyed, time));
    for (const index of [...new Set(indices)].sort((a, b) => b - a)) prop.removeKey(index);
    return { path: pathOf(prop), removed: indices.length, keyframe_count: prop.numKeys };
  },
};

const setExpression: Operation = {
  check(op, scope) {
    scope.checkNode(op);
    str(op, "expression");
    optBool(op, "enabled");
  },
  run(op, scope) {
    const prop = property(op, scope);
    if (!prop.canSetExpression) throw new ToolError("no_expression", `"${prop.name}" does not accept expressions.`);
    prop.expression = str(op, "expression");
    prop.expressionEnabled = optBool(op, "enabled") ?? true;
    const error = prop.expressionError;
    return { path: pathOf(prop), expression_enabled: prop.expressionEnabled, ...(error ? { warnings: [`Expression error: ${error}`] } : {}) };
  },
};

const addProperty: Operation = {
  check(op, scope) {
    scope.checkNode(op);
    str(op, "match_name");
    optStr(op, "name");
    scope.declare(op, "property");
  },
  run(op, scope) {
    const { target, node } = scope.node(op);
    if (!isGroup(node)) throw new ToolError("not_a_group", `"${node.name}" cannot hold other properties.`);
    const matchName = str(op, "match_name");
    if (!node.canAddProperty(matchName)) {
      throw new ToolError("cannot_add_property", `"${matchName}" cannot be added to "${node.name}".`, "Check the match name with list_effects, or inspect an existing example with get_properties.");
    }
    const added = node.addProperty(matchName);
    const name = optStr(op, "name");
    if (name !== undefined) added.name = name;
    scope.bindProperty(op, target, added);
    return { path: pathOf(added), name: added.name, match_name: added.matchName };
  },
};

const removeProperty: Operation = {
  check(op, scope) {
    scope.checkNode(op);
  },
  run(op, scope) {
    const { node } = scope.node(op);
    const removed = { path: pathOf(node), name: node.name };
    node.remove();
    return { removed };
  },
};

const moveProperty: Operation = {
  check(op, scope) {
    scope.checkNode(op);
    num(op, "to_index");
  },
  run(op, scope) {
    const { node } = scope.node(op);
    node.moveTo(num(op, "to_index"));
    return { path: pathOf(node), name: node.name };
  },
};

const setEnabled: Operation = {
  check(op, scope) {
    scope.checkNode(op);
    bool(op, "enabled");
  },
  run(op, scope) {
    const { node } = scope.node(op);
    if (!node.canSetEnabled) throw new ToolError("cannot_toggle", `"${node.name}" cannot be switched on or off.`);
    node.enabled = bool(op, "enabled");
    return { path: pathOf(node), enabled: node.enabled };
  },
};

const rename: Operation = {
  check(op, scope) {
    scope.checkNode(op);
    str(op, "name");
  },
  run(op, scope) {
    const { node } = scope.node(op);
    node.name = str(op, "name");
    return { path: pathOf(node), name: node.name };
  },
};

const setText: Operation = {
  check(op, scope) {
    scope.checkTarget(op);
    if (op.path !== undefined) scope.checkPath(op);
    obj(op, "text_document");
    if (op.character_ranges !== undefined) {
      for (const range of list(op, "character_ranges") as Input[]) {
        num(range, "start");
        num(range, "end");
      }
    }
    optNum(op, "time");
  },
  run(op, scope) {
    const prop = property({ ...op, path: op.path ?? TEXT_DOCUMENT_PATH }, scope);
    if (valueType(prop) !== "text_document") throw new ToolError("not_text", `"${prop.name}" is not a text document property.`);
    const time = optNum(op, "time");
    if (time === undefined && prop.numKeys > 0) throw new ToolError("has_keyframes", `"${prop.name}" is animated, so a text change needs a time.`, "Pass time to set or create a keyframe.");
    const base = (time === undefined ? prop.value : prop.valueAtTime(time, true)) as TextDocument;
    const doc = fromJson(prop, obj(op, "text_document"), base) as TextDocument;
    if (op.character_ranges !== undefined) {
      for (const range of list(op, "character_ranges") as Input[]) {
        applyCharacterStyle(doc.characterRange(num(range, "start"), num(range, "end")), range);
      }
    }
    if (time === undefined) prop.setValue(doc);
    else prop.setValueAtTime(time, doc);
    return { path: pathOf(prop), text_document: toJson(prop, time === undefined ? prop.value : prop.valueAtTime(time, true)) };
  },
};

const addToEssentialGraphics: Operation = {
  check(op, scope) {
    scope.checkNode(op);
    scope.checkComp(op.comp_id, "comp_id");
    optStr(op, "name");
  },
  run(op, scope) {
    const prop = property(op, scope);
    const comp = scope.comp(op.comp_id, "comp_id");
    if (!prop.canAddToMotionGraphicsTemplate(comp)) {
      throw new ToolError("cannot_add_to_essential_graphics", `"${prop.name}" cannot be added to the Essential Graphics panel of "${comp.name}".`);
    }
    prop.addToMotionGraphicsTemplateAs(comp, optStr(op, "name") ?? prop.name);
    return { path: pathOf(prop), comp_id: comp.id };
  },
};

const OPERATIONS: Record<string, Operation> = {
  set_value: setValue,
  add_keyframes: addKeyframes,
  set_keyframe: setKeyframe,
  remove_keyframes: removeKeyframes,
  set_expression: setExpression,
  add_property: addProperty,
  remove_property: removeProperty,
  move_property: moveProperty,
  set_enabled: setEnabled,
  rename: rename,
  set_text: setText,
  add_to_essential_graphics: addToEssentialGraphics,
};

const target = {
  type: "object",
  description: "The layer or composition that owns the property.",
  properties: {
    layer_id: { type: ["integer", "string"], description: "A layer id, or \"$ref\" for a layer created earlier in the same call." },
    comp_id: { type: ["integer", "string"], description: "A composition id. A composition owns only its marker track, path [\"ADBE Marker\"]." },
  },
};

const pathSchema = {
  type: "array",
  description: "Property path from the target down: match names for named children, 1-based positions inside indexed groups. May start with \"$ref\" to continue from a property added earlier in the same call.",
  items: { type: ["string", "integer"] },
};

export const editProperties: ToolDefinition = {
  name: "edit_properties",
  access: "write",
  description,
  inputSchema: {
    type: "object",
    properties: {
      operations: {
        type: "array",
        minItems: 1,
        description: "Operations applied in order as one undo step.",
        items: {
          type: "object",
          properties: {
            op: { type: "string", enum: Object.keys(OPERATIONS) },
            target,
            path: pathSchema,
            value: { description: "New value in After Effects form: number, array, color [r,g,b(,a)] in 0–1, or an object for text documents, markers and shapes." },
            time: { type: "number", description: "Composition time in seconds." },
            keys: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  time: { type: "number" },
                  value: {},
                  interpolation: { type: "object", properties: { in: { type: "string", enum: ["linear", "bezier", "hold"] }, out: { type: "string", enum: ["linear", "bezier", "hold"] } } },
                  ease: { type: "object", properties: { in: { type: "array", items: { type: "object", properties: { speed: { type: "number" }, influence: { type: "number" } } } }, out: { type: "array", items: { type: "object", properties: { speed: { type: "number" }, influence: { type: "number" } } } } } },
                },
                required: ["time", "value"],
              },
            },
            interpolation: { type: "object", properties: { in: { type: "string", enum: ["linear", "bezier", "hold"] }, out: { type: "string", enum: ["linear", "bezier", "hold"] } } },
            ease: { type: "object", description: "{in: [{speed, influence}], out: [...]}, one entry per dimension or one entry for all." },
            spatial_tangents: { type: "object", properties: { in: { type: "array", items: { type: "number" } }, out: { type: "array", items: { type: "number" } } } },
            roving: { type: "boolean" },
            continuous: { type: "boolean" },
            label: { type: "integer", minimum: 0, maximum: 16 },
            times: { type: "array", items: { type: "number" } },
            all: { type: "boolean" },
            expression: { type: "string" },
            enabled: { type: "boolean" },
            match_name: { type: "string" },
            name: { type: "string" },
            to_index: { type: "integer", minimum: 1 },
            text_document: { type: "object" },
            character_ranges: { type: "array", items: { type: "object", properties: { start: { type: "integer" }, end: { type: "integer" } }, required: ["start", "end"] } },
            comp_id: { type: ["integer", "string"] },
            ref: { type: "string" },
          },
          required: ["op", "target"],
        },
      },
    },
    required: ["operations"],
  },
  summarize(input, t) {
    const count = Array.isArray(input.operations) ? input.operations.length : 0;
    return t("tool.edit_properties", { count });
  },
  describeChanges(input, t) {
    const ops = Array.isArray(input.operations) ? (input.operations as Input[]) : [];
    return ops.map((op) => {
      const label = propertyLabel(op.target, op.path ?? (op.op === "set_text" ? TEXT_DOCUMENT_PATH : undefined));
      switch (op.op) {
        case "set_value":
          return t(op.time === undefined ? "op.set_value" : "op.set_value_at", { property: label, value: formatValue(op.value), time: formatValue(op.time) });
        case "add_keyframes": {
          const keys = Array.isArray(op.keys) ? (op.keys as Input[]) : [];
          return t("op.add_keyframes", { property: label, count: keys.length, keys: keys.map((key) => `${formatValue(key.time)}s ${formatValue(key.value)}`).join(" → ") });
        }
        case "set_keyframe":
          return t("op.set_keyframe", { property: label, time: formatValue(op.time) });
        case "remove_keyframes":
          return t(op.all === true ? "op.remove_all_keyframes" : "op.remove_keyframes", { property: label, count: Array.isArray(op.times) ? op.times.length : 0 });
        case "set_expression":
          return t("op.set_expression", { property: label, expression: formatValue(op.expression) });
        case "add_property":
          return t("op.add_property", { property: label, match_name: String(op.match_name) });
        case "remove_property":
          return t("op.remove_property", { property: label });
        case "move_property":
          return t("op.move_property", { property: label, index: formatValue(op.to_index) });
        case "set_enabled":
          return t(op.enabled === true ? "op.enable" : "op.disable", { property: label });
        case "rename":
          return t("op.rename", { property: label, name: String(op.name) });
        case "set_text":
          return t("op.set_text", { property: label });
        case "add_to_essential_graphics":
          return t("op.add_to_essential_graphics", { property: label });
        default:
          return String(op.op);
      }
    });
  },
  execute(input) {
    return runOperations(input, "EXPRESSIVE: edit properties", OPERATIONS);
  },
};
