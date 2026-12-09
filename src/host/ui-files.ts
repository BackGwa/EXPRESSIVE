import type { storage } from "uxp";
import { childEntry, childFolder, copyFile, dataFolder, readText } from "../storage/files";

const uxp = require("uxp");

const BUILD_FILE = "build-id.txt";

async function buildId(folder: storage.Folder): Promise<string | null> {
  const file = await childEntry(folder, BUILD_FILE);
  return file?.isFile ? readText(file as storage.File) : null;
}

async function copyTree(source: storage.Folder, target: storage.Folder): Promise<void> {
  for (const entry of await source.getEntries()) {
    if (entry.isFolder) await copyTree(entry as storage.Folder, await childFolder(target, entry.name));
    else await copyFile(entry as storage.File, target, entry.name);
  }
}

export async function prepareUi(): Promise<string> {
  const plugin = await uxp.storage.localFileSystem.getPluginFolder();
  const source = (await plugin.getEntry("ui")) as storage.Folder;
  const target = await dataFolder(["ui"]);
  const build = await buildId(source);
  if (build === null || build !== (await buildId(target))) await copyTree(source, target);
  return "plugin-data:/ui/index.html";
}
