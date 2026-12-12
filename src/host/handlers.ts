import type { storage } from "uxp";
import type { Attachment } from "../agent/transcript";
import { captureContext, projectName, renderContext } from "../ae/context";
import { captureEnvironment } from "../ae/environment";
import { listMentionables } from "../ae/mentions";
import { ae } from "../ae/host";
import { translator } from "../i18n";
import type { HostMethod, HostParams, HostResult, ProjectInfo } from "../shared/protocol";
import { dataFolder } from "../storage/files";
import { ensureProjectId, readProjectId } from "../storage/project-meta";
import { deleteMemory, listMemoryFiles, readMemoryFile, writeMemoryFile } from "../storage/memory";
import { deleteProjectSessions, deleteSession, listAllSessions, loadSession, saveSession } from "../storage/sessions";
import { deleteSkill, discardPendingSkill, exportSkill, installPendingSkill, listSkills, previewSkillArchive } from "../storage/skills";
import { loadApiKey, loadSettings, removeApiKey, removeConnectorToken, saveApiKey, saveConnectorToken, saveSettings } from "../storage/settings";
import { toErrorPayload } from "../tools/errors";
import { findTool, TOOLS } from "../tools/registry";
import { findSessions } from "../tools/read/sessions";
import { SERVER_TOOL_SUMMARIES } from "../tools/server";
import { jsonError } from "../tools/types";
import { writePathOperation } from "../tools/write/path-operations";
import { callConnectorTool, connectorToolOf, syncConnectors } from "./connectors";
import { errorMessage } from "../util/error";
import { copyIntoData, entryAt, outputFolder, outputFolderPath } from "./files";
import { hostPlatform, readHostTheme, themeFor } from "./theme";

const uxp = require("uxp");

const IMAGE_TYPES = ["png", "jpg", "jpeg", "gif", "webp", "tif", "tiff", "psd", "bmp", "tga", "exr"];
const VIDEO_TYPES = ["mp4", "mov", "m4v", "avi", "mkv", "webm", "mxf", "mpg", "mpeg"];

function kindOf(name: string): Attachment["kind"] {
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  if (IMAGE_TYPES.includes(extension)) return "image";
  if (VIDEO_TYPES.includes(extension)) return "video";
  return "file";
}

async function writable(folder: () => Promise<storage.Folder>): Promise<string | null> {
  try {
    const file = await (await folder()).createFile(".expressive-check", { overwrite: true });
    await file.write("ok", { format: uxp.storage.formats.utf8 });
    await file.delete();
    return null;
  } catch (error) {
    return errorMessage(error);
  }
}

async function attachmentOf(file: storage.File): Promise<Attachment> {
  const kind = kindOf(file.name);
  return { name: file.name, path: file.nativePath, kind, preview: kind === "file" ? null : await copyIntoData(file, "attachments") };
}

function readProject(): ProjectInfo {
  return { id: readProjectId(), name: projectName(), saved: !!ae.app.project.file };
}

type Handlers = { [M in HostMethod]: (params: HostParams<M>) => HostResult<M> | Promise<HostResult<M>> };

export const handlers: Handlers = {
  hello: () => ({
    theme: readHostTheme(),
    locale: ae.app.isoLanguage,
    version: uxp.versions.plugin,
    platform: hostPlatform(),
    tools: TOOLS.map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema, access: tool.access, ...(tool.stage ? { stage: tool.stage } : {}), ...(tool.native ? { native: tool.native } : {}), ...(tool.feature ? { feature: tool.feature } : {}) })),
  }),
  theme: themeFor,
  captureContext: () => renderContext(captureContext()),
  captureEnvironment,
  checkStorage: async () => ({ data: await writable(() => dataFolder([])), output: await writable(outputFolder), outputPath: outputFolderPath() }),
  listMentionables,
  describeTool: ({ name, input, language }) => {
    const tool = findTool(name);
    const t = translator(language);
    const remote = connectorToolOf(name);
    if (remote) return { summary: t("tool.connector", remote), changes: [t("op.connector", remote)] };
    if (!tool) return { summary: SERVER_TOOL_SUMMARIES[name]?.(input, t) ?? name, changes: [] };
    return { summary: tool.summarize(input, t), changes: tool.describeChanges?.(input, t) ?? [] };
  },
  runTool: async ({ name, input }) => {
    try {
      if (connectorToolOf(name)) return await callConnectorTool(name, input);
      const tool = findTool(name);
      if (!tool?.execute) throw new Error(`There is no executable tool named ${name}.`);
      return await tool.execute(input);
    } catch (error) {
      return jsonError(toErrorPayload(error));
    }
  },
  writePathOperation,
  loadSettings,
  saveSettings,
  loadApiKey,
  saveApiKey,
  removeApiKey,
  readProject,
  ensureProjectId,
  listSessions: listAllSessions,
  loadSession: ({ projectId, id }) => loadSession(projectId, id),
  saveSession: (session) => saveSession(session, session.projectId === readProjectId() && ae.app.project.file ? projectName() : null),
  deleteSession: ({ projectId, id }) => deleteSession(projectId, id),
  deleteProjectSessions,
  searchSessions: (query) => findSessions(query, 50),
  pickFiles: async () => {
    const picked = await uxp.storage.localFileSystem.getFileForOpening({ allowMultiple: true });
    if (!picked) return [];
    const files = Array.isArray(picked) ? picked : [picked];
    const attachments: Attachment[] = [];
    for (const file of files) attachments.push(await attachmentOf(file));
    return attachments;
  },
  attachPaths: async (paths) => {
    const attachments: Attachment[] = [];
    for (const path of paths) {
      const entry = await entryAt(path);
      if (entry.isFile) attachments.push(await attachmentOf(entry as storage.File));
    }
    return attachments;
  },
  listMemory: listMemoryFiles,
  readMemory: readMemoryFile,
  saveMemory: ({ path, text }) => writeMemoryFile(path, text),
  deleteMemory: async (path) => {
    await deleteMemory(path);
  },
  syncConnectors,
  listSkills,
  previewSkillArchive,
  installSkill: installPendingSkill,
  discardSkill: discardPendingSkill,
  deleteSkill,
  exportSkill,
  saveConnectorToken: ({ id, token }) => (token ? saveConnectorToken(id, token) : removeConnectorToken(id)),
  openUrl: async (url) => {
    if (!url.startsWith("https://")) throw new Error(`Only https addresses can be opened: ${url}`);
    const failure = await uxp.shell.openExternal(url);
    if (failure) throw new Error(failure);
  },
};

