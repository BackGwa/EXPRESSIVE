import { useEffect, useState } from "react";
import { ConfirmDialog, Dialog } from "./Dialog";
import { Field } from "./Field";
import { Pressable } from "./Pressable";
import { useAppState, useController, useT } from "./store";

export function KeyDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const controller = useController();
  const app = useAppState();
  const [key, setKey] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setKey("");
    setError(null);
  }, [open]);

  const save = async () => {
    const value = key.trim();
    if (!value || checking) return;
    setChecking(true);
    setError(null);
    const failure = await controller.saveVerifiedApiKey(value);
    setChecking(false);
    if (failure) setError(failure);
    else onClose();
  };

  return (
    <>
      <Dialog
        open={open}
        title={t("ui.settings.apiKey")}
        onClose={onClose}
        footer={
          <>
            {app.hasApiKey && (
              <Pressable className="button dialog-foot-start" onPress={() => setRemoving(true)}>
                {t("ui.key.remove")}
              </Pressable>
            )}
            <Pressable className="button" onPress={onClose}>{t("ui.cancel")}</Pressable>
            <Pressable className="button button-primary" onPress={() => void save()} disabled={checking}>
              {checking ? t("ui.key.checking") : t("ui.settings.save")}
            </Pressable>
          </>
        }
      >
        <div className="connector-form">
          <Field
            password
            className={`field${error ? " is-invalid" : ""}`}
            placeholder={app.hasApiKey ? `sk-ant-…${app.apiKeyTail}` : undefined}
            value={key}
            onChange={(value) => (setKey(value), setError(null))}
            onKeyDown={(event) => event.key === "Enter" && void save()}
          />
          {error && <div className="small danger">{error}</div>}
        </div>
      </Dialog>
      <ConfirmDialog
        subject={removing ? t("ui.key.removeConfirm") : null}
        title={t("ui.key.remove")}
        confirmLabel={t("ui.remove")}
        onClose={() => setRemoving(false)}
        onConfirm={() => {
          setRemoving(false);
          void controller.setApiKey(null).then(onClose);
        }}
      />
    </>
  );
}
