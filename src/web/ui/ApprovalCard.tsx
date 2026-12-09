import { useState } from "react";
import type { ToolItem } from "../../agent/transcript";
import type { MessageKey } from "../../i18n";
import { Field } from "./Field";
import { Icon } from "./icons";
import { useController, useT } from "./store";
import { Pressable } from "./Pressable";

export function ApprovalCard({ item }: { item: ToolItem }) {
  const t = useT();
  const controller = useController();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const isScript = item.name === "run_script";
  const title = item.connector ? t("approval.connector", { connector: item.connector }) : t(`approval.${item.name}` as MessageKey);

  return (
    <div className="card approval">
      <div className="card-head">
        <Icon name={isScript ? "code" : "pencil"} tone="warm" />
        <span className="card-title">{title}</span>
        {!isScript && <span className="muted small push">{t("ui.opsCount", { count: item.changes.length })}</span>}
      </div>
      {isScript ? (
        <>
          <div className="approval-line">{item.changes[0]}</div>
          <div className="code-block">{item.changes[1]}</div>
        </>
      ) : (
        <div className="approval-lines">
          {item.changes.map((line, index) => (
            <div key={index} className="approval-line">{line}</div>
          ))}
        </div>
      )}
      {rejecting ? (
        <div className="reject-form">
          <Field multiline className="field" placeholder={t("ui.rejectReason")} value={reason} onChange={setReason} />
          <div className="button-row">
            <Pressable className="button" onPress={() => setRejecting(false)}>{t("ui.back")}</Pressable>
            <Pressable className="button" onPress={() => controller.agent.decide(item.callId, false, reason.trim())}>{t("ui.sendRejection")}</Pressable>
          </div>
        </div>
      ) : (
        <div className="button-row">
          <Pressable className="button" onPress={() => setRejecting(true)}>{t("ui.reject")}</Pressable>
          <Pressable className="button button-primary" onPress={() => controller.agent.decide(item.callId, true)}>{t("ui.approve")}</Pressable>
        </div>
      )}
    </div>
  );
}
