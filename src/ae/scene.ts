import type { CompItem, FootageItem, Layer, Property, PropertyGroup, TextDocument } from "aftereffects";
import type { storage } from "uxp";
import { entryAt } from "../host/files";
import { ToolError } from "../tools/errors";
import { readModelInfo } from "../util/gltf";
import { layerKind } from "./host";

const uxp = require("uxp");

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

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Box {
  rect: Rect;
  depth: [number, number] | null;
}

const FILM_WIDTH = 36;
const MODEL_FILE = /\.(glb|gltf)$/i;
const MODEL_SIZE_TOLERANCE = 0.02;

const PROBE_FUNCTIONS = [
  'function v(a){return a.join(",");}',
  "function place(l){return l.hasParent?l.parent.toWorld(l.position.value):l.position.value;}",
  'function node(i){var l=thisComp.layer(i);try{return v(place(l))+";"+v(l.toWorldVec([0,0,1]));}catch(e){return "";}}',
  'function face(l,x0,y0,x1,y1,z){return [v(l.toWorld([x0,y0,z])),v(l.toWorld([x1,y0,z])),v(l.toWorld([x1,y1,z])),v(l.toWorld([x0,y1,z]))].join(";");}',
  'function surface(i,x0,y0,x1,y1){return face(thisComp.layer(i),x0,y0,x1,y1,0);}',
  'function box(i,x0,y0,x1,y1,z0,z1){var l=thisComp.layer(i);return face(l,x0,y0,x1,y1,z0)+";"+face(l,x0,y0,x1,y1,z1);}',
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

async function modelDepth(layer: Layer, rect: Rect): Promise<[number, number] | null> {
  const source = layer.source as FootageItem | null | undefined;
  if (!source?.file || source.footageMissing || !MODEL_FILE.test(source.file)) return null;
  const file = (await entryAt(source.file)) as storage.File;
  const bounds = readModelInfo((await file.read({ format: uxp.storage.formats.binary })) as ArrayBuffer).bounds;
  if (!bounds || !(bounds.size[0]! > 0)) return null;
  const scale = rect.width / bounds.size[0]!;
  if (Math.abs(bounds.size[1]! * scale - rect.height) > rect.height * MODEL_SIZE_TOLERANCE) return null;
  return [-bounds.max[2]! * scale, -bounds.min[2]! * scale];
}

async function measure(layer: Layer, time: number, includeExtents: boolean): Promise<Box> {
  const rect = layer.sourceRectAtTime!(time, includeExtents);
  return { rect, depth: layerKind(layer) === "model" ? await modelDepth(layer, rect) : null };
}

function surfaceCall(layer: Layer, { rect, depth }: Box): string {
  const edges = `${layer.index},${rect.left},${rect.top},${rect.left + rect.width},${rect.top + rect.height}`;
  return depth ? `box(${edges},${depth[0]},${depth[1]})` : `surface(${edges})`;
}

async function readScene(comp: CompItem, time: number, surfaces: Layer[], nodes: Layer[], includeExtents: boolean) {
  const boxes = await Promise.all(surfaces.map((layer) => measure(layer, time, includeExtents)));
  const expression = `${PROBE_FUNCTIONS}[cam,[${surfaces.map((layer, index) => surfaceCall(layer, boxes[index]!)).join(",")}].join("/"),[${nodes.map((layer) => `node(${layer.index})`).join(",")}].join("/")].join("|")`;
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

export async function worldCorners(comp: CompItem, layers: Layer[], includeExtents: boolean): Promise<Vector[][]> {
  return (await readScene(comp, comp.time, layers, [], includeExtents)).surfaces.map((surface) => surface.corners);
}

export async function captureScene(comp: CompItem, time: number): Promise<Scene> {
  const surfaces: Layer[] = [];
  const nodes: Layer[] = [];
  for (let index = 1; index <= comp.numLayers; index++) {
    const layer = comp.layer(index);
    if (!isActive(layer, time)) continue;
    const kind = layerKind(layer);
    if (kind === "camera" || kind === "light") nodes.push(layer);
    else if (layer.threeDLayer && kind !== "null" && layer.sourceRectAtTime) surfaces.push(layer);
  }
  const scene = await readScene(comp, time, surfaces, nodes, true);
  return {
    camera: scene.camera,
    surfaces: scene.surfaces,
    cameras: scene.nodes.filter((node) => layerKind(node.layer) === "camera"),
    lights: scene.nodes.filter((node) => layerKind(node.layer) === "light"),
  };
}
