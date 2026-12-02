import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Check, Film, Footprints, Search, Bot, MousePointerClick, EyeOff, X } from "lucide-react";

// trendlink-design token 對應
const C = {
  navy: "#1b4f9c", // --blue-700
  blue: "#2c6ebb", // --blue-500
  blue300: "#7ba6da", // --blue-300
  blue50: "#eef4fb", // --blue-50
  orange: "#ed9b26", // --orange-400
  orange50: "#fdf4e6", // --orange-50
  orange700: "#a04f15", // --orange-700
  n0: "#ffffff",
  n100: "#eef1f6",
  n200: "#e1e6ee",
  n300: "#cbd3df",
  n400: "#9aa6b8",
  n500: "#6c798e",
  n700: "#3a4456",
  n900: "#161c28",
  success: "#2e9e6b", // --success-500
  danger: "#d64545", // --danger-500
} as const;

type Mode = "video" | "trace";

const QUESTIONS = ["哪個角色？", "哪一頁？", "前面做了什麼？"] as const;

// 示意資料：同一個驗收情境在錄製檔裡留下的事件
type TraceRow = { t: string; tag: string; text: string; answers?: number };
const TRACE: TraceRow[] = [
  { t: "00:00", tag: "recording-start", text: "員工申請請假後主管核准" },
  { t: "00:03", tag: "page", text: "請假申請 · 角色：員工", answers: 2 },
  { t: "00:19", tag: "page", text: "申請已送出 · 角色：員工", answers: 2 },
  { t: "00:24", tag: "role", text: "員工 → 主管", answers: 0 },
  { t: "00:27", tag: "page", text: "待核准清單 · 角色：主管", answers: 1 },
];

type Dim = { icon: typeof Search; label: string; video: string; trace: string; videoOk: boolean };
const DIMS: Dim[] = [
  { icon: Search, label: "搜尋", video: "影片沒辦法搜尋，只能從頭看。", trace: "依操作情境名稱找到這一段，事件裡寫著頁面和角色。", videoOk: false },
  { icon: Bot, label: "交給 AI", video: "AI 讀不懂一段影片。", trace: "固定格式的自訂事件，AI 用腳本轉成操作時間軸，對照規格產生驗收文件。", videoOk: false },
  { icon: MousePointerClick, label: "跳到那一刻", video: "影片很長，要自己拖進度條找。", trace: "換頁、切換角色是一個個計時點，點一下就跳到那一刻。", videoOk: false },
  { icon: EyeOff, label: "輸入內容", video: "畫面錄到什麼，影片裡就是什麼。", trace: "密碼一律遮罩；其他輸入預設遮罩，開始前可以取消。", videoOk: false },
];

function FilmStrip({ reduce }: { reduce: boolean }) {
  const frames = Array.from({ length: 9 }, (_, i) => i);
  return (
    <svg viewBox="0 0 560 150" width="100%" role="img" aria-label="影片：一連串畫面格與一條很長的進度條，看不出哪一格是換頁或切換角色">
      {frames.map((i) => (
        <g key={i} transform={`translate(${12 + i * 60}, 16)`}>
          <rect x="0.5" y="0.5" width="52" height="72" rx="3" fill={C.n100} stroke={C.n300} />
          <rect x="6" y="8" width="40" height="5" rx="1" fill={C.n300} />
          <rect x="6" y="20" width="30" height="4" rx="1" fill={C.n200} />
          <rect x="6" y="30" width="36" height="4" rx="1" fill={C.n200} />
          <rect x="6" y="52" width="20" height="10" rx="2" fill={C.n300} />
        </g>
      ))}
      <rect x="12" y="110" width="536" height="6" rx="3" fill={C.n200} />
      <motion.rect
        x="12"
        y="110"
        height="6"
        rx="3"
        fill={C.n400}
        initial={false}
        animate={{ width: reduce ? 120 : [0, 536] }}
        transition={reduce ? { duration: 0 } : { duration: 8, ease: "linear", repeat: Infinity }}
      />
      <text x="12" y="138" fontSize="12" fill={C.n500}>00:00</text>
      <text x="548" y="138" fontSize="12" fill={C.n500} textAnchor="end">一整段畫面，沒有標記</text>
    </svg>
  );
}

function TraceList() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {TRACE.map((r) => {
        const hit = r.answers !== undefined;
        return (
          <div
            key={r.t + r.tag}
            style={{
              display: "grid",
              gridTemplateColumns: "52px 120px 1fr auto",
              alignItems: "center",
              gap: 10,
              padding: "7px 10px",
              borderRadius: 6,
              border: `1px solid ${hit ? C.blue300 : C.n200}`,
              background: hit ? C.blue50 : C.n0,
              fontSize: 13,
            }}
          >
            <span style={{ fontVariantNumeric: "tabular-nums", color: C.n500 }}>{r.t}</span>
            <code style={{ fontSize: 12, color: C.navy, background: "transparent", padding: 0 }}>{r.tag}</code>
            <span style={{ color: C.n900 }}>{r.text}</span>
            <span style={{ fontSize: 11, color: hit ? C.navy : "transparent", whiteSpace: "nowrap" }}>
              {hit ? `回答：${QUESTIONS[r.answers as number]}` : "—"}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export default function StoryVideoVsTrace() {
  const [mode, setMode] = useState<Mode>("video");
  const reduce = useReducedMotion() ?? false;
  // 第一次渲染（含 SSR）直接呈現終態；切換後才播放淡入
  const [touched, setTouched] = useState(false);
  const isTrace = mode === "trace";

  const tabBtn = (m: Mode, label: string, Icon: typeof Film) => {
    const active = mode === m;
    return (
      <button
        type="button"
        onClick={() => {
          setTouched(true);
          setMode(m);
        }}
        aria-pressed={active}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          padding: "7px 14px",
          borderRadius: 999,
          border: `1px solid ${active ? C.navy : C.n300}`,
          background: active ? C.navy : C.n0,
          color: active ? C.n0 : C.n700,
          fontSize: 14,
          cursor: "pointer",
        }}
      >
        <Icon size={15} />
        {label}
      </button>
    );
  };

  return (
    <div className="not-prose" style={{ width: "100%", display: "flex", flexDirection: "column", gap: 16, color: C.n700 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
        <span style={{ fontSize: 14, color: C.n900, fontWeight: 600 }}>QA 回報：「按了核准就壞掉」</span>
        {QUESTIONS.map((q) => (
          <span
            key={q}
            style={{
              fontSize: 12,
              padding: "3px 9px",
              borderRadius: 999,
              border: `1px solid ${isTrace ? C.blue300 : C.n300}`,
              color: isTrace ? C.navy : C.n500,
              background: isTrace ? C.blue50 : C.n0,
              transition: "all 200ms ease-out",
            }}
          >
            工程師問：{q}
          </span>
        ))}
      </div>

      <div role="group" aria-label="切換紀錄方式" style={{ display: "flex", gap: 8 }}>
        {tabBtn("video", "錄影", Film)}
        {tabBtn("trace", "StepTrace 錄製檔", Footprints)}
      </div>

      <div style={{ minHeight: 230, border: `1px solid ${C.n200}`, borderRadius: 8, padding: 14 }}>
        <div style={{ fontSize: 12, color: C.n500, marginBottom: 10 }}>
          操作情境「員工申請請假後主管核准」（示意）
        </div>
        <motion.div
          key={mode}
          initial={reduce || !touched ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reduce ? 0 : 0.25, ease: "easeOut" }}
        >
          {isTrace ? <TraceList /> : <FilmStrip reduce={reduce} />}
        </motion.div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
        {DIMS.map((d) => {
          const ok = isTrace ? true : d.videoOk;
          const Icon = d.icon;
          return (
            <div
              key={d.label}
              style={{
                border: `1px solid ${C.n200}`,
                borderRadius: 8,
                padding: "10px 12px",
                display: "flex",
                flexDirection: "column",
                gap: 6,
                minHeight: 96,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 600, color: C.n900 }}>
                <Icon size={15} color={C.navy} />
                {d.label}
                <span style={{ marginLeft: "auto", display: "inline-flex", color: ok ? C.success : C.n400 }}>
                  {ok ? <Check size={16} aria-label="做得到" /> : <X size={16} aria-label="做不到" />}
                </span>
              </div>
              <div style={{ fontSize: 13, lineHeight: 1.6 }}>{isTrace ? d.trace : d.video}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
