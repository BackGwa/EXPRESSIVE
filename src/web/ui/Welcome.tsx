import { useEffect, useRef, useState } from "react";
import { Field } from "./Field";
import { Icon } from "./icons";
import { Pressable } from "./Pressable";
import { useController, useT } from "./store";

function KeyEntry({ onBack }: { onBack: () => void }) {
  const t = useT();
  const controller = useController();
  const [key, setKey] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const focusInput = () => box.current?.querySelector("input")?.focus();
  useEffect(focusInput, []);
  const save = () => {
    if (key.trim()) void controller.setApiKey(key.trim());
  };
  return (
    <div className="welcome-actions welcome-step">
      <div ref={box} className="pill-input" onMouseDown={(event) => event.target !== box.current?.querySelector("input") && (event.preventDefault(), focusInput())}>
        <Field
          password
          className="pill-input-field"
          value={key}
          onChange={setKey}
          onKeyDown={(event) => {
            if (event.key === "Enter") save();
            if (event.key === "Escape") onBack();
          }}
        />
        <Pressable className={`pill-input-submit${key.trim() ? "" : " is-dim"}`} label={t("ui.settings.save")} onPress={save}>
          <Icon name="send" size={16} />
        </Pressable>
      </div>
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
