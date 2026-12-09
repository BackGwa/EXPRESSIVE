import { useEffect, useState } from "react";
import type { ContextChips } from "../../agent/transcript";
import { compactionTrigger } from "../../shared/settings";
import { chipText } from "../chips";
import { contextUsed } from "../context";
import type { MessageKey } from "../../i18n";
import type { Diagnosis, PanelDialog } from "../controller";
import { Dialog } from "./Dialog";
import { Icon } from "./icons";
import { useAgentState, useAppState, useController, useT } from "./store";

function useCompact(): (value: number) => string {
  const app = useAppState();
  const format = new Intl.NumberFormat(app.language, { notation: "compact", maximumFractionDigits: 1 });
  return (value) => format.format(value);
}

function ContextBody() {
  const t = useT();
  const controller = useController();
  const app = useAppState();
  const agent = useAgentState();
  const compact = useCompact();
  const [chips, setChips] = useState<ContextChips | null>(null);

  useEffect(() => {
    void controller.refreshContext();
    void controller.captureContext().then((context) => setChips(context?.chips ?? null));
  }, []);

  const parts = app.contextParts;
  const model = app.models.find((option) => option.id === app.settings.model);
  const total = model?.contextWindow ?? null;
  if (app.contextError) return <div className="info-meta">{app.contextError}</div>;
  if (!parts) return <span className="spinner" />;
  if (!total) return <div className="info-meta">{t("info.none")}</div>;

  const fixed = parts.system + parts.instructions + parts.tools;
  const used = contextUsed(parts, agent.session?.contextTokens ?? 0);
  const segments = [
    { key: "messages", label: t("info.messages"), value: used - fixed },
    { key: "tools", label: t("info.tools"), value: parts.tools },
    { key: "system", label: t("info.system"), value: parts.system },
    { key: "instructions", label: t("info.instructions"), value: parts.instructions },
  ];
  const percent = (value: number) => `${((value / total) * 100).toFixed(1)}%`;
  const context = chips ? chipText(chips) : "";
  const trigger = compactionTrigger(model, app.settings.compactionRatio);

  return (
    <>
      <div className="context-summary">
        <span>{t("info.used", { percent: Math.round((used / total) * 100) })}</span>
        <span className="info-meta">{`${compact(used)} / ${compact(total)}`}</span>
      </div>
      <div className="context-bar">
        {segments.map((segment) => (
          <i key={segment.key} className={`context-${segment.key}`} style={{ width: percent(segment.value) }} />
        ))}
      </div>
      {segments.map((segment) => (
        <div key={segment.key} className="context-row">
          <span className={`context-swatch context-${segment.key}`} />
          <span className="grow">{segment.label}</span>
          <span className="context-value">{compact(segment.value)}</span>
          <span className="context-percent">{percent(segment.value)}</span>
        </div>
      ))}
      <div className="context-row">
        <span className="context-swatch context-free" />
        <span className="grow">{t("info.free")}</span>
        <span className="context-value">{compact(total - used)}</span>
        <span className="context-percent">{percent(total - used)}</span>
      </div>
      {context && <div className="context-ae">{context}</div>}
      {trigger && <div className="context-foot">{t("info.untilCompaction", { tokens: compact(Math.max(0, trigger - used)) })}</div>}
    </>
  );
}

function Check({ ok, label, detail }: { ok: boolean; label: string; detail: string }) {
  return (
    <div className="info-row">
      <Icon name={ok ? "check" : "close"} size={14} tone={ok ? "ok" : "danger"} />
      <span className="info-key">{label}</span>
      <span className="info-value info-meta">{detail}</span>
    </div>
  );
}

function DoctorBody() {
  const t = useT();
  const controller = useController();
  const [result, setResult] = useState<Diagnosis | null>(null);
  useEffect(() => {
    void controller.diagnose().then(setResult);
  }, []);
  if (!result) return <span className="spinner" />;
  const models = result.models;
  return (
    <>
      <Check ok={result.keyTail !== null} label={t("doctor.key")} detail={result.keyTail ? `sk-ant-…${result.keyTail}` : t("info.none")} />
      <Check ok={models !== null && "count" in models} label={t("doctor.api")} detail={models === null ? t("info.none") : "count" in models ? t("doctor.models", { count: models.count }) : models.error} />
      <Check ok={result.selectedModel !== null} label={t("doctor.model")} detail={result.selectedModel ?? t("info.none")} />
      <Check ok label={t("doctor.project")} detail={result.project} />
      <Check ok={result.storage.data === null} label={t("doctor.data")} detail={result.storage.data ?? t("doctor.writable")} />
      <Check ok={result.storage.output === null} label={t("doctor.output")} detail={result.storage.output ?? result.storage.outputPath} />
    </>
  );
}

const TITLES: Record<Exclude<PanelDialog, "key">, MessageKey> = { context: "info.context", doctor: "info.doctor" };

export function InfoDialogs({ dialog, onClose }: { dialog: PanelDialog | null; onClose: () => void }) {
  const t = useT();
  return (
    <>
      {(["context", "doctor"] as const).map((name) => (
        <Dialog key={name} open={dialog === name} title={t(TITLES[name])} onClose={onClose}>
          {name === "context" ? <ContextBody /> : <DoctorBody />}
        </Dialog>
      ))}
    </>
  );
}
