import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { AppWindow, ChevronDown, ChevronUp, ListOrdered, MousePointer2, Pause, Pin, Play, X } from "lucide-react";

/* 顏色：對應 trendlink-design token 與 StepTrace 的 --st-* */
const S = {
  navy: "#1b4f9c", // --blue-700 / --st-navy
  navyMid: "#4d84cb", // --blue-400 / --st-navy-mid
  blue500: "#2c6ebb", // --blue-500
  blue300: "#7ba6da", // --blue-300
  blue100: "#d6e4f5", // --blue-100
  blue50: "#eef4fb", // --blue-50
  board: "#161c28", // --neutral-900 / --st-board
  board2: "#262e3d", // --neutral-800 / --st-board-2
  onBoard2: "#aab5c6", // --st-text-on-board-2
  ink: "#161c28",
  n700: "#3a4456", // --neutral-700
  n600: "#4f5b6e", // --neutral-600
  n500: "#6c798e", // --neutral-500
  n400: "#9aa6b8", // --neutral-400
  n300: "#cbd3df", // --neutral-300
  n200: "#e1e6ee", // --neutral-200
  n100: "#eef1f6", // --neutral-100
  n50: "#f6f8fb", // --neutral-50
  white: "#ffffff",
} as const;

const TOTAL = 84; // 秒
type Kind = "page" | "role" | "scenario" | "action";
const EVENTS: { t: number; kind: Kind; label: string }[] = [
  { t: 0, kind: "page", label: "頁面：請假申請" },
  { t: 9, kind: "scenario", label: "情境：請假三天" },
  { t: 24, kind: "page", label: "頁面：新增請假單" },
  { t: 47, kind: "action", label: "動作：送出申請" },
  { t: 58, kind: "role", label: "切換角色：員工 → 主管" },
  { t: 66, kind: "page", label: "頁面：待核准" },
];
// 進度條色點：換頁深藍、角色與情境淺藍、動作與重設灰
const DOT: Record<Kind, string> = { page: S.navy, role: S.blue300, scenario: S.blue300, action: S.n400 };

// 游標路徑（時間、x%、y%），點擊在 clicks 的時間
const PATH: [number, number, number][] = [
  [0, 70, 20],
  [8, 22, 32],
  [20, 26, 70],
  [24, 30, 48],
  [36, 46, 48],
  [46, 20, 82],
  [58, 60, 30],
  [66, 30, 40],
  [84, 52, 60],
];
const CLICKS = [8, 20, 46, 66];

type CtlId = "play" | "time" | "progress" | "speed" | "checkpoints" | "window" | "collapse" | "pin" | "exit" | "tab";
const HELP: Record<CtlId, { title: string; text: string; key?: string }> = {
  play: { title: "播放／暫停", text: "開始或暫停回放。", key: "Tab 第一站" },
  time: { title: "時間", text: "目前時間／總長度。暫停錄製的那段已經扣掉。" },
  progress: { title: "進度條", text: "色點是事件：換頁深藍、角色與情境淺藍、動作與重設灰。點一下或拖動跳轉。", key: "左右鍵 ±5 秒" },
  speed: { title: "播放速度", text: "1×／2×／4×。改用小視窗時速度跟著帶過去。", key: "> 加快、< 放慢" },
  checkpoints: { title: "計時點", text: "打開計時點清單，點一項就跳到那個時間。", key: "Esc 先關清單" },
  window: { title: "改用小視窗", text: "從目前的時間點，用同一個速度在獨立小視窗接著播。" },
  collapse: { title: "收起", text: "立刻收起控制列，底部留一個海軍藍小標籤。", key: "H 收起／展開" },
  pin: { title: "固定", text: "打開後播放時不自動收起，會記住。按「收起」仍會收。" },
  exit: { title: "離開回放", text: "回到原本的網頁，網頁內容、捲動位置、輸入框都和回放前一樣。", key: "Esc" },
  tab: { title: "收起後的小標籤", text: "顯示目前時間與小進度條。滑到上面、點一下或 Tab 到這裡按 Enter 就展開。" },
};

const fmt = (s: number) => {
  const v = Math.floor(s);
  return `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`;
};

function cursorAt(t: number) {
  for (let i = 1; i < PATH.length; i++) {
    const [t1, x1, y1] = PATH[i];
    const [t0, x0, y0] = PATH[i - 1];
    if (t <= t1) {
      const k = (t - t0) / (t1 - t0 || 1);
      return { x: x0 + (x1 - x0) * k, y: y0 + (y1 - y0) * k };
    }
  }
  const last = PATH[PATH.length - 1];
  return { x: last[1], y: last[2] };
}

export default function ManualReplayControls() {
  const reduce = useReducedMotion();
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 2 | 4>(1);
  const [collapsed, setCollapsed] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [help, setHelp] = useState<CtlId>("play");
  const [msg, setMsg] = useState<string | null>(null);
  const [left, setLeft] = useState(true); // 滑鼠不在控制列上
  const [kbd, setKbd] = useState(false); // 鍵盤焦點在控制列裡
  const idle = useRef(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false); // 窄版面時「計時點」「改用小視窗」只留圖示，讓進度條夠長

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setNarrow(e.contentRect.width < 700));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 播放：時間推進
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      setT((v) => {
        const n = v + dt * speed;
        if (n >= TOTAL) {
          setPlaying(false);
          return TOTAL;
        }
        return n;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed]);

  // 自動收起：播放中、沒固定、滑鼠離開 2 秒；暫停、清單打開、鍵盤在控制列裡時不收
  useEffect(() => {
    window.clearTimeout(idle.current);
    if (!playing || pinned || collapsed || listOpen || kbd || !left) return;
    idle.current = window.setTimeout(() => setCollapsed(true), 2000);
    return () => window.clearTimeout(idle.current);
  }, [playing, pinned, collapsed, listOpen, kbd, left]);

  const jump = (to: number) => setT(Math.max(0, Math.min(TOTAL, to)));
  const say = (m: string) => {
    setMsg(m);
    window.setTimeout(() => setMsg(null), 2600);
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "h" || e.key === "H") {
      e.preventDefault();
      setCollapsed((c) => !c);
    } else if (e.key === ">") {
      setSpeed((s) => (s === 1 ? 2 : 4));
    } else if (e.key === "<") {
      setSpeed((s) => (s === 4 ? 2 : 1));
    } else if (e.key === "Escape") {
      if (listOpen) setListOpen(false);
      else say("離開回放：回到原本的網頁（示意）");
    }
  };

  const toast = [...EVENTS].reverse().find((ev) => ev.kind !== "page" && t >= ev.t && t - ev.t < 3);
  const cur = cursorAt(t);
  const clicking = CLICKS.some((c) => t >= c && t - c < 0.6);
  const ease = reduce ? { duration: 0 } : { duration: 0.25, ease: "easeOut" as const };

  const ctl = (id: CtlId) => ({
    onMouseEnter: () => setHelp(id),
    onFocus: () => setHelp(id),
  });
  const iconBtn = (active = false): CSSProperties => ({
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    height: 30,
    minWidth: 30,
    padding: "0 8px",
    borderRadius: 6,
    border: "none",
    background: active ? S.board2 : "transparent",
    color: active ? S.white : S.onBoard2,
    fontSize: 12,
    fontWeight: 600,
    cursor: "pointer",
    whiteSpace: "nowrap",
  });

  const h = HELP[help];

  return (
    <div ref={rootRef} className="not-prose mrc-root" style={{ width: "100%", display: "flex", flexDirection: "column", gap: 12 }} onKeyDown={onKey}>
      <style>{`.mrc-root button:focus-visible{outline:2px solid ${S.blue300};outline-offset:2px}`}</style>
      {/* 回放畫面 */}
      <div
        style={{ position: "relative", height: 330, borderRadius: 6, border: `2px solid ${S.navy}`, overflow: "hidden", background: S.white }}
        role="group"
        aria-label="網頁上回放的示意：海軍藍外框、上方標籤、底部墨色控制列"
      >
        <div
          style={{ position: "absolute", top: 0, left: "50%", transform: "translateX(-50%)", background: S.navy, color: S.white, fontSize: 12, fontWeight: 600, padding: "3px 12px", borderRadius: "0 0 8px 8px", zIndex: 3, whiteSpace: "nowrap" }}
        >
          StepTrace 回放中 · 不能操作這個畫面
        </div>
        {/* 簡化的網頁 */}
        <div aria-hidden="true" style={{ position: "absolute", inset: 0, padding: "34px 24px", display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ height: 22, background: S.navy, borderRadius: 3, opacity: 0.9 }} />
          <div style={{ fontSize: 16, fontWeight: 700, color: S.ink }}>{t < 24 ? "請假申請" : t < 66 ? "新增請假單" : "待核准（主管）"}</div>
          {[0, 1, 2].map((i) => (
            <div key={i} style={{ height: 24, width: `${48 - i * 6}%`, border: `1px solid ${S.n300}`, borderRadius: 4, background: S.white, fontSize: 12, color: S.n500, display: "flex", alignItems: "center", paddingLeft: 8 }}>
              {t > 30 + i * 4 && t < 66 ? "＊＊＊＊" : ""}
            </div>
          ))}
          <div style={{ width: 90, height: 26, background: S.navy, borderRadius: 4 }} />
        </div>
        {/* 游標與點擊漣漪 */}
        <div aria-hidden="true" style={{ position: "absolute", left: `${cur.x}%`, top: `${cur.y}%`, zIndex: 2, pointerEvents: "none" }}>
          {clicking && !reduce ? (
            <motion.span
              initial={{ scale: 0.3, opacity: 0.9 }}
              animate={{ scale: 1.6, opacity: 0 }}
              transition={{ duration: 0.6 }}
              style={{ position: "absolute", left: -14, top: -14, width: 28, height: 28, borderRadius: "50%", background: "rgba(44,110,187,0.35)", border: `2px solid ${S.white}` }}
            />
          ) : null}
          <MousePointer2 size={18} fill={S.ink} color={S.white} />
        </div>
        {/* 事件提示 */}
        <AnimatePresence>
          {toast ? (
            <motion.div
              key={toast.label}
              initial={reduce ? false : { opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, y: -6 }}
              transition={ease}
              style={{ position: "absolute", top: 34, right: 14, zIndex: 3, background: S.white, border: `1px solid ${S.n200}`, borderLeft: `3px solid ${DOT[toast.kind]}`, borderRadius: 6, padding: "6px 10px", fontSize: 12, fontWeight: 600, color: S.ink, boxShadow: "0 2px 8px rgba(22,28,40,0.08)" }}
            >
              {toast.label}
            </motion.div>
          ) : null}
        </AnimatePresence>

        {/* 計時點清單 */}
        {listOpen && !collapsed ? (
          <div role="listbox" aria-label="計時點" style={{ position: "absolute", right: 12, bottom: 58, zIndex: 4, width: 220, background: S.board, borderRadius: 8, padding: 6, display: "flex", flexDirection: "column", gap: 2 }}>
            {EVENTS.map((ev) => {
              const here = t >= ev.t && !EVENTS.some((o) => o.t > ev.t && t >= o.t);
              return (
                <button
                  key={ev.t}
                  type="button"
                  role="option"
                  aria-selected={here}
                  onClick={() => {
                    jump(ev.t);
                    setListOpen(false);
                  }}
                  style={{ display: "flex", justifyContent: "space-between", gap: 8, border: "none", background: here ? S.board2 : "transparent", color: here ? S.white : S.onBoard2, fontSize: 12, padding: "5px 8px", borderRadius: 4, cursor: "pointer", textAlign: "left" }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <span style={{ width: 7, height: 7, borderRadius: "50%", background: DOT[ev.kind] }} />
                    {ev.label}
                  </span>
                  <span style={{ fontVariantNumeric: "tabular-nums" }}>{fmt(ev.t)}</span>
                </button>
              );
            })}
          </div>
        ) : null}

        {/* 控制列／收起後的標籤 */}
        <AnimatePresence initial={false} mode="wait">
          {collapsed ? (
            <motion.button
              key="tab"
              type="button"
              {...ctl("tab")}
              aria-label={`展開控制列，目前 ${fmt(t)}`}
              onClick={() => setCollapsed(false)}
              onMouseEnter={() => {
                setHelp("tab");
                setCollapsed(false);
              }}
              initial={reduce ? false : { y: 20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={reduce ? { opacity: 0 } : { y: 20, opacity: 0 }}
              transition={ease}
              style={{ position: "absolute", bottom: 0, left: "50%", marginLeft: -78, width: 156, zIndex: 3, display: "flex", alignItems: "center", gap: 8, background: S.navy, color: S.white, border: "none", borderRadius: "8px 8px 0 0", padding: "5px 10px", fontSize: 12, fontWeight: 600, cursor: "pointer", fontVariantNumeric: "tabular-nums" }}
            >
              <ChevronUp size={14} aria-hidden="true" />
              {fmt(t)}
              <span style={{ flex: 1, height: 3, background: "rgba(255,255,255,0.3)", borderRadius: 2, overflow: "hidden" }}>
                <span style={{ display: "block", height: "100%", width: `${(t / TOTAL) * 100}%`, background: S.white }} />
              </span>
              控制列
            </motion.button>
          ) : (
            <motion.div
              key="bar"
              role="group"
              aria-label="回放控制"
              onMouseEnter={() => setLeft(false)}
              onMouseLeave={() => setLeft(true)}
              onFocus={(e) => setKbd((e.target as HTMLElement).matches(":focus-visible"))}
              onBlur={() => setKbd(false)}
              initial={reduce ? false : { y: 50, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={reduce ? { opacity: 0 } : { y: 50, opacity: 0 }}
              transition={ease}
              style={{ position: "absolute", left: 0, right: 0, bottom: 0, zIndex: 3, background: S.board, display: "flex", alignItems: "center", gap: 6, padding: "8px 10px", flexWrap: "nowrap" }}
            >
              <button type="button" {...ctl("play")} aria-label={playing ? "暫停" : "播放"} style={{ ...iconBtn(), color: S.white }} onClick={() => (t >= TOTAL ? (setT(0), setPlaying(true)) : setPlaying((p) => !p))}>
                {playing ? <Pause size={16} /> : <Play size={16} />}
              </button>
              <span {...ctl("time")} style={{ color: S.white, fontSize: 13, fontWeight: 600, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                {fmt(t)} <span style={{ color: S.onBoard2 }}>/ {fmt(TOTAL)}</span>
              </span>
              <div
                {...ctl("progress")}
                role="slider"
                tabIndex={0}
                aria-label="播放進度"
                aria-valuemin={0}
                aria-valuemax={TOTAL}
                aria-valuenow={Math.floor(t)}
                aria-valuetext={fmt(t)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowRight") jump(t + 5);
                  if (e.key === "ArrowLeft") jump(t - 5);
                }}
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  jump(((e.clientX - r.left) / r.width) * TOTAL);
                }}
                style={{ position: "relative", flex: 1, minWidth: 110, height: 22, cursor: "pointer" }}
              >
                <span style={{ position: "absolute", left: 0, right: 0, top: 9, height: 4, borderRadius: 2, background: S.board2 }} />
                <span style={{ position: "absolute", left: 0, top: 9, height: 4, borderRadius: 2, width: `${(t / TOTAL) * 100}%`, background: S.navyMid }} />
                {EVENTS.map((ev) => (
                  <span key={ev.t} style={{ position: "absolute", top: 7, left: `calc(${(ev.t / TOTAL) * 100}% - 4px)`, width: 8, height: 8, borderRadius: "50%", background: DOT[ev.kind], border: `1px solid ${S.board}` }} />
                ))}
              </div>
              <div role="group" aria-label="播放速度" {...ctl("speed")} style={{ display: "inline-flex", gap: 1 }}>
                {([1, 2, 4] as const).map((v) => (
                  <button key={v} type="button" aria-pressed={speed === v} style={{ ...iconBtn(speed === v), minWidth: 28, padding: "0 6px" }} onClick={() => setSpeed(v)} onFocus={() => setHelp("speed")}>
                    {v}×
                  </button>
                ))}
              </div>
              <button type="button" {...ctl("checkpoints")} aria-expanded={listOpen} style={iconBtn(listOpen)} onClick={() => setListOpen((o) => !o)}>
                <ListOrdered size={15} aria-hidden="true" />
                {narrow ? <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>計時點</span> : " 計時點"}
              </button>
              <button type="button" {...ctl("window")} style={iconBtn()} onClick={() => say(`改用小視窗：從 ${fmt(t)}、${speed}× 接著播（示意）`)}>
                <AppWindow size={15} aria-hidden="true" />
                {narrow ? <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>改用小視窗</span> : " 改用小視窗"}
              </button>
              <button type="button" {...ctl("collapse")} aria-label="收起控制列" style={iconBtn()} onClick={() => setCollapsed(true)}>
                <ChevronDown size={16} />
              </button>
              <button type="button" {...ctl("pin")} aria-label="固定控制列" aria-pressed={pinned} style={{ ...iconBtn(pinned), color: pinned ? S.white : S.onBoard2 }} onClick={() => setPinned((p) => !p)}>
                <Pin size={15} />
              </button>
              <button type="button" {...ctl("exit")} aria-label="離開回放" style={iconBtn()} onClick={() => say("離開回放：回到原本的網頁（示意）")}>
                <X size={16} />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
        {msg ? (
          <div role="status" style={{ position: "absolute", left: "50%", top: "45%", transform: "translate(-50%,-50%)", zIndex: 5, background: S.board, color: S.white, fontSize: 13, padding: "8px 14px", borderRadius: 6 }}>
            {msg}
          </div>
        ) : null}
      </div>

      {/* 說明 */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "flex-start" }}>
        <div aria-live="polite" style={{ flex: "1 1 300px", minHeight: 64, borderLeft: `3px solid ${S.navy}`, paddingLeft: 12 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: S.ink }}>{h.title}</div>
          <div style={{ fontSize: 14, lineHeight: 1.6, color: S.n700 }}>{h.text}</div>
          {h.key ? <Kbd>{h.key}</Kbd> : null}
        </div>
        <div style={{ flex: "0 1 260px", fontSize: 13, color: S.n600, lineHeight: 1.7 }}>
          <div>
            狀態：{collapsed ? "已收起" : "展開"}
            {pinned ? "，已固定" : ""}，{playing ? `播放中 ${speed}×` : "暫停"}
          </div>
          <div style={{ color: S.n500 }}>{pinned ? "固定時播放不會自動收起。" : playing && !collapsed ? "滑鼠離開控制列 2 秒後會自動收起。" : "播放中滑鼠離開控制列 2 秒才會收起。"}</div>
        </div>
      </div>
    </div>
  );
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <span style={{ display: "inline-block", marginTop: 4, fontSize: 12, color: S.n600, background: S.n100, border: `1px solid ${S.n200}`, borderRadius: 4, padding: "1px 6px" }}>
      {children}
    </span>
  );
}
