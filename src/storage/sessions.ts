import type { storage } from "uxp";
import type { SessionRecord, SessionSummary } from "../shared/protocol";
import { dataFolder, readJson, removeFile, writeJson } from "./files";

const INDEX_FILE = "index.json";
let lastSavedId: string | null = null;

type IndexEntry = Omit<SessionSummary, "projectId">;

function folder(projectId: string): string[] {
  return ["sessions", projectId];
}

async function readIndex(projectId: string): Promise<IndexEntry[]> {
  return (await readJson<IndexEntry[]>(folder(projectId), INDEX_FILE)) ?? [];
}

export async function listAllSessions(): Promise<SessionSummary[]> {
  const projects = (await (await dataFolder(["sessions"])).getEntries()).filter((entry: storage.Entry) => entry.isFolder);
  const sessions: SessionSummary[] = [];
  for (const project of projects) {
    for (const entry of await readIndex(project.name)) sessions.push({ ...entry, projectId: project.name });
  }
  return sessions.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function loadSession(projectId: string, id: string): Promise<SessionRecord | null> {
  return readJson<SessionRecord>(folder(projectId), `${id}.json`);
}

export function activeSessionId(): string | null {
  return lastSavedId;
}

export async function saveSession(session: SessionRecord, projectName: string | null): Promise<void> {
  lastSavedId = session.id;
  await writeJson(folder(session.projectId), `${session.id}.json`, session);
  const index = await readIndex(session.projectId);
  const previous = index.find((entry) => entry.id === session.id);
  const summary: IndexEntry = { id: session.id, title: session.title, updatedAt: session.updatedAt, projectName: projectName ?? previous?.projectName ?? null };
  await writeJson(folder(session.projectId), INDEX_FILE, [summary, ...index.filter((entry) => entry.id !== session.id)]);
}

async function removeEntry(entry: storage.Entry): Promise<void> {
  if (entry.isFolder) for (const item of await (entry as storage.Folder).getEntries()) await removeEntry(item);
  await entry.delete();
}

export async function deleteProjectSessions(projectId: string): Promise<void> {
  const project = (await (await dataFolder(["sessions"])).getEntries()).find((entry) => entry.name === projectId && entry.isFolder);
  if (project) await removeEntry(project);
}

export async function deleteSession(projectId: string, id: string): Promise<void> {
  await removeFile(folder(projectId), `${id}.json`);
  const index = await readIndex(projectId);
  await writeJson(folder(projectId), INDEX_FILE, index.filter((entry) => entry.id !== id));
}
