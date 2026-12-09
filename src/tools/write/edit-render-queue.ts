import type { RenderQueueItem } from "aftereffects";
import { project } from "../../ae/host";
import description from "../../prompts/tools/edit_render_queue.md";
import { runOperations, type Operation } from "../batch";
import { itemLabel } from "../describe";
import { ToolError } from "../errors";
import { num, optNum, optStr, str, type Input } from "../input";
import type { ToolDefinition } from "../types";

function queueItem(index: number): RenderQueueItem {
  const queue = project().renderQueue;
  if (!Number.isInteger(index) || index < 1 || index > queue.numItems) {
    throw new ToolError("queue_item_not_found", `The render queue has no item ${index}; it holds ${queue.numItems}.`, "Call get_render_queue to see the current items.");
  }
  return queue.item(index);
}

function requireTemplate(templates: string[], name: string): void {
  if (!templates.includes(name)) throw new ToolError("unknown_template", `There is no template named "${name}".`, `Available templates: ${templates.join(", ")}.`);
}

const add: Operation = {
  check(op, scope) {
    scope.checkComp(op.comp_id, "comp_id");
  },
  run(op, scope) {
    const comp = scope.comp(op.comp_id, "comp_id");
    project().renderQueue.items.add(comp);
    return { index: project().renderQueue.numItems, comp_id: comp.id };
  },
};

const remove: Operation = {
  check(op) {
    num(op, "index");
  },
  run(op) {
    const item = queueItem(num(op, "index"));
    const comp = item.comp;
    item.remove();
    return { removed: { comp_id: comp.id, name: comp.name } };
  },
};

const applyTemplate: Operation = {
  check(op) {
    num(op, "index");
    str(op, "template");
  },
  run(op) {
    const item = queueItem(num(op, "index"));
    const template = str(op, "template");
    requireTemplate(item.templates, template);
    item.applyTemplate(template);
    return { index: num(op, "index"), template };
  },
};

const setOutput: Operation = {
  check(op) {
    num(op, "index");
    optNum(op, "module_index");
    optStr(op, "template");
    optStr(op, "path");
  },
  run(op) {
    const item = queueItem(num(op, "index"));
    const moduleIndex = optNum(op, "module_index") ?? 1;
    if (moduleIndex < 1 || moduleIndex > item.numOutputModules) {
      throw new ToolError("output_module_not_found", `Render item ${num(op, "index")} has ${item.numOutputModules} output modules.`);
    }
    const module = item.outputModule(moduleIndex);
    const template = optStr(op, "template");
    if (template !== undefined) {
      requireTemplate(module.templates, template);
      module.applyTemplate(template);
    }
    const path = optStr(op, "path");
    if (path !== undefined) module.file = path;
    return { index: num(op, "index"), module_index: moduleIndex, file: module.file };
  },
};

const OPERATIONS: Record<string, Operation> = { add, remove, apply_template: applyTemplate, set_output: setOutput };

export const editRenderQueue: ToolDefinition = {
  name: "edit_render_queue",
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
            comp_id: { type: ["integer", "string"] },
            index: { type: "integer", minimum: 1 },
            template: { type: "string" },
            module_index: { type: "integer", minimum: 1 },
            path: { type: "string" },
          },
          required: ["op"],
        },
      },
    },
    required: ["operations"],
  },
  summarize(input, t) {
    return t("tool.edit_render_queue", { count: Array.isArray(input.operations) ? input.operations.length : 0 });
  },
  describeChanges(input, t) {
    const ops = Array.isArray(input.operations) ? (input.operations as Input[]) : [];
    return ops.map((op) => {
      switch (op.op) {
        case "add":
          return t("op.queue_add", { comp: itemLabel(op.comp_id) });
        case "remove":
          return t("op.queue_remove", { index: String(op.index) });
        case "apply_template":
          return t("op.queue_template", { index: String(op.index), template: String(op.template) });
        case "set_output":
          return t("op.queue_output", { index: String(op.index) });
        default:
          return String(op.op);
      }
    });
  },
  execute(input) {
    return runOperations(input, "EXPRESSIVE: edit render queue", OPERATIONS);
  },
};
