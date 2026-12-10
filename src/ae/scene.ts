import type { CompItem, Layer, Property, PropertyGroup, TextDocument } from "aftereffects";
import { ToolError } from "../tools/errors";
import { layerKind } from "./host";

export type Vector = number[];

export interface SceneCamera {
  layer: Layer | null;
  position: Vector;
  right: Vector;
  down: Vector;
  forward: Vector;
  zoom: number;
  depthOfField: boolean;
  focusDistance: number;
  aperture: number;
  blurLevel: number;
}

export interface SceneSurface {
  layer: Layer;
  corners: Vector[];
}

export interface SceneNode {
  layer: Layer;
  position: Vector;
  forward: Vector;
}

export interface Scene {
  camera: SceneCamera;
  surfaces: SceneSurface[];
  cameras: SceneNode[];
  lights: SceneNode[];
}

export interface ScreenPoint {
  x: number;
  y: number;
  depth: number;
}

const FILM_WIDTH = 36;

const PROBE_FUNCTIONS = [
  'function v(a){return a.join(",");}',
  "function place(l){return l.hasParent?l.parent.toWorld(l.position.value):l.position.value;}",
  'function node(i){var l=thisComp.layer(i);try{return v(place(l))+";"+v(l.toWorldVec([0,0,1]));}catch(e){return "";}}',
  'function surface(i,x0,y0,x1,y1){var l=thisComp.layer(i);return [v(l.toWorld([x0,y0,0])),v(l.toWorld([x1,y0,0])),v(l.toWorld([x1,y1,0])),v(l.toWorld([x0,y1,0]))].join(";");}',
  "var c=thisComp.activeCamera;var ci=0;try{ci=c.index||0;}catch(e){}",
  'var cam=[ci,v(place(c)),v(c.toWorldVec([1,0,0])),v(c.toWorldVec([0,1,0])),v(c.toWorldVec([0,0,1])),c.zoom.value,c.depthOfField.value,c.focusDistance.value,c.aperture.value,c.blurLevel.value].join(";");',
].join("");

function subtract(a: Vector, b: Vector): Vector {
  return [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!];
}

function dot(a: Vector, b: Vector): number {
  return a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
}

function vector(text: string): Vector {
  const [x, y, z] = text.split(",").map(Number);
  return [x!, y!, z ?? 0];
}

function isActive(layer: Layer, time: number): boolean {
  return layer.enabled && layer.inPoint <= time && time < layer.outPoint;
}

export function zoomToFocalLength(comp: CompItem, zoom: number): number {
  return (zoom * FILM_WIDTH) / comp.width;
}

export function focalLengthToZoom(comp: CompItem, focalLength: number): number {
  return (comp.width * focalLength) / FILM_WIDTH;
}

export function toScreen(camera: SceneCamera, comp: CompItem, point: Vector): ScreenPoint {
  const offset = subtract(point, camera.position);
  const depth = dot(offset, camera.forward);
  return {
    x: comp.width / 2 + (camera.zoom * dot(offset, camera.right)) / depth,
    y: comp.height / 2 + (camera.zoom * dot(offset, camera.down)) / depth,
    depth,
  };
}

function evaluate(comp: CompItem, time: number, expression: string): string {
  const copy = comp.duplicate();
  try {
    const probe = copy.layers.addText("");
    probe.moveToEnd();
    const sourceText = (probe.property("ADBE Text Properties") as PropertyGroup).property("ADBE Text Document") as Property;
    sourceText.expression = expression;
    if (sourceText.expressionError) throw new ToolError("scene_unreadable", `After Effects could not evaluate the scene: ${sourceText.expressionError}`);
    return (sourceText.valueAtTime(time, false) as TextDocument).text;
  } finally {
    copy.remove();
  }
}

function surfaceCall(layer: Layer, time: number, includeExtents: boolean): string {
  const rect = layer.sourceRectAtTime!(time, includeExtents);
  return `surface(${layer.index},${rect.left},${rect.top},${rect.left + rect.width},${rect.top + rect.height})`;
}

function readScene(comp: CompItem, time: number, surfaces: Layer[], nodes: Layer[], includeExtents: boolean) {
  const expression = `${PROBE_FUNCTIONS}[cam,[${surfaces.map((layer) => surfaceCall(layer, time, includeExtents)).join(",")}].join("/"),[${nodes.map((layer) => `node(${layer.index})`).join(",")}].join("/")].join("|")`;
  const [cameraText, surfaceText, nodeText] = evaluate(comp, time, expression).split("|") as [string, string, string];
  const cameraFields = cameraText.split(";");
  const cameraIndex = Number(cameraFields[0]);
  const camera: SceneCamera = {
    layer: cameraIndex > 0 ? comp.layer(cameraIndex) : null,
    position: vector(cameraFields[1]!),
    right: vector(cameraFields[2]!),
    down: vector(cameraFields[3]!),
    forward: vector(cameraFields[4]!),
    zoom: Number(cameraFields[5]),
    depthOfField: Number(cameraFields[6]) > 0,
    focusDistance: Number(cameraFields[7]),
    aperture: Number(cameraFields[8]),
    blurLevel: Number(cameraFields[9]),
  };
  const surfaceParts = surfaces.length > 0 ? surfaceText.split("/") : [];
  const nodeParts = nodes.length > 0 ? nodeText.split("/") : [];
  return {
    camera,
    surfaces: surfaces.map((layer, index) => ({ layer, corners: surfaceParts[index]!.split(";").map(vector) })),
    nodes: nodes.flatMap((layer, index) => {
      const [position, forward] = nodeParts[index]!.split(";");
      return position && forward ? [{ layer, position: vector(position), forward: vector(forward) }] : [];
    }),
  };
}

export function worldCorners(comp: CompItem, layers: Layer[], includeExtents: boolean): Vector[][] {
  return readScene(comp, comp.time, layers, [], includeExtents).surfaces.map((surface) => surface.corners);
}

export function captureScene(comp: CompItem, time: number): Scene {
  const surfaces: Layer[] = [];
  const nodes: Layer[] = [];
  for (let index = 1; index <= comp.numLayers; index++) {
    const layer = comp.layer(index);
    if (!isActive(layer, time)) continue;
    const kind = layerKind(layer);
    if (kind === "camera" || kind === "light") nodes.push(layer);
    else if (layer.threeDLayer && kind !== "null" && layer.sourceRectAtTime) surfaces.push(layer);
  }
  const scene = readScene(comp, time, surfaces, nodes, true);
  return {
    camera: scene.camera,
    surfaces: scene.surfaces,
    cameras: scene.nodes.filter((node) => layerKind(node.layer) === "camera"),
    lights: scene.nodes.filter((node) => layerKind(node.layer) === "light"),
  };
}
