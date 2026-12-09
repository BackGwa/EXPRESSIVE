import { DEFAULT_SETTINGS, type Settings } from "../shared/settings";
import { readJson, writeJson } from "./files";

const uxp = require("uxp");

const SETTINGS_FILE = "settings.json";
const API_KEY_ITEM = "anthropic-api-key";

export async function loadSettings(): Promise<Settings> {
  return (await readJson<Settings>([], SETTINGS_FILE)) ?? DEFAULT_SETTINGS;
}

export async function saveSettings(settings: Settings): Promise<void> {
  await writeJson([], SETTINGS_FILE, settings);
}

async function readSecret(item: string): Promise<string | null> {
  const stored = await uxp.storage.secureStorage.getItem(item);
  if (!stored || stored.length === 0) return null;
  return new TextDecoder().decode(stored);
}

export function loadApiKey(): Promise<string | null> {
  return readSecret(API_KEY_ITEM);
}

export async function saveApiKey(key: string): Promise<void> {
  await uxp.storage.secureStorage.setItem(API_KEY_ITEM, key);
}

export async function removeApiKey(): Promise<void> {
  await uxp.storage.secureStorage.removeItem(API_KEY_ITEM);
}

function connectorTokenItem(id: string): string {
  return `connector-${id}-token`;
}

export function loadConnectorToken(id: string): Promise<string | null> {
  return readSecret(connectorTokenItem(id));
}

export async function saveConnectorToken(id: string, token: string): Promise<void> {
  await uxp.storage.secureStorage.setItem(connectorTokenItem(id), token);
}

export async function removeConnectorToken(id: string): Promise<void> {
  await uxp.storage.secureStorage.removeItem(connectorTokenItem(id));
}
