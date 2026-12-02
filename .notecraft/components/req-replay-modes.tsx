import { useEffect, useRef, useState, type CSSProperties } from "react";
import { motion, useReducedMotion } from "motion/react";
import { AppWindow, ChevronDown, LogOut, MonitorPlay, Pause, Pin, Play } from "lucide-react";

const C = {
  navy: "#1b4f9c",
  navyDeep: "#163f7d",
  navySoft: "#eef4fb",
  navyMid: "#4d84cb",
  gold: "#ed9b26",
  board: "#161c28",
  board2: "#262e3d",
  text: "#262e3d",
  sub: "#4f5b6e",
  muted: "#6c798e",
  faint: "#9aa6b8",
  line: "#cbd3df",
  hair: "#e1e6ee",
  soft: "#eef1f6",
  bg: "#ffffff",
  warnSoft: "#fdf4e6",
  warnText: "#a04f15",
};

type Mode = "window" | "page";
const TOTAL = 180;
// 示意用的計時點（時間為假設值）
const MARKS = [
  { t: 0, label: "page" },
  { t: 42, label: "action" },
  { t: 88, label: "role" },
  { t: 131, label: "page" },
];
const SPEEDS = [1, 2, 4] as const;

function fmt(t: number): string {
  const s = Math.floor(t);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** 回放內容：一張簡化的網頁，游標隨時間移動 */
function ReplayContent({ x, y, w, h, t, reduce }: { x: number; y: number; w: number; h: number; t: number; reduce: boolean }) {
  const p = t / TOTAL;
  const cx = x + w * (0.15 + 0.7 * (0.5 + 0.5 * Math.sin(p * Math.PI * 3)));
  const cy = y + h * (0.3 + 0.45 * p);
  const nearClick = MARKS.some((m) => m.t > 0 && Math.abs(m.t - t) < 3);
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill={C.bg} />
      <rect x={x + w * 0.06} y={y + h * 0.1} width={w * 0.4} height={h * 0.06} rx={2} fill={C.hair} />
      <rect x={x + w * 0.06} y={y + h * 0.22} width={w * 0.7} height={h * 0.04} rx={2} fill={C.soft} />
      <rect x={x + w * 0.06} y={y + h * 0.3} width={w * 0.62} height={h * 0.04} rx={2} fill={C.soft} />
      <rect x={x + w * 0.06} y={y + h * 0.42} width={w * 0.38} height={h * 0.3} rx={4} fill="none" stroke={C.hair} />
      <rect x={x + w * 0.5} y={y + h * 0.42} width={w * 0.38} height={h * 0.3} rx={4} fill="none" stroke={C.hair} />
      {nearClick ? (
        reduce ? (
          <circle cx={cx} cy={cy} r={10} fill="none" stroke={C.navyMid} strokeWidth={2} />
        ) : (
          <motion.circle
            cx={cx}
            cy={cy}
            fill="none"
            stroke={C.navyMid}
            strokeWidth={2}
            initial={{ r: 2, opacity: 1 }}
            animate={{ r: 16, opacity: 0 }}
            transition={{ duration: 0.7, repeat: Infinity }}
          />
        )
      ) : null}
      <path d={`M${cx} ${cy} l0 13 l3.5 -3.5 l3 6 l2 -1 l-3 -6 l5 0 z`} fill={C.board} stroke="#fff" strokeWidth={0.8} />
    </g>
  );
}

function Progress({ x, y, w, t, color, track }: { x: number; y: number; w: number; t: number; color: string; track: string }) {
  return (
    <g>
      <rect x={x} y={y - 2} width={w} height={4} rx={2} fill={track} />
      <rect x={x} y={y - 2} width={(w * t) / TOTAL} height={4} rx={2} fill={color} />
      {MARKS.map((m, i) => (
        <circle key={i} cx={x + (w * m.t) / TOTAL} cy={y} r={3} fill={m.label === "page" ? C.navyMid : C.gold} />
      ))}
    </g>
  );
}

export default function ReqReplayModes() {
  const reduce = useReducedMotion() ?? false;
  const [pref, setPref] = useState<Mode>("window");
  const [blocked, setBlocked] = useState(false);
  const [t, setT] = useState(30);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [collapsed, setCollapsed] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [hover, setHover] = useState(false);
  const timer = useRef<number | null>(null);

  const mode: Mode = pref === "page" && blocked ? "window" : pref;
  const fellBack = pref === "page" && blocked;

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setT((v) => {
        const n = v + 0.25 * speed;
        if (n >= TOTAL) {
          setPlaying(false);
          return TOTAL;
        }
        return n;
      });
    }, 250);
    return () => window.clearInterval(id);
  }, [playing, speed]);

  // 播放中、滑鼠離開控制列 2 秒後自動收起；暫停或固定時不收
  useEffect(() => {
    if (timer.current) window.clearTimeout(timer.current);
    if (mode !== "page" || !playing || pinned || hover || collapsed) return;
    timer.current = window.setTimeout(() => setCollapsed(true), 2000);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [mode, playing, pinned, hover, collapsed]);

  const btn = (on: boolean): CSSProperties => ({
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    height: 30,
    padding: "0 12px",
    fontSize: 13,
    cursor: "pointer",
    border: `1px solid ${on ? C.navy : C.line}`,
    background: on ? C.navy : C.bg,
    color: on ? "#fff" : C.text,
  });

  const rows: [string, string][] =
    mode === "window"
      ? [
          ["在哪裡", "獨立小視窗回放頁：沒有分頁列和網址列，預設約 1100×720，同時只有一個。"],
          ["畫面大小", "播放器依畫面大小等比縮放。"],
          ["回放中切換", "頂部「改在網頁上播」，從目前的時間點接著播，速度跟著帶過去。"],
          ["錄製中", "回放錄製中的那一段時先暫停錄製，結束或離開後繼續。"],
        ]
      : [
          ["在哪裡", "蓋滿目前分頁：content script 注入，Shadow DOM 裡、外層加 rr-block，不會被錄進去。"],
          ["畫面大小", "以 1:1 播放；錄製時的視窗大小和目前不同時，等比縮放並置中，周圍留邊。"],
          ["回放中切換", "控制列「改用小視窗」，從目前的時間點接著播，速度跟著帶過去。"],
          ["錄製中", "先暫停錄製；在被錄的分頁上回放時浮動膠囊暫時隱藏，離開後恢復。"],
          ["離開", "「離開回放」或 Esc，回到原本的網頁，網頁狀態不受影響。"],
        ];

  // 場景座標
  const B = { x: 20, y: 16, w: 600, h: 318 };
  const PAGE = { x: B.x, y: B.y + 58, w: B.w, h: B.h - 58 };

  return (
    <div className="not-prose" style={{ width: "100%", display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center" }}>
        <div role="group" aria-label="回放方式" style={{ display: "inline-flex" }}>
          <button
            type="button"
            aria-pressed={pref === "window"}
            style={{ ...btn(pref === "window"), borderRadius: "6px 0 0 6px" }}
            onClick={() => setPref("window")}
          >
            <AppWindow size={14} /> 小視窗
          </button>
          <button
            type="button"
            aria-pressed={pref === "page"}
            style={{ ...btn(pref === "page"), borderRadius: "0 6px 6px 0", marginLeft: -1 }}
            onClick={() => {
              setPref("page");
              setCollapsed(false);
            }}
          >
            <MonitorPlay size={14} /> 網頁上
          </button>
        </div>
        <div role="group" aria-label="播放速度" style={{ display: "inline-flex", gap: 4 }}>
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={speed === s}
              style={{ ...btn(speed === s), borderRadius: 6, padding: "0 10px" }}
              onClick={() => setSpeed(s)}
            >
              {s}×
            </button>
          ))}
        </div>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, color: C.sub, cursor: "pointer" }}>
          <input type="checkbox" checked={blocked} onChange={(e) => setBlocked(e.target.checked)} />
          目前分頁是 chrome:// 頁面
        </label>
      </div>

      <svg
        viewBox="0 0 860 350"
        width="100%"
        role="img"
        aria-label={
          mode === "window"
            ? "小視窗模式：主瀏覽器在後方維持原本的網頁，前方一個沒有分頁列和網址列的獨立小視窗在播放錄製。"
            : "網頁上模式：播放器蓋滿目前分頁，外圍海軍藍細框，頂部標籤提醒正在回放、不能操作，底部是墨色控制列。"
        }
        style={{ display: "block" }}
      >
        <rect x={0.5} y={0.5} width={859} height={349} fill={C.bg} stroke={C.hair} />

        {/* 主瀏覽器 */}
        <rect x={B.x} y={B.y} width={B.w} height={B.h} rx={8} fill={C.bg} stroke={C.faint} strokeWidth={1.25} />
        <path d={`M${B.x} ${B.y + 8} a8 8 0 0 1 8 -8 h${B.w - 16} a8 8 0 0 1 8 8 v22 h-${B.w} z`} fill={C.soft} />
        <rect x={B.x + 14} y={B.y + 8} width={120} height={22} rx={4} fill={C.bg} stroke={C.line} />
        <text x={B.x + 24} y={B.y + 23} fontSize={11} fill={C.sub}>
          {blocked ? "chrome://settings" : "目前分頁"}
        </text>
        <rect x={B.x} y={B.y + 30} width={B.w} height={28} fill={C.bg} stroke={C.hair} />
        <rect x={B.x + 12} y={B.y + 36} width={B.w - 60} height={16} rx={8} fill={C.soft} />

        {mode === "window" ? (
          <g>
            {/* 原本的網頁維持不動 */}
            <ReplayContent x={PAGE.x + 1} y={PAGE.y} w={PAGE.w - 2} h={PAGE.h - 2} t={0} reduce />
            {/* 獨立小視窗 */}
            <g>
              <rect x={300} y={70} width={544} height={268} rx={8} fill={C.bg} stroke={C.text} strokeWidth={1.25} />
              <path d="M300 78 a8 8 0 0 1 8 -8 h528 a8 8 0 0 1 8 8 v14 h-544 z" fill={C.soft} />
              <text x={316} y={86} fontSize={10} fill={C.muted}>
                獨立小視窗 · #replay
              </text>
              <text x={316} y={112} fontSize={11} fill={C.navy}>
                ← 全部錄製
              </text>
              <rect x={700} y={100} width={130} height={20} rx={4} fill={C.bg} stroke={C.navy} />
              <text x={765} y={114} textAnchor="middle" fontSize={11} fill={C.navy}>
                改在網頁上播
              </text>
              <rect x={316} y={128} width={392} height={170} rx={4} fill={C.board} />
              {/* 等比縮放的回放畫面 */}
              <rect x={336} y={136} width={352} height={154} fill={C.bg} />
              <ReplayContent x={336} y={136} w={352} h={154} t={t} reduce={reduce} />
              <Progress x={316} y={314} w={392} t={t} color={C.navy} track={C.hair} />
              <text x={316} y={332} fontSize={11} fill={C.sub} style={{ fontVariantNumeric: "tabular-nums" }}>
                {fmt(t)} / {fmt(TOTAL)} · {speed}×
              </text>
              <text x={722} y={142} fontSize={11} fontWeight={600} fill={C.text}>
                計時點
              </text>
              {MARKS.map((m, i) => (
                <g key={i}>
                  <circle cx={728} cy={162 + i * 24} r={3.5} fill={m.label === "page" ? C.navyMid : C.gold} />
                  <text x={738} y={166 + i * 24} fontSize={11} fill={t >= m.t ? C.text : C.faint}>
                    {fmt(m.t)} {m.label}
                  </text>
                </g>
              ))}
            </g>
          </g>
        ) : (
          <g>
            <ReplayContent x={PAGE.x + 1} y={PAGE.y} w={PAGE.w - 2} h={PAGE.h - 2} t={t} reduce={reduce} />
            {/* 海軍藍細框與頂部標籤 */}
            <rect x={PAGE.x + 2} y={PAGE.y + 1} width={PAGE.w - 4} height={PAGE.h - 4} fill="none" stroke={C.navy} strokeWidth={2} />
            <path d={`M${B.x + 170} ${PAGE.y + 1} h260 v14 a8 8 0 0 1 -8 8 h-244 a8 8 0 0 1 -8 -8 z`} fill={C.navy} />
            <text x={B.x + 300} y={PAGE.y + 16} textAnchor="middle" fontSize={11} fill="#fff">
              StepTrace 回放中 · 不能操作這個畫面
            </text>
            {collapsed ? (
              <g style={{ cursor: "pointer" }} onClick={() => setCollapsed(false)} onMouseEnter={() => setCollapsed(false)}>
                <path d={`M${B.x + 220} ${B.y + B.h - 2} v-16 a8 8 0 0 1 8 -8 h144 a8 8 0 0 1 8 8 v16 z`} fill={C.navy} />
                <text x={B.x + 236} y={B.y + B.h - 9} fontSize={11} fill="#fff" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {fmt(t)}
                </text>
                <rect x={B.x + 282} y={B.y + B.h - 14} width={90} height={3} rx={1.5} fill="rgba(255,255,255,0.3)" />
                <rect x={B.x + 282} y={B.y + B.h - 14} width={(90 * t) / TOTAL} height={3} rx={1.5} fill="#fff" />
              </g>
            ) : (
              <g onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
                <rect x={B.x + 2} y={B.y + B.h - 44} width={B.w - 4} height={42} fill={C.board} />
                {playing ? (
                  <g fill="#fff">
                    <rect x={B.x + 18} y={B.y + B.h - 30} width={4} height={14} />
                    <rect x={B.x + 26} y={B.y + B.h - 30} width={4} height={14} />
                  </g>
                ) : (
                  <polygon points={`${B.x + 18},${B.y + B.h - 31} ${B.x + 18},${B.y + B.h - 15} ${B.x + 31},${B.y + B.h - 23}`} fill="#fff" />
                )}
                <text x={B.x + 42} y={B.y + B.h - 19} fontSize={12} fill={C.gold} style={{ fontVariantNumeric: "tabular-nums" }}>
                  {fmt(t)}
                </text>
                <Progress x={B.x + 90} y={B.y + B.h - 23} w={210} t={t} color="#fff" track={C.board2} />
                <text x={B.x + 312} y={B.y + B.h - 19} fontSize={11} fill="#fff">
                  {speed}×　計時點　改用小視窗
                </text>
                <text x={B.x + 470} y={B.y + B.h - 19} fontSize={11} fill={pinned ? C.gold : "rgba(255,255,255,0.75)"}>
                  固定
                </text>
                <text x={B.x + 506} y={B.y + B.h - 19} fontSize={11} fill="rgba(255,255,255,0.75)">
                  收起
                </text>
                <text x={B.x + 544} y={B.y + B.h - 19} fontSize={11} fill="#fff">
                  離開
                </text>
              </g>
            )}
            <text x={640} y={60} fontSize={12} fontWeight={600} fill={C.navy}>
              網頁上回放
            </text>
            <text x={640} y={80} fontSize={11} fill={C.sub}>
              看起來像網頁自己在動：
            </text>
            <text x={640} y={98} fontSize={11} fill={C.sub}>
              游標、點擊漣漪、輸入、換頁、
            </text>
            <text x={640} y={116} fontSize={11} fill={C.sub}>
              事件提示都直接出現在畫面上
            </text>
            <text x={640} y={150} fontSize={11} fill={C.muted}>
              控制列：{collapsed ? "已收起（海軍藍小標籤）" : "展開（墨色）"}
            </text>
            <text x={640} y={168} fontSize={11} fill={C.muted}>
              固定：{pinned ? "開（不自動收起）" : "關（播放中 2 秒後收起）"}
            </text>
          </g>
        )}
      </svg>

      <div role="group" aria-label="播放控制" style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <button
          type="button"
          style={{ ...btn(true), borderRadius: 6 }}
          onClick={() => {
            if (t >= TOTAL) setT(0);
            setPlaying((p) => !p);
          }}
          aria-label={playing ? "暫停" : "播放"}
        >
          {playing ? <Pause size={14} /> : <Play size={14} />} {playing ? "暫停" : "播放"}
        </button>
        <input
          type="range"
          min={0}
          max={TOTAL}
          step={1}
          value={Math.floor(t)}
          onChange={(e) => setT(Number(e.target.value))}
          aria-label="回放時間"
          style={{ flex: "1 1 200px", accentColor: C.navy }}
        />
        <span style={{ fontSize: 13, color: C.sub, fontVariantNumeric: "tabular-nums" }}>
          {fmt(t)} / {fmt(TOTAL)}
        </span>
        <button
          type="button"
          style={{ ...btn(false), borderRadius: 6 }}
          onClick={() => {
            setPref(mode === "window" ? "page" : "window");
            setCollapsed(false);
          }}
        >
          {mode === "window" ? <MonitorPlay size={14} /> : <AppWindow size={14} />}
          {mode === "window" ? "改在網頁上播" : "改用小視窗"}
        </button>
        {mode === "page" ? (
          <>
            <button type="button" style={{ ...btn(false), borderRadius: 6 }} onClick={() => setCollapsed((c) => !c)}>
              <ChevronDown size={14} style={{ transform: collapsed ? "rotate(180deg)" : "none" }} />
              {collapsed ? "展開" : "收起"}
            </button>
            <button
              type="button"
              aria-pressed={pinned}
              style={{ ...btn(pinned), borderRadius: 6 }}
              onClick={() => setPinned((p) => !p)}
            >
              <Pin size={14} /> 固定
            </button>
            <button type="button" style={{ ...btn(false), borderRadius: 6 }} onClick={() => setPref("window")}>
              <LogOut size={14} /> 離開回放
            </button>
          </>
        ) : null}
      </div>

      {fellBack ? (
        <div
          aria-live="polite"
          style={{ fontSize: 13, padding: "8px 12px", borderRadius: 6, background: C.warnSoft, color: C.warnText }}
        >
          目前分頁是 chrome://、Chrome 商店等不能注入的頁面（或播放器因 CSP 等原因載入失敗）時，自動改用小視窗並說明原因。
        </div>
      ) : null}

      <div style={{ display: "grid", gridTemplateColumns: "96px minmax(0, 1fr)", rowGap: 6, columnGap: 12, fontSize: 13 }}>
        {rows.map(([k, v]) => (
          <div key={k} style={{ display: "contents" }}>
            <div style={{ color: C.muted }}>{k}</div>
            <div style={{ color: C.text, lineHeight: 1.6 }}>{v}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
