import type { storage } from "uxp";
import { entryAt } from "../../host/files";
import folderDescription from "../../prompts/tools/list_folder.md";
import readDescription from "../../prompts/tools/read_file.md";
import { bytesToBase64 } from "../../util/base64";
import { ToolError, toErrorPayload } from "../errors";
import { optNum, str } from "../input";
import { jsonError, type ToolDefinition, type ToolOutcome } from "../types";
import { runRead } from "./run-read";

const uxp = require("uxp");

const MAX_PDF_BYTES = 32 * 1024 * 1024;
const MAX_TEXT_CHARS = 100000;
const MEDIA_EXTENSIONS = ["png", "jpg", "jpeg", "gif", "webp", "tif", "tiff", "psd", "bmp", "tga", "exr", "mp4", "mov", "m4v", "avi", "mkv", "webm", "mxf", "wav", "mp3", "aif", "aiff", "m4a"];

function extensionOf(name: string): string {
  return name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";
}

async function fileAt(path: string): Promise<storage.File> {
  const entry = await entryAt(path);
  if (!entry.isFile) throw new ToolError("not_a_file", `${path} is a folder.`, "Use list_folder to see what it contains.");
  return entry as storage.File;
}

async function readPdf(file: storage.File): Promise<ToolOutcome> {
  const bytes = (await file.read({ format: uxp.storage.formats.binary })) as ArrayBuffer;
  if (bytes.byteLength > MAX_PDF_BYTES) throw new ToolError("file_too_large", `${file.name} is ${(bytes.byteLength / 1024 / 1024).toFixed(1)} MB, above the 32 MB limit for PDFs.`);
  return {
    content: [
      { type: "text", text: JSON.stringify({ path: file.nativePath, name: file.name, size_bytes: bytes.byteLength }) },
      { type: "document", mediaType: "application/pdf", base64: bytesToBase64(bytes), title: file.name },
    ],
    isError: false,
  };
}

async function readText(file: storage.File, offset: number, limit: number): Promise<Record<string, unknown>> {
  let text: string;
  try {
    text = (await file.read({ format: uxp.storage.formats.utf8 })) as string;
  } catch {
    throw new ToolError("not_text", `${file.name} is not a UTF-8 text file.`);
  }
  if (text.includes("\u0000")) throw new ToolError("not_text", `${file.name} is a binary file, not text.`);
  const lines = text.split(/\r\n|\r|\n/);
  const start = Math.min(Math.max(1, offset), Math.max(1, lines.length));
  let selected = lines.slice(start - 1, start - 1 + limit).join("\n");
  const clipped = selected.length > MAX_TEXT_CHARS;
  if (clipped) selected = selected.slice(0, MAX_TEXT_CHARS);
  const end = start - 1 + selected.split("\n").length;
  return { path: file.nativePath, name: file.name, total_lines: lines.length, start_line: start, end_line: end, truncated: clipped || end < lines.length, text: selected };
}

export const readFile: ToolDefinition = {
  name: "read_file",
  access: "read",
  description: readDescription,
  inputSchema: {
    type: "object",
    properties: {
      path: { type: "string", description: "Absolute path of the file." },
      offset: { type: "integer", minimum: 1, description: "First line to read, counted from 1. Default 1. Text files only." },
      limit: { type: "integer", minimum: 1, maximum: 5000, description: "Number of lines to read. Default 2000. Text files only." },
    },
    required: ["path"],
  },
  summarize(input, t) {
    return t("tool.read_file", { name: String(input.path ?? "").split(/[\\/]/).pop() ?? "" });
  },
  async execute(input) {
    try {
      const path = str(input, "path");
      const extension = extensionOf(path);
      if (MEDIA_EXTENSIONS.includes(extension)) {
        throw new ToolError("media_file", `${path} is a media file.`, "Use get_media_frame or get_media_frames to see images and video, and analyze_audio for sound.");
      }
      const file = await fileAt(path);
      if (extension === "pdf") return await readPdf(file);
      return await runRead(() => readText(file, optNum(input, "offset") ?? 1, optNum(input, "limit") ?? 2000));
    } catch (error) {
      return jsonError(toErrorPayload(error));
    }
  },
};

interface Listed {
  path: string;
  name: string;
  kind: "file" | "folder";
  size_bytes?: number;
  modified?: string;
}

async function walk(folder: storage.Folder, depth: number, extensions: string[] | null, into: Listed[], state: { total: number; limit: number }): Promise<void> {
  const entries = (await folder.getEntries()).filter((entry) => !entry.name.startsWith(".")).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.isFolder) {
      if (!extensions) {
        state.total += 1;
        if (into.length < state.limit) into.push({ path: entry.nativePath, name: entry.name, kind: "folder" });
      }
      if (depth > 1) await walk(entry as storage.Folder, depth - 1, extensions, into, state);
      continue;
    }
    if (extensions && !extensions.includes(extensionOf(entry.name))) continue;
    state.total += 1;
    if (into.length >= state.limit) continue;
    const metadata = await entry.getMetadata();
    into.push({ path: entry.nativePath, name: entry.name, kind: "file", size_bytes: metadata.size, modified: new Date(metadata.dateModified).toISOString() });
  }
}

export const listFolder: ToolDefinition = {
  name: "list_folder",
  access: "read",
  description: folderDescription,
  inputSchema: {
    type: "object",
    properties: {
      path: { type: "string", description: "Absolute path of the folder." },
      depth: { type: "integer", minimum: 1, maximum: 5, description: "How many folder levels to list. Default 1." },
      extensions: { type: "array", items: { type: "string" }, description: "Only files with these extensions, such as [\"mov\", \"png\"]. Folders are then left out of the list." },
      limit: { type: "integer", minimum: 1, maximum: 1000, description: "Default 200." },
    },
    required: ["path"],
  },
  summarize(input, t) {
    return t("tool.list_folder", { path: String(input.path ?? "") });
  },
  execute(input) {
    return runRead(async () => {
      const path = str(input, "path");
      const folder = await entryAt(path);
      if (!folder.isFolder) throw new ToolError("not_a_folder", `${path} is a file, not a folder.`, "Use read_file or the media tools to open it.");
      const extensions = Array.isArray(input.extensions) ? input.extensions.map((value) => String(value).replace(/^\./, "").toLowerCase()) : null;
      const entries: Listed[] = [];
      const state = { total: 0, limit: optNum(input, "limit") ?? 200 };
      await walk(folder as storage.Folder, optNum(input, "depth") ?? 1, extensions, entries, state);
      return { path: folder.nativePath, total_entries: state.total, entries, truncated: state.total > entries.length };
    });
  },
};
