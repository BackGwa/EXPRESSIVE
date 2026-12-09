import type { FolderItem, Item } from "aftereffects";
import { enumName, ae, findFolder, isComp, isFolder, isFootage, itemKind, project } from "../../ae/host";
import { projectName } from "../../ae/context";
import { round } from "../../ae/time";
import description from "../../prompts/tools/get_project.md";
import { optNum } from "../input";
import type { ToolDefinition } from "../types";
import { runRead } from "./run-read";

interface Budget {
  remaining: number;
  truncated: boolean;
}

function describeItem(item: Item, depth: number, budget: Budget): Record<string, unknown> {
  budget.remaining -= 1;
  const entry: Record<string, unknown> = { item_id: item.id, name: item.name, kind: itemKind(item) };
  if (item.label) entry.label = item.label;
  if (item.comment) entry.comment = item.comment;
  if (isComp(item)) {
    Object.assign(entry, { width: item.width, height: item.height, frame_rate: round(item.frameRate, 3), duration: round(item.duration), layer_count: item.numLayers });
  } else if (isFootage(item)) {
    Object.assign(entry, { width: item.width, height: item.height, duration: round(item.duration), frame_rate: round(item.frameRate, 3) });
    if (item.file) entry.file = item.file;
    if (item.footageMissing) entry.missing = true;
  } else if (isFolder(item)) {
    entry.item_count = item.numItems;
    if (depth > 0) entry.items = children(item, depth - 1, budget);
  }
  return entry;
}

function children(folder: FolderItem, depth: number, budget: Budget): Record<string, unknown>[] {
  const entries: Record<string, unknown>[] = [];
  for (let i = 1; i <= folder.numItems; i++) {
    if (budget.remaining <= 0) {
      budget.truncated = true;
      break;
    }
    entries.push(describeItem(folder.item(i), depth, budget));
  }
  return entries;
}

export const getProject: ToolDefinition = {
  name: "get_project",
  access: "read",
  description,
  inputSchema: {
    type: "object",
    properties: {
      folder_id: { type: "integer", description: "List this folder instead of the project root." },
      depth: { type: "integer", minimum: 0, maximum: 10, description: "How many folder levels to expand. Default 3." },
      max_items: { type: "integer", minimum: 1, maximum: 1000, description: "Maximum items to return. Default 300." },
    },
  },
  summarize(_input, t) {
    return t("tool.get_project");
  },
  execute(input) {
    return runRead(() => {
      const current = project();
      const folderId = optNum(input, "folder_id");
      const folder = folderId === undefined ? current.rootFolder : findFolder(folderId);
      const budget: Budget = { remaining: optNum(input, "max_items") ?? 300, truncated: false };
      return {
        project: {
          name: projectName(),
          file: current.file || null,
          unsaved_changes: current.dirty,
          bits_per_channel: current.bitsPerChannel,
          working_space: current.workingSpace,
          expression_engine: current.expressionEngine,
          time_display: ae.TimeDisplayType ? enumName(ae.TimeDisplayType, current.timeDisplayType) : current.timeDisplayType,
        },
        folder_id: folder.id,
        items: children(folder, optNum(input, "depth") ?? 3, budget),
        truncated: budget.truncated,
      };
    });
  },
};
