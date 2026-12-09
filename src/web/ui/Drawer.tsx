import { useState } from "react";
import { ConfirmDialog } from "./Dialog";
import { Icon } from "./icons";
import { Pressable } from "./Pressable";
import { useAgentState, useAppState, useController, useT } from "./store";

export function Drawer({ visible }: { visible: boolean }) {
  const t = useT();
  const controller = useController();
  const app = useAppState();
  const agent = useAgentState();
  const [confirming, setConfirming] = useState<{ id: string; title: string } | null>(null);
  const currentId = agent.session?.id;

  return (
    <div className={`drawer-layer${visible ? " is-open" : ""}`}>
      <div className="drawer-scrim" onClick={() => void controller.setDrawer(false)} />
      <div className="drawer">
        <div className="drawer-head">
          <Pressable className="icon-button" label={t("ui.close")} onPress={() => void controller.setDrawer(false)}>
            <Icon name="sidebarClose" />
          </Pressable>
          <span className="logo" role="img" aria-label="EXPRESSIVE" />
        </div>
        <Pressable className="button button-primary drawer-new" onPress={() => controller.newChat()} disabled={agent.running}>
          <Icon name="plus" size={14} />
          <span>{t("ui.newChat")}</span>
        </Pressable>
        <div className="drawer-list">
          {app.sessions.length === 0 && <div className="muted small drawer-empty">{t("ui.noSessions")}</div>}
          {app.sessions.map((session) => (
            <div key={session.id} className={`drawer-item${session.id === currentId ? " is-selected" : ""}`}>
              <Pressable className="drawer-item-title" onPress={() => void controller.openSession(session.id)} disabled={agent.running}>
                <span className="ellipsis">{session.title}</span>
              </Pressable>
              <Pressable className="drawer-item-delete" label={t("ui.deleteSession")} onPress={() => setConfirming({ id: session.id, title: session.title })} disabled={agent.running && session.id === currentId}>
                <Icon name="close" size={12} />
              </Pressable>
            </div>
          ))}
        </div>
        <div className="drawer-footer">
          <Pressable className="drawer-settings" onPress={() => controller.setView("settings")}>
            <Icon name="settings" size={14} />
            <span>{t("ui.settings")}</span>
          </Pressable>
        </div>
      </div>
      <ConfirmDialog
        subject={confirming?.title ?? null}
        title={t("ui.deleteSession")}
        confirmLabel={t("ui.delete")}
        onClose={() => setConfirming(null)}
        onConfirm={() => {
          if (confirming) void controller.deleteSession(confirming.id);
          setConfirming(null);
        }}
      />
    </div>
  );
}
