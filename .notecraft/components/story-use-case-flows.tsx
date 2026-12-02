import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { ClipboardCheck, BookOpen, Compass } from "lucide-react";

// trendlink-design token 對應
const C = {
  navy: "#1b4f9c", // --blue-700
  blue: "#2c6ebb", // --blue-500
  blue300: "#7ba6da", // --blue-300
  blue50: "#eef4fb", // --blue-50
  n0: "#ffffff",
  n200: "#e1e6ee",
  n300: "#cbd3df",
  n400: "#9aa6b8",
  n500: "#6c798e",
  n700: "#3a4456",
  n900: "#161c28",
} as const;

type NodeT = { id: string; x: number; y: number; title: string; sub: string; reader?: boolean };
type EdgeT = { from: string; to: string; label?: string };
type Case = {
  key: string;
  label: string;
  icon: typeof ClipboardCheck;
  when: "現在" | "未來";
  summary: string;
  nodes: NodeT[];
  edges: EdgeT[];
};

const W = 640;
const H = 230;
const NW = 148;
const NH = 52;

const CASES: Case[] = [
  {
    key: "accept",
    label: "驗收",
    icon: ClipboardCheck,
    when: "現在",
    summary: "每次驗收都留下可回放、可觀測、可調閱的結果，誰在什麼時候走了哪些步驟都查得到。",
    nodes: [
      { id: "rec", x: 16, y: 89, title: "錄製檔", sub: "誰、何時、哪些步驟" },
      { id: "replay", x: 246, y: 24, title: "回放", sub: "游標、點擊、計時點" },
      { id: "ai", x: 246, y: 154, title: "AI", sub: "對照規格" },
      { id: "peer", x: 476, y: 24, title: "同事", sub: "確認流程、回報問題", reader: true },
      { id: "doc", x: 476, y: 154, title: "驗收文件", sub: "AI 產生", reader: true },
    ],
    edges: [
      { from: "rec", to: "replay" },
      { from: "rec", to: "ai", label: "匯出 JSON／zip" },
      { from: "replay", to: "peer" },
      { from: "ai", to: "doc" },
    ],
  },
  {
    key: "manual",
    label: "操作文件",
    icon: BookOpen,
    when: "未來",
    summary: "錄好的流程，未來可以整理成操作文件，不用再一張張截圖。",
    nodes: [
      { id: "rec", x: 16, y: 89, title: "錄製檔", sub: "錄好的流程" },
      { id: "edit", x: 246, y: 89, title: "整理", sub: "不用一張張截圖" },
      { id: "doc", x: 476, y: 89, title: "操作文件", sub: "給要照著做的人", reader: true },
    ],
    edges: [
      { from: "rec", to: "edit" },
      { from: "edit", to: "doc" },
    ],
  },
  {
    key: "tour",
    label: "系統導覽",
    icon: Compass,
    when: "未來",
    summary: "錄製檔是開放格式，各系統未來可以自己實作回放，把錄好的流程變成系統 Tour，帶新使用者走一遍。",
    nodes: [
      { id: "rec", x: 16, y: 89, title: "錄製檔", sub: "開放格式" },
      { id: "sys", x: 246, y: 89, title: "各系統的回放", sub: "自己實作" },
      { id: "tour", x: 476, y: 24, title: "系統 Tour", sub: "錄好的流程" },
      { id: "user", x: 476, y: 154, title: "新使用者", sub: "被帶著走一遍", reader: true },
    ],
    edges: [
      { from: "rec", to: "sys" },
      { from: "sys", to: "tour" },
      { from: "tour", to: "user" },
    ],
  },
];

function edgePath(a: NodeT, b: NodeT): string {
  if (Math.abs(a.x - b.x) < 1) {
    // 垂直：上方節點底部 → 下方節點頂部
    const x = a.x + NW / 2;
    return `M ${x} ${a.y + NH} L ${x} ${b.y}`;
  }
  const x1 = a.x + NW;
  const y1 = a.y + NH / 2;
  const x2 = b.x;
  const y2 = b.y + NH / 2;
  const mx = (x1 + x2) / 2;
  return `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
}

export default function StoryUseCaseFlows() {
  const [active, setActive] = useState(0);
  const reduceMotion = useReducedMotion() ?? false;
  // 第一次渲染（含 SSR）直接呈現終態；切換分頁後才播放長出來的動畫
  const [touched, setTouched] = useState(false);
  const reduce = reduceMotion || !touched;
  const cs = CASES[active];
  const byId = new Map(cs.nodes.map((n) => [n.id, n]));

  return (
    <div className="not-prose" style={{ width: "100%", display: "flex", flexDirection: "column", gap: 14, color: C.n700 }}>
      <div role="tablist" aria-label="使用情境" style={{ display: "flex", gap: 4, borderBottom: `1px solid ${C.n200}` }}>
        {CASES.map((c, i) => {
          const on = i === active;
          const Icon = c.icon;
          return (
            <button
              key={c.key}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => {
                setTouched(true);
                setActive(i);
              }}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "8px 14px",
                border: "none",
                borderBottom: `2px solid ${on ? C.navy : "transparent"}`,
                marginBottom: -1,
                background: "transparent",
                color: on ? C.navy : C.n500,
                fontSize: 14,
                fontWeight: on ? 600 : 400,
                cursor: "pointer",
              }}
            >
              <Icon size={15} />
              {c.label}
              <span
                style={{
                  fontSize: 11,
                  padding: "1px 7px",
                  borderRadius: 999,
                  border: `1px solid ${c.when === "現在" ? C.blue300 : C.n300}`,
                  color: c.when === "現在" ? C.navy : C.n500,
                  background: c.when === "現在" ? C.blue50 : C.n0,
                }}
              >
                {c.when}
              </span>
            </button>
          );
        })}
      </div>

      <p style={{ margin: 0, fontSize: 14, lineHeight: 1.7, minHeight: 48 }}>{cs.summary}</p>

      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`${cs.label}：錄製檔流向 ${cs.nodes.filter((n) => n.reader).map((n) => n.title).join("、")}`}>
        <defs>
          <marker id="story-ucf-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0 L10 5 L0 10 Z" fill={C.blue300} />
          </marker>
        </defs>
        <rect x="0.5" y="0.5" width={W - 1} height={H - 1} rx="6" fill={C.n0} stroke={C.n200} />
        {cs.edges.map((e, i) => {
          const a = byId.get(e.from) as NodeT;
          const b = byId.get(e.to) as NodeT;
          const d = edgePath(a, b);
          return (
            <g key={`${cs.key}-${e.from}-${e.to}`}>
              <motion.path
                d={d}
                fill="none"
                stroke={C.blue300}
                strokeWidth={1.5}
                markerEnd="url(#story-ucf-arrow)"
                initial={reduce ? false : { pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: reduce ? 0 : 0.4, ease: "easeOut", delay: reduce ? 0 : 0.15 * i }}
              />
              {e.label ? (
                <text x={b.x - 8} y={b.y + NH - 2} fontSize={12} fill={C.n500} textAnchor="end">
                  {e.label}
                </text>
              ) : null}
            </g>
          );
        })}
        {cs.nodes.map((n, i) => {
          const isRec = n.id === "rec";
          return (
            <motion.g
              key={`${cs.key}-${n.id}`}
              initial={reduce ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: reduce ? 0 : 0.3, ease: "easeOut", delay: reduce ? 0 : 0.08 * i }}
            >
              <rect
                x={n.x + 0.5}
                y={n.y + 0.5}
                width={NW - 1}
                height={NH - 1}
                rx={6}
                fill={isRec ? C.navy : n.reader ? C.blue50 : C.n0}
                stroke={isRec ? C.navy : n.reader ? C.blue300 : C.n300}
              />
              <text x={n.x + 12} y={n.y + 22} fontSize={15} fontWeight={600} fill={isRec ? C.n0 : C.n900}>
                {n.title}
              </text>
              <text x={n.x + 12} y={n.y + 40} fontSize={12} fill={isRec ? C.blue50 : C.n500}>
                {n.sub}
              </text>
            </motion.g>
          );
        })}
      </svg>
      <div style={{ fontSize: 12, color: C.n500 }}>深藍：錄製檔　淺藍：最後拿到紀錄的人或文件</div>
    </div>
  );
}
