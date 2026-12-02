import { useEffect, useRef, useState, type CSSProperties } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Archive, Ban, CircleCheck, TriangleAlert } from "lucide-react";

const C = {
  blue700: "#1b4f9c",
  blue500: "#2c6ebb",
  blue100: "#d6e4f5",
  blue50: "#eef4fb",
  orange400: "#ed9b26",
  orange600: "#c7641a",
  orange50: "#fdf4e6",
  n0: "#ffffff",
  n100: "#eef1f6",
  n200: "#e1e6ee",
  n300: "#cbd3df",
  n400: "#9aa6b8",
  n500: "#6c798e",
  n700: "#3a4456",
  n900: "#161c28",
};
const MONO = "ui-monospace, SFMono-Regular, Menlo, monospace";

// 時間軸為示意：只有「通常不到 1 秒」「300 ms」「5 秒」「20 則」是原文的數字
const T_MAX = 1600;
const INJECT = 240; // content script 注入（HTML 解析完之後）
const CONFIRM = 700; // 和擴充功能確認這一頁還在錄
const HOLD = 300;
const SCENARIO_AT = 520;

type Mode = "recording" | "notRecording" | "timeout";
const MODES: { value: Mode; label: string }[] = [
  { value: "recording", label: "確認：還在錄" },
  { value: "notRecording", label: "確認：這一頁不錄" },
  { value: "timeout", label: "超過 5 秒沒確認" },
];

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

type Zone = "lost" | "buffer" | "hold" | "late";
function zoneOf(t: number): Zone {
  if (t < INJECT) return "lost";
  if (t < CONFIRM) return "buffer";
  if (t <= CONFIRM + HOLD) return "hold";
  return "late";
}

const ZONE_TEXT: Record<Zone, string> = {
  lost: "太早送：content script 還沒注入，收不到。",
  buffer: "確認前送的：先暫存，確認錄製後補寫，接在「重新載入後繼續錄製」後面。",
  hold: "確認後 300 ms 內送的：以網頁送的為準，不自動記這一頁的 page。",
  late: "超過 300 ms 才送：自動的 page 已經記下，網頁送的照常寫（功能、頁面名稱不同時會多一站）。",
};

interface Row {
  key: string;
  label: string;
  kind: "start" | "web" | "auto" | "other";
}

export default function BridgeStartupBuffer() {
  const reduce = useReducedMotion();
  const [t, setT] = useState(420);
  const [sendPage, setSendPage] = useState(true);
  const [sendScenario, setSendScenario] = useState(true);
  const [mode, setMode] = useState<Mode>("recording");
  const { ref, width } = useMeasuredWidth(560);

  const H = 180;
  const padL = 20;
  const padR = 20;
  const x = (ms: number) => padL + (ms / T_MAX) * (width - padL - padR);
  const zone = zoneOf(t);
  const pageReceived = sendPage && zone !== "lost";

  let rows: Row[] = [];
  let note: { ok: boolean; text: string };
  if (mode !== "recording") {
    rows = [];
    note = {
      ok: false,
      text:
        mode === "timeout"
          ? "超過 5 秒還沒確認，暫存的事件就丟掉。暫存只在記憶體裡。"
          : "確認這一頁不錄（不是錄製中的分頁、錄製暫停中、已經停止），暫存的事件就丟掉。",
    };
  } else {
    const start: Row = { key: "start", label: "重新載入後繼續錄製", kind: "start" };
    const web: Row = { key: "web", label: "page（網頁送的）", kind: "web" };
    const auto: Row = { key: "auto", label: "page（自動記錄）", kind: "auto" };
    const sc: Row = { key: "sc", label: "scenario（網頁送的）", kind: "other" };
    const others = sendScenario ? [sc] : [];
    if (pageReceived && (zone === "buffer" || zone === "hold")) {
      rows = [start, web, ...others];
      note = { ok: true, text: "網頁的 page 寫在最前面，這段時間送的其他事件依送出的順序接在後面。開頭的 page 時間點最多會比實際晚 300 ms。" };
    } else if (pageReceived && zone === "late") {
      rows = [start, auto, ...others, web];
      note = { ok: false, text: ZONE_TEXT.late };
    } else {
      rows = [start, auto, ...others];
      note = {
        ok: !sendPage,
        text: sendPage
          ? "網頁的 page 太早送、沒收到，等於沒送：先自動記一筆，再寫其他事件。"
          : "網頁沒送 page，就先自動記一筆，再寫其他事件。",
      };
    }
  }

  const axisY = 104;
  const dur = reduce ? 0 : 0.25;
  const zoneRect = (from: number, to: number, fill: string) => (
    <rect x={x(from)} y={axisY - 46} width={Math.max(0, x(to) - x(from))} height={46} fill={fill} />
  );

  const pill = (on: boolean): CSSProperties => ({
    padding: "5px 10px",
    borderRadius: 999,
    fontSize: 12.5,
    border: `1px solid ${on ? C.blue700 : C.n200}`,
    background: on ? C.blue700 : C.n0,
    color: on ? C.n0 : C.n700,
    cursor: "pointer",
  });

  const rowColor = (k: Row["kind"]) =>
    k === "start" ? C.n500 : k === "web" ? C.orange600 : k === "auto" ? C.blue700 : C.n700;

  return (
    <div className="not-prose" style={{ width: "100%", display: "flex", flexDirection: "column", gap: 12, color: C.n900 }}>
      <div role="group" aria-label="確認結果" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {MODES.map((m) => (
          <button key={m.value} type="button" style={pill(mode === m.value)} aria-pressed={mode === m.value} onClick={() => setMode(m.value)}>
            {m.label}
          </button>
        ))}
      </div>

      <label style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12.5, color: C.n700, flexWrap: "wrap" }}>
        網頁送 page 的時間點
        <input
          type="range"
          min={0}
          max={T_MAX}
          step={10}
          value={t}
          disabled={!sendPage}
          onChange={(e) => setT(Number(e.target.value))}
          style={{ flex: "1 1 200px", accentColor: C.blue500 }}
          aria-label="網頁送 page 的時間點"
        />
      </label>

      <svg
        ref={ref}
        viewBox={`0 0 ${width} ${H}`}
        width="100%"
        role="img"
        aria-label={`頁面載入時間軸：content script 注入、確認錄製、等待 300 ms 三個階段；網頁送 page 的時間點落在「${ZONE_TEXT[zone]}」`}
        style={{ display: "block" }}
      >
        {zoneRect(0, INJECT, C.n100)}
        {zoneRect(INJECT, CONFIRM, C.orange50)}
        {mode === "recording" && zoneRect(CONFIRM, CONFIRM + HOLD, C.blue50)}

        <g fontSize={11} fill={C.n500}>
          <text x={x(INJECT / 2)} y={axisY - 30} textAnchor="middle">收不到</text>
          <text x={x((INJECT + CONFIRM) / 2)} y={axisY - 30} textAnchor="middle" fill={C.orange600}>暫存</text>
          {mode === "recording" && (
            <text x={x(CONFIRM + HOLD / 2)} y={axisY - 30} textAnchor="middle" fill={C.blue700}>等 300 ms</text>
          )}
          {mode === "recording" && (
            <text x={x((CONFIRM + HOLD + T_MAX) / 2)} y={axisY - 30} textAnchor="middle">照常寫</text>
          )}
        </g>

        <line x1={padL} x2={width - padR} y1={axisY} y2={axisY} stroke={C.n300} />
        {[
          { at: 0, label: "開始解析 HTML" },
          { at: INJECT, label: "content script 注入" },
          { at: CONFIRM, label: mode === "timeout" ? "（遲遲沒確認）" : "確認錄製（通常不到 1 秒）" },
          ...(mode === "recording" ? [{ at: CONFIRM + HOLD, label: "+300 ms" }] : []),
        ].map((m, i) => (
          <g key={m.label}>
            <line x1={x(m.at)} x2={x(m.at)} y1={axisY - 46} y2={axisY + 6} stroke={C.n400} strokeDasharray={i === 0 ? undefined : "3 3"} />
            <text
              x={x(m.at) + (i === 0 ? 0 : 4)}
              y={axisY + 20 + (i % 2) * 14}
              fontSize={10.5}
              fill={C.n500}
              textAnchor="start"
            >
              {m.label}
            </text>
          </g>
        ))}

        {sendScenario && (
          <g>
            <circle cx={x(SCENARIO_AT)} cy={axisY} r={5} fill={C.n0} stroke={C.n700} strokeWidth={1.5} />
            <text x={x(SCENARIO_AT)} y={axisY - 52} fontSize={10.5} fill={C.n700} textAnchor="middle">scenario</text>
          </g>
        )}

        {sendPage && (
          <g transform={`translate(${x(t)} 0)`}>
            <line x1={0} x2={0} y1={axisY} y2={axisY + 46} stroke={zone === "lost" ? C.n400 : C.orange400} strokeWidth={1.5} />
            <circle cx={0} cy={axisY} r={6} fill={zone === "lost" ? C.n400 : C.orange400} />
            <text x={0} y={axisY + 56} fontSize={11} fill={zone === "lost" ? C.n500 : C.orange600} textAnchor="middle">
              page
            </text>
          </g>
        )}
      </svg>

      <div style={{ fontSize: 12.5, color: zone === "lost" && sendPage ? C.orange600 : C.n700 }}>
        {sendPage ? ZONE_TEXT[zone] : "網頁沒送 page。"}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 12 }}>
        <section style={{ border: `1px solid ${C.n200}`, borderRadius: 8, padding: 12 }}>
          <h4 style={{ margin: "0 0 8px", fontSize: 13, color: C.blue700, display: "flex", alignItems: "center", gap: 6 }}>
            <Archive size={14} /> 錄製檔裡的順序
          </h4>
          {rows.length === 0 ? (
            <div style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13, color: C.n500 }}>
              <Ban size={14} /> 沒有寫入任何事件
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {rows.map((r, i) => (
                <motion.div
                  key={r.key}
                  layout={!reduce}
                  transition={{ duration: dur }}
                  style={{
                    display: "flex",
                    gap: 8,
                    alignItems: "center",
                    fontSize: 12.5,
                    padding: "4px 8px",
                    borderLeft: `3px solid ${rowColor(r.kind)}`,
                    color: rowColor(r.kind),
                    fontFamily: r.kind === "start" ? undefined : MONO,
                  }}
                >
                  <span style={{ fontFamily: MONO, color: C.n400, minWidth: 14 }}>{i + 1}</span>
                  {r.label}
                </motion.div>
              ))}
            </div>
          )}
        </section>
        <section
          style={{
            border: `1px solid ${note.ok ? C.blue100 : C.orange400}`,
            background: note.ok ? C.n0 : C.orange50,
            borderRadius: 8,
            padding: 12,
            fontSize: 13,
            lineHeight: 1.6,
            color: C.n700,
          }}
        >
          <div style={{ display: "flex", gap: 6, alignItems: "center", fontWeight: 600, color: note.ok ? C.blue700 : C.orange600, marginBottom: 6 }}>
            {note.ok ? <CircleCheck size={14} /> : <TriangleAlert size={14} />}
            {note.ok ? "不會變成兩站" : "留意"}
          </div>
          {note.text}
        </section>
      </div>

      <div role="group" aria-label="網頁送的事件" style={{ display: "flex", flexWrap: "wrap", gap: 12, fontSize: 12.5, color: C.n700 }}>
        <label style={{ display: "inline-flex", gap: 6, alignItems: "center", cursor: "pointer" }}>
          <input type="checkbox" checked={sendPage} onChange={(e) => setSendPage(e.target.checked)} style={{ accentColor: C.blue500 }} />
          網頁一載入就送 page
        </label>
        <label style={{ display: "inline-flex", gap: 6, alignItems: "center", cursor: "pointer" }}>
          <input type="checkbox" checked={sendScenario} onChange={(e) => setSendScenario(e.target.checked)} style={{ accentColor: C.blue500 }} />
          確認前也送了一個 scenario
        </label>
        <span style={{ color: C.n400 }}>時間軸為示意，刻度不代表實際毫秒數</span>
      </div>
    </div>
  );
}
