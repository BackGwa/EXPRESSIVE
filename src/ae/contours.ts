export interface Contour {
  vertices: number[][];
  inTangents: number[][];
  outTangents: number[][];
  closed: boolean;
}

const STEPS = 8;

function cubic(a: number, b: number, c: number, d: number, t: number): number {
  const u = 1 - t;
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
}

function polygon(contour: Contour): number[][] {
  const { vertices, inTangents, outTangents } = contour;
  const count = vertices.length;
  const points: number[][] = [];
  const segments = contour.closed ? count : count - 1;
  for (let i = 0; i < segments; i++) {
    const from = vertices[i]!;
    const to = vertices[(i + 1) % count]!;
    const c1 = [from[0]! + outTangents[i]![0]!, from[1]! + outTangents[i]![1]!];
    const c2 = [to[0]! + inTangents[(i + 1) % count]![0]!, to[1]! + inTangents[(i + 1) % count]![1]!];
    for (let step = 0; step < STEPS; step++) {
      const t = step / STEPS;
      points.push([cubic(from[0]!, c1[0]!, c2[0]!, to[0]!, t), cubic(from[1]!, c1[1]!, c2[1]!, to[1]!, t)]);
    }
  }
  if (points.length === 0 && count > 0) points.push(vertices[0]!);
  return points;
}

function area(points: number[][]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    sum += a[0]! * b[1]! - b[0]! * a[1]!;
  }
  return Math.abs(sum / 2);
}

function inside(points: number[][], point: number[]): boolean {
  let result = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i]!;
    const b = points[j]!;
    if (a[1]! > point[1]! !== b[1]! > point[1]! && point[0]! < ((b[0]! - a[0]!) * (point[1]! - a[1]!)) / (b[1]! - a[1]!) + a[0]!) result = !result;
  }
  return result;
}

export function groupContours(contours: Contour[]): number[][] {
  const shapes = contours.map((contour) => ({ points: polygon(contour), closed: contour.closed }));
  const areas = shapes.map((shape) => area(shape.points));
  const containers = shapes.map((shape, index) =>
    shape.closed ? shapes.flatMap((other, otherIndex) => (otherIndex !== index && other.closed && areas[otherIndex]! > areas[index]! && inside(other.points, shape.points[0]!) ? [otherIndex] : [])) : [],
  );
  const parts = new Map<number, number[]>();
  shapes.forEach((_, index) => {
    const depth = containers[index]!.length;
    if (depth % 2 === 0) {
      parts.set(index, [...(parts.get(index) ?? []), index]);
      return;
    }
    const parent = containers[index]!.filter((candidate) => containers[candidate]!.length === depth - 1).sort((a, b) => areas[a]! - areas[b]!)[0]!;
    parts.set(parent, [...(parts.get(parent) ?? []), index]);
  });
  return [...parts.entries()].sort((a, b) => a[0] - b[0]).map(([, members]) => members.sort((a, b) => a - b));
}
