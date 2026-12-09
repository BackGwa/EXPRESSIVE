import type { MessageKey } from "../i18n";
import CONNECTORS_PROMPT from "../prompts/connectors.md";
import MEMORY_PROMPT from "../prompts/memory.md";
import RENDER_PROMPT from "../prompts/render.md";
import SCRIPT_PROMPT from "../prompts/script.md";
import SESSIONS_PROMPT from "../prompts/sessions.md";
import SKILLS_PROMPT from "../prompts/skills.md";
import WEB_PROMPT from "../prompts/web.md";
import SYSTEM_PROMPT from "../prompts/system.md";
import { provider } from "../providers";
import { ProviderError, type Effort, type ModelOption, type ToolCall, type ToolResultInput, type ToolSpec, type TurnEvent, type UserInput } from "../providers/provider";
import type { CapturedContext, EnvironmentValues, HostTool, SessionRecord, SkillInfo } from "../shared/protocol";
import { compactionTrigger, effectiveEffort, type PermissionMode } from "../shared/settings";
import { readQuestions, type Answer } from "../tools/ask-user";
import type { ToolFeature, ToolOutcome, ToolStage } from "../tools/types";
import { randomId } from "../util/id";
import { changedKeys, renderEnvironment } from "./environment";
import type { AppliedState, Attachment, Mention, ToolItem, ToolStatus, TranscriptItem, UserAnchor } from "./transcript";

function hasScripts(skill: SkillInfo): boolean {
  return skill.files.some((file) => file.kind === "script");
}

const WEB_TOOLS: ToolSpec = { name: "web", description: "", inputSchema: { type: "object" }, native: "web" };

export interface AgentEnvironment {
  apiKey(): string | null;
  preferences(): { model: string; effort: Effort; compactionRatio: number; memoryEnabled: boolean; sessionReference: boolean; webAccess: boolean; rendering: boolean; scriptExecution: boolean; permissionMode: PermissionMode };
  model(id: string): ModelOption | null;
  instructions(): string | null;
  tools(): HostTool[];
  skills(): SkillInfo[];
  projectId(): Promise<string>;
  captureContext(): Promise<CapturedContext | null>;
  captureEnvironment(): Promise<EnvironmentValues>;
  describeTool(name: string, input: Record<string, unknown>): Promise<{ summary: string; changes: string[] }>;
  runTool(name: string, input: Record<string, unknown>): Promise<ToolOutcome>;
  runStage(stage: ToolStage, input: Record<string, unknown>, prepared: ToolOutcome): Promise<ToolOutcome>;
  saveSession(session: SessionRecord): Promise<void>;
}

export interface OutgoingMessage {
  id: string;
  text: string;
  attachments: Attachment[];
  mentions: Mention[];
  context: CapturedContext | null;
  environment: EnvironmentValues | null;
}

export interface AgentState {
  session: SessionRecord | null;
  running: boolean;
  queue: OutgoingMessage[];
  pendingNow: OutgoingMessage[];
  restoredDraft: { id: string; text: string } | null;
}

type Decision = { kind: "approved" } | { kind: "rejected"; reason: string } | { kind: "answered"; answers: Answer[] } | { kind: "interrupted" };

const INTERRUPTED = "The person stopped the task before this tool ran.";

function renderAttachments(attachments: Attachment[]): string | null {
  if (attachments.length === 0) return null;
  const lines = attachments.map((file) => `- ${file.kind} "${file.name}" path: ${JSON.stringify(file.path)}`);
  return `<attachments>\n${lines.join("\n")}\n</attachments>`;
}

function renderMentions(mentions: Mention[]): string | null {
  if (mentions.length === 0) return null;
  return `<mentions>\n${mentions.map((mention) => `@${mention.label}: ${mention.reference}`).join("\n")}\n</mentions>`;
}

function presentMentions(text: string, mentions: Mention[]): Mention[] {
  return mentions.filter((mention, index) => text.includes(`@${mention.label}`) && mentions.findIndex((other) => other.label === mention.label) === index);
}

function combine(messages: OutgoingMessage[]): OutgoingMessage {
  const last = messages[messages.length - 1]!;
  return {
    id: last.id,
    text: messages.map((message) => message.text).join("\n\n"),
    attachments: messages.flatMap((message) => message.attachments),
    mentions: messages.flatMap((message) => message.mentions),
    context: last.context,
    environment: last.environment,
  };
}

function textOf(outcome: ToolOutcome): string {
  return outcome.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n");
}

function imageOf(outcome: ToolOutcome): string | null {
  const image = outcome.content.find((part) => part.type === "image");
  return image && image.type === "image" ? image.base64 : null;
}

function errorOutcome(value: unknown): ToolOutcome {
  return { content: [{ type: "text", text: JSON.stringify(value) }], isError: true };
}

export class Agent {
  private state: AgentState = { session: null, running: false, queue: [], pendingNow: [], restoredDraft: null };
  private readonly listeners = new Set<() => void>();
  private readonly waiters = new Map<string, (decision: Decision) => void>();
  private readonly blockItems = new Map<number, string>();
  private openBlock: string | null = null;
  private abort: AbortController | null = null;
  private readonly serverCalls = new Set<string>();
  private stopRequested = false;
  private saving: Promise<void> = Promise.resolve();
  private emitScheduled = false;

  constructor(private readonly env: AgentEnvironment) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState = (): AgentState => this.state;

  openSession(session: SessionRecord | null): void {
    if (this.state.running) return;
    this.update({ session, queue: [], pendingNow: [] });
  }

  async send(text: string, attachments: Attachment[], mentions: Mention[] = []): Promise<void> {
    const message = await this.outgoing(text, attachments, mentions);
    if (this.state.running) this.update({ queue: [...this.state.queue, message] });
    else void this.run(() => this.turn(message));
  }

  async sendNow(text: string, attachments: Attachment[], mentions: Mention[] = []): Promise<void> {
    const message = await this.outgoing(text, attachments, mentions);
    if (this.state.running) this.update({ pendingNow: [...this.state.pendingNow, message] });
    else void this.run(() => this.turn(message));
  }

  async edit(itemId: string, text: string): Promise<void> {
    const found = this.anchored(itemId);
    if (!found) return;
    const { index, item, anchor } = found;
    this.rewind(index, anchor.historyStart, anchor.before);
    const message = await this.outgoing(text, item.attachments, item.mentions);
    void this.run(() => this.turn(message));
  }

  regenerate(): void {
    const last = [...(this.state.session?.transcript ?? [])].reverse().find((item) => item.kind === "user" && item.anchor);
    const found = last ? this.anchored(last.id) : null;
    if (!found) return;
    this.rewind(found.index + 1, found.anchor.historyEnd, found.anchor.after);
    void this.run(() => this.loop());
  }

  async contextParts(): Promise<{ system: string; environment: string | null; instructions: string | null; tools: ToolSpec[] }> {
    const session = this.state.session;
    if (session) {
      return { system: session.systemPrompt, environment: session.baseEnvironment ? renderEnvironment(session.baseEnvironment) : null, instructions: session.baseInstructions, tools: session.tools };
    }
    const environment = await this.env.captureEnvironment().catch(() => null);
    return { system: this.systemPrompt(), environment: environment ? renderEnvironment(environment) : null, instructions: this.env.instructions(), tools: this.toolSpecs() };
  }

  private systemPrompt(): string {
    const { memoryEnabled, sessionReference, webAccess, rendering, scriptExecution } = this.env.preferences();
    const connectors = this.env.tools().some((tool) => tool.connector);
    return [SYSTEM_PROMPT, sessionReference && SESSIONS_PROMPT, this.skillsPrompt(), webAccess && WEB_PROMPT, rendering && RENDER_PROMPT, scriptExecution && SCRIPT_PROMPT, connectors && CONNECTORS_PROMPT, memoryEnabled && MEMORY_PROMPT]
      .filter((part): part is string => typeof part === "string")
      .map((part) => part.trim())
      .join("\n\n");
  }

  private skillsPrompt(): string | false {
    const skills = this.env.skills();
    if (skills.length === 0) return false;
    const runnable = this.env.preferences().scriptExecution;
    const scripts = runnable
      ? "Some skills include .js scripts in their scripts folder. Run them with run_skill_script, which executes them inside After Effects as one undo step; scripts in other languages, such as Python or shell scripts, cannot run here, so follow the instructions around them instead."
      : "Script execution is turned off, so scripts inside skills cannot run in this conversation; use the skills as instructions only.";
    const list = skills
      .map((skill) => {
        const names = skill.files.filter((file) => file.kind === "script").map((file) => file.path.slice("scripts/".length));
        return `<skill name="${skill.name}"${names.length > 0 ? ` scripts="${names.join(", ")}"` : ""}>${skill.description}</skill>`;
      })
      .join("\n");
    return SKILLS_PROMPT.replace("{scripts}", scripts).replace("{list}", list);
  }

  private toolSpecs(): ToolSpec[] {
    const { memoryEnabled, sessionReference, webAccess, rendering, scriptExecution } = this.env.preferences();
    const skills = this.env.skills();
    const features: Record<ToolFeature, boolean> = {
      sessions: sessionReference,
      skills: skills.length > 0,
      skillScripts: scriptExecution && skills.some(hasScripts),
      web: webAccess,
      render: rendering,
      script: scriptExecution,
    };
    const specs: ToolSpec[] = this.env
      .tools()
      .filter((tool) => (memoryEnabled || tool.native !== "memory") && (!tool.feature || features[tool.feature]))
      .map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema, ...(tool.native ? { native: tool.native } : {}) }));
    return webAccess ? [...specs, WEB_TOOLS] : specs;
  }

  private anchored(itemId: string): { index: number; item: Extract<TranscriptItem, { kind: "user" }>; anchor: UserAnchor } | null {
    const transcript = this.state.session?.transcript ?? [];
    const index = transcript.findIndex((item) => item.id === itemId);
    const item = transcript[index];
    if (this.state.running || !item || item.kind !== "user" || !item.anchor) return null;
    return { index, item, anchor: item.anchor };
  }

  private rewind(transcriptLength: number, historyLength: number, applied: AppliedState): void {
    this.mutate((current) => {
      current.transcript = current.transcript.slice(0, transcriptLength);
      current.history = current.history.slice(0, historyLength);
      current.appliedInstructions = applied.instructions;
      current.appliedEnvironment = applied.environment;
    });
    this.persist();
  }

  stop(): void {
    if (!this.state.running) return;
    this.stopRequested = true;
    this.abort?.abort();
    for (const resolve of this.waiters.values()) resolve({ kind: "interrupted" });
    this.waiters.clear();
    const held = [...this.state.pendingNow, ...this.state.queue];
    this.update({
      queue: [],
      pendingNow: [],
      restoredDraft: held.length > 0 ? { id: randomId(), text: held.map((message) => message.text).join("\n\n") } : this.state.restoredDraft,
    });
  }

  decide(callId: string, approved: boolean, reason = ""): void {
    this.resolve(callId, approved ? { kind: "approved" } : { kind: "rejected", reason });
  }

  answer(callId: string, answers: Answer[]): void {
    this.resolve(callId, { kind: "answered", answers });
  }

  private resolve(callId: string, decision: Decision): void {
    const resolve = this.waiters.get(callId);
    if (!resolve) return;
    this.waiters.delete(callId);
    resolve(decision);
  }

  private async outgoing(text: string, attachments: Attachment[], mentions: Mention[]): Promise<OutgoingMessage> {
    const [context, environment] = await Promise.all([this.env.captureContext().catch(() => null), this.env.captureEnvironment().catch(() => null)]);
    return { id: randomId(), text, attachments, mentions: presentMentions(text, mentions), context, environment };
  }

  private userInput(message: OutgoingMessage): UserInput {
    return { text: message.text, context: message.context?.text ?? null, attachments: renderAttachments(message.attachments), mentions: renderMentions(message.mentions) };
  }

  private async run(start: () => Promise<void>): Promise<void> {
    this.stopRequested = false;
    this.update({ running: true });
    try {
      await start();
      for (let message = this.nextQueued(); message; message = this.nextQueued()) await this.turn(message);
    } finally {
      this.abort = null;
      this.update({ running: false });
    }
  }

  private nextQueued(): OutgoingMessage | null {
    if (this.stopRequested || this.state.queue.length === 0) return null;
    const message = combine(this.state.queue);
    this.update({ queue: [] });
    return message;
  }

  private applied(): AppliedState {
    const session = this.state.session!;
    return { instructions: session.appliedInstructions, environment: session.appliedEnvironment };
  }

  private async ensureSession(message: OutgoingMessage): Promise<SessionRecord> {
    if (this.state.session) return this.state.session;
    const projectId = await this.env.projectId();
    const now = Date.now();
    const preferences = this.env.preferences();
    const instructions = this.env.instructions();
    const tools = this.toolSpecs();
    const session: SessionRecord = {
      id: randomId(),
      projectId,
      title: message.text.split("\n")[0]!.slice(0, 60) || "…",
      createdAt: now,
      updatedAt: now,
      providerId: provider.id,
      model: preferences.model,
      effort: preferences.effort,
      systemPrompt: this.systemPrompt(),
      tools,
      baseInstructions: instructions,
      appliedInstructions: instructions,
      baseEnvironment: message.environment,
      appliedEnvironment: message.environment,
      history: [],
      transcript: [],
      contextTokens: 0,
    };
    this.update({ session });
    return session;
  }

  private async turn(message: OutgoingMessage): Promise<void> {
    await this.ensureSession(message);
    const historyStart = this.state.session!.history.length;
    const before = this.applied();
    this.pushUser(message);
    this.mutate((current) => {
      current.history.push(provider.userMessage(this.userInput(message)));
      const instructions = this.env.instructions();
      if (instructions !== current.appliedInstructions) {
        current.history.push(provider.instructionsUpdate(instructions ?? "There are no standing instructions now."));
        current.appliedInstructions = instructions;
      }
      const environment = message.environment;
      const changed = environment ? changedKeys(environment, current.appliedEnvironment) : [];
      if (environment && changed.length > 0) {
        current.history.push(provider.environmentUpdate(renderEnvironment(environment, changed)));
        current.appliedEnvironment = environment;
      }
    });
    const anchor: UserAnchor = { historyStart, historyEnd: this.state.session!.history.length, before, after: this.applied() };
    this.patchItem(message.id, (item) => (item.kind === "user" ? { ...item, anchor } : item));
    this.persist();
    await this.loop();
  }

  private async loop(): Promise<void> {
    for (;;) {
      const apiKey = this.env.apiKey();
      if (!apiKey) {
        this.notice("error", "notice.noKey");
        return;
      }
      const preferences = this.env.preferences();
      const model = this.env.model(preferences.model);
      if (!model) {
        this.notice("error", "notice.noModel");
        return;
      }
      this.mutate((current) => {
        current.model = model.id;
        current.effort = preferences.effort;
      });
      this.abort = new AbortController();
      this.blockItems.clear();
      const session = this.state.session!;
      let outcome;
      try {
        outcome = await provider.runTurn(
          {
            apiKey,
            model,
            effort: effectiveEffort(model, session.effort),
            compactionTrigger: compactionTrigger(model, preferences.compactionRatio),
            system: session.systemPrompt,
            environment: session.baseEnvironment ? renderEnvironment(session.baseEnvironment) : null,
            instructions: session.baseInstructions,
            history: session.history,
            tools: session.tools,
            signal: this.abort.signal,
          },
          this.onEvent,
        );
      } catch (error) {
        this.closeBlock();
        this.dropPreparingTools();
        this.reportFailure(error);
        this.persist();
        return;
      }
      this.closeBlock();
      this.mutate((current) => {
        current.contextTokens = outcome.contextTokens;
      });

      if (outcome.stop === "refusal") {
        this.dropPreparingTools();
        this.notice("error", "notice.refusal", { category: outcome.refusalCategory ?? "unspecified" });
        this.persist();
        return;
      }
      if (outcome.stop === "max_tokens" && outcome.toolCalls.length > 0) {
        this.dropPreparingTools();
        this.notice("error", "notice.maxTokens");
        this.persist();
        return;
      }
      this.mutate((current) => current.history.push(outcome.entry));
      if (outcome.stop === "pause") continue;
      this.settleServerCalls();
      if (outcome.stop !== "tool_use") {
        if (outcome.stop === "max_tokens") this.notice("error", "notice.maxTokens");
        this.persist();
        return;
      }

      const results = await this.runTools(outcome.toolCalls);
      const followUps = this.state.pendingNow;
      const followUp = followUps.length > 0 ? combine(followUps) : null;
      if (followUp) {
        this.update({ pendingNow: [] });
        this.pushUser(followUp);
      }
      this.mutate((current) => current.history.push(provider.toolResults(results, followUp ? this.userInput(followUp) : null)));
      this.persist();
      if (this.stopRequested) {
        this.notice("info", "notice.stopped");
        this.persist();
        return;
      }
    }
  }

  private async runTools(calls: ToolCall[]): Promise<ToolResultInput[]> {
    const results: ToolResultInput[] = [];
    for (const call of calls) {
      const tool = this.env.tools().find((entry) => entry.name === call.name);
      const itemId = this.toolItemFor(call);
      if (!tool) {
        this.patchTool(itemId, { status: "failed", summary: call.name });
        results.push({ callId: call.id, ...errorOutcome({ code: "unknown_tool", message: `There is no tool named ${call.name}.` }) });
        continue;
      }
      const described = await this.env.describeTool(call.name, call.input).catch(() => ({ summary: call.name, changes: [] as string[] }));
      this.patchTool(itemId, { access: tool.access, input: call.input, summary: described.summary, changes: described.changes });

      if (this.stopRequested) {
        this.patchTool(itemId, { status: "interrupted" });
        results.push({ callId: call.id, ...errorOutcome({ interrupted: INTERRUPTED }) });
        continue;
      }

      if (tool.access === "interaction") {
        this.patchTool(itemId, { status: "awaiting_answer", questions: readQuestions(call.input) });
        const decision = await this.waitFor(call.id);
        if (decision.kind !== "answered") {
          this.patchTool(itemId, { status: "interrupted" });
          results.push({ callId: call.id, ...errorOutcome({ interrupted: INTERRUPTED }) });
          continue;
        }
        this.patchTool(itemId, { status: "done", answers: decision.answers });
        results.push({ callId: call.id, content: [{ type: "text", text: JSON.stringify({ answers: decision.answers }) }], isError: false });
        continue;
      }

      if (tool.access === "write" && this.env.preferences().permissionMode === "ask") {
        this.patchTool(itemId, { status: "awaiting_approval" });
        const decision = await this.waitFor(call.id);
        if (decision.kind === "rejected") {
          this.patchTool(itemId, { status: "rejected", rejection: decision.reason || null });
          results.push({ callId: call.id, ...errorOutcome({ rejected: "The person rejected this change. Nothing was applied.", ...(decision.reason ? { reason: decision.reason } : {}) }) });
          continue;
        }
        if (decision.kind === "interrupted") {
          this.patchTool(itemId, { status: "interrupted" });
          results.push({ callId: call.id, ...errorOutcome({ interrupted: INTERRUPTED }) });
          continue;
        }
      }

      this.patchTool(itemId, { status: "running" });
      let outcome: ToolOutcome;
      try {
        outcome = await this.env.runTool(call.name, call.input);
        if (tool.stage && !outcome.isError) outcome = await this.env.runStage(tool.stage, call.input, outcome);
      } catch (error) {
        outcome = errorOutcome({ code: "host_error", message: error instanceof Error ? error.message : String(error) });
      }
      this.patchTool(itemId, { status: outcome.isError ? "failed" : "done", output: textOf(outcome), image: imageOf(outcome) });
      results.push({ callId: call.id, content: outcome.content, isError: outcome.isError });
    }
    return results;
  }

  private waitFor(callId: string): Promise<Decision> {
    return new Promise((resolve) => this.waiters.set(callId, resolve));
  }

  private onEvent = (event: TurnEvent): void => {
    switch (event.type) {
      case "thinking_start":
        this.openItem(event.block, { kind: "thinking", id: randomId(), text: "", startedAt: Date.now(), endedAt: null });
        break;
      case "text_start":
        this.openItem(event.block, { kind: "text", id: randomId(), text: "" });
        break;
      case "thinking_delta":
      case "text_delta": {
        const id = this.blockItems.get(event.block);
        if (id) this.patchItem(id, (item) => ("text" in item && item.kind !== "user" ? { ...item, text: item.text + event.text } : item), true);
        break;
      }
      case "tool_call":
        this.openItem(event.block, this.newToolItem(event.id, event.name));
        this.closeBlock();
        break;
      case "server_tool_call":
        this.serverCalls.add(event.id);
        this.openItem(event.block, this.newToolItem(event.id, event.name));
        this.closeBlock();
        break;
      case "server_tool_input":
        this.describeServerTool(event.id, event.input);
        break;
      case "server_tool_result": {
        const id = this.toolItemByCall(event.id);
        if (id) this.patchTool(id, { status: event.failed ? "failed" : "done", output: event.output });
        this.serverCalls.delete(event.id);
        break;
      }
      case "fallback":
        this.notice("info", "notice.fallback", { from: event.from, to: event.to });
        break;
      case "compaction":
        this.notice("info", "notice.compacted");
        break;
    }
  };

  private newToolItem(callId: string, name: string): ToolItem {
    return {
      kind: "tool",
      id: randomId(),
      callId,
      name,
      access: "read",
      status: "preparing",
      summary: name,
      changes: [],
      input: {},
      output: null,
      image: null,
      rejection: null,
      questions: null,
      answers: null,
    };
  }

  private settleServerCalls(): void {
    for (const callId of this.serverCalls) {
      const id = this.toolItemByCall(callId);
      if (id) this.patchTool(id, { status: "done" });
    }
    this.serverCalls.clear();
  }

  private toolItemByCall(callId: string): string | null {
    return this.state.session?.transcript.find((item) => item.kind === "tool" && item.callId === callId)?.id ?? null;
  }

  private describeServerTool(callId: string, input: Record<string, unknown>): void {
    const id = this.toolItemByCall(callId);
    if (!id) return;
    this.patchTool(id, { input });
    const item = this.state.session!.transcript.find((entry) => entry.id === id) as ToolItem;
    void this.env
      .describeTool(item.name, input)
      .catch(() => ({ summary: item.name }))
      .then(({ summary }) => this.patchTool(id, { summary }));
  }

  private toolItemFor(call: ToolCall): string {
    const existing = this.state.session?.transcript.find((item) => item.kind === "tool" && item.callId === call.id);
    if (existing) return existing.id;
    const item = this.newToolItem(call.id, call.name);
    this.mutate((session) => session.transcript.push(item));
    return item.id;
  }

  private openItem(block: number, item: TranscriptItem): void {
    this.closeBlock();
    this.blockItems.set(block, item.id);
    this.mutate((session) => session.transcript.push(item));
    if (item.kind === "thinking") this.openBlock = item.id;
  }

  private closeBlock(): void {
    const id = this.openBlock;
    this.openBlock = null;
    if (id) this.patchItem(id, (item) => (item.kind === "thinking" && item.endedAt === null ? { ...item, endedAt: Date.now() } : item));
  }

  private dropPreparingTools(): void {
    this.serverCalls.clear();
    this.mutate((session) => {
      session.transcript = session.transcript.filter((item) => !(item.kind === "tool" && item.status === "preparing"));
    });
  }

  private pushUser(message: OutgoingMessage): void {
    this.mutate((session) => session.transcript.push({ kind: "user", id: message.id, text: message.text, chips: message.context?.chips ?? null, attachments: message.attachments, mentions: message.mentions }));
  }

  private notice(tone: "info" | "error", key: MessageKey, vars: Record<string, string> = {}): void {
    this.mutate((session) => session.transcript.push({ kind: "notice", id: randomId(), tone, key, vars }));
  }

  private reportFailure(error: unknown): void {
    if (!(error instanceof ProviderError)) {
      this.notice("error", "notice.error", { message: error instanceof Error ? error.message : String(error) });
      return;
    }
    const keys: Record<string, MessageKey> = {
      aborted: "notice.stopped",
      auth: "notice.auth",
      rate_limit: "notice.rateLimit",
      overloaded: "notice.overloaded",
      network: "notice.network",
    };
    const key = keys[error.kind];
    if (key) this.notice(error.kind === "aborted" ? "info" : "error", key);
    else this.notice("error", "notice.error", { message: error.message });
  }

  private patchTool(id: string, patch: Partial<Omit<ToolItem, "kind" | "id">> & { status?: ToolStatus }): void {
    this.patchItem(id, (item) => (item.kind === "tool" ? { ...item, ...patch } : item));
  }

  private patchItem(id: string, change: (item: TranscriptItem) => TranscriptItem, deferred = false): void {
    const session = this.state.session;
    if (!session) return;
    const index = session.transcript.findIndex((item) => item.id === id);
    if (index < 0) return;
    const transcript = session.transcript.slice();
    transcript[index] = change(transcript[index]!);
    this.state = { ...this.state, session: { ...session, transcript } };
    if (deferred) this.scheduleEmit();
    else this.emit();
  }

  private mutate(change: (session: SessionRecord) => void): void {
    const session = this.state.session;
    if (!session) return;
    const next: SessionRecord = { ...session, history: session.history.slice(), transcript: session.transcript.slice(), updatedAt: Date.now() };
    change(next);
    this.state = { ...this.state, session: next };
    this.emit();
  }

  private persist(): void {
    const session = this.state.session;
    if (!session || session.history.length === 0) return;
    this.saving = this.saving
      .then(() => this.env.saveSession(session))
      .catch((error: unknown) => this.notice("error", "notice.saveFailed", { message: error instanceof Error ? error.message : String(error) }));
  }

  private update(patch: Partial<AgentState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private scheduleEmit(): void {
    if (this.emitScheduled) return;
    this.emitScheduled = true;
    setTimeout(() => {
      this.emitScheduled = false;
      this.emit();
    }, 33);
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}
