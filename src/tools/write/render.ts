import type { RenderQueueItem } from "aftereffects";
import { ae, enumName, project } from "../../ae/host";
import description from "../../prompts/tools/render_queue.md";
import { ToolError } from "../errors";
import { runRead } from "../read/run-read";
import type { ToolDefinition } from "../types";

function queuedItems(): Array<{ index: number; item: RenderQueueItem }> {
  const queue = project().renderQueue;
  const items = [];
  for (let index = 1; index <= queue.numItems; index++) {
    const item = queue.item(index);
    if (item.status === ae.RQItemStatus.QUEUED) items.push({ index, item });
  }
  return items;
}

function outputFiles(item: RenderQueueItem): string[] {
  const files = [];
  for (let m = 1; m <= item.numOutputModules; m++) files.push(item.outputModule(m).file);
  return files;
}

export const renderQueue: ToolDefinition = {
  name: "render_queue",
  access: "write",
  feature: "render",
  description,
  inputSchema: {
    type: "object",
    properties: {
      skip_missing_sources: { type: "boolean", description: "Render even when source files are missing. Defaults to false." },
    },
  },
  summarize(_input, t) {
    return t("tool.render_queue");
  },
  describeChanges(_input, t) {
    return queuedItems().map(({ index, item }) => t("op.render_queue", { index: String(index), comp: item.comp.name }));
  },
  execute(input) {
    return runRead(() => {
      const queue = project().renderQueue;
      if (queue.rendering) throw new ToolError("already_rendering", "The render queue is already rendering.", "Wait until the current render finishes or the person stops it.");
      const queued = queuedItems();
      if (queued.length === 0) throw new ToolError("nothing_queued", "No item in the render queue is queued.", "Add a composition with edit_render_queue, or call get_render_queue to check the status of the items.");
      queue.render(input.skip_missing_sources === true);
      const error = queue.lastError;
      return {
        items: queued.map(({ index, item }) => ({
          index,
          comp_id: item.comp.id,
          comp_name: item.comp.name,
          status: enumName(ae.RQItemStatus, item.status) ?? item.status,
          elapsed_seconds: item.elapsedSeconds,
          files: outputFiles(item),
        })),
        ...(error ? { error } : {}),
      };
    });
  },
};
