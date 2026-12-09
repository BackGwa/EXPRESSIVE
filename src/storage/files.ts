import type { storage } from "uxp";

const uxp = require("uxp");

export async function childEntry(folder: storage.Folder, name: string): Promise<storage.Entry | null> {
  return (await folder.getEntries()).find((entry) => entry.name === name) ?? null;
}

export async function childFolder(parent: storage.Folder, name: string): Promise<storage.Folder> {
  const existing = await childEntry(parent, name);
  return existing?.isFolder ? (existing as storage.Folder) : parent.createFolder(name);
}

export async function dataFolder(segments: string[]): Promise<storage.Folder> {
  let folder = await uxp.storage.localFileSystem.getDataFolder();
  for (const name of segments) folder = await childFolder(folder, name);
  return folder;
}

export async function readText(file: storage.File): Promise<string> {
  return (await file.read({ format: uxp.storage.formats.utf8 })) as string;
}

export async function copyFile(source: storage.File, folder: storage.Folder, name: string): Promise<void> {
  const bytes = (await source.read({ format: uxp.storage.formats.binary })) as ArrayBuffer;
  const copy = await folder.createFile(name, { overwrite: true });
  await copy.write(bytes, { format: uxp.storage.formats.binary });
}

export async function removeEntry(entry: storage.Entry): Promise<void> {
  if (entry.isFolder) {
    for (const inner of await (entry as storage.Folder).getEntries()) await removeEntry(inner);
  }
  await entry.delete();
}

export async function readJson<T>(segments: string[], name: string): Promise<T | null> {
  const file = await childEntry(await dataFolder(segments), name);
  return file?.isFile ? (JSON.parse(await readText(file as storage.File)) as T) : null;
}

export async function writeJson(segments: string[], name: string, value: unknown): Promise<void> {
  const folder = await dataFolder(segments);
  const file = await folder.createFile(name, { overwrite: true });
  await file.write(JSON.stringify(value), { format: uxp.storage.formats.utf8 });
}

export async function removeFile(segments: string[], name: string): Promise<void> {
  const file = await childEntry(await dataFolder(segments), name);
  if (file?.isFile) await file.delete();
}
