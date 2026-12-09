import { useEffect, useState } from "react";
import type { MemoryFile } from "../../shared/protocol";
import { ConfirmDialog } from "./Dialog";
import { Field } from "./Field";
import { Icon } from "./icons";
import { Pressable } from "./Pressable";
import { useAppState, useController, useT } from "./store";

const ROOT = "/memories/";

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

  const refresh = () => controller.listMemory().then(setFiles);

  useEffect(() => {
    void refresh();
  }, []);

  const toggle = async (path: string) => {
    if (open === path) {
      setOpen(null);
      return;
    }
    const content = await controller.readMemory(path);
    setText(content);
    setOriginal(content);
    setSaved(false);
    setOpen(path);
  };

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

  return (
    <div className="memory-list">
      {files.length === 0 && <div className="memory-empty">{t("ui.memory.empty")}</div>}
      {files.map((file) => (
        <div key={file.path}>
          <div className="memory-item">
            <Pressable className="memory-item-title" onPress={() => void toggle(file.path)}>
              <Icon name={open === file.path ? "chevronDown" : "chevronRight"} size={14} />
              <span className="ellipsis grow">{file.path.slice(ROOT.length)}</span>
              <span className="memory-item-date">{date(file.modified)}</span>
            </Pressable>
            <Pressable className="drawer-item-delete" label={t("ui.memory.delete")} onPress={() => setConfirming(file.path)}>
              <Icon name="close" size={12} />
            </Pressable>
          </div>
          {open === file.path && (
            <div className="memory-editor">
              <Field multiline autoGrow className="field memory-text" value={text} onChange={setText} onBlur={() => void save()} />
              {saved && <div className="small ok">{t("ui.settings.saved")}</div>}
            </div>
          )}
        </div>
      ))}
      <ConfirmDialog
        subject={confirming === null ? null : confirming.slice(ROOT.length)}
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
