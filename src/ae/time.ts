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
  return { seconds: round(seconds), frame, timecode: timecode(frame, comp.frameRate) };
}

export function halfFrame(comp: CompItem): number {
  return 0.5 / comp.frameRate;
}

function timecode(totalFrames: number, frameRate: number): string {
  const fps = Math.max(1, Math.round(frameRate));
  const sign = totalFrames < 0 ? "-" : "";
  let rest = Math.abs(totalFrames);
  const frames = rest % fps;
  rest = Math.floor(rest / fps);
  const seconds = rest % 60;
  rest = Math.floor(rest / 60);
  const minutes = rest % 60;
  const hours = Math.floor(rest / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${sign}${pad(hours)}:${pad(minutes)}:${pad(seconds)}:${pad(frames)}`;
}
