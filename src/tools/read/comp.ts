import type { Layer } from "aftereffects";
import { ae, enumName, findComp, layerKind } from "../../ae/host";
import { round } from "../../ae/time";
import description from "../../prompts/tools/get_comp.md";
import { num } from "../input";
import type { ToolDefinition } from "../types";
import { runRead } from "./run-read";

function describeLayer(layer: Layer): Record<string, unknown> {
  const entry: Record<string, unknown> = {
    layer_id: layer.id,
    index: layer.index,
    name: layer.name,
    kind: layerKind(layer),
    in_point: round(layer.inPoint),
    out_point: round(layer.outPoint),
    start_time: round(layer.startTime),
  };
  if (layer.stretch !== 100) entry.stretch = round(layer.stretch);
  if (layer.parent) entry.parent_id = layer.parent.id;
  if (layer.source) entry.source_item_id = layer.source.id;
  const switches: Record<string, boolean> = {};
  if (!layer.enabled) switches.enabled = false;
  if (layer.locked) switches.locked = true;
  if (layer.shy) switches.shy = true;
  if (layer.solo) switches.solo = true;
  if (layer.adjustmentLayer) switches.adjustment = true;
  if (layer.threeDLayer) switches.three_d = true;
  if (layer.guideLayer) switches.guide = true;
  if (layer.motionBlur) switches.motion_blur = true;
  if (layer.collapseTransformation) switches.collapse = true;
  if (layer.timeRemapEnabled) switches.time_remap = true;
  if (Object.keys(switches).length > 0) entry.switches = switches;
  if (layer.blendingMode !== undefined) {
    const mode = enumName(ae.BlendingMode, layer.blendingMode);
    if (mode && mode !== "NORMAL") entry.blending_mode = mode;
  }
  if (layer.hasTrackMatte && layer.trackMatteLayer) {
    entry.track_matte = { layer_id: layer.trackMatteLayer.id, type: enumName(ae.TrackMatteType, layer.trackMatteType) };
  }
  if (entry.kind === "light") entry.light_type = enumName(ae.LightType, layer.lightType);
  if (layer.label) entry.label = layer.label;
  if (layer.comment) entry.comment = layer.comment;
  return entry;
}

export const getComp: ToolDefinition = {
  name: "get_comp",
  access: "read",
  description,
  inputSchema: {
    type: "object",
    properties: { comp_id: { type: "integer", description: "The composition's item id." } },
    required: ["comp_id"],
  },
  summarize(input, t) {
    let name = String(input.comp_id);
    try {
      name = findComp(Number(input.comp_id)).name;
    } catch {
      name = `#${String(input.comp_id)}`;
    }
    return t("tool.get_comp", { name });
  },
  execute(input) {
    return runRead(() => {
      const comp = findComp(num(input, "comp_id"));
      const layers: Record<string, unknown>[] = [];
      for (let i = 1; i <= comp.numLayers; i++) layers.push(describeLayer(comp.layer(i)));
      return {
        comp_id: comp.id,
        name: comp.name,
        width: comp.width,
        height: comp.height,
        pixel_aspect: round(comp.pixelAspect, 3),
        frame_rate: round(comp.frameRate, 3),
        duration: round(comp.duration),
        current_time: round(comp.time),
        work_area: { start: round(comp.workAreaStart), end: round(comp.workAreaStart + comp.workAreaDuration) },
        display_start_time: round(comp.displayStartTime),
        bg_color: comp.bgColor.map((channel) => round(channel)),
        motion_blur: { enabled: comp.motionBlur, shutter_angle: comp.shutterAngle, shutter_phase: comp.shutterPhase, samples: comp.motionBlurSamplesPerFrame },
        resolution_factor: comp.resolutionFactor,
        renderer: comp.renderer,
        hide_shy_layers: comp.hideShyLayers,
        frame_blending: comp.frameBlending,
        layers,
      };
    });
  },
};
