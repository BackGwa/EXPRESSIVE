import { useState, type ReactNode } from "react";
import { LANGUAGE_NAMES, type LanguageSetting, type MessageKey } from "../../i18n";
import { COMPACTION_RATIOS, type ActivityDisplay, type SendKey, type TextSize, type ThemeSetting } from "../../shared/settings";
import { ratioLabel } from "../commands";
import { shortcutLabel } from "../shortcuts";
import { ConfirmDialog, Dialog } from "./Dialog";
import { Dropdown } from "./Dropdown";
import { Field } from "./Field";
import { Icon, type IconName } from "./icons";
import { MemoryList } from "./MemoryList";
import { Pressable } from "./Pressable";
import { useAppState, useController, useT } from "./store";

type Tab = "general" | "agent" | "personal" | "account" | "about";

const TABS: Array<{ id: Tab; label: MessageKey; icon: IconName }> = [
  { id: "general", label: "ui.settings.tab.general", icon: "sliders" },
  { id: "agent", label: "ui.settings.tab.agent", icon: "bot" },
  { id: "personal", label: "ui.settings.tab.personal", icon: "user" },
  { id: "account", label: "ui.settings.tab.account", icon: "key" },
  { id: "about", label: "ui.settings.tab.about", icon: "info" },
];

function Section({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <section className="settings-section">
      <div className="settings-section-title">{title}</div>
      {children}
    </section>
  );
}

function Row({ label, description, children }: { label: string; description?: string; children: ReactNode }) {
  return (
    <div className="settings-row">
      <span className="settings-row-text">
        <span className="settings-row-label">{label}</span>
        {description && <span className="settings-row-description">{description}</span>}
      </span>
      {children}
    </div>
  );
}

function Toggle({ on, label, onChange }: { on: boolean; label: string; onChange: (on: boolean) => void }) {
  return (
    <div role="switch" aria-checked={on} aria-label={label} tabIndex={0} className={`toggle${on ? " is-on" : ""}`} onClick={() => onChange(!on)} onKeyDown={(event) => (event.key === " " || event.key === "Enter") && (event.preventDefault(), onChange(!on))}>
      <span className="toggle-knob" />
    </div>
  );
}

function ApiKeyRow() {
  const t = useT();
  const controller = useController();
  const app = useAppState();
  const [editing, setEditing] = useState(!app.hasApiKey);
  const [key, setKey] = useState("");
  const save = () => {
    if (!key.trim()) return;
    void controller.setApiKey(key.trim()).then(() => {
      setKey("");
      setEditing(false);
    });
  };
  if (!editing) {
    return (
      <Row label={t("ui.settings.apiKey")}>
        <span className="settings-row-value">sk-ant-…{app.apiKeyTail}</span>
        <Pressable className="button" onPress={() => setEditing(true)}>{t("ui.settings.change")}</Pressable>
      </Row>
    );
  }
  return (
    <div className="settings-row settings-row-stack">
      <span className="settings-row-text">
        <span className="settings-row-label">{t("ui.settings.apiKey")}</span>
      </span>
      <div className="inline-row">
        <Field password className="field grow" value={key} onChange={setKey} onKeyDown={(event) => event.key === "Enter" && save()} />
        <Pressable className="button button-primary" onPress={save}>{t("ui.settings.save")}</Pressable>
      </div>
      {app.hasApiKey && (
        <div className="inline-row settings-row-end">
          <Pressable className="button" onPress={() => void controller.setApiKey(null)}>{t("ui.settings.remove")}</Pressable>
          <Pressable className="button" onPress={() => setEditing(false)}>{t("ui.cancel")}</Pressable>
        </div>
      )}
    </div>
  );
}

function GeneralTab() {
  const t = useT();
  const controller = useController();
  const app = useAppState();
  const languages: Array<{ value: LanguageSetting; label: string }> = [
    { value: "system", label: t("ui.language.system") },
    ...Object.entries(LANGUAGE_NAMES).map(([value, label]) => ({ value: value as LanguageSetting, label })),
  ];
  return (
    <>
      <Section title={t("ui.settings.section.display")}>
        <Row label={t("ui.settings.language")} description={t("ui.settings.languageDescription")}>
          <Dropdown placement="down" className="settings-dropdown" value={app.settings.language} options={languages} onChange={(value) => void controller.updateSettings({ language: value })} />
        </Row>
        <Row label={t("ui.settings.theme")} description={t("ui.settings.themeDescription")}>
          <Dropdown<ThemeSetting>
            placement="down"
            className="settings-dropdown"
            value={app.settings.theme}
            options={[
              { value: "system", label: t("ui.theme.system") },
              { value: "light", label: t("ui.theme.light") },
              { value: "dark", label: t("ui.theme.dark") },
            ]}
            onChange={(value) => void controller.updateSettings({ theme: value })}
          />
        </Row>
        <Row label={t("ui.settings.textSize")} description={t("ui.settings.textSizeDescription")}>
          <Dropdown<TextSize>
            placement="down"
            className="settings-dropdown"
            value={app.settings.textSize}
            options={[
                { value: "default", label: t("ui.textSize.default") },
              { value: "large", label: t("ui.textSize.large") },
            ]}
            onChange={(value) => void controller.updateSettings({ textSize: value })}
          />
        </Row>
      </Section>
      <Section title={t("ui.settings.section.input")}>
        <Row label={t("ui.settings.sendKey")} description={t("ui.settings.sendKeyDescription")}>
          <Dropdown<SendKey>
            placement="down"
            className="settings-dropdown"
            value={app.settings.sendKey}
            options={[
              { value: "enter", label: shortcutLabel(app.platform, ["enter"]) },
              { value: "modEnter", label: shortcutLabel(app.platform, ["mod", "enter"]) },
            ]}
            onChange={(value) => void controller.updateSettings({ sendKey: value })}
          />
        </Row>
      </Section>
    </>
  );
}

type RiskySetting = "webAccess" | "scriptExecution";

const RISK_WARNINGS: Record<RiskySetting, { title: MessageKey; body: MessageKey }> = {
  webAccess: { title: "ui.settings.webAccessWarningTitle", body: "ui.settings.webAccessWarning" },
  scriptExecution: { title: "ui.settings.scriptExecutionWarningTitle", body: "ui.settings.scriptExecutionWarning" },
};

function AgentTab() {
  const t = useT();
  const controller = useController();
  const app = useAppState();
  const [pending, setPending] = useState<RiskySetting | null>(null);
  const toggleRisky = (key: RiskySetting, on: boolean) => {
    if (on) setPending(key);
    else void controller.updateSettings({ [key]: false });
  };
  const warning = pending ? RISK_WARNINGS[pending] : null;
  return (
    <>
      <Section title={t("ui.settings.section.conversation")}>
        <Row label={t("ui.settings.autocompact")} description={t("ui.settings.autocompactDescription")}>
          <Dropdown
            placement="down"
            className="settings-dropdown"
            value={String(app.settings.compactionRatio)}
            options={COMPACTION_RATIOS.map((ratio) => ({ value: String(ratio), label: ratioLabel(ratio) }))}
            onChange={(value) => void controller.updateSettings({ compactionRatio: Number(value) })}
          />
        </Row>
        <Row label={t("ui.settings.activity")} description={t("ui.settings.activityDescription")}>
          <Dropdown<ActivityDisplay>
            placement="down"
            className="settings-dropdown"
            value={app.settings.activityDisplay}
            options={[
              { value: "compact", label: t("ui.activity.compact") },
              { value: "detailed", label: t("ui.activity.detailed") },
            ]}
            onChange={(value) => void controller.updateSettings({ activityDisplay: value })}
          />
        </Row>
      </Section>
      <Section title={t("ui.settings.section.tools")}>
        <Row label={t("ui.settings.sessionReference")} description={t("ui.settings.sessionReferenceDescription")}>
          <Toggle on={app.settings.sessionReference} label={t("ui.settings.sessionReference")} onChange={(on) => void controller.updateSettings({ sessionReference: on })} />
        </Row>
        <Row label={t("ui.settings.webAccess")} description={t("ui.settings.webAccessDescription")}>
          <Toggle on={app.settings.webAccess} label={t("ui.settings.webAccess")} onChange={(on) => toggleRisky("webAccess", on)} />
        </Row>
        <Row label={t("ui.settings.rendering")} description={t("ui.settings.renderingDescription")}>
          <Toggle on={app.settings.rendering} label={t("ui.settings.rendering")} onChange={(on) => void controller.updateSettings({ rendering: on })} />
        </Row>
        <Row label={t("ui.settings.scriptExecution")} description={t("ui.settings.scriptExecutionDescription")}>
          <Toggle on={app.settings.scriptExecution} label={t("ui.settings.scriptExecution")} onChange={(on) => toggleRisky("scriptExecution", on)} />
        </Row>
      </Section>
      <ConfirmDialog
        subject={warning ? t(warning.body) : null}
        title={warning ? t(warning.title) : ""}
        confirmLabel={t("ui.settings.enable")}
        onConfirm={() => {
          if (pending) void controller.updateSettings({ [pending]: true });
          setPending(null);
        }}
        onClose={() => setPending(null)}
      />
    </>
  );
}

function PersonalTab({ onOpenMemory }: { onOpenMemory: () => void }) {
  const t = useT();
  const controller = useController();
  const app = useAppState();
  const [text, setText] = useState(app.settings.globalInstructions);
  const [saved, setSaved] = useState(false);
  const save = () => {
    if (text === app.settings.globalInstructions) return;
    void controller.updateSettings({ globalInstructions: text }).then(() => {
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
    });
  };
  return (
    <>
      <Section title={t("ui.settings.section.instructions")}>
        <div className="settings-row settings-row-stack">
          <span className="settings-row-text">
            <span className="settings-row-label">{t("ui.settings.globalInstructions")}</span>
            <span className="settings-row-description">{t("ui.settings.globalInstructionsDescription")}</span>
          </span>
          <Field multiline className="field settings-editor" value={text} onChange={setText} onBlur={save} />
          {saved && <div className="small ok">{t("ui.settings.saved")}</div>}
        </div>
      </Section>
      <Section title={t("ui.settings.section.memory")}>
        <Row label={t("ui.settings.memory")} description={t("ui.settings.memoryDescription")}>
          <Toggle on={app.settings.memoryEnabled} label={t("ui.settings.memory")} onChange={(on) => void controller.updateSettings({ memoryEnabled: on })} />
        </Row>
        {app.settings.memoryEnabled && (
          <Row label={t("ui.settings.memoryManage")} description={t("ui.settings.memoryManageDescription")}>
            <Pressable className="button" onPress={onOpenMemory}>{t("ui.settings.open")}</Pressable>
          </Row>
        )}
      </Section>
    </>
  );
}

const REPOSITORY_URL = "https://github.com/BackGwa/EXPRESSIVE";

const CONTRIBUTORS = ["BackGwa"];

const OPEN_SOURCE: Array<{ name: string; license: string }> = [
  { name: "Anthropic TypeScript SDK", license: "Apache-2.0" },
  { name: "React", license: "MIT" },
  { name: "React DOM", license: "MIT" },
  { name: "react-markdown", license: "MIT" },
  { name: "remark-gfm", license: "MIT" },
  { name: "Lucide", license: "ISC" },
  { name: "Pretendard", license: "OFL-1.1" },
];

function LinkRow({ label, url }: { label: string; url: string }) {
  const controller = useController();
  return (
    <Pressable className="settings-row settings-link" title={url} onPress={() => void controller.openUrl(url)}>
      <span className="settings-row-text">
        <span className="settings-row-label">{label}</span>
      </span>
      <Icon name="external" size={14} />
    </Pressable>
  );
}

function AboutTab() {
  const t = useT();
  const controller = useController();
  const app = useAppState();
  return (
    <>
      <Section
        title={
          <Pressable className="about-logo-link" label="EXPRESSIVE" title={REPOSITORY_URL} onPress={() => void controller.openUrl(REPOSITORY_URL)}>
            <span className="logo about-logo" />
          </Pressable>
        }
      >
        <Row label={t("ui.settings.version")}>
          <span className="settings-row-value">{app.version}</span>
        </Row>
        <Row label={t("ui.settings.license")}>
          <span className="settings-row-value">Apache-2.0</span>
        </Row>
      </Section>
      <Section title={t("ui.settings.contributors")}>
        {CONTRIBUTORS.map((id) => <LinkRow key={id} label={id} url={`https://github.com/${id}`} />)}
      </Section>
      <Section title={t("ui.settings.section.openSource")}>
        {OPEN_SOURCE.map((entry) => (
          <Row key={entry.name} label={entry.name}>
            <span className="settings-row-value">{entry.license}</span>
          </Row>
        ))}
      </Section>
    </>
  );
}

export function Settings() {
  const t = useT();
  const [tab, setTab] = useState<Tab>("general");
  const [memoryOpen, setMemoryOpen] = useState(false);

  return (
    <div className="settings-layout">
      <div
        className="settings-tabs"
        role="tablist"
        onWheel={(event) => {
          if (event.currentTarget.scrollWidth > event.currentTarget.clientWidth && Math.abs(event.deltaY) > Math.abs(event.deltaX)) event.currentTarget.scrollLeft += event.deltaY;
        }}
      >
        {TABS.map((entry) => (
          <div
            key={entry.id}
            role="tab"
            aria-selected={tab === entry.id}
            tabIndex={0}
            className={`settings-tab${tab === entry.id ? " is-selected" : ""}`}
            onClick={(event) => {
              setTab(entry.id);
              event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
            }}
            onKeyDown={(event) => event.key === "Enter" && setTab(entry.id)}
          >
            <Icon name={entry.icon} size={15} />
            <span>{t(entry.label)}</span>
          </div>
        ))}
      </div>
      <div className="settings-body">
        <div className="settings-content">
          {tab === "general" && <GeneralTab />}
          {tab === "agent" && <AgentTab />}
          {tab === "personal" && <PersonalTab onOpenMemory={() => setMemoryOpen(true)} />}
          {tab === "about" && <AboutTab />}
          {tab === "account" && (
            <Section title={t("ui.settings.section.api")}>
              <ApiKeyRow />
            </Section>
          )}
        </div>
      </div>
      <Dialog open={memoryOpen} title={t("ui.settings.memoryManage")} onClose={() => setMemoryOpen(false)}>
        <MemoryList />
      </Dialog>
    </div>
  );
}
