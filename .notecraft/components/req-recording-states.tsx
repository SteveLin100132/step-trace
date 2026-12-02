import { useEffect, useState, type CSSProperties } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Circle, MousePointer2, Pause, RotateCcw, Square, Trash2 } from "lucide-react";

const C = {
  navy: "#1b4f9c",
  navySoft: "#eef4fb",
  navyLine: "#cfdcf0",
  gold: "#ed9b26",
  goldSoft: "#fdf4e6",
  goldText: "#a04f15",
  paused: "#c3cbd8",
  ink: "#161c28",
  ink2: "#262e3d",
  text: "#262e3d",
  sub: "#4f5b6e",
  muted: "#6c798e",
  faint: "#9aa6b8",
  line: "#cbd3df",
  hair: "#e1e6ee",
  red: "#c0392b",
  redSoft: "#fdecea",
  bg: "#ffffff",
};

type S = "idle" | "rec" | "paused" | "auto" | "pausedReplay" | "saved" | "discarded";
type NodeKey = "idle" | "rec" | "paused" | "auto" | "saved" | "discarded";

const NODE: Record<NodeKey, { x: number; y: number; label: string; sub: string }> = {
  idle: { x: 80, y: 150, label: "待命", sub: "還沒錄製" },
  rec: { x: 270, y: 150, label: "錄製中", sub: "金橘、時間在走" },
  paused: { x: 490, y: 66, label: "已暫停（手動）", sub: "灰色、時間停住" },
  auto: { x: 490, y: 234, label: "回放中（自動暫停）", sub: "回放目前錄製" },
  saved: { x: 750, y: 86, label: "已存檔", sub: "加進清單" },
  discarded: { x: 750, y: 214, label: "已捨棄", sub: "不存檔、全部刪掉" },
};
const NW = 150;
const NH = 50;

const EDGES: [NodeKey, NodeKey][] = [
  ["idle", "rec"],
  ["rec", "paused"],
  ["paused", "rec"],
  ["rec", "auto"],
  ["auto", "rec"],
  ["auto", "paused"],
  ["rec", "saved"],
  ["rec", "discarded"],
  ["paused", "saved"],
  ["paused", "discarded"],
  ["auto", "saved"],
  ["auto", "discarded"],
];

function nodeOf(s: S): NodeKey {
  return s === "pausedReplay" ? "paused" : s;
}

type Log = { t: number; tag: string; note?: string };
type Action = { label: string; to: S; logs?: { tag: string; note?: string }[]; note: string; kind?: "danger" | "primary" };

function actionsFor(s: S): Action[] {
  switch (s) {
    case "idle":
      return [
        {
          label: "開始錄製",
          to: "rec",
          kind: "primary",
          logs: [{ tag: "recording-start", note: "name、project、resumed、rrwebVersion、maskInputs（有填角色時加 role）" }, { tag: "page" }],
          note: "開始新的一段，不覆蓋之前的錄製；產生完整快照。",
        },
      ];
    case "rec":
      return [
        { label: "暫停", to: "paused", logs: [{ tag: "recording-stop" }], note: "手動暫停：寫 recording-stop，不新增事件種類；暫停的時間不算進長度。" },
        {
          label: "回放目前",
          to: "auto",
          logs: [{ tag: "recording-stop" }],
          note: "回放錄製中的那一段時自動暫停，也寫 recording-stop、不算長度、回放時跳過（2026-12-01 使用者選 A）。",
        },
        {
          label: "換頁",
          to: "rec",
          logs: [{ tag: "recording-start", note: "resumed: true，其他欄位沿用" }, { tag: "page" }],
          note: "同一分頁換頁、重新整理、換網域都接在同一段裡，重新產生完整快照。",
        },
        { label: "停止並存檔", to: "saved", kind: "primary", logs: [{ tag: "recording-stop" }], note: "停止後才加進清單。" },
        { label: "起始分頁被關掉", to: "saved", logs: [{ tag: "recording-stop" }], note: "自動停止錄製並存進清單。" },
        { label: "取消錄製", to: "discarded", kind: "danger", note: "確認後刪除這段錄製的中繼資料與所有事件。確認時錄製不中斷。" },
      ];
    case "auto":
      return [
        {
          label: "關掉回放",
          to: "rec",
          logs: [{ tag: "recording-start", note: "resumed: true" }],
          note: "沒有手動暫停時，維持原本「關掉回放就繼續錄」。",
        },
        { label: "暫停", to: "pausedReplay", note: "回放造成的暫停中按「暫停」就轉成手動暫停：關掉回放後維持暫停，按鈕變「繼續」。" },
        { label: "停止並存檔", to: "saved", kind: "primary", note: "暫停時可用：存成一個檔案。" },
        { label: "取消錄製", to: "discarded", kind: "danger", note: "回放目前錄製時也可以取消；取消後關掉回放不會再繼續錄。" },
      ];
    case "paused":
      return [
        {
          label: "繼續",
          to: "rec",
          kind: "primary",
          logs: [{ tag: "recording-start", note: "resumed: true，其他欄位沿用" }],
          note: "從當下畫面接著錄（重新拍完整快照），時間從暫停前接著算。",
        },
        { label: "回放目前", to: "pausedReplay", note: "手動暫停後再回放，關掉回放仍維持暫停，不自動繼續。" },
        { label: "換頁", to: "paused", note: "暫停中不錄任何事件；換頁、換分頁都不錄。暫停不會自動結束。" },
        { label: "停止並存檔", to: "saved", note: "暫停時可用：最後一樣存成一個檔案。" },
        { label: "取消錄製", to: "discarded", kind: "danger", note: "暫停時可用。" },
      ];
    case "pausedReplay":
      return [
        { label: "關掉回放", to: "paused", note: "手動暫停的狀態維持，不自動繼續。" },
        { label: "停止並存檔", to: "saved", note: "暫停時可用。" },
        { label: "取消錄製", to: "discarded", kind: "danger", note: "取消後關掉回放不會再繼續錄。" },
      ];
    default:
      return [{ label: "重新開始", to: "idle", note: "各介面回到待命畫面。" }];
  }
}

function fmt(t: number): string {
  const m = Math.floor(t / 60);
  const s = t % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function edgePoints(a: NodeKey, b: NodeKey): [number, number, number, number] {
  const A = NODE[a];
  const B = NODE[b];
  const dx = B.x - A.x;
  const dy = B.y - A.y;
  const clip = (sx: number, sy: number): number => {
    const tx = sx === 0 ? Infinity : NW / 2 / Math.abs(sx);
    const ty = sy === 0 ? Infinity : NH / 2 / Math.abs(sy);
    return Math.min(tx, ty);
  };
  // 雙向的邊稍微錯開
  const len = Math.hypot(dx, dy);
  const nx = (-dy / len) * 6;
  const ny = (dx / len) * 6;
  const k1 = clip(dx, dy);
  const k2 = clip(-dx, -dy);
  return [A.x + dx * k1 + nx, A.y + dy * k1 + ny, B.x - dx * k2 + nx, B.y - dy * k2 + ny];
}

export default function ReqRecordingStates() {
  const reduce = useReducedMotion() ?? false;
  const [s, setS] = useState<S>("idle");
  const [t, setT] = useState(0);
  const [logs, setLogs] = useState<Log[]>([]);
  const [note, setNote] = useState("按「開始錄製」開始一段新的錄製。");

  useEffect(() => {
    if (s !== "rec") return;
    const id = window.setInterval(() => setT((v) => v + 1), 1000);
    return () => window.clearInterval(id);
  }, [s]);

  const run = (a: Action) => {
    if (a.to === "idle") {
      setT(0);
      setLogs([]);
    } else if (a.logs) {
      const add = a.logs.map((l) => ({ t, tag: l.tag, note: l.note }));
      setLogs((v) => [...v, ...add]);
    }
    setS(a.to);
    setNote(a.note);
  };

  const cur = nodeOf(s);
  const acts = actionsFor(s);
  const reachable = new Set(acts.map((a) => nodeOf(a.to)));
  const isPausedLike = s === "paused" || s === "auto" || s === "pausedReplay";

  const board = (() => {
    if (s === "rec") return { color: C.gold, label: "錄製中" };
    if (isPausedLike) return { color: C.paused, label: "已暫停" };
    if (s === "saved") return { color: "#ffffff", label: "已存檔" };
    if (s === "discarded") return { color: C.faint, label: "已捨棄" };
    return { color: C.faint, label: "待命" };
  })();

  const btn = (kind?: "danger" | "primary"): CSSProperties => ({
    height: 32,
    padding: "0 12px",
    borderRadius: 6,
    fontSize: 13,
    cursor: "pointer",
    border: `1px solid ${kind === "primary" ? C.navy : kind === "danger" ? "#e8b4ae" : C.line}`,
    background: kind === "primary" ? C.navy : kind === "danger" ? C.redSoft : C.bg,
    color: kind === "primary" ? "#fff" : kind === "danger" ? C.red : C.text,
  });

  return (
    <div className="not-prose" style={{ width: "100%", display: "flex", flexDirection: "column", gap: 14 }}>
      <svg
        viewBox="0 0 860 300"
        width="100%"
        role="img"
        aria-label={`錄製狀態圖，目前在「${NODE[cur].label}」。狀態有待命、錄製中、已暫停（手動）、回放中（自動暫停）、已存檔、已捨棄。`}
        style={{ display: "block" }}
      >
        <rect x={0.5} y={0.5} width={859} height={299} fill={C.bg} stroke={C.hair} />
        <defs>
          <marker id="req-rs-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0 L10 5 L0 10 z" fill={C.navy} />
          </marker>
          <marker id="req-rs-arrow-dim" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0 L10 5 L0 10 z" fill={C.line} />
          </marker>
        </defs>
        {EDGES.map(([a, b]) => {
          const live = a === cur && reachable.has(b);
          const [x1, y1, x2, y2] = edgePoints(a, b);
          return (
            <line
              key={`${a}-${b}`}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={live ? C.navy : C.hair}
              strokeWidth={live ? 2 : 1.25}
              markerEnd={live ? "url(#req-rs-arrow)" : "url(#req-rs-arrow-dim)"}
            />
          );
        })}
        {(Object.keys(NODE) as NodeKey[]).map((k) => {
          const n = NODE[k];
          const active = k === cur;
          const isRec = k === "rec";
          const fill = active ? (isRec ? C.gold : k === "discarded" ? C.red : C.navy) : C.bg;
          const stroke = active ? fill : reachable.has(k) ? C.navy : C.line;
          return (
            <g key={k}>
              <motion.rect
                x={n.x - NW / 2}
                y={n.y - NH / 2}
                width={NW}
                height={NH}
                rx={NH / 2}
                initial={false}
                animate={{ fill, stroke }}
                transition={{ duration: reduce ? 0 : 0.25, ease: "easeOut" }}
                strokeWidth={1.5}
                strokeDasharray={reachable.has(k) && !active ? "4 3" : undefined}
              />
              <text x={n.x} y={n.y - 2} textAnchor="middle" fontSize={13} fontWeight={600} fill={active ? "#fff" : C.text}>
                {n.label}
              </text>
              <text x={n.x} y={n.y + 14} textAnchor="middle" fontSize={10} fill={active ? "rgba(255,255,255,0.85)" : C.muted}>
                {n.sub}
              </text>
            </g>
          );
        })}
        {s === "pausedReplay" ? (
          <g>
            <rect x={NODE.paused.x + 40} y={NODE.paused.y - 40} width={64} height={18} rx={9} fill={C.navySoft} stroke={C.navyLine} />
            <text x={NODE.paused.x + 72} y={NODE.paused.y - 27} textAnchor="middle" fontSize={10} fill={C.navy}>
              回放中
            </text>
          </g>
        ) : null}
        <text x={20} y={290} fontSize={10} fill={C.faint}>
          實線箭頭：目前可以走的動作；已存檔、已捨棄後按「重新開始」回到待命
        </text>
      </svg>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 16 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div
            style={{
              background: C.ink,
              color: "#fff",
              borderRadius: 8,
              padding: "12px 14px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {isPausedLike ? (
                <Pause size={14} color={board.color} />
              ) : s === "rec" ? (
                <Circle size={12} fill={board.color} color={board.color} />
              ) : s === "discarded" ? (
                <Trash2 size={14} color={board.color} />
              ) : (
                <Square size={12} color={board.color} />
              )}
              <span style={{ fontSize: 13, color: board.color }}>{board.label}</span>
            </div>
            <span style={{ fontSize: 22, fontWeight: 600, color: board.color, fontVariantNumeric: "tabular-nums" }}>{fmt(t)}</span>
          </div>
          <div style={{ display: "flex", gap: 12, fontSize: 12, color: C.sub, alignItems: "center" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              工具列圖示
              <MousePointer2 size={14} color={s === "rec" ? C.gold : C.faint} fill={s === "rec" ? C.gold : "#fff"} />
              {s === "rec" ? "金橘" : "平常的白色游標"}
            </span>
            <span>錄製長度不含暫停</span>
          </div>
          <div role="group" aria-label="可用的動作" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {acts.map((a) => (
              <button key={a.label} type="button" style={btn(a.kind)} onClick={() => run(a)}>
                {a.label === "重新開始" ? <RotateCcw size={13} style={{ marginRight: 4, verticalAlign: -2 }} /> : null}
                {a.label}
              </button>
            ))}
          </div>
          <div aria-live="polite" style={{ fontSize: 13, lineHeight: 1.7, color: C.text, minHeight: 66 }}>
            {note}
          </div>
        </div>

        <div style={{ border: `1px solid ${C.hair}`, borderRadius: 8, padding: "10px 12px", minHeight: 200 }}>
          <div style={{ fontSize: 12, color: C.muted, marginBottom: 8 }}>
            寫進錄製檔的自訂事件（只列 recording-start／recording-stop／page）
          </div>
          {logs.length === 0 ? (
            <div style={{ fontSize: 12, color: C.faint }}>還沒有事件</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              {logs.map((l, k) => (
                <div
                  key={k}
                  style={{
                    display: "flex",
                    gap: 8,
                    fontSize: 12,
                    alignItems: "baseline",
                    textDecoration: s === "discarded" ? "line-through" : "none",
                    color: s === "discarded" ? C.faint : C.text,
                  }}
                >
                  <span style={{ fontVariantNumeric: "tabular-nums", color: C.muted, width: 40 }}>{fmt(l.t)}</span>
                  <code
                    style={{
                      padding: "1px 6px",
                      borderRadius: 4,
                      background: l.tag === "page" ? C.navySoft : C.goldSoft,
                      color: l.tag === "page" ? C.navy : C.goldText,
                    }}
                  >
                    {l.tag}
                  </code>
                  {l.note ? <span style={{ color: s === "discarded" ? C.faint : C.muted }}>{l.note}</span> : null}
                </div>
              ))}
            </div>
          )}
          {s === "discarded" ? (
            <div style={{ marginTop: 10, fontSize: 12, color: C.red }}>
              中繼資料與所有事件（含跨分頁、iframe、還在暫存的事件）都刪除，清單與容量不會留下這段。
            </div>
          ) : null}
          {s === "saved" ? (
            <div style={{ marginTop: 10, fontSize: 12, color: C.navy }}>停停走走的整段存成一個檔案。</div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
