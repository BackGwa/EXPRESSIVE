import { findComp } from "../../ae/host";
import { compTime } from "../../ae/time";
import description from "../../prompts/tools/open_in_viewer.md";
import { itemLabel } from "../describe";
import { num, optNum } from "../input";
import type { ToolDefinition } from "../types";
import { runRead } from "./run-read";

export const openInViewer: ToolDefinition = {
  name: "open_in_viewer",
  access: "read",
  description,
  inputSchema: {
    type: "object",
    properties: { comp_id: { type: "integer" }, time: { type: "number", description: "Move the current time indicator here, in seconds." } },
    required: ["comp_id"],
  },
  summarize(input, t) {
    return t("tool.open_in_viewer", { comp: itemLabel(input.comp_id) });
  },
  execute(input) {
    return runRead(() => {
      const comp = findComp(num(input, "comp_id"));
      comp.openInViewer();
      const time = optNum(input, "time");
      if (time !== undefined) comp.time = time;
      return { comp_id: comp.id, name: comp.name, current_time: compTime(comp, comp.time) };
    });
  },
};
