import type { ToolOutcome } from "../../tools/types";

type Vector = number[];

interface Node {
  layer_id: number | null;
  name: string | null;
  position: Vector;
  direction?: Vector;
}

interface Camera extends Node {
  direction: Vector;
  right: Vector;
  down: Vector;
  zoom: number;
}

interface Prepared {
  comp_id: number;
  name: string;
  time: number;
  comp_size: [number, number];
  camera: Camera;
  layers: Array<{ layer_id: number; name: string; corners: Vector[] }>;
  other_cameras: Node[];
  lights: Array<Node & { light_type?: string }>;
}

interface View {
  title: string;
  horizontal: { axis: number; name: string };
  vertical: { axis: number; name: string; flipped: boolean };
}

interface Frame {
  left: number;
  scale: number;
  center: [number, number];
  view: View;
}

const PANEL = 720;
const FACE = 4;
const PADDING = 64;
const BACKGROUND = "#15171c";
const GRID = "#2a2e37";
const TEXT = "#e8eaf0";
const MUTED = "#8b93a5";
const LAYER = "#6fb1ff";
const CAMERA = "#ffd166";
const OTHER_CAMERA = "#b89a4a";
const LIGHT = "#ff8f6b";

const VIEWS: View[] = [
  { title: "TOP", horizontal: { axis: 0, name: "x" }, vertical: { axis: 2, name: "z", flipped: true } },
  { title: "SIDE", horizontal: { axis: 2, name: "z" }, vertical: { axis: 1, name: "y", flipped: false } },
];

function along(origin: Vector, direction: Vector, length: number): Vector {
  return origin.map((value, axis) => value + direction[axis]! * length);
}

function frustumCorners(camera: Camera, size: [number, number], depth: number): Vector[] {
  const reach = depth / camera.zoom;
  const center = along(camera.position, camera.direction, depth);
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([h, v]) => along(along(center, camera.right, (h! * size[0] * reach) / 2), camera.down, (v! * size[1] * reach) / 2));
}

function depthFrom(camera: Camera, point: Vector): number {
  return point.reduce((sum, value, axis) => sum + (value - camera.position[axis]!) * camera.direction[axis]!, 0);
}

function fit(view: View, points: Vector[], left: number): Frame {
  const horizontal = points.map((point) => point[view.horizontal.axis]!);
  const vertical = points.map((point) => point[view.vertical.axis]!);
  const spanH = Math.max(...horizontal) - Math.min(...horizontal);
  const spanV = Math.max(...vertical) - Math.min(...vertical);
  return {
    left,
    scale: (PANEL - PADDING * 2) / Math.max(spanH, spanV, 1),
    center: [(Math.max(...horizontal) + Math.min(...horizontal)) / 2, (Math.max(...vertical) + Math.min(...vertical)) / 2],
    view,
  };
}

function place(frame: Frame, point: Vector): [number, number] {
  const h = (point[frame.view.horizontal.axis]! - frame.center[0]) * frame.scale;
  const v = (point[frame.view.vertical.axis]! - frame.center[1]) * frame.scale;
  return [frame.left + PANEL / 2 + h, PANEL / 2 + (frame.view.vertical.flipped ? -v : v)];
}

function outline(context: CanvasRenderingContext2D, frame: Frame, points: Vector[], closed: boolean): void {
  context.beginPath();
  points.forEach((point, index) => {
    const [x, y] = place(frame, point);
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  });
  if (closed) context.closePath();
}

function label(context: CanvasRenderingContext2D, text: string, x: number, y: number, color: string): void {
  context.font = "bold 15px sans-serif";
  context.lineWidth = 4;
  context.strokeStyle = BACKGROUND;
  context.strokeText(text, x, y);
  context.fillStyle = color;
  context.fillText(text, x, y);
}

function gridStep(scale: number): number {
  const target = 90 / scale;
  const magnitude = 10 ** Math.floor(Math.log10(target));
  return [1, 2, 5, 10].map((factor) => factor * magnitude).find((step) => step >= target)!;
}

function drawGrid(context: CanvasRenderingContext2D, frame: Frame): void {
  const step = gridStep(frame.scale);
  const half = PANEL / 2 / frame.scale;
  context.font = "12px sans-serif";
  context.lineWidth = 1;
  for (const [axisIndex, center] of frame.center.entries()) {
    for (let value = Math.ceil((center - half) / step) * step; value <= center + half; value += step) {
      const point: Vector = [0, 0, 0];
      point[frame.view.horizontal.axis] = axisIndex === 0 ? value : frame.center[0];
      point[frame.view.vertical.axis] = axisIndex === 1 ? value : frame.center[1];
      const [x, y] = place(frame, point);
      context.strokeStyle = GRID;
      context.beginPath();
      if (axisIndex === 0) {
        context.moveTo(x, 0);
        context.lineTo(x, PANEL);
      } else {
        context.moveTo(frame.left, y);
        context.lineTo(frame.left + PANEL, y);
      }
      context.stroke();
      context.fillStyle = MUTED;
      if (axisIndex === 0) context.fillText(String(Math.round(value)), x + 4, PANEL - 8);
      else if (y > 44) context.fillText(String(Math.round(value)), frame.left + 6, y - 4);
    }
  }
  context.fillStyle = TEXT;
  context.font = "bold 14px sans-serif";
  context.fillText(`${frame.view.title}  ${frame.view.horizontal.name} → , ${frame.view.vertical.name} ${frame.view.vertical.flipped ? "↑" : "↓"}`, frame.left + 12, 22);
}

function drawNode(context: CanvasRenderingContext2D, frame: Frame, node: Node, text: string, color: string, reach: number): void {
  const [x, y] = place(frame, node.position);
  if (node.direction) {
    const [tipX, tipY] = place(frame, along(node.position, node.direction, reach));
    context.strokeStyle = color;
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(tipX, tipY);
    context.stroke();
  }
  context.fillStyle = color;
  context.beginPath();
  context.arc(x, y, 6, 0, Math.PI * 2);
  context.fill();
  label(context, text, x + 9, y - 9, color);
}

function drawView(context: CanvasRenderingContext2D, frame: Frame, scene: Prepared, far: number): void {
  context.save();
  context.beginPath();
  context.rect(frame.left, 0, PANEL, PANEL);
  context.clip();
  drawGrid(context, frame);
  const { camera } = scene;
  const farCorners = frustumCorners(camera, scene.comp_size, far);
  context.strokeStyle = CAMERA;
  context.lineWidth = 1;
  context.setLineDash([6, 5]);
  for (const corner of farCorners) {
    outline(context, frame, [camera.position, corner], false);
    context.stroke();
  }
  outline(context, frame, farCorners, true);
  context.stroke();
  context.setLineDash([]);
  outline(context, frame, frustumCorners(camera, scene.comp_size, camera.zoom), true);
  context.stroke();
  scene.layers.forEach((layer, index) => {
    context.fillStyle = "rgba(111, 177, 255, 0.18)";
    context.strokeStyle = LAYER;
    context.lineWidth = 2;
    for (let start = 0; start < layer.corners.length; start += FACE) {
      outline(context, frame, layer.corners.slice(start, start + FACE), true);
      context.fill();
      context.stroke();
    }
    for (let corner = FACE; corner < layer.corners.length; corner++) {
      outline(context, frame, [layer.corners[corner - FACE]!, layer.corners[corner]!], false);
      context.stroke();
    }
    const middle = layer.corners[0]!.map((_, axis) => layer.corners.reduce((sum, corner) => sum + corner[axis]!, 0) / layer.corners.length);
    const [x, y] = place(frame, middle);
    label(context, String(index + 1), x + 6, y - 6, TEXT);
  });
  const reach = 40 / frame.scale;
  scene.lights.forEach((light, index) => drawNode(context, frame, light, `L${index + 1}`, LIGHT, reach));
  scene.other_cameras.forEach((other, index) => drawNode(context, frame, other, `C${index + 2}`, OTHER_CAMERA, reach));
  drawNode(context, frame, camera, "C1", CAMERA, reach);
  context.restore();
}

export function drawSceneMap(preparedJson: Record<string, unknown>): ToolOutcome {
  const scene = preparedJson as unknown as Prepared;
  const { camera } = scene;
  const placed = [...scene.layers.flatMap((layer) => layer.corners), ...scene.lights.map((light) => light.position), ...scene.other_cameras.map((other) => other.position)];
  const far = Math.max(camera.zoom, ...placed.map((point) => depthFrom(camera, point)));
  const points = [...placed, camera.position, ...frustumCorners(camera, scene.comp_size, far)];
  const canvas = document.createElement("canvas");
  canvas.width = PANEL * VIEWS.length;
  canvas.height = PANEL;
  const context = canvas.getContext("2d")!;
  context.fillStyle = BACKGROUND;
  context.fillRect(0, 0, canvas.width, canvas.height);
  VIEWS.forEach((view, index) => drawView(context, fit(view, points, index * PANEL), scene, far));
  context.strokeStyle = MUTED;
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(PANEL, 0);
  context.lineTo(PANEL, PANEL);
  context.stroke();
  const result = {
    comp_id: scene.comp_id,
    name: scene.name,
    time: scene.time,
    comp_size: scene.comp_size,
    camera: { label: "C1", layer_id: camera.layer_id, name: camera.name, position: camera.position, direction: camera.direction },
    layers: scene.layers.map((layer, index) => ({ label: String(index + 1), ...layer })),
    other_cameras: scene.other_cameras.map((other, index) => ({ label: `C${index + 2}`, ...other })),
    lights: scene.lights.map((light, index) => ({ label: `L${index + 1}`, ...light })),
  };
  return {
    content: [
      { type: "image", mediaType: "image/png", base64: canvas.toDataURL("image/png").split(",")[1]! },
      { type: "text", text: JSON.stringify(result) },
    ],
    isError: false,
  };
}
