import { useEffect, useRef, useState } from "react";
import { Field } from "./Field";
import { Icon } from "./icons";
import { Pressable } from "./Pressable";
import { useController, useT } from "./store";

function KeyEntry({ onBack }: { onBack: () => void }) {
  const t = useT();
  const controller = useController();
  const [key, setKey] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const focusInput = () => box.current?.querySelector("input")?.focus();
  useEffect(focusInput, []);
  const save = async () => {
    const value = key.trim();
    if (!value || checking) return;
    setChecking(true);
    setError(null);
    const failure = await controller.saveVerifiedApiKey(value);
    setChecking(false);
    setError(failure);
  };
  return (
    <div className="welcome-actions welcome-step">
      <div ref={box} className={`pill-input${error ? " is-invalid" : ""}`} onMouseDown={(event) => event.target !== box.current?.querySelector("input") && (event.preventDefault(), focusInput())}>
        <Field
          password
          className="pill-input-field"
          value={key}
          onChange={(value) => (setKey(value), setError(null))}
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
