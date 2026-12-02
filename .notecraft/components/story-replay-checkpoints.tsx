import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { FileText, Pause, Play, RotateCcw, UserRound } from "lucide-react";

// trendlink-design token 對應
const C = {
  navy: "#1b4f9c", // --blue-700
  blue: "#2c6ebb", // --blue-500
  blue300: "#7ba6da", // --blue-300
  blue50: "#eef4fb", // --blue-50
  n0: "#ffffff",
  n100: "#eef1f6",
  n200: "#e1e6ee",
  n300: "#cbd3df",
  n400: "#9aa6b8",
  n500: "#6c798e",
  n700: "#3a4456",
  n900: "#161c28",
} as const;

const TOTAL = 48; // 示意：整段 48 秒

type Kind = "page" | "role";
type Point = { t: number; kind: Kind; label: string; page: string; role: string; cursor: [number, number] };

// 示意資料：換頁、切換角色各是一個計時點
const POINTS: Point[] = [
  { t: 0, kind: "page", label: "請假申請", page: "請假申請", role: "員工", cursor: [90, 70] },
  { t: 17, kind: "page", label: "申請已送出", page: "申請已送出", role: "員工", cursor: [210, 120] },
  { t: 24, kind: "role", label: "員工 → 主管", page: "申請已送出", role: "主管", cursor: [250, 40] },
  { t: 27, kind: "page", label: "待核准清單", page: "待核准清單", role: "主管", cursor: [150, 92] },
  { t: 39, kind: "page", label: "請假單明細", page: "請假單明細", role: "主管", cursor: [220, 132] },
];

function fmt(s: number): string {
  const v = Math.floor(s);
  return `00:${String(v).padStart(2, "0")}`;
}

function currentIndex(t: number): number {
  let idx = 0;
  POINTS.forEach((p, i) => {
    if (p.t <= t) idx = i;
  });
  return idx;
}

function useMeasuredWidth(min: number) {
  const ref = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(min);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(min, entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [min]);
  return { ref, width };
}

function Screen({ point, reduce }: { point: Point; reduce: boolean }) {
  return (
    <svg viewBox="0 0 320 180" width="100%" role="img" aria-label={`回放畫面：${point.page}，角色 ${point.role}，游標與點擊位置`}>
      <rect x="0.5" y="0.5" width="319" height="179" rx="6" fill={C.n0} stroke={C.n200} />
      <rect x="0.5" y="0.5" width="319" height="22" rx="6" fill={C.n100} />
      <circle cx="12" cy="11.5" r="3" fill={C.n300} />
      <circle cx="22" cy="11.5" r="3" fill={C.n300} />
      <circle cx="32" cy="11.5" r="3" fill={C.n300} />
      <text x="48" y="15.5" fontSize="10" fill={C.n500}>{point.page}</text>
      <text x="306" y="15.5" fontSize="10" fill={C.navy} textAnchor="end">角色：{point.role}</text>
      <rect x="20" y="36" width="140" height="10" rx="2" fill={C.n300} />
      <rect x="20" y="58" width="260" height="6" rx="2" fill={C.n200} />
      <rect x="20" y="72" width="220" height="6" rx="2" fill={C.n200} />
      <rect x="20" y="86" width="240" height="6" rx="2" fill={C.n200} />
      <rect x="20" y="112" width="70" height="20" rx="4" fill={C.blue50} stroke={C.blue300} />
      <motion.g
        initial={false}
        animate={{ x: point.cursor[0], y: point.cursor[1] }}
        transition={{ duration: reduce ? 0 : 0.35, ease: "easeOut" }}
      >
        <motion.circle
          key={point.t}
          r={14}
          fill="none"
          stroke={C.blue}
          strokeWidth={1.5}
          initial={reduce ? { opacity: 0 } : { opacity: 0.8, scale: 0.2 }}
          animate={reduce ? { opacity: 0 } : { opacity: 0, scale: 1.4 }}
          transition={{ duration: reduce ? 0 : 0.6, ease: "easeOut", delay: reduce ? 0 : 0.3 }}
        />
        <path d="M0 0 L0 14 L4 10 L7 16 L9 15 L6 9 L11 9 Z" fill={C.n900} stroke={C.n0} strokeWidth={1} />
      </motion.g>
    </svg>
  );
}

export default function StoryReplayCheckpoints() {
  const reduce = useReducedMotion() ?? false;
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const { ref, width } = useMeasuredWidth(520);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setT((prev) => {
        const next = prev + 0.5;
        if (next >= TOTAL) {
          setPlaying(false);
          return TOTAL;
        }
        return next;
      });
    }, 125);
    return () => window.clearInterval(id);
  }, [playing]);

  const idx = currentIndex(t);
  const point = POINTS[idx];
  const padX = 24;
  const x = (s: number) => padX + (s / TOTAL) * (width - padX * 2);
  const H = 92;

  const btn: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "6px 12px",
    borderRadius: 999,
    border: `1px solid ${C.n300}`,
    background: C.n0,
    color: C.n700,
    fontSize: 13,
    cursor: "pointer",
  };

  return (
    <div className="not-prose" style={{ width: "100%", display: "flex", flexDirection: "column", gap: 14, color: C.n700 }}>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.1fr) minmax(0, 1fr)", gap: 16, alignItems: "start" }}>
        <Screen point={point} reduce={reduce} />
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }} role="group" aria-label="計時點">
          <div style={{ fontSize: 12, color: C.n500, marginBottom: 2 }}>計時點（點一下跳到那一刻）</div>
          {POINTS.map((p, i) => {
            const active = i === idx;
            const Icon = p.kind === "role" ? UserRound : FileText;
            return (
              <button
                key={p.t}
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setT(p.t);
                }}
                aria-pressed={active}
                style={{
                  display: "grid",
                  gridTemplateColumns: "44px 18px 1fr",
                  alignItems: "center",
                  gap: 8,
                  padding: "6px 10px",
                  borderRadius: 6,
                  border: `1px solid ${active ? C.navy : C.n200}`,
                  background: active ? C.blue50 : C.n0,
                  color: active ? C.navy : C.n700,
                  fontSize: 13,
                  textAlign: "left",
                  cursor: "pointer",
                }}
              >
                <span style={{ fontVariantNumeric: "tabular-nums", color: C.n500 }}>{fmt(p.t)}</span>
                <Icon size={14} color={p.kind === "role" ? C.blue : C.navy} />
                <span>
                  {p.kind === "role" ? "切換角色：" : "換頁："}
                  {p.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <svg ref={ref} viewBox={`0 0 ${width} ${H}`} width="100%" role="img" aria-label="回放時間軸：進度條上標出換頁與切換角色的計時點，目前位置以藍線表示">
        <rect x="0.5" y="0.5" width={width - 1} height={H - 1} rx="6" fill={C.n0} stroke={C.n200} />
        <line x1={x(0)} x2={x(TOTAL)} y1={44} y2={44} stroke={C.n200} strokeWidth={6} strokeLinecap="round" />
        <motion.line
          x1={x(0)}
          y1={44}
          y2={44}
          stroke={C.blue300}
          strokeWidth={6}
          strokeLinecap="round"
          initial={false}
          animate={{ x2: x(t) }}
          transition={{ duration: reduce ? 0 : 0.2, ease: "easeOut" }}
        />
        {[0, 12, 24, 36, 48].map((s) => (
          <g key={s}>
            <line x1={x(s)} x2={x(s)} y1={58} y2={63} stroke={C.n300} />
            <text x={x(s)} y={78} fontSize={11} fill={C.n500} textAnchor="middle">{fmt(s)}</text>
          </g>
        ))}
        {POINTS.map((p, i) => (
          <g
            key={p.t}
            style={{ cursor: "pointer" }}
            onClick={() => {
              setPlaying(false);
              setT(p.t);
            }}
          >
            {p.kind === "role" ? (
              <rect x={x(p.t) - 6} y={38} width={12} height={12} transform={`rotate(45 ${x(p.t)} 44)`} fill={i === idx ? C.blue : C.n0} stroke={C.blue} strokeWidth={1.5} />
            ) : (
              <circle cx={x(p.t)} cy={44} r={6.5} fill={i === idx ? C.navy : C.n0} stroke={C.navy} strokeWidth={1.5} />
            )}
            <text x={x(p.t)} y={i % 2 === 0 ? 14 : 28} fontSize={11} fill={i === idx ? C.navy : C.n500} textAnchor="middle">{p.label}</text>
          </g>
        ))}
        <motion.line
          y1={32}
          y2={58}
          stroke={C.navy}
          strokeWidth={1.5}
          initial={false}
          animate={{ x1: x(t), x2: x(t) }}
          transition={{ duration: reduce ? 0 : 0.2, ease: "easeOut" }}
        />
      </svg>

      <div role="group" aria-label="播放控制" style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <button
          type="button"
          style={btn}
          onClick={() => {
            if (t >= TOTAL) setT(0);
            setPlaying((v) => !v);
          }}
        >
          {playing ? <Pause size={14} /> : <Play size={14} />}
          {playing ? "暫停" : "播放"}
        </button>
        <button
          type="button"
          style={btn}
          onClick={() => {
            setPlaying(false);
            setT(0);
          }}
        >
          <RotateCcw size={14} />
          從頭
        </button>
        <span style={{ marginLeft: "auto", fontSize: 13, fontVariantNumeric: "tabular-nums", color: C.n500 }}>
          {fmt(t)} / {fmt(TOTAL)}　圓點：換頁　菱形：切換角色
        </span>
      </div>
    </div>
  );
}
