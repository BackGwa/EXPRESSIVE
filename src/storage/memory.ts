import type { storage } from "uxp";

import { dataFolder } from "./files";

const uxp = require("uxp");

const ROOT = "/memories";
const MAX_LINES = 999999;
const NUMBER_WIDTH = String(MAX_LINES).length;

export class MemoryError extends Error {}

function segmentsOf(path: string): string[] {
  if (path !== ROOT && !path.startsWith(`${ROOT}/`)) throw new MemoryError(`Path must start with ${ROOT}, got: ${path}`);
  const segments = path.slice(ROOT.length).split("/").filter((segment) => segment !== "");
  if (segments.some((segment) => segment === "." || segment === ".." || segment.includes("\\"))) throw new MemoryError(`Path ${path} would escape ${ROOT} directory`);
  return segments;
}

function rootFolder(): Promise<storage.Folder> {
  return dataFolder(["memories"]);
}

async function child(folder: storage.Folder, name: string): Promise<storage.Entry | null> {
  return (await folder.getEntries()).find((entry) => entry.name === name) ?? null;
}

async function entryAt(segments: string[]): Promise<storage.Entry | null> {
  let current: storage.Entry = await rootFolder();
  for (const segment of segments) {
    if (!current.isFolder) return null;
    const next = await child(current as storage.Folder, segment);
    if (!next) return null;
    current = next;
  }
  return current;
}

async function folderAt(segments: string[]): Promise<storage.Folder> {
  let current = await rootFolder();
  for (const segment of segments) {
    const next = await child(current, segment);
    if (next && !next.isFolder) throw new MemoryError(`${ROOT}/${segments.join("/")} passes through a file.`);
    current = (next as storage.Folder | null) ?? (await current.createFolder(segment));
  }
  return current;
}

async function existingFile(path: string): Promise<storage.File> {
  const entry = await entryAt(segmentsOf(path));
  if (!entry) throw new MemoryError(`The path ${path} does not exist. Please provide a valid path.`);
  if (!entry.isFile) throw new MemoryError(`The path ${path} is not a file.`);
  return entry as storage.File;
}

async function readText(file: storage.File): Promise<string> {
  return (await file.read({ format: uxp.storage.formats.utf8 })) as string;
}

async function writeText(file: storage.File, text: string): Promise<void> {
  await file.write(text, { format: uxp.storage.formats.utf8 });
}

function numbered(lines: string[], start: number): string {
  return lines.map((line, index) => `${String(index + start).padStart(NUMBER_WIDTH, " ")}\t${line}`).join("\n");
}

function formatSize(bytes: number): string {
  if (bytes === 0) return "0B";
  const units = ["B", "K", "M", "G"];
  const power = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const size = bytes / 1024 ** power;
  return `${size % 1 === 0 ? size : size.toFixed(1)}${units[power]}`;
}

async function listing(folder: storage.Folder, prefix: string, depth: number, into: string[]): Promise<void> {
  const entries = (await folder.getEntries()).filter((entry) => !entry.name.startsWith(".")).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const size = formatSize((await entry.getMetadata()).size);
    if (entry.isFolder) {
      into.push(`${size}\t${prefix}/${entry.name}/`);
      if (depth < 2) await listing(entry as storage.Folder, `${prefix}/${entry.name}`, depth + 1, into);
    } else {
      into.push(`${size}\t${prefix}/${entry.name}`);
    }
  }
}

export async function viewMemory(path: string, range?: number[]): Promise<string> {
  const entry = await entryAt(segmentsOf(path));
  if (!entry) throw new MemoryError(`The path ${path} does not exist. Please provide a valid path.`);
  if (entry.isFolder) {
    const lines: string[] = [];
    await listing(entry as storage.Folder, path.replace(/\/$/, ""), 1, lines);
    return `Here're the files and directories up to 2 levels deep in ${path}, excluding hidden items:\n${formatSize((await entry.getMetadata()).size)}\t${path}\n${lines.join("\n")}`.trimEnd();
  }
  const lines = (await readText(entry as storage.File)).split("\n");
  const start = range && range.length === 2 ? Math.max(1, range[0]!) : 1;
  const end = range && range.length === 2 && range[1] !== -1 ? range[1]! : lines.length;
  return `Here's the content of ${path} with line numbers:\n${numbered(lines.slice(start - 1, end), start)}`;
}

export async function createMemory(path: string, text: string): Promise<string> {
  const segments = segmentsOf(path);
  if (segments.length === 0) throw new MemoryError(`Cannot create a file at ${ROOT} itself.`);
  if (await entryAt(segments)) throw new MemoryError(`File ${path} already exists`);
  const folder = await folderAt(segments.slice(0, -1));
  await writeText(await folder.createFile(segments[segments.length - 1]!, { overwrite: false }), text);
  return `File created successfully at: ${path}`;
}

export async function replaceInMemory(path: string, oldText: string, newText: string): Promise<string> {
  const file = await existingFile(path);
  const content = await readText(file);
  const matches = content.split("\n").flatMap((line, index) => (line.includes(oldText) ? [index + 1] : []));
  if (matches.length === 0) throw new MemoryError(`No replacement was performed, old_str \`${oldText}\` did not appear verbatim in ${path}.`);
  if (matches.length > 1) throw new MemoryError(`No replacement was performed. Multiple occurrences of old_str \`${oldText}\` in lines: ${matches.join(", ")}. Please ensure it is unique`);
  const updated = content.replace(oldText, () => newText);
  await writeText(file, updated);
  const lines = updated.split("\n");
  const from = Math.max(0, matches[0]! - 3);
  return `The memory file has been edited. Here is the snippet showing the change (with line numbers):\n${numbered(lines.slice(from, Math.min(lines.length, matches[0]! + 2)), from + 1)}`;
}

export async function insertIntoMemory(path: string, line: number, text: string): Promise<string> {
  const file = await existingFile(path);
  const lines = (await readText(file)).split("\n");
  if (line < 0 || line > lines.length) throw new MemoryError(`Invalid \`insert_line\` parameter: ${line}. It should be within the range of lines of the file: [0, ${lines.length}]`);
  lines.splice(line, 0, text.replace(/\n$/, ""));
  await writeText(file, lines.join("\n"));
  return `The file ${path} has been edited.`;
}

async function removeEntry(entry: storage.Entry): Promise<void> {
  if (entry.isFolder) {
    for (const inner of await (entry as storage.Folder).getEntries()) await removeEntry(inner);
  }
  await entry.delete();
}

export async function deleteMemory(path: string): Promise<string> {
  const segments = segmentsOf(path);
  if (segments.length === 0) throw new MemoryError(`Cannot delete the ${ROOT} directory itself`);
  const entry = await entryAt(segments);
  if (!entry) throw new MemoryError(`The path ${path} does not exist`);
  await removeEntry(entry);
  return `Successfully deleted ${path}`;
}

export async function renameMemory(oldPath: string, newPath: string): Promise<string> {
  const from = segmentsOf(oldPath);
  const to = segmentsOf(newPath);
  if (from.length === 0 || to.length === 0) throw new MemoryError(`Cannot rename the ${ROOT} directory itself`);
  const entry = await entryAt(from);
  if (!entry) throw new MemoryError(`The path ${oldPath} does not exist`);
  if (await entryAt(to)) throw new MemoryError(`The destination ${newPath} already exists`);
  await entry.moveTo(await folderAt(to.slice(0, -1)), { newName: to[to.length - 1]! });
  return `Successfully renamed ${oldPath} to ${newPath}`;
}

export interface MemoryFile {
  path: string;
  modified: number;
}

async function collectFiles(folder: storage.Folder, prefix: string, into: MemoryFile[]): Promise<void> {
  for (const entry of await folder.getEntries()) {
    if (entry.name.startsWith(".")) continue;
    if (entry.isFolder) await collectFiles(entry as storage.Folder, `${prefix}/${entry.name}`, into);
    else into.push({ path: `${prefix}/${entry.name}`, modified: new Date((await entry.getMetadata()).dateModified).getTime() });
  }
}

export async function listMemoryFiles(): Promise<MemoryFile[]> {
  const files: MemoryFile[] = [];
  await collectFiles(await rootFolder(), ROOT, files);
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

export async function readMemoryFile(path: string): Promise<string> {
  return readText(await existingFile(path));
}

export async function writeMemoryFile(path: string, text: string): Promise<void> {
  await writeText(await existingFile(path), text);
}
