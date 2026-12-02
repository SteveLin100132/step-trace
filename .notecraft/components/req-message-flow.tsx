import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from "lucide-react";

const C = {
  navy: "#1b4f9c",
  navySoft: "#eef4fb",
  navyMid: "#4d84cb",
  gold: "#ed9b26",
  goldSoft: "#fdf4e6",
  ink: "#161c28",
  text: "#262e3d",
  sub: "#4f5b6e",
  muted: "#6c798e",
  faint: "#9aa6b8",
  line: "#cbd3df",
  hair: "#e1e6ee",
  bg: "#ffffff",
};

type NodeId = "page" | "cs" | "sw" | "db" | "ui";
type Box = { x: number; y: number; w: number; h: number };

const BOX: Record<NodeId, Box> = {
  page: { x: 20, y: 24, w: 200, h: 252 },
  cs: { x: 262, y: 150, w: 124, h: 70 },
  sw: { x: 428, y: 150, w: 156, h: 70 },
  db: { x: 666, y: 150, w: 214, h: 70 },
  ui: { x: 428, y: 24, w: 452, h: 80 },
};

type EdgeId = "ui-sw" | "sw-cs" | "cs-page" | "page-cs" | "cs-sw" | "sw-db" | "db-ui";
type Pt = [number, number];
const EDGE: Record<EdgeId, [Pt, Pt]> = {
  "ui-sw": [[506, 104], [506, 150]],
  "sw-cs": [[428, 176], [386, 176]],
  "cs-page": [[262, 176], [220, 176]],
  "page-cs": [[220, 198], [262, 198]],
  "cs-sw": [[386, 198], [428, 198]],
  "sw-db": [[584, 185], [666, 185]],
  "db-ui": [[773, 150], [773, 104]],
};

type Step = {
  title: string;
  nodes: NodeId[];
  edges: EdgeId[];
  desc: string;
  events: string[];
};

const STEPS: Step[] = [
  {
    title: "開始錄製",
    nodes: ["ui", "sw"],
    edges: ["ui-sw"],
    desc: "在 side panel 或工具列小選單輸入操作情境名稱（必填）、角色（選填）、遮罩選項，按「開始錄製」。用 chrome.tabs 的 tabId 記下起始分頁，只錄這個分頁。",
    events: [],
  },
  {
    title: "注入並開始錄製",
    nodes: ["sw", "cs", "page"],
    edges: ["sw-cs", "cs-page"],
    desc: "content script 在起始分頁啟動 rrweb；跨網域 iframe 要在所有 frame 注入並開啟 recordCrossOriginIframes。產生完整快照，寫一筆 recording-start 和一筆 page。密碼一律遮罩。",
    events: ["recording-start", "page"],
  },
  {
    title: "網頁操作與橋接",
    nodes: ["page", "cs"],
    edges: ["page-cs"],
    desc: "rrweb 錄下畫面變化與操作。網頁也可以用 window.postMessage 送出 role、scenario、action、reset、page；content script 只收白名單 tag，payload 序列化後限 10 KB。",
    events: ["role", "scenario", "action", "reset", "page"],
  },
  {
    title: "批次寫入",
    nodes: ["cs", "sw", "db"],
    edges: ["cs-sw", "sw-db"],
    desc: "事件先放在記憶體，每 1 秒批次寫進擴充功能自己的 IndexedDB，不存在各網站的 storage 裡。分頁要隱藏時先寫一次；關閉或重新整理時同步暫存，下次載入再補寫。MV3 service worker 會被休眠，錄製中的狀態另外存一份。",
    events: [],
  },
  {
    title: "換頁接續",
    nodes: ["sw", "cs", "page"],
    edges: ["sw-cs", "cs-page"],
    desc: "同一個分頁裡換頁、重新整理、換網域，都接在同一段錄製裡：每載入一個新頁面就重新開始錄製，產生新的完整快照。其他分頁一律不錄。",
    events: ["recording-start（resumed: true）", "page"],
  },
  {
    title: "停止並存檔",
    nodes: ["ui", "sw", "db"],
    edges: ["ui-sw", "sw-db"],
    desc: "按「停止並存檔」（起始分頁被關掉時也會自動停止），寫 recording-stop，停止後才加進清單。中繼資料存在 recordings，事件存在 events（用 recordingId 建索引）。",
    events: ["recording-stop"],
  },
  {
    title: "回放",
    nodes: ["db", "ui"],
    edges: ["db-ui"],
    desc: "從 IndexedDB 讀出事件，在獨立小視窗或網頁上回放。回放錄製中的那一段時先暫停錄製。side panel、小選單、小視窗都不在被錄網頁的 DOM 裡，不會被錄進去。",
    events: [],
  },
];

function NodeBox({ id, active, children }: { id: NodeId; active: boolean; children?: ReactNode }) {
  const b = BOX[id];
  return (
    <g>
      <rect
        x={b.x}
        y={b.y}
        width={b.w}
        height={b.h}
        rx={8}
        fill={active ? C.navySoft : C.bg}
        stroke={active ? C.navy : C.line}
        strokeWidth={active ? 1.75 : 1}
        style={{ transition: "all 240ms ease-out" }}
      />
      {children}
    </g>
  );
}

function Label({ x, y, title, sub, active }: { x: number; y: number; title: string; sub?: string; active: boolean }) {
  return (
    <g>
      <text x={x} y={y} textAnchor="middle" fontSize={14} fontWeight={600} fill={active ? C.navy : C.text}>
        {title}
      </text>
      {sub ? (
        <text x={x} y={y + 18} textAnchor="middle" fontSize={11} fill={C.muted}>
          {sub}
        </text>
      ) : null}
    </g>
  );
}

function Edge({ id, active, reduce }: { id: EdgeId; active: boolean; reduce: boolean }) {
  const [[x1, y1], [x2, y2]] = EDGE[id];
  const color = active ? C.navy : C.hair;
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const ah = 7;
  const p1 = `${x2},${y2}`;
  const p2 = `${x2 - ah * Math.cos(ang - 0.5)},${y2 - ah * Math.sin(ang - 0.5)}`;
  const p3 = `${x2 - ah * Math.cos(ang + 0.5)},${y2 - ah * Math.sin(ang + 0.5)}`;
  return (
    <g>
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={active ? 2 : 1.25} />
      <polygon points={`${p1} ${p2} ${p3}`} fill={color} />
      {active ? (
        reduce ? (
          <circle cx={(x1 + x2) / 2} cy={(y1 + y2) / 2} r={4.5} fill={C.gold} />
        ) : (
          <motion.circle
            r={4.5}
            fill={C.gold}
            initial={{ cx: x1, cy: y1 }}
            animate={{ cx: [x1, x2], cy: [y1, y2] }}
            transition={{ duration: 1.1, repeat: Infinity, ease: "easeInOut" }}
          />
        )
      ) : null}
    </g>
  );
}

export default function ReqMessageFlow() {
  const reduce = useReducedMotion() ?? false;
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);
  const step = STEPS[i];
  const on = (n: NodeId) => step.nodes.includes(n);

  useEffect(() => {
    if (!playing) return;
    const t = window.setInterval(() => {
      setI((v) => {
        if (v >= STEPS.length - 1) {
          setPlaying(false);
          return v;
        }
        return v + 1;
      });
    }, 3600);
    return () => window.clearInterval(t);
  }, [playing]);

  const go = (d: number) => {
    setPlaying(false);
    setI((v) => Math.min(STEPS.length - 1, Math.max(0, v + d)));
  };

  const btn: CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    height: 32,
    padding: "0 12px",
    borderRadius: 6,
    border: `1px solid ${C.line}`,
    background: C.bg,
    color: C.text,
    fontSize: 13,
    cursor: "pointer",
  };

  return (
    <div className="not-prose" style={{ width: "100%", display: "flex", flexDirection: "column", gap: 14 }}>
      <div role="group" aria-label="選擇步驟" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {STEPS.map((s, k) => (
          <button
            key={s.title}
            type="button"
            onClick={() => {
              setPlaying(false);
              setI(k);
            }}
            aria-pressed={k === i}
            style={{
              ...btn,
              height: 28,
              padding: "0 10px",
              fontSize: 12,
              background: k === i ? C.navy : k < i ? C.navySoft : C.bg,
              color: k === i ? "#fff" : k < i ? C.navy : C.sub,
              borderColor: k === i ? C.navy : k < i ? "#cfdcf0" : C.line,
            }}
          >
            {k + 1}. {s.title}
          </button>
        ))}
      </div>

      <svg
        viewBox="0 0 900 300"
        width="100%"
        role="img"
        aria-label={`錄製資料流第 ${i + 1} 步：${step.title}。左邊是被錄的網頁，經 content script、service worker 寫進擴充功能的 IndexedDB，上方是 side panel、工具列小選單、獨立小視窗。`}
        style={{ display: "block" }}
      >
        <rect x={0.5} y={0.5} width={899} height={299} fill={C.bg} stroke={C.hair} />

        {/* 被錄的網頁 */}
        <NodeBox id="page" active={on("page")}>
          <Label x={120} y={52} title="被錄的網頁" sub="起始分頁 · 所有 frame" active={on("page")} />
          <rect x={40} y={86} width={160} height={58} rx={6} fill="none" stroke={C.line} />
          <text x={120} y={110} textAnchor="middle" fontSize={12} fill={C.sub}>
            rrweb record
          </text>
          <text x={120} y={128} textAnchor="middle" fontSize={11} fill={C.muted}>
            完整快照＋增量事件
          </text>
          <rect x={40} y={158} width={160} height={34} rx={6} fill="none" stroke={C.line} strokeDasharray="4 3" />
          <text x={120} y={180} textAnchor="middle" fontSize={11} fill={C.muted}>
            window.postMessage 橋接
          </text>
          <rect x={56} y={222} width={128} height={30} rx={15} fill={C.bg} stroke={C.gold} />
          <circle cx={74} cy={237} r={4} fill={C.gold} />
          <text x={128} y={241} textAnchor="middle" fontSize={11} fill={C.text}>
            浮動膠囊
          </text>
          <text x={120} y={268} textAnchor="middle" fontSize={10} fill={C.muted}>
            Shadow DOM＋rr-block
          </text>
        </NodeBox>

        <NodeBox id="cs" active={on("cs")}>
          <Label x={324} y={182} title="content script" active={on("cs")} />
        </NodeBox>

        <NodeBox id="sw" active={on("sw")}>
          <Label x={506} y={178} title="service worker" sub="MV3，會被休眠" active={on("sw")} />
        </NodeBox>

        <NodeBox id="db" active={on("db")}>
          <Label x={773} y={174} title="擴充功能 IndexedDB" active={on("db")} />
          <text x={773} y={200} textAnchor="middle" fontSize={11} fill={C.muted}>
            recordings（中繼資料）· events
          </text>
        </NodeBox>

        {/* 擴充功能頁面 */}
        <NodeBox id="ui" active={on("ui")} />
        <text x={444} y={44} fontSize={12} fontWeight={600} fill={on("ui") ? C.navy : C.text}>
          擴充功能介面（不在被錄網頁的 DOM 裡）
        </text>
        {[
          { x: 444, label: "side panel" },
          { x: 590, label: "工具列小選單" },
          { x: 736, label: "獨立小視窗" },
        ].map((u) => (
          <g key={u.label}>
            <rect x={u.x} y={56} width={132} height={34} rx={6} fill={C.bg} stroke={on("ui") ? C.navyMid : C.line} />
            <text x={u.x + 66} y={77} textAnchor="middle" fontSize={12} fill={C.sub}>
              {u.label}
            </text>
          </g>
        ))}

        {(Object.keys(EDGE) as EdgeId[]).map((e) => (
          <Edge key={e} id={e} active={step.edges.includes(e)} reduce={reduce} />
        ))}

        <text x={20} y={294} fontSize={10} fill={C.faint}>
          只錄起始分頁；其他分頁、起始分頁開出來的新分頁都不錄
        </text>
      </svg>

      <div
        aria-live="polite"
        style={{
          minHeight: 118,
          borderLeft: `3px solid ${C.navy}`,
          padding: "4px 0 4px 14px",
          display: "flex",
          flexDirection: "column",
          gap: 8,
        }}
      >
        <div style={{ fontSize: 15, fontWeight: 600, color: C.navy }}>
          {i + 1} / {STEPS.length}　{step.title}
        </div>
        <div style={{ fontSize: 14, lineHeight: 1.7, color: C.text }}>{step.desc}</div>
        {step.events.length ? (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
            <span style={{ fontSize: 12, color: C.muted }}>寫入的自訂事件</span>
            {step.events.map((ev) => (
              <code
                key={ev}
                style={{
                  fontSize: 12,
                  padding: "2px 8px",
                  borderRadius: 4,
                  background: C.goldSoft,
                  color: "#a04f15",
                  border: "1px solid #f6cd86",
                }}
              >
                {ev}
              </code>
            ))}
          </div>
        ) : null}
      </div>

      <div role="group" aria-label="播放控制" style={{ display: "flex", gap: 8 }}>
        <button type="button" style={btn} onClick={() => go(-1)} disabled={i === 0} aria-label="上一步">
          <ChevronLeft size={16} /> 上一步
        </button>
        <button
          type="button"
          style={{ ...btn, background: C.navy, color: "#fff", borderColor: C.navy }}
          onClick={() => {
            if (i >= STEPS.length - 1) setI(0);
            setPlaying((p) => !p);
          }}
          aria-label={playing ? "暫停" : "播放"}
        >
          {playing ? <Pause size={16} /> : <Play size={16} />} {playing ? "暫停" : "播放一次錄製"}
        </button>
        <button type="button" style={btn} onClick={() => go(1)} disabled={i === STEPS.length - 1} aria-label="下一步">
          下一步 <ChevronRight size={16} />
        </button>
        <button
          type="button"
          style={btn}
          onClick={() => {
            setPlaying(false);
            setI(0);
          }}
          aria-label="從頭開始"
        >
          <RotateCcw size={16} />
        </button>
      </div>
    </div>
  );
}
