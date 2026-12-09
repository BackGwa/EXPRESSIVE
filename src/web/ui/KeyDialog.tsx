import { useEffect, useState } from "react";
import { Dialog } from "./Dialog";
import { Field } from "./Field";
import { Pressable } from "./Pressable";
import { useAppState, useController, useT } from "./store";

export function KeyDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const controller = useController();
  const app = useAppState();
  const [key, setKey] = useState("");

  useEffect(() => {
    if (open) setKey("");
  }, [open]);

  const save = () => {
    if (!key.trim()) return;
    void controller.setApiKey(key.trim()).then(onClose);
  };

  return (
    <Dialog
      open={open}
      title={t("ui.settings.apiKey")}
      onClose={onClose}
      footer={
        <>
          {app.hasApiKey && (
            <Pressable className="button dialog-foot-start" onPress={() => void controller.setApiKey(null).then(onClose)}>
              {t("ui.settings.remove")}
            </Pressable>
          )}
          <Pressable className="button" onPress={onClose}>{t("ui.cancel")}</Pressable>
          <Pressable className="button button-primary" onPress={save}>{t("ui.settings.save")}</Pressable>
        </>
      }
    >
      <Field password className="field" placeholder={app.hasApiKey ? `sk-ant-…${app.apiKeyTail}` : undefined} value={key} onChange={setKey} onKeyDown={(event) => event.key === "Enter" && save()} />
    </Dialog>
  );
}
