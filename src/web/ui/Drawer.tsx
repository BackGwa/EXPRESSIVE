import { useEffect, useRef, useState, type ReactNode } from "react";
import type { SessionSearchResult, SessionSummary } from "../../shared/protocol";
import { Field } from "./Field";
import { ConfirmDialog } from "./Dialog";
import { useContextMenu } from "./Dropdown";
import { Icon } from "./icons";
import { Pressable } from "./Pressable";
import { useAgentState, useAppState, useController, useT } from "./store";

const SEARCH_DELAY = 200;

function highlight(text: string, query: string): ReactNode {
  const needle = query.trim().toLowerCase();
  if (!needle) return text;
  const parts: ReactNode[] = [];
  let from = 0;
  for (let at = text.toLowerCase().indexOf(needle); at >= 0; at = text.toLowerCase().indexOf(needle, from)) {
    if (at > from) parts.push(text.slice(from, at));
    parts.push(<mark key={at} className="search-match">{text.slice(at, at + needle.length)}</mark>);
    from = at + needle.length;
  }
  parts.push(text.slice(from));
  return parts;
}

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
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SessionSearchResult[] | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const searchRequest = useRef(0);

  useEffect(() => {
    if (searching) searchInput.current?.focus();
  }, [searching]);

  useEffect(() => {
    const request = ++searchRequest.current;
    if (!query.trim()) {
      setResults(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void controller.searchSessions(query).then((found) => {
        if (request === searchRequest.current) setResults(found);
      });
    }, SEARCH_DELAY);
    return () => window.clearTimeout(timer);
  }, [query]);

  const closeSearch = () => {
    setSearching(false);
    setQuery("");
  };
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
        {searching ? (
          <div className="drawer-search">
            <Icon name="search" size={14} />
            <Field
              inputRef={searchInput}
              className="drawer-search-field"
              value={query}
              onChange={setQuery}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.stopPropagation();
                  closeSearch();
                }
              }}
            />
            <Pressable className="icon-button drawer-search-close" label={t("ui.close")} onPress={closeSearch}>
              <Icon name="close" size={12} />
            </Pressable>
          </div>
        ) : (
          <Pressable className="drawer-new is-search" onPress={() => setSearching(true)}>
            <Icon name="search" size={14} />
            <span>{t("ui.search")}</span>
          </Pressable>
        )}
        <div className="drawer-list">
          {results !== null && (
            <>
              <div className="drawer-search-count">{results.length > 0 ? t("ui.search.results", { count: String(results.length) }) : t("ui.search.empty")}</div>
              {results.map(({ session, excerpt }) => (
                <Pressable key={session.id} className={`drawer-result${session.id === currentId ? " is-selected" : ""}`} onPress={() => void controller.openSession(session)} disabled={agent.running}>
                  <span className="ellipsis">{highlight(session.title, query)}</span>
                  {excerpt && <span className="drawer-result-excerpt ellipsis">{highlight(excerpt, query)}</span>}
                  <span className="drawer-result-project ellipsis">{session.projectName?.replace(/\.aepx?$/i, "") ?? t("ui.untitledProject")}</span>
                </Pressable>
              ))}
            </>
          )}
          {results === null && app.sessions.length === 0 && <div className="muted small drawer-empty">{t("ui.noSessions")}</div>}
          {results === null && groups.map((group) => {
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
