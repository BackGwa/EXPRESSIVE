import type { storage } from "uxp";
import { entryAt } from "../../host/files";
import description from "../../prompts/tools/list_presets.md";
import { optNum, optStr } from "../input";
import type { ToolDefinition } from "../types";
import { runRead } from "./run-read";

const os = require("os");

interface PresetRoot {
  label: string;
  path: string;
}

async function childFolders(path: string): Promise<storage.Folder[]> {
  try {
    const folder = (await entryAt(path)) as storage.Folder;
    if (!folder.isFolder) return [];
    return (await folder.getEntries()).filter((entry) => entry.isFolder) as storage.Folder[];
  } catch {
    return [];
  }
}

async function presetRoots(): Promise<PresetRoot[]> {
  const windows = os.platform() === "win32";
  const home = os.homedir();
  const roots: PresetRoot[] = [];
  const appsFolder = windows ? "C:/Program Files/Adobe" : "/Applications";
  for (const app of await childFolders(appsFolder)) {
    if (!app.name.startsWith("Adobe After Effects")) continue;
    roots.push({ label: app.name, path: windows ? `${app.nativePath}/Support Files/Presets` : `${app.nativePath}/Presets` });
  }
  for (const version of await childFolders(`${home}/Documents/Adobe`)) {
    if (version.name.startsWith("After Effects")) roots.push({ label: `${version.name} User Presets`, path: `${version.nativePath}/User Presets` });
  }
  return roots;
}

async function collect(folder: storage.Folder, category: string, into: Array<{ name: string; category: string; path: string }>, query: string | undefined): Promise<void> {
  for (const entry of await folder.getEntries()) {
    if (entry.isFolder) {
      await collect(entry as storage.Folder, category ? `${category}/${entry.name}` : entry.name, into, query);
    } else if (entry.name.toLowerCase().endsWith(".ffx")) {
      const name = entry.name.slice(0, -4);
      if (!query || `${category}/${name}`.toLowerCase().includes(query)) into.push({ name, category, path: entry.nativePath });
    }
  }
}

export const listPresets: ToolDefinition = {
  name: "list_presets",
  access: "read",
  description,
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string", description: "Case-insensitive text matched against the preset name and its folder." },
      limit: { type: "integer", minimum: 1, maximum: 500, description: "Default 80." },
    },
  },
  summarize(input, t) {
    return t("tool.list_presets", { query: String(input.query ?? "") });
  },
  execute(input) {
    return runRead(async () => {
      const query = optStr(input, "query")?.toLowerCase();
      const limit = optNum(input, "limit") ?? 80;
      const presets: Array<{ name: string; category: string; path: string }> = [];
      const roots = await presetRoots();
      for (const root of roots) {
        try {
          const folder = (await entryAt(root.path)) as storage.Folder;
          if (folder.isFolder) await collect(folder, "", presets, query);
        } catch {
          continue;
        }
      }
      return { searched: roots.map((root) => root.path), total_matches: presets.length, presets: presets.slice(0, limit), truncated: presets.length > limit };
    });
  },
};
