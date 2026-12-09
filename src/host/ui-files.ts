import type { storage } from "uxp";
import { childFolder, dataFolder } from "../storage/files";

const uxp = require("uxp");

const BUILD_FILE = "build-id.txt";

async function readText(folder: storage.Folder, name: string): Promise<string | null> {
  const entries = await folder.getEntries();
  const file = entries.find((entry) => entry.name === name && entry.isFile) as storage.File | undefined;
  return file ? ((await file.read({ format: uxp.storage.formats.utf8 })) as string) : null;
}

async function copyTree(source: storage.Folder, target: storage.Folder): Promise<void> {
  for (const entry of await source.getEntries()) {
    if (entry.isFolder) {
      await copyTree(entry as storage.Folder, await childFolder(target, entry.name));
      continue;
    }
    const data = (await (entry as storage.File).read({ format: uxp.storage.formats.binary })) as ArrayBuffer;
    const copy = await target.createFile(entry.name, { overwrite: true });
    await copy.write(data, { format: uxp.storage.formats.binary });
  }
}

export async function prepareUi(): Promise<string> {
  const plugin = await uxp.storage.localFileSystem.getPluginFolder();
  const source = (await plugin.getEntry("ui")) as storage.Folder;
  const target = await dataFolder(["ui"]);
  const build = await readText(source, BUILD_FILE);
  if (build === null || build !== (await readText(target, BUILD_FILE))) await copyTree(source, target);
  return "plugin-data:/ui/index.html";
}
