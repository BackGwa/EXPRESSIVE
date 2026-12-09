import type { SessionRecord, SessionSummary } from "../shared/protocol";
import { readJson, removeFile, writeJson } from "./files";

const INDEX_FILE = "index.json";
let lastSavedId: string | null = null;

function folder(projectId: string): string[] {
  return ["sessions", projectId];
}

export async function listSessions(projectId: string): Promise<SessionSummary[]> {
  const index = await readJson<SessionSummary[]>(folder(projectId), INDEX_FILE);
  return (index ?? []).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function loadSession(projectId: string, id: string): Promise<SessionRecord | null> {
  return readJson<SessionRecord>(folder(projectId), `${id}.json`);
}

export function activeSessionId(): string | null {
  return lastSavedId;
}

export async function saveSession(session: SessionRecord): Promise<void> {
  lastSavedId = session.id;
  await writeJson(folder(session.projectId), `${session.id}.json`, session);
  const index = (await readJson<SessionSummary[]>(folder(session.projectId), INDEX_FILE)) ?? [];
  const summary: SessionSummary = { id: session.id, title: session.title, updatedAt: session.updatedAt };
  const next = [summary, ...index.filter((entry) => entry.id !== session.id)];
  await writeJson(folder(session.projectId), INDEX_FILE, next);
}

export async function deleteSession(projectId: string, id: string): Promise<void> {
  await removeFile(folder(projectId), `${id}.json`);
  const index = (await readJson<SessionSummary[]>(folder(projectId), INDEX_FILE)) ?? [];
  await writeJson(folder(projectId), INDEX_FILE, index.filter((entry) => entry.id !== id));
}
