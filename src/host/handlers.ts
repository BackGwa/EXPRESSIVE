import type { storage } from "uxp";
import type { Attachment, ContextChips } from "../agent/transcript";
import { captureContext, projectName, renderContext, type ContextSnapshot } from "../ae/context";
import { captureEnvironment } from "../ae/environment";
import { listMentionables } from "../ae/mentions";
import { ae } from "../ae/host";
import { translator } from "../i18n";
import type { HostMethod, HostParams, HostResult, ProjectInfo } from "../shared/protocol";
import { ensureProjectId, readProjectId } from "../storage/project-meta";
import { deleteMemory, listMemoryFiles, readMemoryFile, writeMemoryFile } from "../storage/memory";
import { deleteProjectSessions, deleteSession, listAllSessions, loadSession, saveSession } from "../storage/sessions";
import { deleteSkill, discardPendingSkill, installPendingSkill, listSkills, previewSkillArchive } from "../storage/skills";
import { loadApiKey, loadSettings, removeApiKey, removeConnectorToken, saveApiKey, saveConnectorToken, saveSettings } from "../storage/settings";
import { toErrorPayload } from "../tools/errors";
import { findTool, TOOLS } from "../tools/registry";
import { findSessions } from "../tools/read/sessions";
import { SERVER_TOOL_SUMMARIES } from "../tools/server";
import type { ToolOutcome } from "../tools/types";
import { callConnectorTool, connectorToolOf, syncConnectors } from "./connectors";
import { readHostTheme, themeFor } from "./theme";
import { copyIntoData, outputFolder, outputFolderPath } from "./files";
import { dataFolder } from "../storage/files";

const uxp = require("uxp");

const IMAGE_TYPES = ["png", "jpg", "jpeg", "gif", "webp", "tif", "tiff", "psd", "bmp", "tga", "exr"];
const VIDEO_TYPES = ["mp4", "mov", "m4v", "avi", "mkv", "webm", "mxf", "mpg", "mpeg"];

function kindOf(name: string): Attachment["kind"] {
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  if (IMAGE_TYPES.includes(extension)) return "image";
  if (VIDEO_TYPES.includes(extension)) return "video";
  return "file";
}

function chipsOf(snapshot: ContextSnapshot): ContextChips {
  return {
    comp: snapshot.active_comp?.name ?? null,
    layers: snapshot.selected_layers.map((layer) => layer.name),
    time: snapshot.current_time ? `${snapshot.current_time.seconds}s` : null,
  };
}

async function writable(folder: () => Promise<storage.Folder>): Promise<string | null> {
  try {
    const file = await (await folder()).createFile(".expressive-check", { overwrite: true });
    await file.write("ok", { format: uxp.storage.formats.utf8 });
    await file.delete();
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

function readProject(): ProjectInfo {
  return { id: readProjectId(), name: projectName(), saved: !!ae.app.project.file };
}

function errorOutcome(error: unknown): ToolOutcome {
  return { content: [{ type: "text", text: JSON.stringify(toErrorPayload(error)) }], isError: true };
}

type Handlers = { [M in HostMethod]: (params: HostParams<M>) => HostResult<M> | Promise<HostResult<M>> };

export const handlers: Handlers = {
  hello: () => ({
    theme: readHostTheme(),
    locale: ae.app.isoLanguage,
    version: require("uxp").versions.plugin,
    platform: require("os").platform() === "win32" ? "win32" : "darwin",
    tools: TOOLS.map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema, access: tool.access, ...(tool.stage ? { stage: tool.stage } : {}), ...(tool.native ? { native: tool.native } : {}), ...(tool.feature ? { feature: tool.feature } : {}) })),
  }),
  theme: (mode) => themeFor(mode),
  captureContext: () => {
    const snapshot = captureContext();
    return { text: renderContext(snapshot), chips: chipsOf(snapshot) };
  },
  captureEnvironment: () => captureEnvironment(),
  checkStorage: async () => ({ data: await writable(() => dataFolder([])), output: await writable(outputFolder), outputPath: outputFolderPath() }),
  listMentionables: (query) => listMentionables(query),
  describeTool: ({ name, input, language }) => {
    const tool = findTool(name);
    const t = translator(language);
    const remote = connectorToolOf(name);
    if (remote) return { summary: t("tool.connector", remote), changes: [t("op.connector", remote)] };
    if (!tool) return { summary: SERVER_TOOL_SUMMARIES[name]?.(input, t) ?? name, changes: [] };
    return { summary: tool.summarize(input, t), changes: tool.describeChanges?.(input, t) ?? [] };
  },
  runTool: async ({ name, input }) => {
    if (connectorToolOf(name)) {
      try {
        return await callConnectorTool(name, input);
      } catch (error) {
        return errorOutcome(error);
      }
    }
    const tool = findTool(name);
    if (!tool?.execute) return errorOutcome(new Error(`There is no executable tool named ${name}.`));
    try {
      return await tool.execute(input);
    } catch (error) {
      return errorOutcome(error);
    }
  },
  loadSettings: () => loadSettings(),
  saveSettings: (settings) => saveSettings(settings),
  loadApiKey: () => loadApiKey(),
  saveApiKey: (key) => saveApiKey(key),
  removeApiKey: () => removeApiKey(),
  readProject: () => readProject(),
  ensureProjectId: () => ensureProjectId(),
  listSessions: () => listAllSessions(),
  loadSession: ({ projectId, id }) => loadSession(projectId, id),
  saveSession: (session) => saveSession(session, session.projectId === readProjectId() && ae.app.project.file ? projectName() : null),
  deleteSession: ({ projectId, id }) => deleteSession(projectId, id),
  deleteProjectSessions: (projectId) => deleteProjectSessions(projectId),
  searchSessions: (query) => findSessions(query, 50),
  pickFiles: async () => {
    const picked = await uxp.storage.localFileSystem.getFileForOpening({ allowMultiple: true });
    const files = Array.isArray(picked) ? picked : picked ? [picked] : [];
    const attachments: Attachment[] = [];
    for (const file of files) {
      const kind = kindOf(file.name);
      attachments.push({ name: file.name, path: file.nativePath, kind, preview: kind === "file" ? null : await copyIntoData(file, "attachments") });
    }
    return attachments;
  },
  listMemory: () => listMemoryFiles(),
  readMemory: (path) => readMemoryFile(path),
  saveMemory: ({ path, text }) => writeMemoryFile(path, text),
  deleteMemory: async (path) => {
    await deleteMemory(path);
  },
  syncConnectors: (connectors) => syncConnectors(connectors),
  listSkills: () => listSkills(),
  previewSkillArchive: () => previewSkillArchive(),
  installSkill: () => installPendingSkill(),
  discardSkill: () => discardPendingSkill(),
  deleteSkill: (name) => deleteSkill(name),
  saveConnectorToken: ({ id, token }) => (token ? saveConnectorToken(id, token) : removeConnectorToken(id)),
  openUrl: async (url) => {
    if (!url.startsWith("https://")) throw new Error(`Only https addresses can be opened: ${url}`);
    const failure = await require("uxp").shell.openExternal(url);
    if (failure) throw new Error(failure);
  },
};

