import { Pressable } from "./Pressable";

const RADIUS = 6;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export function ContextUsage({ used, total, language, label, onOpen }: { used: number; total: number; language: string; label: string; onOpen: () => void }) {
  const ratio = Math.min(1, used / total);
  const compact = new Intl.NumberFormat(language, { notation: "compact", maximumFractionDigits: 1 });
  return (
    <Pressable className="context-usage" label={label} title={`${compact.format(used)} / ${compact.format(total)}`} onPress={onOpen}>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r={RADIUS} fill="none" stroke="var(--border-strong)" strokeWidth="2" />
        <circle
          cx="8"
          cy="8"
          r={RADIUS}
          fill="none"
          stroke={ratio >= 0.9 ? "var(--danger)" : "var(--text-secondary)"}
          strokeWidth="2"
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={CIRCUMFERENCE * (1 - ratio)}
          transform="rotate(-90 8 8)"
        />
      </svg>
    </Pressable>
  );
}
