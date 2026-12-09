import { Agent } from "../agent/agent";
import type { Attachment, Mention } from "../agent/transcript";
import { resolveLanguage, translator, type Language, type Translate } from "../i18n";
import { provider } from "../providers";
import { ProviderError, type ContextBreakdown, type ModelOption } from "../providers/provider";
import type { CapturedContext, ConnectorStatus, HostTheme, HostTool, SessionSearchResult, SkillInfo, SkillPreview, MemoryFile, MentionItem, ProjectInfo, SessionSummary, StorageCheck } from "../shared/protocol";
import { DEFAULT_SETTINGS, type ConnectorConfig, type Settings } from "../shared/settings";
import { randomId } from "../util/id";
import { callHost, onHostEvent } from "./host";
import type { Platform } from "./shortcuts";
import { runStage } from "./stages";

export type View = "chat" | "settings";

export type PanelDialog = "key" | "context" | "doctor";

export interface Diagnosis {
  keyTail: string | null;
  models: { count: number } | { error: string } | null;
  selectedModel: string | null;
  project: string;
  storage: StorageCheck;
}

export interface AppState {
  ready: boolean;
  version: string;
  platform: Platform;
  models: ModelOption[];
  settings: Settings;
  hasApiKey: boolean;
  apiKeyTail: string | null;
  language: Language;
  project: ProjectInfo;
  sessions: SessionSummary[];
  view: View;
  drawerOpen: boolean;
  dialog: PanelDialog | null;
  error: string | null;
  contextParts: ContextBreakdown | null;
  contextError: string | null;
  connectors: ConnectorStatus[];
  skills: SkillInfo[];
}

const THEME_VARIABLES: Record<keyof HostTheme, string> = {
  background: "--host-bg",
  text: "--host-text",
  textSecondary: "--host-text-secondary",
  border: "--host-border",
  accent: "--host-accent",
  accentHover: "--host-accent-hover",
};

function applyTheme(theme: HostTheme): void {
  if (!theme.background || !theme.text || theme.background === theme.text) return;
  const root = document.documentElement;
  for (const [key, variable] of Object.entries(THEME_VARIABLES) as Array<[keyof HostTheme, string]>) {
    if (theme[key]) root.style.setProperty(variable, theme[key]);
  }
}

function renderInstructions(text: string): string | null {
  return text.trim() ? `<instructions>\n${text.trim()}\n</instructions>` : null;
}

export class Controller {
  readonly agent: Agent;
  private apiKey: string | null = null;
  private tools: HostTool[] = [];
  private connectorTools: HostTool[] = [];
  private connectorSync = 0;
  private locale = "en";
  private state: AppState = {
    ready: false,
    version: "",
    platform: "darwin",
    models: [],
    settings: DEFAULT_SETTINGS,
    hasApiKey: false,
    apiKeyTail: null,
    language: "en",
    project: { id: null, name: "", saved: false },
    sessions: [],
    view: "chat",
    drawerOpen: false,
    dialog: null,
    error: null,
    contextParts: null,
    contextError: null,
    connectors: [],
    skills: [],
  };
  private readonly listeners = new Set<() => void>();
  private contextRequest = 0;

  constructor() {
    this.agent = new Agent({
      apiKey: () => this.apiKey,
      preferences: () => this.state.settings,
      model: (id) => this.state.models.find((option) => option.id === id) ?? null,
      instructions: () => renderInstructions(this.state.settings.globalInstructions),
      tools: () => [...this.tools, ...this.connectorTools],
      skills: () => this.state.skills.filter((skill) => !this.state.settings.disabledSkills.includes(skill.name)),
      projectId: async () => {
        const id = await callHost("ensureProjectId");
        this.update({ project: { ...this.state.project, id } });
        return id;
      },
      captureContext: () => callHost("captureContext"),
      captureEnvironment: () => callHost("captureEnvironment"),
      describeTool: (name, input) => callHost("describeTool", { name, input, language: this.state.language }),
      runTool: (name, input) => callHost("runTool", { name, input }),
      runStage,
      saveSession: (session) => callHost("saveSession", session),
    });
    onHostEvent((event) => {
      if (event.name !== "panel_shown") return;
      void this.refreshProject();
      void this.refreshTheme();
    });
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState = (): AppState => this.state;

  translate(): Translate {
    return translator(this.state.language);
  }

  async init(): Promise<void> {
    try {
      const hello = await callHost("hello");
      applyTheme(hello.theme);
      this.tools = hello.tools;
      this.locale = hello.locale;
      const settings = await callHost("loadSettings");
      this.apiKey = await callHost("loadApiKey");
      this.update({ version: hello.version, platform: hello.platform, settings, hasApiKey: !!this.apiKey, apiKeyTail: this.apiKey?.slice(-4) ?? null, language: resolveLanguage(settings.language, this.locale), ready: true });
      if (settings.theme !== "system") await this.refreshTheme();
      void this.refreshConnectors();
      void this.refreshSkills();
      await this.refreshProject();
      await this.loadModels();
    } catch (error) {
      this.update({ ready: true, error: error instanceof Error ? error.message : String(error) });
    }
  }

  async loadModels(): Promise<void> {
    if (!this.apiKey) {
      this.update({ models: [] });
      return;
    }
    try {
      const models = await provider.listModels(this.apiKey);
      this.update({ models, error: null });
      const current = models.find((option) => option.id === this.state.settings.model);
      if (!current && models[0]) await this.updateSettings({ model: models[0].id });
      else void this.refreshContext();
    } catch (error) {
      this.update({ models: [], error: error instanceof Error ? error.message : String(error) });
    }
  }

  async deleteSession(summary: SessionSummary): Promise<void> {
    if (this.agent.getState().session?.id === summary.id) {
      if (this.agent.getState().running) return;
      this.agent.openSession(null);
    }
    await callHost("deleteSession", { projectId: summary.projectId, id: summary.id });
    this.update({ sessions: await callHost("listSessions") });
  }

  searchSessions(query: string): Promise<SessionSearchResult[]> {
    return callHost("searchSessions", query);
  }

  async deleteProjectSessions(projectId: string): Promise<void> {
    const current = this.agent.getState().session;
    if (current?.projectId === projectId) {
      if (this.agent.getState().running) return;
      this.agent.openSession(null);
    }
    await callHost("deleteProjectSessions", projectId);
    this.update({ sessions: await callHost("listSessions") });
  }

  async refreshProject(): Promise<void> {
    const project = await callHost("readProject");
    const switched = project.id !== this.state.project.id || project.name !== this.state.project.name;
    const session = this.agent.getState().session;
    if (switched && session !== null && session.projectId !== project.id && !this.agent.getState().running) this.agent.openSession(null);
    this.update({ project, sessions: await callHost("listSessions") });
  }

  isReadOnly(): boolean {
    const session = this.agent.getState().session;
    return session !== null && session.projectId !== this.state.project.id;
  }

  async setProjectCollapsed(projectId: string, collapsed: boolean): Promise<void> {
    const others = this.state.settings.collapsedProjects.filter((entry) => entry !== projectId);
    await this.updateSettings({ collapsedProjects: collapsed ? [...others, projectId] : others });
  }

  async refreshTheme(): Promise<void> {
    applyTheme(await callHost("theme", this.state.settings.theme));
  }

  async refreshContext(): Promise<void> {
    const model = this.state.models.find((option) => option.id === this.state.settings.model);
    const apiKey = this.apiKey;
    const id = ++this.contextRequest;
    if (!apiKey || !model) {
      this.update({ contextParts: null, contextError: null });
      return;
    }
    try {
      const parts = await provider.measureContext({ apiKey, model, ...(await this.agent.contextParts()) });
      if (id === this.contextRequest) this.update({ contextParts: parts, contextError: null });
    } catch (error) {
      if (id === this.contextRequest) this.update({ contextError: error instanceof Error ? error.message : String(error) });
    }
  }

  captureContext(): Promise<CapturedContext | null> {
    return callHost("captureContext");
  }

  async openUrl(url: string): Promise<void> {
    try {
      await callHost("openUrl", url);
    } catch (error) {
      this.update({ error: error instanceof Error ? error.message : String(error) });
    }
  }

  async diagnose(): Promise<Diagnosis> {
    const apiKey = this.apiKey;
    let models: Diagnosis["models"] = null;
    if (apiKey) {
      try {
        models = { count: (await provider.listModels(apiKey)).length };
      } catch (error) {
        models = { error: error instanceof Error ? error.message : String(error) };
      }
    }
    const selected = this.state.models.find((option) => option.id === this.state.settings.model);
    const [project, storage] = await Promise.all([callHost("readProject"), callHost("checkStorage")]);
    return { keyTail: apiKey ? apiKey.slice(-4) : null, models, selectedModel: selected?.label ?? null, project: project.name, storage };
  }

  listMentionables(query: string): Promise<MentionItem[]> {
    return callHost("listMentionables", query);
  }

  async send(text: string, attachments: Attachment[], now: boolean, mentions: Mention[] = []): Promise<void> {
    if (!this.agent.getState().running) await this.refreshProject();
    if (this.isReadOnly()) return;
    if (now) await this.agent.sendNow(text, attachments, mentions);
    else await this.agent.send(text, attachments, mentions);
  }

  listMemory(): Promise<MemoryFile[]> {
    return callHost("listMemory");
  }

  readMemory(path: string): Promise<string> {
    return callHost("readMemory", path);
  }

  saveMemory(path: string, text: string): Promise<void> {
    return callHost("saveMemory", { path, text });
  }

  deleteMemory(path: string): Promise<void> {
    return callHost("deleteMemory", path);
  }

  pickFiles(): Promise<Attachment[]> {
    return callHost("pickFiles");
  }

  newChat(): void {
    this.agent.openSession(null);
    this.update({ drawerOpen: false, view: "chat" });
    void this.refreshContext();
  }

  async openSession(summary: SessionSummary): Promise<void> {
    const session = await callHost("loadSession", { projectId: summary.projectId, id: summary.id });
    if (session) this.agent.openSession(session);
    this.update({ drawerOpen: false, view: "chat" });
    void this.refreshContext();
  }

  async setDrawer(open: boolean): Promise<void> {
    this.update({ drawerOpen: open });
    if (open) await this.refreshProject();
  }

    setDialog(dialog: PanelDialog | null): void {
    this.update({ dialog, drawerOpen: false });
  }

  setView(view: View): void {
    this.update({ view, drawerOpen: false });
  }

  async updateSettings(patch: Partial<Settings>): Promise<void> {
    const settings = { ...this.state.settings, ...patch };
    this.update({ settings, language: resolveLanguage(settings.language, this.locale) });
    if (patch.model !== undefined || patch.globalInstructions !== undefined || patch.memoryEnabled !== undefined || patch.sessionReference !== undefined || patch.webAccess !== undefined || patch.rendering !== undefined || patch.scriptExecution !== undefined) void this.refreshContext();
    if (patch.theme !== undefined) void this.refreshTheme();
    if (patch.connectors !== undefined) void this.refreshConnectors();
    if (patch.disabledSkills !== undefined) void this.refreshContext();
    await callHost("saveSettings", settings);
  }

  async refreshConnectors(): Promise<void> {
    const request = ++this.connectorSync;
    let sync;
    try {
      sync = await callHost("syncConnectors", this.state.settings.connectors);
    } catch (error) {
      this.update({ error: error instanceof Error ? error.message : String(error) });
      return;
    }
    if (request !== this.connectorSync) return;
    this.connectorTools = sync.tools;
    this.update({ connectors: sync.statuses });
    void this.refreshContext();
  }

  async refreshSkills(): Promise<void> {
    try {
      this.update({ skills: await callHost("listSkills") });
      void this.refreshContext();
    } catch (error) {
      this.update({ error: error instanceof Error ? error.message : String(error) });
    }
  }

  previewSkill(): Promise<SkillPreview | null> {
    return callHost("previewSkillArchive");
  }

  async installSkill(): Promise<void> {
    await callHost("installSkill");
    await this.refreshSkills();
  }

  discardSkill(): Promise<void> {
    return callHost("discardSkill");
  }

  async deleteSkill(name: string): Promise<void> {
    await callHost("deleteSkill", name);
    await this.updateSettings({ disabledSkills: this.state.settings.disabledSkills.filter((entry) => entry !== name) });
    await this.refreshSkills();
  }

  async setSkillEnabled(name: string, enabled: boolean): Promise<void> {
    const others = this.state.settings.disabledSkills.filter((entry) => entry !== name);
    await this.updateSettings({ disabledSkills: enabled ? others : [...others, name] });
  }

  async addConnector(name: string, url: string, token: string): Promise<void> {
    const connector: ConnectorConfig = { id: randomId(), name, url, enabled: true };
    if (token) await callHost("saveConnectorToken", { id: connector.id, token });
    await this.updateSettings({ connectors: [...this.state.settings.connectors, connector] });
  }

  async setConnectorEnabled(id: string, enabled: boolean): Promise<void> {
    await this.updateSettings({ connectors: this.state.settings.connectors.map((entry) => (entry.id === id ? { ...entry, enabled } : entry)) });
  }

  async removeConnector(id: string): Promise<void> {
    await callHost("saveConnectorToken", { id, token: null });
    await this.updateSettings({ connectors: this.state.settings.connectors.filter((entry) => entry.id !== id) });
  }

  async saveVerifiedApiKey(key: string): Promise<string | null> {
    const t = this.translate();
    try {
      await provider.listModels(key);
    } catch (error) {
      if (error instanceof ProviderError && error.kind === "auth") return t("ui.key.invalid");
      if (error instanceof ProviderError && error.kind === "network") return t("ui.key.network");
      return error instanceof Error ? error.message : String(error);
    }
    await this.setApiKey(key);
    return null;
  }

  async setApiKey(key: string | null): Promise<void> {
    if (key) await callHost("saveApiKey", key);
    else await callHost("removeApiKey");
    this.apiKey = key;
    this.update({ hasApiKey: !!key, apiKeyTail: key?.slice(-4) ?? null });
    await this.loadModels();
  }

  private update(patch: Partial<AppState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }
}
