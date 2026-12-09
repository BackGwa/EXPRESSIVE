import type { CompItem, FolderItem, FootageItem, Item, Layer, PropertyBase } from "aftereffects";
import { findComp, findFolder, findFootage, findItem, findLayer } from "../ae/host";
import { pathOf, resolvePath, type PathSegment, type PropertyTarget } from "../ae/paths";
import { inUndoGroup } from "../ae/undo";
import { ToolError, toErrorPayload } from "./errors";
import { list, path, str, type Input } from "./input";
import { jsonError, jsonResult, type ToolOutcome } from "./types";

type RefKind = "layer" | "item" | "property";

type RefValue =
  | { kind: "layer"; id: number }
  | { kind: "item"; id: number }
  | { kind: "property"; target: PropertyTarget; path: PathSegment[] };

function isRefName(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("$");
}

function targetFields(op: Input): Input {
  const target = op.target;
  if (!target || typeof target !== "object") throw new ToolError("invalid_input", `"target" must be {"layer_id": …} or {"comp_id": …}.`);
  const fields = target as Input;
  if (fields.layer_id === undefined && fields.comp_id === undefined) throw new ToolError("invalid_input", `"target" must contain layer_id or comp_id.`);
  return fields;
}

export class Scope {
  private readonly declared = new Map<string, RefKind>();
  private readonly values = new Map<string, RefValue>();

  declare(op: Input, kind: RefKind): void {
    if (op.ref === undefined) return;
    const name = str(op, "ref");
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
      throw new ToolError("invalid_ref", `Ref "${name}" must start with a letter or underscore and use only letters, digits and underscores.`);
    }
    if (this.declared.has(name)) throw new ToolError("duplicate_ref", `Ref "${name}" is declared twice in this call.`);
    this.declared.set(name, kind);
  }

  bindLayer(op: Input, layer: Layer): void {
    if (typeof op.ref === "string") this.values.set(op.ref, { kind: "layer", id: layer.id });
  }

  bindItem(op: Input, item: Item): void {
    if (typeof op.ref === "string") this.values.set(op.ref, { kind: "item", id: item.id });
  }

  bindProperty(op: Input, target: PropertyTarget, node: PropertyBase): void {
    if (typeof op.ref === "string") this.values.set(op.ref, { kind: "property", target, path: pathOf(node) });
  }

  layer(value: unknown, field: string): Layer {
    return findLayer(this.id(value, field, "layer"));
  }

  item(value: unknown, field: string): Item {
    return findItem(this.id(value, field, "item"));
  }

  comp(value: unknown, field: string): CompItem {
    return findComp(this.id(value, field, "item"));
  }

  folder(value: unknown, field: string): FolderItem {
    return findFolder(this.id(value, field, "item"));
  }

  footage(value: unknown, field: string): FootageItem {
    return findFootage(this.id(value, field, "item"));
  }

  checkLayer(value: unknown, field: string): void {
    if (!this.isRef(value, field, "layer")) findLayer(this.number(value, field));
  }

  checkComp(value: unknown, field: string): void {
    if (!this.isRef(value, field, "item")) findComp(this.number(value, field));
  }

  checkFolder(value: unknown, field: string): void {
    if (!this.isRef(value, field, "item")) findFolder(this.number(value, field));
  }

  checkItem(value: unknown, field: string): void {
    if (!this.isRef(value, field, "item")) findItem(this.number(value, field));
  }

  checkFootage(value: unknown, field: string): void {
    if (!this.isRef(value, field, "item")) findFootage(this.number(value, field));
  }

  checkTarget(op: Input): void {
    const fields = targetFields(op);
    if (fields.layer_id !== undefined) this.checkLayer(fields.layer_id, "target.layer_id");
    else this.checkComp(fields.comp_id, "target.comp_id");
  }

  checkPath(op: Input): void {
    const head = path(op)[0];
    if (isRefName(head)) this.isRef(head, "path[0]", "property");
  }

  checkNode(op: Input): void {
    this.checkTarget(op);
    this.checkPath(op);
  }

  node(op: Input): { target: PropertyTarget; node: PropertyBase } {
    const segments = path(op);
    const head = segments[0];
    if (isRefName(head)) {
      const ref = this.values.get(head.slice(1));
      if (ref?.kind !== "property") throw new ToolError("unknown_ref", `Ref "${head}" does not name a property created earlier in this call.`);
      return { target: ref.target, node: resolvePath(ref.target, [...ref.path, ...segments.slice(1)]) };
    }
    const target = this.target(op);
    return { target, node: resolvePath(target, segments) };
  }

  private target(op: Input): PropertyTarget {
    const fields = targetFields(op);
    if (fields.layer_id !== undefined) return { layer_id: this.id(fields.layer_id, "target.layer_id", "layer") };
    return { comp_id: this.id(fields.comp_id, "target.comp_id", "item") };
  }

  private id(value: unknown, field: string, kind: "layer" | "item"): number {
    if (isRefName(value)) {
      const ref = this.values.get(value.slice(1));
      if (!ref || ref.kind !== kind) throw new ToolError("unknown_ref", `"${field}" refers to ${value}, which is not a ${kind} created earlier in this call.`);
      return ref.id;
    }
    return this.number(value, field);
  }

  private isRef(value: unknown, field: string, kind: RefKind): boolean {
    if (!isRefName(value)) return false;
    const declared = this.declared.get(value.slice(1));
    if (declared !== kind) {
      throw new ToolError("unknown_ref", `"${field}" refers to ${value}, but no earlier operation in this call declares a ${kind} with ref "${value.slice(1)}".`);
    }
    return true;
  }

  private number(value: unknown, field: string): number {
    if (typeof value !== "number") throw new ToolError("invalid_input", `"${field}" must be a numeric id or a "$ref".`);
    return value;
  }
}

export interface Operation {
  check(op: Input, scope: Scope): void;
  run(op: Input, scope: Scope): Input | Promise<Input>;
}

export async function runOperations(input: Input, undoName: string, operations: Record<string, Operation>): Promise<ToolOutcome> {
  const ops = list(input, "operations") as Input[];
  if (ops.length === 0) return jsonError({ code: "invalid_input", message: `"operations" is empty.` });

  const scope = new Scope();
  for (const [index, op] of ops.entries()) {
    try {
      operationOf(op, operations).check(op, scope);
    } catch (error) {
      return jsonError({ failed: { op_index: index, op: op?.op, ...toErrorPayload(error) }, applied: [], note: "Nothing was changed because this operation failed validation." });
    }
  }

  const applied: Input[] = [];
  const failed = await inUndoGroup(undoName, async (): Promise<Input | null> => {
    for (const [index, op] of ops.entries()) {
      try {
        const result = await operationOf(op, operations).run(op, scope);
        applied.push({ op_index: index, op: op.op, ...result });
      } catch (error) {
        return { op_index: index, op: op.op, ...toErrorPayload(error) };
      }
    }
    return null;
  });

  if (failed) {
    return jsonError({
      applied,
      failed,
      not_run: ops.length - applied.length - 1,
      note: "Operations before the failure were applied and remain in one undo step; later operations were not run.",
    });
  }
  return jsonResult({ applied });
}

function operationOf(op: Input, operations: Record<string, Operation>): Operation {
  if (!op || typeof op !== "object") throw new ToolError("invalid_input", "Each operation must be an object.");
  const name = op.op;
  const operation = typeof name === "string" ? operations[name] : undefined;
  if (!operation) {
    throw new ToolError("unknown_operation", `Unknown operation ${JSON.stringify(name)}.`, `Valid operations are: ${Object.keys(operations).join(", ")}.`);
  }
  return operation;
}
