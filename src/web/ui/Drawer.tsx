import { useState } from "react";
import type { SessionSummary } from "../../shared/protocol";
import { ConfirmDialog } from "./Dialog";
import { useContextMenu } from "./Dropdown";
import { Icon } from "./icons";
import { Pressable } from "./Pressable";
import { useAgentState, useAppState, useController, useT } from "./store";

interface ProjectGroup {
  projectId: string;
  name: string | null;
  sessions: SessionSummary[];
}

function groupByProject(sessions: SessionSummary[], currentProject: string | null): ProjectGroup[] {
  const groups = new Map<string, ProjectGroup>();
  for (const session of sessions) {
    const group = groups.get(session.projectId) ?? { projectId: session.projectId, name: null, sessions: [] };
    group.name = group.name ?? session.projectName;
    group.sessions.push(session);
    groups.set(session.projectId, group);
  }
  return [...groups.values()].sort((a, b) => Number(b.projectId === currentProject) - Number(a.projectId === currentProject));
}

export function Drawer({ visible }: { visible: boolean }) {
  const t = useT();
  const controller = useController();
  const app = useAppState();
  const agent = useAgentState();
  const [confirming, setConfirming] = useState<SessionSummary | null>(null);
  const [clearing, setClearing] = useState<{ group: ProjectGroup; name: string } | null>(null);
  const context = useContextMenu();
  const currentId = agent.session?.id;
  const groups = groupByProject(app.sessions, app.project.id);
  const nameOf = (group: ProjectGroup) => {
    const name = group.projectId === app.project.id ? (app.project.saved ? app.project.name : null) : group.name;
    return name ? name.replace(/\.aepx?$/i, "") : t("ui.untitledProject");
  };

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
        <Pressable className="drawer-new" onPress={() => controller.newChat()} disabled={agent.running}>
          <Icon name="plus" size={14} />
          <span>{t("ui.newChat")}</span>
        </Pressable>
        <div className="drawer-list">
          {app.sessions.length === 0 && <div className="muted small drawer-empty">{t("ui.noSessions")}</div>}
          {groups.map((group) => {
            const collapsed = app.settings.collapsedProjects.includes(group.projectId);
            return (
              <div key={group.projectId} className={`drawer-group${collapsed ? "" : " is-open"}`}>
                <Pressable
                  className="drawer-group-head"
                  onPress={() => void controller.setProjectCollapsed(group.projectId, !collapsed)}
                  onContextMenu={(event) => context.open(event, [{ label: t("ui.project.clear"), danger: true, onSelect: () => setClearing({ group, name: nameOf(group) }) }])}
                >
                  <span className="ellipsis">{nameOf(group)}</span>
                  <Icon name={collapsed ? "chevronRight" : "chevronDown"} size={12} />
                </Pressable>
                {!collapsed &&
                  group.sessions.map((session) => (
                    <div
                      key={session.id}
                      className={`drawer-item${session.id === currentId ? " is-selected" : ""}`}
                      onContextMenu={(event) => context.open(event, [{ label: t("ui.deleteSession"), danger: true, onSelect: () => setConfirming(session) }])}
                    >
                      <Pressable className="drawer-item-title" onPress={() => void controller.openSession(session)} disabled={agent.running}>
                        <span className="ellipsis">{session.title}</span>
                      </Pressable>
                      <Pressable className="drawer-item-delete" label={t("ui.deleteSession")} onPress={() => setConfirming(session)} disabled={agent.running && session.id === currentId}>
                        <Icon name="close" size={12} />
                      </Pressable>
                    </div>
                  ))}
              </div>
            );
          })}
        </div>
        <div className="drawer-footer">
          <Pressable className="drawer-settings" onPress={() => controller.setView("settings")}>
            <Icon name="settings" size={14} />
            <span>{t("ui.settings")}</span>
          </Pressable>
        </div>
      </div>
      {context.menu}
      <ConfirmDialog
        subject={clearing ? t("ui.project.clearConfirm", { name: clearing.name, count: String(clearing.group.sessions.length) }) : null}
        title={t("ui.project.clear")}
        confirmLabel={t("ui.delete")}
        onClose={() => setClearing(null)}
        onConfirm={() => {
          if (clearing) void controller.deleteProjectSessions(clearing.group.projectId);
          setClearing(null);
        }}
      />
      <ConfirmDialog
        subject={confirming ? t("ui.deleteSessionConfirm", { name: confirming.title }) : null}
        title={t("ui.deleteSession")}
        confirmLabel={t("ui.delete")}
        onClose={() => setConfirming(null)}
        onConfirm={() => {
          if (confirming) void controller.deleteSession(confirming);
          setConfirming(null);
        }}
      />
    </div>
  );
}
