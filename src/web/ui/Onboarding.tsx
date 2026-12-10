import { useState, type ReactNode } from "react";
import type { ToolItem, TranscriptItem } from "../../agent/transcript";
import type { MessageKey, Translate } from "../../i18n";
import { Icon } from "./icons";
import { Pressable } from "./Pressable";
import { Toggle } from "./Settings";
import { useController, useT } from "./store";
import { Thinking, ToolRow } from "./Transcript";

type Page = { title: MessageKey; body: MessageKey; art: (t: Translate) => ReactNode };

function tool(id: string, name: string, summary: string): ToolItem {
  return { kind: "tool", id, callId: id, name, access: "read", status: "done", summary, changes: [], input: {}, output: null, image: null, rejection: null, questions: null, answers: null };
}

const THINKING: Extract<TranscriptItem, { kind: "thinking" }> = { kind: "thinking", id: "thinking", text: "", startedAt: 0, endedAt: 4000 };

function UserBubble({ text }: { text: string }) {
  return (
    <div className="user-message">
      <div className="bubble">{text}</div>
    </div>
  );
}

function Tools({ items }: { items: ToolItem[] }) {
  return <div className="tool-group">{items.map((item) => <ToolRow key={item.id} item={item} />)}</div>;
}

function ExampleRow({ label, description }: { label: string; description: string }) {
  return (
    <div className="connector">
      <div className="settings-row">
        <div className="connector-head">
          <Icon name="chevronRight" size={14} />
          <span className="settings-row-text">
            <span className="settings-row-label">{label}</span>
            <span className="settings-row-description ellipsis">{description}</span>
          </span>
        </div>
        <Toggle on label={label} onChange={() => undefined} />
      </div>
    </div>
  );
}

const PAGES: Page[] = [
  {
    title: "ui.onboarding.agentTitle",
    body: "ui.onboarding.agentBody",
    art: (t) => (
      <>
        <UserBubble text={t("ui.onboarding.agentPrompt")} />
        <Thinking item={THINKING} />
        <Tools
          items={[
            tool("comp", "get_comp", t("tool.get_comp", { name: "Main" })),
            tool("edit", "edit_properties", t("tool.edit_properties", { count: 3 })),
            tool("frame", "get_media_frame", t("tool.get_media_frame", { source: "Main", time: "1.2" })),
          ]}
        />
      </>
    ),
  },
  {
    title: "ui.onboarding.contextTitle",
    body: "ui.onboarding.contextBody",
    art: (t) => (
      <>
        <UserBubble text={t("ui.onboarding.contextPrompt")} />
        <Tools
          items={[
            tool("properties", "get_properties", t("tool.get_properties", { target: "Logo" })),
            tool("keyframes", "get_keyframes", t("tool.get_keyframes", { property: t("ui.onboarding.position") })),
            tool("edit", "edit_properties", t("tool.edit_properties", { count: 1 })),
          ]}
        />
      </>
    ),
  },
  {
    title: "ui.onboarding.customTitle",
    body: "ui.onboarding.customBody",
    art: (t) => (
      <>
        <Tools items={[tool("memory", "memory", t("tool.memory.create", { path: "easing.md" }))]} />
        <div>
          <ExampleRow label="title-kit" description={`${t("ui.onboarding.skillDescription")} · ${t("ui.skills.scripts", { count: 2 })}`} />
          <ExampleRow label="Figma" description={`mcp.figma.com · ${t("ui.connectors.tools", { count: 12 })}`} />
        </div>
      </>
    ),
  },
];

export function Onboarding() {
  const t = useT();
  const controller = useController();
  const [index, setIndex] = useState(0);
  const page = PAGES[index]!;
  const last = index === PAGES.length - 1;
  const finish = () => controller.finishOnboarding();
  return (
    <div className="onboarding">
      <div className="onboarding-top">
        {!last && <Pressable className="onboarding-skip" onPress={finish}>{t("ui.onboarding.skip")}</Pressable>}
      </div>
      <div key={index} className="onboarding-page welcome-step">
        <div className="onboarding-art" inert>{page.art(t)}</div>
        <div className="onboarding-title">{t(page.title)}</div>
        <div className="onboarding-body">{t(page.body)}</div>
      </div>
      <div className="onboarding-foot">
        <span className="onboarding-foot-start">
          {index > 0 && (
            <Pressable className="onboarding-back" label={t("ui.back")} onPress={() => setIndex(index - 1)}>
              <Icon name="back" size={14} />
            </Pressable>
          )}
        </span>
        <span className="onboarding-dots" aria-label={`${index + 1} / ${PAGES.length}`}>
          {PAGES.map((_, dot) => <i key={dot} className={dot === index ? "is-current" : undefined} />)}
        </span>
        <span className="onboarding-foot-end">
          <Pressable className="onboarding-next" onPress={last ? finish : () => setIndex(index + 1)}>
            {t(last ? "ui.onboarding.start" : "ui.onboarding.next")}
          </Pressable>
        </span>
      </div>
    </div>
  );
}
