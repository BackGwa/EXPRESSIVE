import type { storage } from "uxp";
import { project } from "../ae/host";
import { childFolder, copyFile, dataFolder } from "../storage/files";
import { ToolError } from "../tools/errors";
import { randomId } from "../util/id";

const uxp = require("uxp");
const os = require("os");
const OUTPUT_FOLDER = "EXPRESSIVE";
const staged = new Map<string, { version: string; url: string }>();

function fileUrl(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  return normalized.startsWith("/") ? `file:${normalized}` : `file:/${normalized}`;
}

export async function entryAt(path: string): Promise<storage.Entry> {
  try {
    return await uxp.storage.localFileSystem.getEntryWithUrl(fileUrl(path));
  } catch {
    throw new ToolError("file_not_found", `Cannot open ${path}.`, "Check that the file exists and the path is absolute.");
  }
}

export async function stageForWeb(path: string): Promise<string> {
  const source = await entryAt(path);
  if (!source.isFile) throw new ToolError("not_a_file", `${path} is a folder, not a file.`);
  const { size, dateModified } = await source.getMetadata();
  const version = `${size}:${dateModified.getTime()}`;
  const existing = staged.get(path);
  if (existing?.version === version) return existing.url;
  const url = await copyIntoData(source as storage.File, "media");
  staged.set(path, { version, url });
  return url;
}

export async function copyIntoData(file: storage.File, folderName: string): Promise<string> {
  const folder = await dataFolder([folderName]);
  const extension = file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".")) : "";
  const name = `${randomId()}${extension}`;
  await copyFile(file, folder, name);
  return `../${folderName}/${name}`;
}

function outputParentPath(): string {
  const projectFile = project().file;
  return projectFile ? projectFile.replace(/[\\/][^\\/]*$/, "") : `${os.homedir()}/Downloads`;
}

export function outputFolderPath(): string {
  return `${outputParentPath()}/${OUTPUT_FOLDER}`;
}

export async function outputFolder(): Promise<storage.Folder> {
  return childFolder((await entryAt(outputParentPath())) as storage.Folder, OUTPUT_FOLDER);
}

export function safeFileName(name: string, fallback: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim();
  return cleaned === "" || cleaned === "." || cleaned === ".." ? fallback : cleaned;
}

export async function uniqueFileName(folder: storage.Folder, name: string): Promise<string> {
  const taken = new Set((await folder.getEntries()).map((entry) => entry.name.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : "";
  let index = 2;
  while (taken.has(`${base} (${index})${extension}`.toLowerCase())) index += 1;
  return `${base} (${index})${extension}`;
}
