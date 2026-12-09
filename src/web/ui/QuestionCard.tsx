import { useEffect, useRef, useState } from "react";
import type { ToolItem } from "../../agent/transcript";
import type { Answer } from "../../tools/ask-user";
import { Icon } from "./icons";
import { Pressable } from "./Pressable";
import { useController, useT } from "./store";

interface Draft {
  selected: string[];
  other: boolean;
  text: string;
}

function Indicator({ multi, checked }: { multi: boolean; checked: boolean }) {
  return (
    <span className={`indicator ${multi ? "indicator-check" : "indicator-radio"}${checked ? " is-checked" : ""}`}>
      {checked && (multi ? <Icon name="check" size={10} tone="onAccent" /> : <span className="indicator-dot" />)}
    </span>
  );
}

export function QuestionCard({ item }: { item: ToolItem }) {
  const t = useT();
  const controller = useController();
  const questions = item.questions ?? [];
  const [step, setStep] = useState(0);
  const [drafts, setDrafts] = useState<Draft[]>(() => questions.map(() => ({ selected: [], other: false, text: "" })));
  const otherInput = useRef<HTMLInputElement>(null);
  const question = questions[step];
  const draft = drafts[step];

  useEffect(() => {
    if (draft?.other) otherInput.current?.focus();
  }, [draft?.other, step]);

  if (!question || !draft) return null;
  const multi = question.multi_select;
  const isLast = step === questions.length - 1;

  const update = (change: (current: Draft) => Draft) => setDrafts((current) => current.map((entry, index) => (index === step ? change(entry) : entry)));
  const choose = (label: string) =>
    update((current) =>
      multi
        ? { ...current, selected: current.selected.includes(label) ? current.selected.filter((value) => value !== label) : [...current.selected, label] }
        : { ...current, selected: [label], other: false },
    );
  const chooseOther = () => update((current) => (multi ? { ...current, other: !current.other } : { ...current, selected: [], other: true }));
  const complete = draft.selected.length > 0 || (draft.other && draft.text.trim() !== "");

  const submit = () => {
    const answers: Answer[] = questions.map((entry, index) => {
      const value = drafts[index]!;
      return { question: entry.question, selected: value.selected, ...(value.other && value.text.trim() ? { text: value.text.trim() } : {}) };
    });
    controller.agent.answer(item.callId, answers);
  };

  return (
    <div className="card question">
      <div className="question-head">
        <span className="card-title">{question.question}</span>
        {questions.length > 1 && <span className="muted small">{`${step + 1} / ${questions.length}`}</span>}
      </div>
      <div className="question-options">
        {question.options.map((option) => {
          const checked = draft.selected.includes(option.label);
          return (
            <Pressable key={option.label} className={`option${checked ? " is-selected" : ""}`} onPress={() => choose(option.label)}>
              <Indicator multi={multi} checked={checked} />
              <span className="option-body">
                <span className="option-label">{option.label}</span>
                {option.description && <span className="muted small">{option.description}</span>}
              </span>
            </Pressable>
          );
        })}
        <div className={`option${draft.other ? " is-selected" : ""}`} onClick={() => !draft.other && chooseOther()}>
          <span onClick={(event) => { event.stopPropagation(); chooseOther(); }}>
            <Indicator multi={multi} checked={draft.other} />
          </span>
          {draft.other ? (
            <input
              ref={otherInput}
              className="option-input"
              placeholder={t("ui.otherAnswer")}
              value={draft.text}
              onChange={(event) => update((current) => ({ ...current, text: event.target.value }))}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || !complete) return;
                event.preventDefault();
                if (isLast) submit();
                else setStep(step + 1);
              }}
            />
          ) : (
            <span className="option-label muted">{t("ui.otherAnswer")}</span>
          )}
        </div>
      </div>
      <div className="button-row">
        {step > 0 && <Pressable className="button" onPress={() => setStep(step - 1)}>{t("ui.previous")}</Pressable>}
        {isLast ? (
          <Pressable className="button button-primary" onPress={submit} disabled={!complete}>{t("ui.answer")}</Pressable>
        ) : (
          <Pressable className="button button-primary" onPress={() => setStep(step + 1)} disabled={!complete}>{t("ui.next")}</Pressable>
        )}
      </div>
    </div>
  );
}
