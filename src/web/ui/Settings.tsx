import { useEffect, useState, type ReactNode } from "react";
import { LANGUAGE_NAMES, type LanguageSetting } from "../../i18n";
import type { ActivityDisplay } from "../../shared/settings";
import { Dialog } from "./Dialog";
import { Dropdown } from "./Dropdown";
import { Field } from "./Field";
import { Icon } from "./icons";
import { MemoryList } from "./MemoryList";
import { Pressable } from "./Pressable";
import { useAppState, useController, useT } from "./store";

function Header({ title, onBack }: { title: string; onBack: () => void }) {
  const t = useT();
  return (
    <div className="header">
      <Pressable className="icon-button" label={t("ui.back")} onPress={onBack}>
        <Icon name="back" />
      </Pressable>
      <span className="header-title">{title}</span>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="settings-row">
      <span className="settings-row-label">{label}</span>
      {children}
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
      <span className="settings-row-label">{t("ui.settings.apiKey")}</span>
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

function InstructionsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const controller = useController();
  const app = useAppState();
  const [text, setText] = useState(app.settings.globalInstructions);

  useEffect(() => {
    if (open) setText(app.settings.globalInstructions);
  }, [open]);

  return (
    <Dialog
      open={open}
      title={t("ui.settings.globalInstructions")}
      onClose={onClose}
      footer={
        <>
          <Pressable className="button" onPress={onClose}>{t("ui.cancel")}</Pressable>
          <Pressable className="button button-primary" onPress={() => void controller.updateSettings({ globalInstructions: text }).then(onClose)}>
            {t("ui.settings.save")}
          </Pressable>
        </>
      }
    >
      <Field multiline className="field settings-editor" value={text} onChange={setText} />
    </Dialog>
  );
}

export function Settings() {
  const t = useT();
  const controller = useController();
  const app = useAppState();
  const [dialog, setDialog] = useState<"instructions" | "memory" | null>(null);
  const [memoryCount, setMemoryCount] = useState<number | null>(null);
  const closeDialog = () => setDialog(null);

  useEffect(() => {
    if (dialog === null) void controller.listMemory().then((files) => setMemoryCount(files.length));
  }, [dialog]);

  const languages: Array<{ value: LanguageSetting; label: string }> = [
    { value: "system", label: t("ui.language.system") },
    ...Object.entries(LANGUAGE_NAMES).map(([value, label]) => ({ value: value as LanguageSetting, label })),
  ];

  return (
    <div className="settings">
      <Header title={t("ui.settings")} onBack={() => controller.setView("chat")} />
      <div className="settings-body">
        <section className="settings-section">
          <div className="settings-section-title">{t("ui.settings.account")}</div>
          <ApiKeyRow />
        </section>
        <section className="settings-section">
          <div className="settings-section-title">{t("ui.settings.general")}</div>
          <Row label={t("ui.settings.language")}>
            <Dropdown placement="down" className="settings-dropdown" value={app.settings.language} options={languages} onChange={(value) => void controller.updateSettings({ language: value })} />
          </Row>
          <Row label={t("ui.settings.activity")}>
            <Dropdown<ActivityDisplay>
              placement="down"
              className="settings-dropdown"
              value={app.settings.activityDisplay}
              options={[
                { value: "detailed", label: t("ui.activity.detailed") },
                { value: "compact", label: t("ui.activity.compact") },
              ]}
              onChange={(value) => void controller.updateSettings({ activityDisplay: value })}
            />
          </Row>
        </section>
        <section className="settings-section">
          <div className="settings-section-title">{t("ui.settings.agent")}</div>
          <Row label={t("ui.settings.globalInstructions")}>
            <Pressable className="button" onPress={() => setDialog("instructions")}>{t("ui.settings.edit")}</Pressable>
          </Row>
          <Row label={t("ui.settings.memory")}>
            {memoryCount !== null && <span className="settings-row-value">{t("ui.settings.count", { count: memoryCount })}</span>}
            <Pressable className="button" onPress={() => setDialog("memory")}>{t("ui.settings.manage")}</Pressable>
          </Row>
        </section>
      </div>
      <InstructionsDialog open={dialog === "instructions"} onClose={closeDialog} />
      <Dialog open={dialog === "memory"} title={t("ui.settings.memory")} onClose={closeDialog}>
        <MemoryList />
      </Dialog>
    </div>
  );
}
