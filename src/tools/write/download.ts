import { outputFolder, outputFolderPath, safeFileName, uniqueFileName } from "../../host/files";
import description from "../../prompts/tools/download_file.md";
import { ToolError } from "../errors";
import { optStr, str } from "../input";
import type { ToolDefinition } from "../types";
import { runRead } from "../read/run-read";

const uxp = require("uxp");

function nameFromHeader(disposition: string | null): string | null {
  const match = disposition?.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  return match ? decodeURIComponent(match[1]!) : null;
}

export const downloadFile: ToolDefinition = {
  name: "download_file",
  access: "write",
  requiresWeb: true,
  description,
  inputSchema: {
    type: "object",
    properties: {
      url: { type: "string", description: "http or https address of the file." },
      name: { type: "string", description: "File name to save as, including its extension. Defaults to the name the server or the address gives." },
    },
    required: ["url"],
  },
  summarize(input, t) {
    return t("tool.download_file", { url: String(input.url ?? "") });
  },
  describeChanges(input, t) {
    return [t("op.download_file", { url: String(input.url ?? ""), folder: outputFolderPath() })];
  },
  execute(input) {
    return runRead(async () => {
      const address = str(input, "url");
      let url: URL;
      try {
        url = new URL(address);
      } catch {
        throw new ToolError("invalid_url", `${address} is not a valid address.`);
      }
      if (url.protocol !== "https:" && url.protocol !== "http:") throw new ToolError("invalid_url", "Only http and https addresses can be downloaded.");
      const response = await fetch(url.href);
      if (!response.ok) throw new ToolError("download_failed", `The server answered ${response.status} for ${url.href}.`);
      const bytes = await response.arrayBuffer();
      const folder = await outputFolder();
      const requested = optStr(input, "name") ?? nameFromHeader(response.headers.get("content-disposition")) ?? decodeURIComponent(url.pathname.split("/").pop() ?? "");
      const name = await uniqueFileName(folder, safeFileName(requested, "download"));
      const file = await folder.createFile(name, { overwrite: false });
      await file.write(bytes, { format: uxp.storage.formats.binary });
      return { path: file.nativePath, name, size_bytes: bytes.byteLength, content_type: response.headers.get("content-type") };
    });
  },
};
