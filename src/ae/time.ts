import type { CompItem } from "aftereffects";

export interface TimeInfo {
  seconds: number;
  frame: number;
  timecode: string;
}

export function round(value: number, digits = 4): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function compTime(comp: CompItem, seconds: number): TimeInfo {
  const frame = Math.round((seconds + comp.displayStartTime) * comp.frameRate);
  return { seconds: round(seconds), frame, timecode: timecode(frame, comp.frameRate, usesDropFrame(comp)) };
}

export function halfFrame(comp: CompItem): number {
  return 0.5 / comp.frameRate;
}

function usesDropFrame(comp: CompItem): boolean {
  const nominal = Math.round(comp.frameRate);
  return comp.dropFrame && nominal % 30 === 0 && Math.abs(comp.frameRate - (nominal * 1000) / 1001) < 0.01;
}

function withDroppedNumbers(frame: number, fps: number): number {
  const dropped = (fps / 30) * 2;
  const perMinute = fps * 60 - dropped;
  const perTenMinutes = fps * 600 - dropped * 9;
  const tens = Math.floor(frame / perTenMinutes);
  const rest = frame % perTenMinutes;
  const minutes = rest < dropped ? 0 : Math.floor((rest - dropped) / perMinute);
  return frame + dropped * (9 * tens + minutes);
}

function timecode(totalFrames: number, frameRate: number, dropFrame: boolean): string {
  const fps = Math.max(1, Math.round(frameRate));
  const sign = totalFrames < 0 ? "-" : "";
  let rest = dropFrame ? withDroppedNumbers(Math.abs(totalFrames), fps) : Math.abs(totalFrames);
  const frames = rest % fps;
  rest = Math.floor(rest / fps);
  const seconds = rest % 60;
  rest = Math.floor(rest / 60);
  const minutes = rest % 60;
  const hours = Math.floor(rest / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return sign + [hours, minutes, seconds, frames].map(pad).join(dropFrame ? ";" : ":");
}
