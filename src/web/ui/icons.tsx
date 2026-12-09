import { createElement } from "react";
import {
  ArrowLeft,
  BookOpen,
  Bot,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Ellipsis,
  ExternalLink,
  Code,
  Copy,
  File,
  Film,
  Import,
  Info,
  KeyRound,
  Layers,
  Lightbulb,
  PanelLeftClose,
  Plug,
  Search,
  PanelLeftOpen,
  Play,
  Pencil,
  Plus,
  RefreshCw,
  Settings,
  SlidersHorizontal,
  Square,
  TriangleAlert,
  UserRound,
  X,
} from "lucide";

const ICONS = {
  sidebarOpen: PanelLeftOpen,
  sidebarClose: PanelLeftClose,
  play: Play,
  settings: Settings,
  close: X,
  back: ArrowLeft,
  plus: Plus,
  plug: Plug,
  search: Search,
  more: Ellipsis,
  book: BookOpen,
  import: Import,
  chevronRight: ChevronRight,
  chevronDown: ChevronDown,
  check: Check,
  alert: TriangleAlert,
  send: ArrowUp,
  stop: Square,
  bulb: Lightbulb,
  pencil: Pencil,
  movie: Film,
  layers: Layers,
  file: File,
  question: CircleHelp,
  info: Info,
  external: ExternalLink,
  code: Code,
  sliders: SlidersHorizontal,
  bot: Bot,
  user: UserRound,
  key: KeyRound,
  copy: Copy,
  regenerate: RefreshCw,
} as const;

export type IconName = keyof typeof ICONS;

const TONES = {
  inherit: "currentColor",
  default: "var(--text-secondary)",
  strong: "var(--text)",
  muted: "var(--text-muted)",
  ok: "var(--ok)",
  danger: "var(--danger)",
  accent: "var(--accent)",
  warm: "var(--warm)",
  inverse: "var(--bg)",
  onAccent: "var(--on-accent)",
} as const;

export type IconTone = keyof typeof TONES;

export function Icon({ name, size = 16, tone = "inherit" }: { name: IconName; size?: number; tone?: IconTone }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ color: TONES[tone], flexShrink: 0 }}>
      {ICONS[name].map(([tag, attributes], index) =>
        createElement(tag, { ...attributes, key: index, fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" }),
      )}
    </svg>
  );
}
