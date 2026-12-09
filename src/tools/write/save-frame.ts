import { findComp } from "../../ae/host";
import { compTime, round } from "../../ae/time";
import { outputFolder, outputFolderPath, safeFileName, uniqueFileName } from "../../host/files";
import description from "../../prompts/tools/save_frame.md";
import { itemLabel } from "../describe";
import { ToolError } from "../errors";
import { num, optNum, optStr } from "../input";
import { runRead } from "../read/run-read";
import type { ToolDefinition } from "../types";

function timeLabel(input: Record<string, unknown>): string {
  if (typeof input.time === "number") return `${input.time}s`;
  try {
    return `${round(findComp(Number(input.comp_id)).time, 3)}s`;
  } catch {
    return "?";
  }
}

export const saveFrame: ToolDefinition = {
  name: "save_frame",
  access: "write",
  description,
  inputSchema: {
    type: "object",
    properties: {
      comp_id: { type: "integer" },
      time: { type: "number", description: "Time in seconds. Defaults to the composition's current time." },
      name: { type: "string", description: "File name without a folder. Defaults to the composition name and frame number." },
    },
    required: ["comp_id"],
  },
  summarize(input, t) {
    return t("tool.save_frame", { comp: itemLabel(input.comp_id) });
  },
  describeChanges(input, t) {
    return [t("op.save_frame", { comp: itemLabel(input.comp_id), time: timeLabel(input), folder: outputFolderPath() })];
  },
  execute(input) {
    return runRead(async () => {
      const comp = findComp(num(input, "comp_id"));
      const time = optNum(input, "time") ?? comp.time;
      if (time < 0 || time > comp.duration) throw new ToolError("time_out_of_range", `${time}s is outside ${comp.name}, which is ${comp.duration}s long.`);
      const at = compTime(comp, time);
      const requested = optStr(input, "name") ?? `${comp.name} f${at.frame}`;
      const base = safeFileName(requested, "frame");
      const folder = await outputFolder();
      const name = await uniqueFileName(folder, base.toLowerCase().endsWith(".png") ? base : `${base}.png`);
      const path = `${folder.nativePath.replace(/[\\/]$/, "")}/${name}`;
      await comp.saveFrameToPng(time, path).wait();
      return { path, name, comp_id: comp.id, time: at, size: [comp.width, comp.height] };
    });
  },
};
