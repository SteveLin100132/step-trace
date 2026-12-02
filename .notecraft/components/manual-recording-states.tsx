import { useEffect, useRef, useState, type CSSProperties } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Circle, Pause, RotateCcw, Square, Trash2 } from "lucide-react";

/* 顏色：對應 trendlink-design token 與 StepTrace 的 --st-* */
const S = {
  navy: "#1b4f9c", // --blue-700 / --st-navy
  blue500: "#2c6ebb", // --blue-500
  blue300: "#7ba6da", // --blue-300
  blue50: "#eef4fb", // --blue-50
  resume: "#e6eef8", // --st-resume-soft
  orange: "#ed9b26", // --orange-400 / --st-live（只代表正在錄製）
  orange50: "#fdf4e6", // --orange-50
  liveInk: "#8f4712", // --st-live-ink
  paused: "#c3cbd8", // --st-paused
  ink: "#161c28", // --neutral-900 / --st-board
  n700: "#3a4456", // --neutral-700
  n600: "#4f5b6e", // --neutral-600
  n500: "#6c798e", // --neutral-500
  n400: "#9aa6b8", // --neutral-400
  n300: "#cbd3df", // --neutral-300
  n200: "#e1e6ee", // --neutral-200
  n50: "#f6f8fb", // --neutral-50
  white: "#ffffff",
  danger: "#c93b3b", // --st-danger
  success: "#2e9e6b", // --success-500
} as const;

type State = "idle" | "rec" | "paused" | "replay" | "confirm" | "saved" | "discarded";

const NODES: Record<State, { label: string; x: number; y: number }> = {
  idle: { label: "待命", x: 70, y: 170 },
  rec: { label: "錄製中", x: 240, y: 170 },
  paused: { label: "已暫停", x: 420, y: 70 },
  replay: { label: "回放中", x: 420, y: 270 },
  saved: { label: "已存檔", x: 240, y: 40 },
  confirm: { label: "確認捨棄", x: 580, y: 170 },
  discarded: { label: "已捨棄", x: 700, y: 170 },
};

type Edge = { id: string; d: string; label?: string; lx?: number; ly?: number; dashed?: boolean };
const EDGES: Edge[] = [
  { id: "idle-rec", d: "M120 170 L188 170", label: "開始錄製", lx: 154, ly: 160 },
  { id: "rec-paused", d: "M262 148 Q300 80 368 66", label: "暫停", lx: 290, ly: 92 },
  { id: "paused-rec", d: "M372 86 Q326 112 286 150", label: "繼續", lx: 342, ly: 126 },
  { id: "rec-replay", d: "M262 192 Q300 260 368 274", label: "回放目前", lx: 276, ly: 254 },
  { id: "replay-rec", d: "M372 254 Q326 228 286 190", label: "關掉回放", lx: 334, ly: 243 },
  { id: "paused-replay", d: "M406 92 L406 248", label: "回放目前", lx: 378, ly: 214 },
  { id: "replay-paused", d: "M434 248 L434 92", label: "", lx: 0, ly: 0 },
  { id: "rec-saved", d: "M240 148 L240 62", label: "停止並存檔", lx: 246, ly: 110 },
  { id: "paused-saved", d: "M368 62 L292 46", label: "", lx: 0, ly: 0 },
  { id: "rec-confirm", d: "M290 170 L528 170", label: "取消錄製", lx: 478, ly: 160 },
  { id: "paused-confirm", d: "M468 84 Q520 110 548 148" },
  { id: "replay-confirm", d: "M468 256 Q520 230 548 192" },
  { id: "confirm-discarded", d: "M630 170 L650 170", label: "捨棄", lx: 640, ly: 198 },
  { id: "saved-idle", d: "M190 40 Q90 50 74 146", label: "再錄一段", lx: 98, ly: 72, dashed: true },
];

type Action = { id: string; label: string; to: State; edge?: string; danger?: boolean; note: string };

const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

type Seg = { kind: "rec" | "pause"; secs: number };

export default function ManualRecordingStates() {
  const reduce = useReducedMotion();
  const [state, setState] = useState<State>("idle");
  const [prev, setPrev] = useState<State>("rec"); // 確認捨棄之前的狀態
  const [manual, setManual] = useState(false); // 回放中是否已手動暫停
  const [edge, setEdge] = useState<string | null>(null);
  const [note, setNote] = useState("按「開始錄製」開始一段新的錄製。");
  const [segs, setSegs] = useState<Seg[]>([]);
  const stateRef = useRef(state);
  stateRef.current = state;
  const prevRef = useRef(prev);
  prevRef.current = prev;

  // 模擬時間：實際 1 秒＝錄製 3 秒；確認捨棄時錄製不中斷，照原本狀態計時
  useEffect(() => {
    const t = window.setInterval(() => {
      const st = stateRef.current === "confirm" ? prevRef.current : stateRef.current;
      const kind = st === "rec" ? "rec" : st === "paused" || st === "replay" ? "pause" : null;
      if (!kind) return;
      setSegs((ss) => {
        const last = ss[ss.length - 1];
        if (last && last.kind === kind) return [...ss.slice(0, -1), { kind, secs: last.secs + 3 }];
        return [...ss, { kind, secs: 3 }];
      });
    }, 1000);
    return () => window.clearInterval(t);
  }, []);

  const recSecs = segs.filter((s) => s.kind === "rec").reduce((a, s) => a + s.secs, 0);
  const pauseSecs = segs.filter((s) => s.kind === "pause").reduce((a, s) => a + s.secs, 0);

  const actions: Action[] = (() => {
    switch (state) {
      case "idle":
        return [{ id: "start", label: "開始錄製", to: "rec", edge: "idle-rec", note: "開始一段新的錄製：計時板與膠囊變成金橘「錄製中」，工具列圖示變金橘。" }];
      case "rec":
        return [
          { id: "pause", label: "暫停", to: "paused", edge: "rec-paused", note: "手動暫停：什麼都不錄，時間停住，暫停的時間不算長度。" },
          { id: "replay", label: "回放目前", to: "replay", edge: "rec-replay", note: "回放目前錄到的內容：錄製自動暫停，回放畫面不會被錄進去。" },
          { id: "stop", label: "停止並存檔", to: "saved", edge: "rec-saved", note: "存成一段錄製，出現在最近的錄製。" },
          { id: "cancel", label: "取消錄製（不存檔）", to: "confirm", edge: "rec-confirm", danger: true, note: "先確認，確認的時候錄製不中斷、計時照跑。" },
        ];
      case "paused":
        return [
          { id: "resume", label: "繼續", to: "rec", edge: "paused-rec", note: "從當下的畫面接著錄，時間從暫停前接著算。" },
          { id: "replay", label: "回放目前", to: "replay", edge: "paused-replay", note: "手動暫停後回放：關掉回放仍維持暫停，不會自動繼續。" },
          { id: "stop", label: "停止並存檔", to: "saved", edge: "paused-saved", note: "暫停中停止，長度算到暫停為止。" },
          { id: "cancel", label: "取消錄製（不存檔）", to: "confirm", edge: "paused-confirm", danger: true, note: "暫停中也可以取消。" },
        ];
      case "replay":
        return [
          manual
            ? { id: "close", label: "關掉回放", to: "paused", edge: "replay-paused", note: "回放中按過「暫停」：關掉回放後維持暫停，按鈕是「繼續」。" }
            : { id: "close", label: "關掉回放", to: "rec", edge: "replay-rec", note: "沒有手動暫停：關掉回放就繼續錄。" },
          ...(manual
            ? []
            : [{ id: "manual", label: "暫停", to: "replay" as State, note: "回放造成的暫停中按「暫停」，就轉成手動暫停，關掉回放後不會自動繼續。" }]),
          { id: "cancel", label: "取消錄製（不存檔）", to: "confirm", edge: "replay-confirm", danger: true, note: "回放中也可以取消；取消後關掉回放不會再繼續錄。" },
        ];
      case "confirm":
        return [
          { id: "discard", label: "捨棄錄製", to: "discarded", edge: "confirm-discarded", danger: true, note: "已錄的內容全部刪掉，無法復原；各介面回到待命。" },
          { id: "back", label: "繼續錄製／返回", to: prev, note: "等於沒發生，回到原本的狀態。膠囊放著 5 秒沒動作也會自動返回。" },
        ];
      default:
        return [{ id: "again", label: "再錄一段", to: "idle", edge: state === "saved" ? "saved-idle" : "discarded-idle", note: "回到待命，可以開始新的一段。" }];
    }
  })();

  const run = (a: Action) => {
    if (a.id === "manual") {
      setManual(true);
      setEdge(null);
      setNote(a.note);
      return;
    }
    if (a.to === "confirm") setPrev(state);
    if (a.id === "again") setSegs([]);
    if (a.to !== "replay" && a.to !== "confirm") setManual(false);
    if (a.id === "replay") setManual(state === "paused");
    setEdge(a.edge ?? null);
    setNote(a.note);
    setState(a.to);
  };

  const reset = () => {
    setState("idle");
    setManual(false);
    setEdge(null);
    setSegs([]);
    setNote("按「開始錄製」開始一段新的錄製。");
  };

  // 目前狀態的外觀（計時板、膠囊、工具列圖示）
  const effective = state === "confirm" ? prev : state;
  const look = (() => {
    if (state === "idle") return { capsule: "網頁上沒有膠囊", tone: "none", icon: "平常（白色游標）", clock: "—" };
    if (state === "saved") return { capsule: `已存檔 · ${recSecs} 秒（3 秒後消失）`, tone: "saved", icon: "回到平常", clock: fmt(recSecs) };
    if (state === "discarded") return { capsule: "已捨棄，這段沒有存檔（3 秒後消失）", tone: "discarded", icon: "回到平常", clock: "—" };
    if (state === "confirm") return { capsule: `捨棄這段錄製？ ${fmt(recSecs)} ［捨棄］［返回］`, tone: "confirm", icon: effective === "rec" ? "金橘" : "—", clock: fmt(recSecs) };
    if (state === "paused") return { capsule: `已暫停 ${fmt(recSecs)}`, tone: "paused", icon: "白色游標（錄製已暫停）", clock: fmt(recSecs) };
    if (state === "replay") return { capsule: "回放中，暫停錄製", tone: "paused", icon: "—", clock: fmt(recSecs) };
    return { capsule: `錄製中 ${fmt(recSecs)}`, tone: "live", icon: "金橘", clock: fmt(recSecs) };
  })();
  const running = effective === "rec" && state !== "saved" && state !== "discarded";

  const nodeFill = (id: State) => {
    if (id !== state) return { fill: S.white, stroke: S.n300, text: S.n600 };
    if (id === "rec") return { fill: S.orange, stroke: S.orange, text: S.ink };
    if (id === "paused" || id === "replay") return { fill: S.paused, stroke: S.n500, text: S.ink };
    if (id === "confirm" || id === "discarded") return { fill: S.danger, stroke: S.danger, text: S.white };
    return { fill: S.navy, stroke: S.navy, text: S.white };
  };

  const btn = (danger?: boolean): CSSProperties => ({
    fontSize: 13,
    fontWeight: 600,
    padding: "6px 12px",
    borderRadius: 6,
    border: `1px solid ${danger ? S.danger : S.navy}`,
    background: danger ? S.white : S.navy,
    color: danger ? S.danger : S.white,
    cursor: "pointer",
  });

  const total = Math.max(60, recSecs + pauseSecs);
  const tr = reduce ? { duration: 0 } : { duration: 0.3, ease: "easeOut" as const };

  return (
    <div className="not-prose mrs-root" style={{ width: "100%", display: "flex", flexDirection: "column", gap: 14 }}>
      <style>{`.mrs-root button:focus-visible{outline:2px solid ${S.blue500};outline-offset:2px}`}</style>
      <svg
        viewBox="0 0 760 310"
        width="100%"
        role="img"
        aria-label={`錄製狀態圖：待命、錄製中、已暫停、回放中、確認捨棄、已存檔、已捨棄。目前狀態是「${NODES[state].label}」。`}
      >
        <defs>
          {[
            ["mrs-a", S.n400],
            ["mrs-a-on", S.orange],
          ].map(([id, c]) => (
            <marker key={id} id={id} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M0 0 L10 5 L0 10 z" fill={c} />
            </marker>
          ))}
        </defs>
        {EDGES.map((e) => {
          const on = e.id === edge;
          return (
            <g key={e.id}>
              <motion.path
                d={e.d}
                fill="none"
                stroke={on ? S.orange : S.n300}
                strokeWidth={on ? 2.2 : 1.3}
                strokeDasharray={e.dashed ? "4 4" : undefined}
                markerEnd={`url(#${on ? "mrs-a-on" : "mrs-a"})`}
                initial={false}
                animate={{ opacity: 1 }}
                transition={tr}
              />
              {e.label ? (
                <text x={e.lx} y={e.ly} fontSize={11} textAnchor="middle" fill={on ? S.liveInk : S.n500} fontWeight={on ? 700 : 400}>
                  {e.label}
                </text>
              ) : null}
            </g>
          );
        })}
        <text x={442} y={122} fontSize={11} fill={S.n500} textAnchor="start">
          關掉回放
        </text>
        <text x={442} y={136} fontSize={10} fill={S.n400} textAnchor="start">
          （手動暫停過）
        </text>
        {(Object.keys(NODES) as State[]).map((id) => {
          const n = NODES[id];
          const c = nodeFill(id);
          const w = id === "confirm" ? 100 : 92;
          return (
            <g key={id}>
              <motion.rect
                x={n.x - w / 2}
                y={n.y - 20}
                width={w}
                height={40}
                rx={20}
                initial={false}
                animate={{ fill: c.fill, stroke: c.stroke }}
                transition={tr}
                strokeWidth={1.5}
              />
              <text x={n.x} y={n.y + 5} fontSize={14} fontWeight={700} textAnchor="middle" fill={c.text}>
                {n.label}
              </text>
            </g>
          );
        })}
        <text x={420} y={304} fontSize={10} textAnchor="middle" fill={S.n400}>
          自動暫停
        </text>
        <text x={580} y={212} fontSize={10} textAnchor="middle" fill={S.n400}>
          返回：回到原本狀態
        </text>
      </svg>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
        {/* 動作 */}
        <div style={{ flex: "1 1 280px", display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ fontSize: 12, color: S.n500, fontWeight: 600 }}>目前可以做的事</div>
          <div role="group" aria-label="錄製動作" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {actions.map((a) => (
              <button key={a.id} type="button" style={btn(a.danger)} onClick={() => run(a)}>
                {a.label}
              </button>
            ))}
            <button
              type="button"
              onClick={reset}
              aria-label="從頭開始"
              style={{ ...btn(), background: S.white, color: S.n600, border: `1px solid ${S.n300}`, display: "inline-flex", alignItems: "center", gap: 4 }}
            >
              <RotateCcw size={14} aria-hidden="true" /> 從頭開始
            </button>
          </div>
          <p aria-live="polite" style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: S.n700, minHeight: 46 }}>
            {note}
            {state === "replay" && manual ? "（已轉成手動暫停）" : ""}
          </p>
        </div>

        {/* 外觀 */}
        <div style={{ flex: "1 1 260px", display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ fontSize: 12, color: S.n500, fontWeight: 600 }}>網頁上的膠囊</div>
          <Capsule tone={look.tone} text={look.capsule} />
          <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", columnGap: 10, rowGap: 4, fontSize: 13, color: S.n700 }}>
            <span style={{ color: S.n500 }}>計時</span>
            <span style={{ fontVariantNumeric: "tabular-nums" }}>
              {look.clock} {state === "idle" || state === "saved" || state === "discarded" ? "" : running ? "（時間在走）" : "（時間停住）"}
            </span>
            <span style={{ color: S.n500 }}>工具列圖示</span>
            <span>{look.icon}</span>
          </div>
        </div>
      </div>

      {/* 長度時間軸 */}
      <div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: S.n500, marginBottom: 6 }}>
          <span>經過的時間（模擬，實際 1 秒＝3 秒）</span>
          <span style={{ fontVariantNumeric: "tabular-nums" }}>
            錄製長度 <strong style={{ color: S.ink }}>{fmt(recSecs)}</strong>　暫停 {fmt(pauseSecs)}（不算長度、回放時跳過）
          </span>
        </div>
        <div
          role="img"
          aria-label={`錄製長度 ${fmt(recSecs)}，暫停 ${fmt(pauseSecs)}`}
          style={{ display: "flex", height: 14, borderRadius: 7, background: S.n50, border: `1px solid ${S.n200}`, overflow: "hidden" }}
        >
          {segs.map((s, i) => (
            <motion.div
              key={i}
              initial={false}
              animate={{ width: `${(s.secs / total) * 100}%` }}
              transition={tr}
              style={{
                height: "100%",
                background:
                  s.kind === "rec"
                    ? state === "discarded"
                      ? S.n300
                      : S.orange
                    : `repeating-linear-gradient(135deg, ${S.paused} 0 4px, ${S.white} 4px 7px)`,
              }}
            />
          ))}
        </div>
        <div style={{ display: "flex", gap: 14, fontSize: 12, color: S.n500, marginTop: 6 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <span style={{ width: 12, height: 8, background: S.orange, borderRadius: 2 }} /> 錄到的時間
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <span style={{ width: 12, height: 8, background: `repeating-linear-gradient(135deg, ${S.paused} 0 3px, ${S.white} 3px 5px)`, border: `1px solid ${S.n300}`, borderRadius: 2 }} /> 暫停（含回放造成的暫停）
          </span>
        </div>
      </div>
    </div>
  );
}

function Capsule({ tone, text }: { tone: string; text: string }) {
  if (tone === "none")
    return (
      <div style={{ fontSize: 13, color: S.n400, padding: "8px 14px", border: `1px dashed ${S.n300}`, borderRadius: 999, alignSelf: "flex-start" }}>
        {text}
      </div>
    );
  const light = tone === "saved" || tone === "discarded";
  const dot = tone === "live" || tone === "confirm" ? S.orange : S.paused;
  return (
    <div
      style={{
        alignSelf: "flex-start",
        display: "inline-flex",
        alignItems: "center",
        gap: 10,
        padding: "8px 14px",
        borderRadius: 999,
        background: light ? S.white : S.ink,
        border: `1px solid ${light ? S.n300 : S.ink}`,
        color: light ? S.n700 : tone === "paused" ? S.paused : S.white,
        fontSize: 13,
        fontWeight: 600,
        fontVariantNumeric: "tabular-nums",
      }}
    >
      {light ? null : tone === "paused" ? <Pause size={13} aria-hidden="true" /> : <Circle size={10} fill={dot} color={dot} aria-hidden="true" />}
      <span>{text}</span>
      {tone === "live" || tone === "paused" ? (
        <span style={{ display: "inline-flex", gap: 8, color: S.n400, alignItems: "center" }} aria-hidden="true">
          <Square size={12} />
          <span style={{ width: 1, height: 14, background: S.n600 }} />
          <Trash2 size={13} />
        </span>
      ) : null}
    </div>
  );
}
