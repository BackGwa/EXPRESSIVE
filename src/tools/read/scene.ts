import type { CompItem } from "aftereffects";
import { ae, enumName, findComp } from "../../ae/host";
import { checkTime } from "../../ae/media";
import { captureScene, toScreen, zoomToFocalLength, type Scene, type SceneCamera, type SceneNode, type SceneSurface, type Vector } from "../../ae/scene";
import { round } from "../../ae/time";
import cameraDescription from "../../prompts/tools/get_camera_view.md";
import mapDescription from "../../prompts/tools/get_scene_map.md";
import { itemLabel } from "../describe";
import { num, optNum, type Input } from "../input";
import type { JsonSchema, ToolDefinition } from "../types";
import { runWrite } from "../write/run-write";

const UNDO_NAME = "EXPRESSIVE: inspect scene";

const sceneSchema: JsonSchema = {
  type: "object",
  properties: {
    comp_id: { type: "integer" },
    time: { type: "number", description: "Time in seconds within the composition. Default its current time." },
  },
  required: ["comp_id"],
};

function rounded(values: Vector, digits = 2): Vector {
  return values.map((value) => round(value, digits));
}

async function sceneAt(input: Input): Promise<{ comp: CompItem; time: number; scene: Scene }> {
  const comp = findComp(num(input, "comp_id"));
  const time = optNum(input, "time") ?? comp.time;
  checkTime(comp, time);
  return { comp, time, scene: await captureScene(comp, time) };
}

function describeCamera(comp: CompItem, camera: SceneCamera): Record<string, unknown> {
  return {
    layer_id: camera.layer ? camera.layer.id : null,
    name: camera.layer ? camera.layer.name : null,
    position: rounded(camera.position),
    direction: rounded(camera.forward, 4),
    zoom: round(camera.zoom, 2),
    focal_length: round(zoomToFocalLength(comp, camera.zoom), 2),
    angle_of_view: round((2 * Math.atan(comp.width / 2 / camera.zoom) * 180) / Math.PI, 2),
    depth_of_field: { enabled: camera.depthOfField, focus_distance: round(camera.focusDistance, 2), aperture: round(camera.aperture, 2), blur_level: round(camera.blurLevel, 2) },
  };
}

function visibility(comp: CompItem, camera: SceneCamera, corners: Vector[]): string {
  const points = corners.map((corner) => toScreen(camera, comp, corner));
  const inFront = points.filter((point) => point.depth > 0);
  if (inFront.length === 0) return "behind";
  if (inFront.length < points.length) return "partial";
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);
  if (right < 0 || left > comp.width || bottom < 0 || top > comp.height) return "none";
  return left >= 0 && right <= comp.width && top >= 0 && bottom <= comp.height ? "full" : "partial";
}

function describeSurface(comp: CompItem, camera: SceneCamera, surface: SceneSurface): Record<string, unknown> {
  const depths = surface.corners.map((corner) => toScreen(camera, comp, corner).depth);
  return {
    layer_id: surface.layer.id,
    name: surface.layer.name,
    distance: round(depths.reduce((sum, depth) => sum + depth, 0) / depths.length, 2),
    nearest: round(Math.min(...depths), 2),
    farthest: round(Math.max(...depths), 2),
    in_view: visibility(comp, camera, surface.corners),
  };
}

const AIMED_LIGHTS = ["SPOT", "PARALLEL"];

function describeNode(node: SceneNode): Record<string, unknown> {
  return { layer_id: node.layer.id, name: node.layer.name, position: rounded(node.position), direction: rounded(node.forward, 4) };
}

function describeLight(node: SceneNode): Record<string, unknown>[] {
  const type = enumName(ae.LightType, node.layer.lightType);
  if (type === "AMBIENT") return [];
  const { direction, ...placed } = describeNode(node);
  return [{ ...placed, ...(type && AIMED_LIGHTS.includes(type) ? { direction } : {}), light_type: type }];
}

export const getCameraView: ToolDefinition = {
  name: "get_camera_view",
  access: "read",
  description: cameraDescription,
  inputSchema: sceneSchema,
  summarize(input, t) {
    return t("tool.get_camera_view", { comp: itemLabel(input.comp_id) });
  },
  execute(input) {
    return runWrite(UNDO_NAME, async () => {
      const { comp, time, scene } = await sceneAt(input);
      return {
        comp_id: comp.id,
        name: comp.name,
        time: round(time),
        comp_size: [comp.width, comp.height],
        camera: describeCamera(comp, scene.camera),
        layers: scene.surfaces.map((surface) => describeSurface(comp, scene.camera, surface)),
      };
    });
  },
};

export const getSceneMap: ToolDefinition = {
  name: "get_scene_map",
  access: "read",
  stage: "scene",
  description: mapDescription,
  inputSchema: sceneSchema,
  summarize(input, t) {
    return t("tool.get_scene_map", { comp: itemLabel(input.comp_id) });
  },
  execute(input) {
    return runWrite(UNDO_NAME, async () => {
      const { comp, time, scene } = await sceneAt(input);
      const { camera } = scene;
      return {
        comp_id: comp.id,
        name: comp.name,
        time: round(time),
        comp_size: [comp.width, comp.height],
        camera: {
          layer_id: camera.layer ? camera.layer.id : null,
          name: camera.layer ? camera.layer.name : null,
          position: rounded(camera.position),
          direction: rounded(camera.forward, 4),
          right: camera.right,
          down: camera.down,
          zoom: camera.zoom,
        },
        layers: scene.surfaces.map((surface) => ({ layer_id: surface.layer.id, name: surface.layer.name, corners: surface.corners.map((corner) => rounded(corner)) })),
        other_cameras: scene.cameras.filter((node) => node.layer.id !== camera.layer?.id).map(describeNode),
        lights: scene.lights.flatMap(describeLight),
      };
    });
  },
};
