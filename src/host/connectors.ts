import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { ConnectorStatus, ConnectorSync, HostTool } from "../shared/protocol";
import type { ConnectorConfig } from "../shared/settings";
import { loadConnectorToken } from "../storage/settings";
import type { JsonSchema, ToolContent, ToolOutcome } from "../tools/types";
import { errorMessage } from "../util/error";

const uxp = require("uxp");

interface RemoteTool {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  annotations?: { readOnlyHint?: boolean };
}

interface Connection {
  key: string;
  config: ConnectorConfig;
  client: Client;
  tools: RemoteTool[];
}

interface ExposedTool {
  connectorId: string;
  toolName: string;
}

const NAME_LIMIT = 64;
const IMAGE_MEDIA_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

const connections = new Map<string, Connection>();
const exposed = new Map<string, ExposedTool>();

function isReadOnly(tool: RemoteTool): boolean {
  return tool.annotations?.readOnlyHint === true;
}

function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function exposedName(connector: ConnectorConfig, tool: string, taken: Set<string>): string {
  const prefix = `mcp__${slug(connector.name) || connector.id}__`;
  const base = `${prefix}${slug(tool) || "tool"}`.slice(0, NAME_LIMIT);
  let name = base;
  for (let index = 2; taken.has(name); index++) name = `${base.slice(0, NAME_LIMIT - String(index).length - 1)}_${index}`;
  taken.add(name);
  return name;
}

async function listAllTools(client: Client): Promise<RemoteTool[]> {
  const tools: RemoteTool[] = [];
  let cursor: string | undefined;
  do {
    const page = await client.listTools(cursor ? { cursor } : undefined);
    tools.push(...(page.tools as RemoteTool[]));
    cursor = page.nextCursor;
  } while (cursor);
  return tools;
}

async function connect(config: ConnectorConfig, token: string | null, key: string): Promise<Connection> {
  const transport = new StreamableHTTPClientTransport(new URL(config.url), token ? { requestInit: { headers: { Authorization: `Bearer ${token}` } } } : undefined);
  const client = new Client({ name: "EXPRESSIVE", version: uxp.versions.plugin });
  await client.connect(transport);
  try {
    return { key, config, client, tools: await listAllTools(client) };
  } catch (error) {
    await client.close().catch(() => undefined);
    throw error;
  }
}

async function disconnect(id: string): Promise<void> {
  const connection = connections.get(id);
  connections.delete(id);
  await connection?.client.close().catch(() => undefined);
}

async function syncOne(config: ConnectorConfig): Promise<ConnectorStatus> {
  if (!config.enabled) {
    await disconnect(config.id);
    return { id: config.id, connected: false, error: null, tools: [] };
  }
  const token = await loadConnectorToken(config.id);
  const key = `${config.url}\n${token ?? ""}`;
  try {
    let connection = connections.get(config.id);
    if (!connection || connection.key !== key) {
      await disconnect(config.id);
      connection = await connect(config, token, key);
      connections.set(config.id, connection);
    }
    connection.config = config;
    return { id: config.id, connected: true, error: null, tools: connection.tools.map((tool) => ({ name: tool.name, readOnly: isReadOnly(tool) })) };
  } catch (error) {
    await disconnect(config.id);
    return { id: config.id, connected: false, error: errorMessage(error), tools: [] };
  }
}

export async function syncConnectors(configs: ConnectorConfig[]): Promise<ConnectorSync> {
  for (const id of [...connections.keys()]) if (!configs.some((config) => config.id === id)) await disconnect(id);
  const statuses = await Promise.all(configs.map(syncOne));
  exposed.clear();
  const taken = new Set<string>();
  const tools: HostTool[] = [];
  for (const config of configs) {
    const connection = connections.get(config.id);
    if (!connection) continue;
    for (const tool of connection.tools) {
      const name = exposedName(config, tool.name, taken);
      exposed.set(name, { connectorId: config.id, toolName: tool.name });
      tools.push({
        name,
        description: `${tool.description ?? tool.name}\n\nProvided by the "${config.name}" connector as its "${tool.name}" tool.`,
        inputSchema: tool.inputSchema as JsonSchema,
        access: isReadOnly(tool) ? "read" : "write",
        connector: config.name,
      });
    }
  }
  return { statuses, tools };
}

function resolveTool(name: string): { connection: Connection; toolName: string } | null {
  const entry = exposed.get(name);
  const connection = entry ? connections.get(entry.connectorId) : undefined;
  return entry && connection ? { connection, toolName: entry.toolName } : null;
}

export function connectorToolOf(name: string): { connector: string; tool: string } | null {
  const resolved = resolveTool(name);
  return resolved ? { connector: resolved.connection.config.name, tool: resolved.toolName } : null;
}

function contentOf(item: Record<string, unknown>): ToolContent {
  if (item.type === "text") return { type: "text", text: String(item.text ?? "") };
  if (item.type === "image" && IMAGE_MEDIA_TYPES.has(String(item.mimeType))) {
    return { type: "image", mediaType: item.mimeType as Extract<ToolContent, { type: "image" }>["mediaType"], base64: String(item.data ?? "") };
  }
  if (item.type === "resource") {
    const resource = (item.resource ?? {}) as Record<string, unknown>;
    return { type: "text", text: typeof resource.text === "string" ? resource.text : JSON.stringify({ uri: resource.uri, mimeType: resource.mimeType }) };
  }
  return { type: "text", text: JSON.stringify(item) };
}

export async function callConnectorTool(name: string, input: Record<string, unknown>): Promise<ToolOutcome> {
  const resolved = resolveTool(name);
  if (!resolved) throw new Error(`The connector for ${name} is not connected.`);
  const result = await resolved.connection.client.callTool({ name: resolved.toolName, arguments: input });
  const items = Array.isArray(result.content) ? (result.content as Array<Record<string, unknown>>) : [];
  const content = items.map(contentOf);
  if (content.length === 0 && result.structuredContent !== undefined) content.push({ type: "text", text: JSON.stringify(result.structuredContent) });
  if (content.length === 0) content.push({ type: "text", text: "The tool returned no content." });
  return { content, isError: result.isError === true };
}
