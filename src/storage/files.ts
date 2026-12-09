import type { storage } from "uxp";

const uxp = require("uxp");

export async function childFolder(parent: storage.Folder, name: string): Promise<storage.Folder> {
  const existing = (await parent.getEntries()).find((entry) => entry.name === name && entry.isFolder) as storage.Folder | undefined;
  return existing ?? parent.createFolder(name);
}

export async function dataFolder(segments: string[]): Promise<storage.Folder> {
  let folder = await uxp.storage.localFileSystem.getDataFolder();
  for (const name of segments) folder = await childFolder(folder, name);
  return folder;
}

export async function readJson<T>(segments: string[], name: string): Promise<T | null> {
  const folder = await dataFolder(segments);
  const entries = await folder.getEntries();
  const file = entries.find((entry) => entry.name === name && entry.isFile) as storage.File | undefined;
  if (!file) return null;
  const text = (await file.read({ format: uxp.storage.formats.utf8 })) as string;
  return JSON.parse(text) as T;
}

export async function writeJson(segments: string[], name: string, value: unknown): Promise<void> {
  const folder = await dataFolder(segments);
  const file = await folder.createFile(name, { overwrite: true });
  await file.write(JSON.stringify(value), { format: uxp.storage.formats.utf8 });
}

export async function removeFile(segments: string[], name: string): Promise<void> {
  const folder = await dataFolder(segments);
  const entries = await folder.getEntries();
  const file = entries.find((entry) => entry.name === name && entry.isFile);
  if (file) await file.delete();
}
