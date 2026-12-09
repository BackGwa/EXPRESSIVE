import type { ToolOutcome, ToolStage } from "../../tools/types";
import { analyzeAudioFile } from "./audio";
import { sampleImageColors } from "./colors";
import { compareImages } from "./compare";

function preparedJson(prepared: ToolOutcome): Record<string, unknown> {
  const text = prepared.content.find((part) => part.type === "text");
  return text && text.type === "text" ? (JSON.parse(text.text) as Record<string, unknown>) : {};
}

export async function runStage(stage: ToolStage, input: Record<string, unknown>, prepared: ToolOutcome): Promise<ToolOutcome> {
  try {
    const data = preparedJson(prepared);
    if (stage === "compare") return await compareImages(data, input);
    const result =
      stage === "audio"
        ? { file: data.file, layer_start_time: data.layer_start_time, ...(await analyzeAudioFile(String(data.url), input)) }
        : await sampleImageColors(data, input);
    return { content: [{ type: "text", text: JSON.stringify(result) }], isError: false };
  } catch (error) {
    return { content: [{ type: "text", text: JSON.stringify({ code: `${stage}_analysis_failed`, message: error instanceof Error ? error.message : String(error) }) }], isError: true };
  }
}
