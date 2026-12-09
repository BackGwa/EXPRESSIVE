import { DEFAULT_SETTINGS, type Settings } from "../shared/settings";
import { readJson, writeJson } from "./files";

const uxp = require("uxp");

const SETTINGS_FILE = "settings.json";
const API_KEY_ITEM = "anthropic-api-key";

export async function loadSettings(): Promise<Settings> {
  const stored = await readJson<Partial<Settings>>([], SETTINGS_FILE);
  return { ...DEFAULT_SETTINGS, ...stored };
}

export async function saveSettings(settings: Settings): Promise<void> {
  await writeJson([], SETTINGS_FILE, settings);
}

export async function loadApiKey(): Promise<string | null> {
  const stored = await uxp.storage.secureStorage.getItem(API_KEY_ITEM);
  if (!stored || stored.length === 0) return null;
  return new TextDecoder().decode(stored);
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

export async function loadConnectorToken(id: string): Promise<string | null> {
  const stored = await uxp.storage.secureStorage.getItem(connectorTokenItem(id));
  if (!stored || stored.length === 0) return null;
  return new TextDecoder().decode(stored);
}

export async function saveConnectorToken(id: string, token: string): Promise<void> {
  await uxp.storage.secureStorage.setItem(connectorTokenItem(id), token);
}

export async function removeConnectorToken(id: string): Promise<void> {
  await uxp.storage.secureStorage.removeItem(connectorTokenItem(id));
}
