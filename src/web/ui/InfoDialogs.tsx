import { useEffect, useState, type ReactNode } from "react";
import type { ContextSnapshot } from "../../ae/context";
import type { MessageKey } from "../../i18n";
import type { Diagnosis, PanelDialog } from "../controller";
import { Dialog } from "./Dialog";
import { Icon } from "./icons";
import { useAgentState, useAppState, useController, useT } from "./store";

const LAYER_KINDS = ["text", "shape", "camera", "light", "null", "precomp", "adjustment", "solid", "footage", "placeholder"];

function useCompact(): (value: number) => string {
  const app = useAppState();
  const format = new Intl.NumberFormat(app.language, { notation: "compact", maximumFractionDigits: 1 });
  return (value) => format.format(value);
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="info-row">
      <span className="info-key">{label}</span>
      <span className="info-value">{children}</span>
    </div>
  );
}

function ContextTokens() {
  const t = useT();
  const app = useAppState();
  const agent = useAgentState();
  const compact = useCompact();
  const used = agent.session?.contextTokens ?? 0;
  const total = app.models.find((option) => option.id === app.settings.model)?.contextWindow ?? null;
  return (
    <>
      <div className="info-section">{t("info.contextTokens")}</div>
      <div className="info-row">
        <span className="info-value">
          {total ? `${compact(used)} / ${compact(total)}` : compact(used)}
          {total && <span className="info-meta"> {Math.round((used / total) * 100)}%</span>}
          {total && (
            <span className="info-bar">
              <i style={{ width: `${Math.min(100, (used / total) * 100)}%` }} />
            </span>
          )}
        </span>
      </div>
    </>
  );
}

function ContextBody() {
  const t = useT();
  const controller = useController();
  const [snapshot, setSnapshot] = useState<ContextSnapshot | null>(null);
  useEffect(() => {
    void controller.contextSnapshot().then(setSnapshot);
  }, []);
  if (!snapshot) return <span className="spinner" />;
  const kind = (value: string) => (LAYER_KINDS.includes(value) ? t(`kind.${value}` as MessageKey) : value);
  const comp = snapshot.active_comp;
  return (
    <>
      <Row label={t("info.comp")}>
        {comp ? (
          <>
            {comp.name}
            <span className="info-meta"> {comp.width}×{comp.height} · {comp.frame_rate}fps</span>
          </>
        ) : (
          t("info.none")
        )}
      </Row>
      {snapshot.current_time && (
        <Row label={t("info.time")}>
          {snapshot.current_time.seconds}s<span className="info-meta"> {snapshot.current_time.frame}f</span>
        </Row>
      )}
      {snapshot.work_area && <Row label={t("info.workArea")}>{`${snapshot.work_area.start}s – ${snapshot.work_area.end}s`}</Row>}
      {comp ? (
        <>
          <Row label={t("info.layers")}>
            {snapshot.selected_layers.length === 0
              ? t("info.none")
              : snapshot.selected_layers.map((layer) => (
                  <span key={layer.layer_id} className="info-line">
                    {layer.name}
                    <span className="info-meta"> {kind(layer.kind)}</span>
                  </span>
                ))}
          </Row>
          <Row label={t("info.properties")}>
            {snapshot.selected_properties.length === 0
              ? t("info.none")
              : snapshot.selected_properties.map((property, index) => (
                  <span key={index} className="info-line">
                    {property.display}
                    {property.selected_key_times && property.selected_key_times.length > 0 && <span className="info-meta"> {t("info.keys", { count: property.selected_key_times.length })}</span>}
                  </span>
                ))}
          </Row>
        </>
      ) : (
        <Row label={t("info.items")}>
          {snapshot.selected_items.length === 0 ? t("info.none") : snapshot.selected_items.map((item) => <span key={item.item_id} className="info-line">{item.name}</span>)}
        </Row>
      )}
      <ContextTokens />
    </>
  );
}

function UsageBody() {
  const t = useT();
  const agent = useAgentState();
  const compact = useCompact();
  const usage = agent.session?.usage ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, requests: 0 };
  return (
    <>
      <Row label={t("info.input")}>{compact(usage.input)}</Row>
      <Row label={t("info.output")}>{compact(usage.output)}</Row>
      <Row label={t("info.cacheRead")}>{compact(usage.cacheRead)}</Row>
      <Row label={t("info.cacheWrite")}>{compact(usage.cacheWrite)}</Row>
      <Row label={t("info.requests")}>{usage.requests}</Row>
      <ContextTokens />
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

const TITLES: Record<Exclude<PanelDialog, "key">, MessageKey> = { context: "info.context", usage: "info.usage", doctor: "info.doctor" };

export function InfoDialogs({ dialog, onClose }: { dialog: PanelDialog | null; onClose: () => void }) {
  const t = useT();
  return (
    <>
      {(["context", "usage", "doctor"] as const).map((name) => (
        <Dialog key={name} open={dialog === name} title={t(TITLES[name])} onClose={onClose}>
          {name === "context" ? <ContextBody /> : name === "usage" ? <UsageBody /> : <DoctorBody />}
        </Dialog>
      ))}
    </>
  );
}
