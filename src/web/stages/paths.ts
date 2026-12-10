import paper from "paper";
import { offset, offsetStroke } from "paperjs-offset";
import type { PathShape } from "../../ae/svg-path";
import type { ToolOutcome } from "../../tools/types";
import { jsonError } from "../../tools/types";
import type { PathOperand, PathOperation, PreparedPathOperation } from "../../tools/write/path-operations";
import { callHost } from "../host";

type Shape = paper.PathItem;

const DEFAULT_MITER_LIMIT = 4;
const MIN_AREA = 1e-6;
const DECIMALS = 10000;

let ready = false;

function ensurePaper(): void {
  if (ready) return;
  paper.setup(new paper.Size(1, 1));
  paper.settings.insertItems = false;
  ready = true;
}

function toPath(shape: PathShape): paper.Path {
  const segments = shape.vertices.map((point, index) => new paper.Segment(new paper.Point(point), new paper.Point(shape.in_tangents[index]!), new paper.Point(shape.out_tangents[index]!)));
  return new paper.Path({ segments, closed: shape.closed, insert: false });
}

function filled(operand: PathOperand): { shape: Shape | null; open: number } {
  let open = 0;
  const items = operand.items.flatMap((item) => {
    const closed = item.paths.filter((path) => path.closed && path.vertices.length > 1);
    open += item.paths.length - closed.length;
    if (closed.length === 0) return [];
    const compound = new paper.CompoundPath({ children: closed.map(toPath), fillRule: item.fill_rule, insert: false });
    return [compound.unite(new paper.Path({ insert: false }), { insert: false })];
  });
  const shape = items.length === 0 ? null : items.slice(1).reduce<Shape>((sum, item) => sum.unite(item, { insert: false }), items[0]!);
  return { shape, open };
}

function combine(operation: PathOperation, shapes: Shape[]): Shape {
  const [base, ...rest] = shapes;
  if (operation === "subtract") return base!.subtract(rest.slice(1).reduce<Shape>((sum, shape) => sum.unite(shape, { insert: false }), rest[0]!), { insert: false });
  const step = (sum: Shape, shape: Shape): Shape => {
    if (operation === "intersect") return sum.intersect(shape, { insert: false });
    if (operation === "exclude") return sum.exclude(shape, { insert: false });
    return sum.unite(shape, { insert: false });
  };
  return rest.reduce(step, base!);
}

function strokeOutline(operands: PathOperand[], input: Record<string, unknown>): Shape | null {
  const paths = operands.flatMap((operand) => operand.items.flatMap((item) => item.paths)).filter((path) => path.vertices.length > 1);
  const options = { join: (input.join as "miter" | "round" | "bevel" | undefined) ?? "miter", cap: (input.cap as "butt" | "round" | undefined) ?? "butt", limit: (input.miter_limit as number | undefined) ?? DEFAULT_MITER_LIMIT, insert: false };
  const outlines = paths.map((path) => offsetStroke(toPath(path), Number(input.width) / 2, options) as Shape);
  return outlines.length === 0 ? null : outlines.slice(1).reduce<Shape>((sum, outline) => sum.unite(outline, { insert: false }), outlines[0]!);
}

function compute(prepared: PreparedPathOperation, input: Record<string, unknown>): { result: Shape | null; skippedOpen: number } {
  const operation = input.operation as PathOperation;
  if (operation === "outline_stroke") return { result: strokeOutline(prepared.operands, input), skippedOpen: 0 };
  const parts = prepared.operands.map(filled);
  const skippedOpen = parts.reduce((sum, part) => sum + part.open, 0);
  const empty = prepared.operands.find((_, index) => !parts[index]!.shape);
  if (empty) throw new Error(`"${empty.label}" has only open paths, which enclose no area.`);
  const shapes = parts.map((part) => part.shape!);
  if (operation !== "offset") return { result: combine(operation, shapes), skippedOpen };
  const merged = combine("union", shapes);
  const options = { join: (input.join as "miter" | "round" | "bevel" | undefined) ?? "miter", limit: (input.miter_limit as number | undefined) ?? DEFAULT_MITER_LIMIT, insert: false };
  return { result: offset(merged as paper.Path | paper.CompoundPath, Number(input.distance), options) as Shape, skippedOpen };
}

function rounded(point: paper.Point): [number, number] {
  return [Math.round(point.x * DECIMALS) / DECIMALS, Math.round(point.y * DECIMALS) / DECIMALS];
}

function shapesOf(result: Shape): PathShape[] {
  const children = result instanceof paper.CompoundPath ? (result.children as paper.Path[]) : [result as paper.Path];
  return children
    .filter((path) => path.segments.length > 1 && (!path.closed || Math.abs(path.area) > MIN_AREA))
    .map((path) => ({
      vertices: path.segments.map((segment) => rounded(segment.point)),
      in_tangents: path.segments.map((segment) => rounded(segment.handleIn)),
      out_tangents: path.segments.map((segment) => rounded(segment.handleOut)),
      closed: path.closed,
    }));
}

export async function runPathOperation(preparedJson: Record<string, unknown>, input: Record<string, unknown>): Promise<ToolOutcome> {
  ensurePaper();
  const prepared = preparedJson as unknown as PreparedPathOperation;
  const { result, skippedOpen } = compute(prepared, input);
  const paths = result ? shapesOf(result) : [];
  if (paths.length === 0) return jsonError({ code: "empty_result", message: `The ${String(input.operation)} leaves no shape, so no layer was created.` });
  return callHost("writePathOperation", {
    operation: input.operation as PathOperation,
    layer_ids: prepared.layer_ids,
    result_name: prepared.result_name,
    paths,
    paint: prepared.paint,
    delete_original: input.delete_original === true,
    ignored_modifiers: prepared.ignored_modifiers,
    skipped_open_paths: skippedOpen,
  });
}
