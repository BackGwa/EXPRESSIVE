import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { Attachment, Mention } from "../../agent/transcript";
import type { MentionItem } from "../../shared/protocol";
import type { PermissionMode } from "../../shared/settings";
import { ApprovalCard } from "./ApprovalCard";
import { AttachmentTile } from "./AttachmentTile";
import { ContextUsage } from "./ContextUsage";
import { Dropdown } from "./Dropdown";
import { Field } from "./Field";
import { Icon } from "./icons";
import { MentionPicker } from "./MentionPicker";
import { ModelMenu } from "./ModelMenu";
import { useAgentState, useAppState, useController, useT } from "./store";
import { Pressable } from "./Pressable";
import { QuestionCard } from "./QuestionCard";




export function Composer() {
  const t = useT();
  const controller = useController();
  const app = useAppState();
  const agent = useAgentState();
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [mentions, setMentions] = useState<Mention[]>([]);
  const [picker, setPicker] = useState<{ start: number; query: string } | null>(null);
  const [candidates, setCandidates] = useState<MentionItem[]>([]);
  const [active, setActive] = useState(0);
  const area = useRef<HTMLTextAreaElement | null>(null);
  const request = useRef(0);
  const restored = useRef<string | null>(null);

  useEffect(() => {
    if (!picker) {
      setCandidates([]);
      return;
    }
    const id = ++request.current;
    void controller.listMentionables(picker.query).then((items) => {
      if (id !== request.current) return;
      setCandidates(items);
      setActive(0);
    });
  }, [picker?.query, picker === null]);

  useEffect(() => {
    const draft = agent.restoredDraft;
    if (!draft || restored.current === draft.id) return;
    restored.current = draft.id;
    setText((current) => (current ? `${draft.text}\n\n${current}` : draft.text));
  }, [agent.restoredDraft]);

  const model = app.models.find((option) => option.id === app.settings.model) ?? null;
  const canSend = text.trim() !== "";

  const submit = (now: boolean) => {
    if (!canSend) return;
    void controller.send(text.trim(), attachments, now, mentions);
    setText("");
    setAttachments([]);
    setMentions([]);
    setPicker(null);
  };

  const change = (value: string) => {
    setText(value);
    const caret = area.current?.selectionStart ?? value.length;
    const match = value.slice(0, caret).match(/(?:^|\s)@([^\s@]*)$/);
    setPicker(match ? { start: caret - match[1]!.length - 1, query: match[1]! } : null);
  };

  const pick = (item: MentionItem) => {
    if (!picker) return;
    const end = picker.start + 1 + picker.query.length;
    const inserted = `@${item.name} `;
    const next = text.slice(0, picker.start) + inserted + text.slice(end);
    setText(next);
    setMentions((current) => [...current.filter((mention) => mention.label !== item.name), { label: item.name, reference: item.reference }]);
    setPicker(null);
    const caret = picker.start + inserted.length;
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(caret, caret);
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (picker && event.key === "Escape") {
      event.preventDefault();
      setPicker(null);
      return;
    }
    if (picker && candidates.length > 0) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setActive((current) => (current + step + candidates.length) % candidates.length);
        return;
      }
      if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") {
        event.preventDefault();
        pick(candidates[active]!);
        return;
      }
    }
    if (event.key !== "Enter" || event.shiftKey) return;
    event.preventDefault();
    submit(agent.running && (event.metaKey || event.ctrlKey));
  };

  const attach = async () => {
    const added = await controller.pickFiles();
    setAttachments((current) => [...current, ...added.filter((file) => !current.some((existing) => existing.path === file.path))]);
  };

  const pending = [...agent.pendingNow, ...agent.queue];
  const question = agent.session?.transcript.find((entry) => entry.kind === "tool" && entry.status === "awaiting_answer");
  const approval = agent.session?.transcript.find((entry) => entry.kind === "tool" && entry.status === "awaiting_approval");

  return (
    <div className="composer-area">
      {approval && approval.kind === "tool" && <ApprovalCard key={approval.id} item={approval} />}
      {question && question.kind === "tool" && <QuestionCard key={question.id} item={question} />}
      {pending.length > 0 && (
        <div className="pending">
          {pending.map((message) => (
            <div key={message.id} className="pending-item">
              <span className="chip">{t("ui.queued")}</span>
              <span className="pending-text">{message.text}</span>
            </div>
          ))}
        </div>
      )}
      {picker && candidates.length > 0 && <MentionPicker items={candidates} active={active} onPick={pick} onHover={setActive} />}
      <div className="composer">
        {attachments.length > 0 && (
          <div className="tiles">
            {attachments.map((file) => (
              <AttachmentTile
                key={file.path}
                file={file}
                removeLabel={t("ui.removeAttachment")}
                onRemove={() => setAttachments((current) => current.filter((entry) => entry.path !== file.path))}
              />
            ))}
          </div>
        )}
        <div className="composer-row">
          <Pressable className="icon-button" label={t("ui.attach")} onPress={() => void attach()}>
            <Icon name="plus" />
          </Pressable>
          <Field multiline autoGrow className="composer-input" placeholder={agent.running ? t("ui.sendNowHint") : t("ui.inputPlaceholder")} value={text} onChange={change} onKeyDown={onKeyDown} areaRef={area} onBlur={() => setPicker(null)} />
          {agent.running && !canSend ? (
            <Pressable className="icon-button icon-button-stop" label={t("ui.stop")} onPress={() => controller.agent.stop()}>
              <Icon name="stop" size={12} tone="inverse" />
            </Pressable>
          ) : (
            <Pressable className={`icon-button icon-button-primary${canSend ? "" : " is-dim"}`} label={agent.running ? t("ui.queue") : t("ui.send")} onPress={() => submit(false)}>
              <Icon name="send" size={14} tone={canSend ? "onAccent" : "muted"} />
            </Pressable>
          )}
        </div>
      </div>
      <div className="controls">
        {agent.session && agent.session.contextTokens > 0 && model?.contextWindow && (
          <ContextUsage used={agent.session.contextTokens} total={model.contextWindow} language={app.language} />
        )}
        {app.models.length > 0 && <ModelMenu />}
        <Dropdown<PermissionMode>
          value={app.settings.permissionMode}
          options={[
            { value: "ask", label: t("ui.mode.ask"), description: t("ui.mode.askDescription") },
            { value: "bypass", label: t("ui.mode.bypass"), description: t("ui.mode.bypassDescription") },
          ]}
          onChange={(value) => void controller.updateSettings({ permissionMode: value })}
        />
      </div>
    </div>
  );
}
