import { unzipSync } from "fflate";
import type { storage } from "uxp";
import type { SkillFile, SkillInfo, SkillPreview } from "../shared/protocol";
import { dataFolder } from "./files";

const uxp = require("uxp");

const SKILL_FILE = "SKILL.md";
const NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const IGNORED = /(^|\/)(__MACOSX|\.DS_Store)(\/|$)/;

export class SkillError extends Error {}

interface PendingSkill {
  name: string;
  files: Map<string, Uint8Array>;
}

let pending: PendingSkill | null = null;

function frontmatter(text: string): { name: string | null; description: string | null } {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const values: Record<string, string> = {};
  for (const line of (match?.[1] ?? "").split(/\r?\n/)) {
    const field = line.match(/^([A-Za-z_-]+):\s*(.*)$/);
    if (field) values[field[1]!] = field[2]!.trim().replace(/^(["'])(.*)\1$/, "$2");
  }
  return { name: values.name || null, description: values.description || null };
}

function kindOf(path: string): SkillFile["kind"] {
  return path.startsWith("scripts/") && path.endsWith(".js") ? "script" : "doc";
}

function safeSegments(path: string): string[] {
  const segments = path.split("/").filter((segment) => segment !== "");
  if (segments.length === 0 || segments.some((segment) => segment === "." || segment === ".." || segment.includes("\\"))) {
    throw new SkillError(`The path ${path} is not allowed in a skill.`);
  }
  return segments;
}

function skillsRoot(): Promise<storage.Folder> {
  return dataFolder(["skills"]);
}

async function child(folder: storage.Folder, name: string): Promise<storage.Entry | null> {
  return (await folder.getEntries()).find((entry) => entry.name === name) ?? null;
}

async function listFiles(folder: storage.Folder, prefix = ""): Promise<string[]> {
  const paths: string[] = [];
  for (const entry of await folder.getEntries()) {
    const path = `${prefix}${entry.name}`;
    if (entry.isFolder) paths.push(...(await listFiles(entry as storage.Folder, `${path}/`)));
    else paths.push(path);
  }
  return paths;
}

async function removeEntry(entry: storage.Entry): Promise<void> {
  if (entry.isFolder) for (const item of await (entry as storage.Folder).getEntries()) await removeEntry(item);
  await entry.delete();
}

async function skillFolder(name: string): Promise<storage.Folder> {
  const folder = NAME_PATTERN.test(name) ? await child(await skillsRoot(), name) : null;
  if (!folder?.isFolder) throw new SkillError(`There is no skill named ${name}.`);
  return folder as storage.Folder;
}

function describe(name: string, text: string, paths: string[]): SkillInfo {
  return {
    name,
    description: frontmatter(text).description ?? "",
    files: paths.sort().map((path) => ({ path, kind: kindOf(path) })),
  };
}

export async function listSkills(): Promise<SkillInfo[]> {
  const skills: SkillInfo[] = [];
  for (const entry of await (await skillsRoot()).getEntries()) {
    if (!entry.isFolder || !NAME_PATTERN.test(entry.name)) continue;
    const folder = entry as storage.Folder;
    const file = await child(folder, SKILL_FILE);
    if (!file?.isFile) continue;
    const text = (await (file as storage.File).read({ format: uxp.storage.formats.utf8 })) as string;
    skills.push(describe(entry.name, text, await listFiles(folder)));
  }
  return skills.sort((a, b) => a.name.localeCompare(b.name));
}

export async function readSkillFile(name: string, path: string): Promise<string> {
  let current: storage.Entry = await skillFolder(name);
  for (const segment of safeSegments(path)) {
    const next = current.isFolder ? await child(current as storage.Folder, segment) : null;
    if (!next) throw new SkillError(`The skill ${name} has no file ${path}.`);
    current = next;
  }
  if (!current.isFile) throw new SkillError(`${path} in the skill ${name} is a folder.`);
  return (await (current as storage.File).read({ format: uxp.storage.formats.utf8 })) as string;
}

function archiveFiles(bytes: Uint8Array): Map<string, Uint8Array> {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch {
    throw new SkillError("The file is not a valid ZIP archive.");
  }
  const files = new Map<string, Uint8Array>();
  for (const [path, data] of Object.entries(entries)) {
    if (path.endsWith("/") || IGNORED.test(path)) continue;
    files.set(safeSegments(path).join("/"), data);
  }
  return files;
}

function skillRoot(files: Map<string, Uint8Array>): string {
  if (files.has(SKILL_FILE)) return "";
  const tops = new Set([...files.keys()].map((path) => path.split("/")[0]));
  const [top] = [...tops];
  if (tops.size === 1 && top && files.has(`${top}/${SKILL_FILE}`)) return `${top}/`;
  throw new SkillError("The archive must contain one skill folder with a SKILL.md file.");
}

export async function previewSkillArchive(): Promise<SkillPreview | null> {
  const picked = await uxp.storage.localFileSystem.getFileForOpening({ types: ["zip", "skill"] });
  const file = Array.isArray(picked) ? picked[0] : picked;
  if (!file) return null;
  const files = archiveFiles(new Uint8Array((await file.read({ format: uxp.storage.formats.binary })) as ArrayBuffer));
  const root = skillRoot(files);
  const skillFiles = new Map<string, Uint8Array>();
  for (const [path, data] of files) if (path.startsWith(root)) skillFiles.set(path.slice(root.length), data);
  const text = new TextDecoder().decode(skillFiles.get(SKILL_FILE));
  const { name, description } = frontmatter(text);
  if (!name || !description) throw new SkillError("SKILL.md must start with a name and a description.");
  if (!NAME_PATTERN.test(name)) throw new SkillError(`The skill name ${name} may contain only lowercase letters, numbers and hyphens, up to 64 characters.`);
  pending = { name, files: skillFiles };
  const info = describe(name, text, [...skillFiles.keys()]);
  return { ...info, exists: (await child(await skillsRoot(), name)) !== null };
}

export async function installPendingSkill(): Promise<void> {
  if (!pending) throw new SkillError("There is no skill waiting to be installed.");
  const { name, files } = pending;
  pending = null;
  const root = await skillsRoot();
  const existing = await child(root, name);
  if (existing) await removeEntry(existing);
  const folder = await root.createFolder(name);
  for (const [path, data] of files) {
    const segments = path.split("/");
    let target = folder;
    for (const segment of segments.slice(0, -1)) target = ((await child(target, segment)) as storage.Folder | null) ?? (await target.createFolder(segment));
    const file = await target.createFile(segments[segments.length - 1]!, { overwrite: true });
    await file.write(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer, { format: uxp.storage.formats.binary });
  }
}

export function discardPendingSkill(): void {
  pending = null;
}

export async function deleteSkill(name: string): Promise<void> {
  await removeEntry(await skillFolder(name));
}
