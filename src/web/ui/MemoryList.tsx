import { useEffect, useState } from "react";
import type { MemoryFile } from "../../shared/protocol";
import { ConfirmDialog } from "./Dialog";
import { ActionMenu } from "./Dropdown";
import { Field } from "./Field";
import { Icon } from "./icons";
import { Pressable } from "./Pressable";
import { useAppState, useController, useT } from "./store";

const ROOT = "/memories/";
const WIDE = "(min-width: 560px)";

export function MemoryList() {
  const t = useT();
  const controller = useController();
  const app = useAppState();
  const [files, setFiles] = useState<MemoryFile[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [original, setOriginal] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const refresh = async () => {
    const list = await controller.listMemory();
    setFiles(list);
    return list;
  };

  const select = async (path: string) => {
    const content = await controller.readMemory(path);
    setText(content);
    setOriginal(content);
    setSaved(false);
    setOpen(path);
  };

  useEffect(() => {
    void refresh().then((list) => {
      if (list[0] && window.matchMedia(WIDE).matches) void select(list[0].path);
    });
  }, []);

  const save = async () => {
    if (!open || text === original) return;
    await controller.saveMemory(open, text);
    setOriginal(text);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
    await refresh();
  };

  const remove = async (path: string) => {
    await controller.deleteMemory(path);
    if (open === path) setOpen(null);
    await refresh();
  };

  const date = (time: number) => new Date(time).toLocaleDateString(app.language, { month: "short", day: "numeric" });
  const current = files.find((file) => file.path === open) ?? null;

  if (files.length === 0) return <div className="memory-empty">{t("ui.memory.empty")}</div>;

  return (
    <div className={`memory-browser${current ? " has-selection" : ""}`}>
      <div className="memory-files">
        {files.map((file) => (
          <Pressable key={file.path} className={`memory-file${file.path === open ? " is-selected" : ""}`} onPress={() => void select(file.path)}>
            <span className="ellipsis">{file.path.slice(ROOT.length)}</span>
            <span className="memory-file-date">{date(file.modified)}</span>
          </Pressable>
        ))}
      </div>
      {current && (
        <div className="memory-detail">
          <div className="memory-detail-head">
            <Pressable className="icon-button memory-back" label={t("ui.back")} onPress={() => setOpen(null)}>
              <Icon name="back" size={16} />
            </Pressable>
            <span className="ellipsis grow">{current.path.slice(ROOT.length)}</span>
            <span className={`small ok memory-saved${saved ? " is-visible" : ""}`}>{t("ui.settings.saved")}</span>
            <ActionMenu label={t("ui.more")} actions={[{ label: t("ui.memory.delete"), danger: true, onSelect: () => setConfirming(current.path) }]} />
          </div>
          <Field multiline className="field memory-text" value={text} onChange={setText} onBlur={() => void save()} />
        </div>
      )}
      <ConfirmDialog
        subject={confirming === null ? null : t("ui.memory.deleteConfirm", { name: confirming.slice(ROOT.length) })}
        title={t("ui.memory.delete")}
        confirmLabel={t("ui.delete")}
        onClose={() => setConfirming(null)}
        onConfirm={() => {
          if (confirming) void remove(confirming);
          setConfirming(null);
        }}
      />
    </div>
  );
}
