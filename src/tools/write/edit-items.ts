import type { CompItem, Item } from "aftereffects";
import { ae, enumValue, importFile as importItem, itemKind, project } from "../../ae/host";
import { round } from "../../ae/time";
import description from "../../prompts/tools/edit_items.md";
import { runOperations, type Operation, type Scope } from "../batch";
import { itemLabel } from "../describe";
import { ToolError } from "../errors";
import { has, num, numbers, obj, oneOf, optBool, optNum, optStr, str, type Input } from "../input";
import type { ToolDefinition } from "../types";

const IMPORT_AS = { footage: "FOOTAGE", comp: "COMP", comp_cropped_layers: "COMP_CROPPED_LAYERS", project: "PROJECT" } as const;
const SOURCES = ["file", "sequence", "solid", "placeholder"] as const;

function describeItem(item: Item): Input {
  return { item_id: item.id, name: item.name, kind: itemKind(item) };
}

function moveInto(item: Item, folderId: unknown, scope: Scope): void {
  if (folderId === null) item.parentFolder = project().rootFolder;
  else if (folderId !== undefined) item.parentFolder = scope.folder(folderId, "folder_id");
}

const COMP_SETTINGS: Array<[field: string, apply: (comp: CompItem, op: Input) => void]> = [
  ["name", (comp, op) => (comp.name = str(op, "name"))],
  ["width", (comp, op) => (comp.width = num(op, "width"))],
  ["height", (comp, op) => (comp.height = num(op, "height"))],
  ["pixel_aspect", (comp, op) => (comp.pixelAspect = num(op, "pixel_aspect"))],
  ["frame_rate", (comp, op) => (comp.frameRate = num(op, "frame_rate"))],
  ["duration", (comp, op) => (comp.duration = num(op, "duration"))],
  ["bg_color", (comp, op) => (comp.bgColor = numbers(op, "bg_color").slice(0, 3))],
  ["time", (comp, op) => (comp.time = num(op, "time"))],
  ["motion_blur", (comp, op) => (comp.motionBlur = Boolean(op.motion_blur))],
  ["shutter_angle", (comp, op) => (comp.shutterAngle = num(op, "shutter_angle"))],
  ["shutter_phase", (comp, op) => (comp.shutterPhase = num(op, "shutter_phase"))],
  ["motion_blur_samples", (comp, op) => (comp.motionBlurSamplesPerFrame = num(op, "motion_blur_samples"))],
  ["resolution_factor", (comp, op) => (comp.resolutionFactor = numbers(op, "resolution_factor", 2))],
  ["renderer", (comp, op) => (comp.renderer = str(op, "renderer"))],
  ["frame_blending", (comp, op) => (comp.frameBlending = Boolean(op.frame_blending))],
  ["hide_shy_layers", (comp, op) => (comp.hideShyLayers = Boolean(op.hide_shy_layers))],
  [
    "work_area",
    (comp, op) => {
      const area = obj(op, "work_area");
      const start = num(area, "start");
      comp.workAreaStart = start;
      comp.workAreaDuration = num(area, "end") - start;
    },
  ],
];

function describeComp(comp: CompItem): Input {
  return {
    ...describeItem(comp),
    width: comp.width,
    height: comp.height,
    frame_rate: round(comp.frameRate, 3),
    duration: round(comp.duration),
    work_area: { start: round(comp.workAreaStart), end: round(comp.workAreaStart + comp.workAreaDuration) },
  };
}

const createComp: Operation = {
  check(op, scope) {
    str(op, "name");
    num(op, "width");
    num(op, "height");
    num(op, "duration");
    num(op, "frame_rate");
    optNum(op, "pixel_aspect");
    if (has(op, "bg_color")) numbers(op, "bg_color");
    if (has(op, "folder_id")) scope.checkFolder(op.folder_id, "folder_id");
    scope.declare(op, "item");
  },
  run(op, scope) {
    const comp = project().items.addComp(str(op, "name"), num(op, "width"), num(op, "height"), optNum(op, "pixel_aspect") ?? 1, num(op, "duration"), num(op, "frame_rate"));
    if (has(op, "bg_color")) comp.bgColor = numbers(op, "bg_color").slice(0, 3);
    moveInto(comp, op.folder_id, scope);
    scope.bindItem(op, comp);
    return describeComp(comp);
  },
};

const setComp: Operation = {
  check(op, scope) {
    scope.checkComp(op.comp_id, "comp_id");
    if (!COMP_SETTINGS.some(([field]) => has(op, field))) {
      throw new ToolError("invalid_input", "Give at least one composition setting to change.", `Settings: ${COMP_SETTINGS.map(([field]) => field).join(", ")}.`);
    }
  },
  run(op, scope) {
    const comp = scope.comp(op.comp_id, "comp_id");
    for (const [field, apply] of COMP_SETTINGS) {
      if (has(op, field)) apply(comp, op);
    }
    return describeComp(comp);
  },
};

const createFolder: Operation = {
  check(op, scope) {
    str(op, "name");
    if (has(op, "folder_id")) scope.checkFolder(op.folder_id, "folder_id");
    scope.declare(op, "item");
  },
  run(op, scope) {
    const folder = project().items.addFolder(str(op, "name"));
    moveInto(folder, op.folder_id, scope);
    scope.bindItem(op, folder);
    return describeItem(folder);
  },
};

const move: Operation = {
  check(op, scope) {
    scope.checkItem(op.item_id, "item_id");
    if (op.folder_id !== null) scope.checkFolder(op.folder_id, "folder_id");
  },
  run(op, scope) {
    const item = scope.item(op.item_id, "item_id");
    moveInto(item, op.folder_id, scope);
    return { ...describeItem(item), folder_id: item.parentFolder.id };
  },
};

const setItem: Operation = {
  check(op, scope) {
    scope.checkItem(op.item_id, "item_id");
    optStr(op, "name");
    optNum(op, "label");
    optStr(op, "comment");
  },
  run(op, scope) {
    const item = scope.item(op.item_id, "item_id");
    const name = optStr(op, "name");
    if (name !== undefined) item.name = name;
    const label = optNum(op, "label");
    if (label !== undefined) item.label = label;
    const comment = optStr(op, "comment");
    if (comment !== undefined) item.comment = comment;
    return describeItem(item);
  },
};

const remove: Operation = {
  check(op, scope) {
    scope.checkItem(op.item_id, "item_id");
  },
  run(op, scope) {
    const item = scope.item(op.item_id, "item_id");
    const removed = describeItem(item);
    item.remove();
    return { removed };
  },
};

const importFile: Operation = {
  check(op, scope) {
    str(op, "path");
    optBool(op, "sequence");
    optBool(op, "force_alphabetical");
    if (has(op, "import_as")) oneOf(op, "import_as", Object.keys(IMPORT_AS) as Array<keyof typeof IMPORT_AS>);
    if (has(op, "folder_id")) scope.checkFolder(op.folder_id, "folder_id");
    scope.declare(op, "item");
  },
  run(op, scope) {
    const options = new ae.ImportOptions(str(op, "path"));
    if (optBool(op, "sequence")) options.sequence = true;
    if (optBool(op, "force_alphabetical")) options.forceAlphabetical = true;
    if (has(op, "import_as")) {
      const importAs = enumValue(ae.ImportAsType, IMPORT_AS[oneOf(op, "import_as", Object.keys(IMPORT_AS) as Array<keyof typeof IMPORT_AS>)], "import type");
      if (!options.canImportAs(importAs)) throw new ToolError("cannot_import_as", `This file cannot be imported as ${String(op.import_as)}.`);
      options.importAs = importAs;
    }
    const item = importItem(options);
    moveInto(item, op.folder_id, scope);
    scope.bindItem(op, item);
    return describeItem(item);
  },
};

const importPlaceholder: Operation = {
  check(op, scope) {
    str(op, "name");
    for (const field of ["width", "height", "frame_rate", "duration"]) num(op, field);
    if (has(op, "folder_id")) scope.checkFolder(op.folder_id, "folder_id");
    scope.declare(op, "item");
  },
  run(op, scope) {
    const item = project().importPlaceholder(str(op, "name"), num(op, "width"), num(op, "height"), num(op, "frame_rate"), num(op, "duration"));
    moveInto(item, op.folder_id, scope);
    scope.bindItem(op, item);
    return describeItem(item);
  },
};

const replaceFootage: Operation = {
  check(op, scope) {
    scope.checkFootage(op.item_id, "item_id");
    const source = oneOf(op, "source", SOURCES);
    if (source === "file" || source === "sequence") str(op, "path");
    if (source === "solid") {
      numbers(op, "color");
      str(op, "name");
      num(op, "width");
      num(op, "height");
    }
    if (source === "placeholder") {
      str(op, "name");
      for (const field of ["width", "height", "frame_rate", "duration"]) num(op, field);
    }
  },
  run(op, scope) {
    const footage = scope.footage(op.item_id, "item_id");
    switch (oneOf(op, "source", SOURCES)) {
      case "file":
        footage.replace(str(op, "path"));
        break;
      case "sequence":
        footage.replaceWithSequence(str(op, "path"), optBool(op, "force_alphabetical") ?? false);
        break;
      case "solid":
        footage.replaceWithSolid(numbers(op, "color").slice(0, 3), str(op, "name"), num(op, "width"), num(op, "height"), optNum(op, "pixel_aspect") ?? 1);
        break;
      case "placeholder":
        footage.replaceWithPlaceholder(str(op, "name"), num(op, "width"), num(op, "height"), num(op, "frame_rate"), num(op, "duration"));
        break;
    }
    return describeItem(footage);
  },
};

function timeDisplayValue(name: string): number {
  if (!ae.TimeDisplayType) throw new ToolError("unsupported", "This version of After Effects does not expose time display types to plugins.");
  return enumValue(ae.TimeDisplayType, name, "time display type");
}

const setProject: Operation = {
  check(op) {
    if (has(op, "bits_per_channel") && ![8, 16, 32].includes(num(op, "bits_per_channel"))) {
      throw new ToolError("invalid_input", `"bits_per_channel" must be 8, 16 or 32.`);
    }
    optStr(op, "working_space");
    if (has(op, "time_display")) timeDisplayValue(str(op, "time_display"));
    if (has(op, "expression_engine")) oneOf(op, "expression_engine", ["extendscript", "javascript-1.0"] as const);
  },
  run(op) {
    const current = project();
    if (has(op, "bits_per_channel")) current.bitsPerChannel = num(op, "bits_per_channel");
    const workingSpace = optStr(op, "working_space");
    if (workingSpace !== undefined) current.workingSpace = workingSpace;
    if (has(op, "time_display")) current.timeDisplayType = timeDisplayValue(str(op, "time_display"));
    if (has(op, "expression_engine")) current.expressionEngine = str(op, "expression_engine");
    return { bits_per_channel: current.bitsPerChannel, working_space: current.workingSpace, expression_engine: current.expressionEngine };
  },
};

const OPERATIONS: Record<string, Operation> = {
  create_comp: createComp,
  set_comp: setComp,
  create_folder: createFolder,
  move,
  set_item: setItem,
  delete: remove,
  import: importFile,
  import_placeholder: importPlaceholder,
  replace_footage: replaceFootage,
  set_project: setProject,
};

const idOrRef = { type: ["integer", "string"] };

export const editItems: ToolDefinition = {
  name: "edit_items",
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
            item_id: idOrRef,
            comp_id: idOrRef,
            folder_id: { type: ["integer", "string", "null"] },
            name: { type: "string" },
            width: { type: "number" },
            height: { type: "number" },
            pixel_aspect: { type: "number" },
            frame_rate: { type: "number" },
            duration: { type: "number" },
            bg_color: { type: "array", items: { type: "number" } },
            time: { type: "number" },
            work_area: { type: "object", properties: { start: { type: "number" }, end: { type: "number" } }, required: ["start", "end"] },
            motion_blur: { type: "boolean" },
            shutter_angle: { type: "number" },
            shutter_phase: { type: "number" },
            motion_blur_samples: { type: "integer" },
            resolution_factor: { type: "array", items: { type: "integer" } },
            renderer: { type: "string" },
            frame_blending: { type: "boolean" },
            hide_shy_layers: { type: "boolean" },
            label: { type: "integer", minimum: 0, maximum: 16 },
            comment: { type: "string" },
            path: { type: "string" },
            sequence: { type: "boolean" },
            force_alphabetical: { type: "boolean" },
            import_as: { type: "string", enum: Object.keys(IMPORT_AS) },
            source: { type: "string", enum: [...SOURCES] },
            color: { type: "array", items: { type: "number" } },
            bits_per_channel: { type: "integer", enum: [8, 16, 32] },
            working_space: { type: "string" },
            time_display: { type: "string" },
            expression_engine: { type: "string", enum: ["extendscript", "javascript-1.0"] },
            ref: { type: "string" },
          },
          required: ["op"],
        },
      },
    },
    required: ["operations"],
  },
  summarize(input, t) {
    return t("tool.edit_items", { count: Array.isArray(input.operations) ? input.operations.length : 0 });
  },
  describeChanges(input, t) {
    const ops = Array.isArray(input.operations) ? (input.operations as Input[]) : [];
    return ops.map((op) => {
      switch (op.op) {
        case "create_comp":
          return t("op.create_comp", { name: String(op.name), width: String(op.width), height: String(op.height), frame_rate: String(op.frame_rate), duration: String(op.duration) });
        case "set_comp":
          return t("op.set_comp", { comp: itemLabel(op.comp_id), fields: Object.keys(op).filter((key) => !["op", "comp_id"].includes(key)).join(", ") });
        case "create_folder":
          return t("op.create_folder", { name: String(op.name) });
        case "move":
          return t("op.move_item", { item: itemLabel(op.item_id), folder: op.folder_id === null ? "/" : itemLabel(op.folder_id) });
        case "set_item":
          return t("op.set_item", { item: itemLabel(op.item_id) });
        case "delete":
          return t("op.delete_item", { item: itemLabel(op.item_id) });
        case "import":
          return t("op.import", { path: String(op.path) });
        case "import_placeholder":
          return t("op.import_placeholder", { name: String(op.name) });
        case "replace_footage":
          return t("op.replace_footage", { item: itemLabel(op.item_id), source: String(op.source) });
        case "set_project":
          return t("op.set_project", { fields: Object.keys(op).filter((key) => key !== "op").join(", ") });
        default:
          return String(op.op);
      }
    });
  },
  execute(input) {
    return runOperations(input, "EXPRESSIVE: edit project items", OPERATIONS);
  },
};
