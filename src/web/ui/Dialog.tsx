import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./icons";
import { usePresence } from "./presence";
import { Pressable } from "./Pressable";
import { useT } from "./store";

const openDialogs: object[] = [];

export function Dialog({ open, title, onClose, footer, size = "default", children }: { open: boolean; title: string; onClose: () => void; footer?: ReactNode; size?: "default" | "large"; children: ReactNode }) {
  const t = useT();
  const presence = usePresence(open);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (!open) return;
    const token = {};
    openDialogs.push(token);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && openDialogs[openDialogs.length - 1] === token) close.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      openDialogs.splice(openDialogs.indexOf(token), 1);
    };
  }, [open]);

  if (!presence.mounted) return null;
  const host = document.querySelector(".app");
  const layer = (
    <div className={`dialog-layer${presence.visible ? " is-open" : ""}`}>
      <div className="dialog-scrim" onClick={onClose} />
      <div className={`dialog${size === "large" ? " dialog-large" : ""}`} role="dialog" aria-label={title}>
        <div className="dialog-head">
          <span className="dialog-title">{title}</span>
          <Pressable className="icon-button" label={t("ui.close")} onPress={onClose}>
            <Icon name="close" />
          </Pressable>
        </div>
        <div className="dialog-body">{children}</div>
        {footer && <div className="dialog-foot">{footer}</div>}
      </div>
    </div>
  );
  return host ? createPortal(layer, host) : layer;
}

export function ConfirmDialog({ subject, title, confirmLabel, onConfirm, onClose }: { subject: string | null; title: string; confirmLabel: string; onConfirm: () => void; onClose: () => void }) {
  const t = useT();
  const last = useRef(subject);
  if (subject !== null) last.current = subject;
  return (
    <Dialog
      open={subject !== null}
      title={title}
      onClose={onClose}
      footer={
        <>
          <Pressable className="button" onPress={onClose}>{t("ui.cancel")}</Pressable>
          <Pressable className="button button-danger" onPress={onConfirm}>{confirmLabel}</Pressable>
        </>
      }
    >
      <div className="confirm-subject">{last.current}</div>
    </Dialog>
  );
}
