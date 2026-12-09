import { ToolError } from "../tools/errors";

type Point = [number, number];

export interface PathShape {
  vertices: Point[];
  in_tangents: Point[];
  out_tangents: Point[];
  closed: boolean;
}

interface Vertex {
  point: Point;
  in: Point;
  out: Point;
}

const TOKENS = /[MmLlHhVvCcSsQqTtZzAa]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
const ARGUMENTS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, Z: 0 };

function toShape(vertices: Vertex[], closed: boolean): PathShape {
  if (closed && vertices.length > 1) {
    const first = vertices[0]!;
    const last = vertices[vertices.length - 1]!;
    if (Math.abs(first.point[0] - last.point[0]) < 1e-6 && Math.abs(first.point[1] - last.point[1]) < 1e-6) {
      first.in = last.in;
      vertices.pop();
    }
  }
  const relative = (handle: Point, point: Point): Point => [handle[0] - point[0], handle[1] - point[1]];
  return {
    vertices: vertices.map((vertex) => vertex.point),
    in_tangents: vertices.map((vertex) => relative(vertex.in, vertex.point)),
    out_tangents: vertices.map((vertex) => relative(vertex.out, vertex.point)),
    closed,
  };
}

export function parseSvgPath(data: string): PathShape[] {
  const tokens = data.match(TOKENS) ?? [];
  const shapes: PathShape[] = [];
  let vertices: Vertex[] = [];
  let current: Point = [0, 0];
  let start: Point = [0, 0];
  let lastCubic: Point | null = null;
  let lastQuad: Point | null = null;
  let command = "";
  let position = 0;

  const number = (): number => {
    const token = tokens[position++];
    if (token === undefined || /[a-zA-Z]/.test(token)) throw new ToolError("invalid_svg_path", `The path data ends early or has a missing number near "${command}".`);
    return Number(token);
  };
  const point = (relative: boolean): Point => {
    const x = number();
    const y = number();
    return relative ? [current[0] + x, current[1] + y] : [x, y];
  };
  const flush = (closed: boolean) => {
    if (vertices.length > 0) shapes.push(toShape(vertices, closed));
    vertices = [];
  };
  const lineTo = (target: Point) => {
    vertices.push({ point: target, in: target, out: target });
    current = target;
  };
  const cubicTo = (c1: Point, c2: Point, target: Point) => {
    const previous = vertices[vertices.length - 1];
    if (previous) previous.out = c1;
    vertices.push({ point: target, in: c2, out: target });
    current = target;
    lastCubic = c2;
  };

  while (position < tokens.length) {
    const token = tokens[position]!;
    if (/[a-zA-Z]/.test(token)) {
      command = token;
      position += 1;
      if (command === "A" || command === "a") throw new ToolError("invalid_svg_path", "Arc commands (A) are not supported.", "Convert arcs to cubic curves (C) first.");
    } else if (command === "") {
      throw new ToolError("invalid_svg_path", "Path data must start with a command such as M.");
    } else if (command === "M") {
      command = "L";
    } else if (command === "m") {
      command = "l";
    }
    const upper = command.toUpperCase();
    const relative = command !== upper;
    const cubic = lastCubic;
    const quad = lastQuad;
    lastCubic = null;
    lastQuad = null;
    switch (upper) {
      case "M": {
        flush(false);
        const target = point(relative);
        start = target;
        lineTo(target);
        break;
      }
      case "L":
        lineTo(point(relative));
        break;
      case "H": {
        const x = number();
        lineTo([relative ? current[0] + x : x, current[1]]);
        break;
      }
      case "V": {
        const y = number();
        lineTo([current[0], relative ? current[1] + y : y]);
        break;
      }
      case "C": {
        const c1 = point(relative);
        const c2 = point(relative);
        cubicTo(c1, c2, point(relative));
        break;
      }
      case "S": {
        const reflected: Point = cubic ? [2 * current[0] - cubic[0], 2 * current[1] - cubic[1]] : current;
        const c2 = point(relative);
        cubicTo(reflected, c2, point(relative));
        break;
      }
      case "Q":
      case "T": {
        const control: Point = upper === "Q" ? point(relative) : quad ? [2 * current[0] - quad[0], 2 * current[1] - quad[1]] : current;
        const from = current;
        const target = point(relative);
        cubicTo([from[0] + (2 / 3) * (control[0] - from[0]), from[1] + (2 / 3) * (control[1] - from[1])], [target[0] + (2 / 3) * (control[0] - target[0]), target[1] + (2 / 3) * (control[1] - target[1])], target);
        lastQuad = control;
        break;
      }
      case "Z":
        flush(true);
        current = start;
        break;
      default:
        throw new ToolError("invalid_svg_path", `Unknown path command "${command}".`);
    }
    if (ARGUMENTS[upper] === 0) command = "";
  }
  flush(false);
  if (shapes.length === 0) throw new ToolError("invalid_svg_path", "The path data contains no points.");
  return shapes;
}
