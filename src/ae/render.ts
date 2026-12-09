import type { CompItem } from "aftereffects";
import type { storage } from "uxp";
import { ToolError } from "../tools/errors";
import { bytesToBase64 } from "../util/base64";

const uxp = require("uxp");

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export interface RenderedImage {
  base64: string;
  width: number;
  height: number;
}

export async function renderCompFrame(comp: CompItem, seconds: number, draft: boolean): Promise<RenderedImage> {
  const folder = await uxp.storage.localFileSystem.getTemporaryFolder();
  const name = `expressive-frame-${Date.now()}-${Math.round(Math.random() * 1e6)}.png`;
  const path = `${folder.nativePath.replace(/[\\/]$/, "")}/${name}`;
  const call = draft ? comp.saveDraftFrameToPng(seconds, path) : comp.saveFrameToPng(seconds, path);
  await call.wait();
  const file = (await folder.getEntry(name)) as storage.File;
  try {
    const data = (await file.read({ format: uxp.storage.formats.binary })) as ArrayBuffer;
    if (data.byteLength > MAX_IMAGE_BYTES) {
      throw new ToolError(
        "image_too_large",
        `The rendered image is ${(data.byteLength / 1024 / 1024).toFixed(1)} MB, above the 5 MB limit.`,
        "Use a crop, fewer grid cells, or draft quality.",
      );
    }
    return { base64: bytesToBase64(data), width: comp.width, height: comp.height };
  } finally {
    await file.delete();
  }
}
