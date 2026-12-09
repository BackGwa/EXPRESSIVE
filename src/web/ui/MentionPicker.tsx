import type { MentionItem } from "../../shared/protocol";
import type { MessageKey } from "../../i18n";
import { Icon } from "./icons";
import { useT } from "./store";

const LAYER_KINDS = ["text", "shape", "camera", "light", "null", "precomp", "adjustment", "solid", "footage", "placeholder"];

function groupLabel(item: MentionItem, t: ReturnType<typeof useT>): string {
  if (item.kind === "layer") return item.group;
  return item.kind === "composition" ? t("ui.mention.compositions") : t("ui.mention.footage");
}

export function MentionPicker({ items, active, onPick, onHover }: { items: MentionItem[]; active: number; onPick: (item: MentionItem) => void; onHover: (index: number) => void }) {
  const t = useT();
  return (
    <div className="mention-picker" role="listbox">
      {items.map((item, index) => {
        const label = groupLabel(item, t);
        const showGroup = index === 0 || groupLabel(items[index - 1]!, t) !== label;
        const detail = item.kind === "layer" && LAYER_KINDS.includes(item.detail) ? t(`kind.${item.detail}` as MessageKey) : item.detail;
        return (
          <div key={`${item.kind}-${item.id}`}>
            {showGroup && <div className="mention-group">{label}</div>}
            <div
              role="option"
              aria-selected={index === active}
              className={`mention-item${index === active ? " is-active" : ""}`}
              onMouseDown={(event) => {
                event.preventDefault();
                onPick(item);
              }}
              onMouseEnter={() => onHover(index)}
            >
              <Icon name={item.kind === "layer" ? "layers" : item.kind === "composition" ? "movie" : "file"} size={14} />
              <span className="mention-name">{item.name}</span>
              {detail && <span className="mention-detail">{detail}</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
