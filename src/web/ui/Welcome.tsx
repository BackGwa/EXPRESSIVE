import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Field } from "./Field";
import { Icon } from "./icons";
import { Pressable } from "./Pressable";
import { useT } from "./store";
import { useKeyEntry } from "./useKeyEntry";

function KeyEntry({ onBack }: { onBack: () => void }) {
  const t = useT();
  const { key, change, checking, error, save } = useKeyEntry();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const focusFromBox = (event: MouseEvent) => {
    if (event.target === input.current) return;
    event.preventDefault();
    input.current?.focus();
  };
  return (
    <div className="welcome-actions welcome-step">
      <div className={`pill-input${error ? " is-invalid" : ""}`} onMouseDown={focusFromBox}>
        <Field
          password
          className="pill-input-field"
          inputRef={input}
          value={key}
          onChange={change}
          onKeyDown={(event) => {
            if (event.key === "Enter") void save();
            if (event.key === "Escape") onBack();
          }}
        />
        <Pressable className={`pill-input-submit${key.trim() && !checking ? "" : " is-dim"}`} label={checking ? t("ui.key.checking") : t("ui.settings.save")} onPress={() => void save()}>
          {checking ? <span className="spinner" /> : <Icon name="send" size={16} />}
        </Pressable>
      </div>
      {error && <div className="small danger welcome-error">{error}</div>}
      <Pressable className="welcome-back" onPress={onBack}>
        <Icon name="back" size={14} />
        <span>{t("ui.back")}</span>
      </Pressable>
    </div>
  );
}

export function Welcome() {
  const t = useT();
  const [step, setStep] = useState<"start" | "key">("start");
  return (
    <div className="welcome">
      <span className="logo welcome-logo" role="img" aria-label="EXPRESSIVE" />
      {step === "start" ? (
        <div key="start" className="welcome-actions welcome-step">
          <Pressable className="pill" onPress={() => setStep("key")}>
            <Icon name="key" size={16} />
            <span>{t("ui.welcome.apiKey")}</span>
          </Pressable>
        </div>
      ) : (
        <KeyEntry key="key" onBack={() => setStep("start")} />
      )}
    </div>
  );
}
