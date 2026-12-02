import { useEffect, useRef, useState, type CSSProperties } from "react";
import { motion, useReducedMotion } from "motion/react";
import { MapPin, TriangleAlert, CircleCheck } from "lucide-react";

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
  success: "#2e9e6b",
};
const MONO = "ui-monospace, SFMono-Regular, Menlo, monospace";

const T_MIN = -600;
const T_MAX = 1200;
const MERGE = 300;
const OLD_URL = "/home";
const NEW_URL = "/leave";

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

interface Entry {
  key: string;
  at: number;
  source: "web" | "auto";
  url: string;
  feature: string;
  role: string;
  page: string;
}

const PRESETS: { label: string; t: number }[] = [
  { label: "先換網址，馬上送", t: 80 },
  { label: "換頁超過 300 ms 才送", t: 700 },
  { label: "先送 page 再換網址", t: -250 },
];

export default function BridgePageMerge() {
  const reduce = useReducedMotion();
  const [t, setT] = useState(80);
  const [domainKnown, setDomainKnown] = useState(true);
  const [sameStation, setSameStation] = useState(false);
  const { ref, width } = useMeasuredWidth(560);

  const H = 150;
  const padL = 24;
  const padR = 24;
  const x = (ms: number) => padL + ((ms - T_MIN) / (T_MAX - T_MIN)) * (width - padL - padR);

  const autoFeature = domainKnown ? "LV-01" : "hr.example.com";
  const autoRole = domainKnown ? "主管" : "未記錄";

  // 依原文規則算出寫進錄製檔的 page
  const webUrl = t < 0 ? OLD_URL : NEW_URL;
  const web: Entry = { key: "web", at: t, source: "web", url: webUrl, feature: "LV-01", role: "主管", page: "請假單" };
  const auto: Entry = {
    key: "auto",
    at: 0,
    source: "auto",
    url: NEW_URL,
    feature: t < 0 ? "LV-01" : autoFeature,
    role: t < 0 ? "主管" : autoRole,
    page: "（自動記錄）",
  };

  let entries: Entry[];
  let verdict: { ok: boolean; text: string };
  if (t < 0) {
    entries = [web, auto];
    verdict = {
      ok: false,
      text: `送的時候補上的是舊網址 ${OLD_URL}；換網址後 StepTrace 會再自動記一筆新網址的 page。`,
    };
  } else if (t <= MERGE) {
    entries = [web];
    verdict = { ok: true, text: "網頁送的 page 前後 300 ms 內偵測到同一個網址的改變，不再自動寫，以網頁送的為準。" };
  } else {
    entries = [auto, web];
    verdict = sameStation
      ? { ok: true, text: "自動記錄的 page 已經寫出，網頁送的照常寫；功能、頁面名稱、網址都相同，事件清單和路線合成一站。" }
      : { ok: false, text: "自動記錄的 page 已經寫出，網頁送的照常寫；功能或頁面名稱不同，就是新的一站。" };
  }
  const stations = t > MERGE && sameStation ? 1 : entries.length;

  const ticks = [-600, -300, 0, 300, 600, 900, 1200];
  const axisY = 96;
  const bandL = x(Math.max(T_MIN, t - MERGE));
  const bandR = x(Math.min(T_MAX, t + MERGE));

  const pill = (on: boolean): CSSProperties => ({
    padding: "5px 10px",
    borderRadius: 999,
    fontSize: 12.5,
    border: `1px solid ${on ? C.blue700 : C.n200}`,
    background: on ? C.blue700 : C.n0,
    color: on ? C.n0 : C.n700,
    cursor: "pointer",
  });

  return (
    <div className="not-prose" style={{ width: "100%", display: "flex", flexDirection: "column", gap: 12, color: C.n900 }}>
      <div role="group" aria-label="常見情況" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {PRESETS.map((p) => (
          <button key={p.label} type="button" style={pill(Math.abs(t - p.t) < 1)} onClick={() => setT(p.t)}>
            {p.label}
          </button>
        ))}
      </div>

      <label style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12.5, color: C.n700, flexWrap: "wrap" }}>
        網頁送 page 的時間（以網址改變為 0）
        <input
          type="range"
          min={T_MIN}
          max={T_MAX}
          step={10}
          value={t}
          onChange={(e) => setT(Number(e.target.value))}
          style={{ flex: "1 1 200px", accentColor: C.blue500 }}
          aria-label="網頁送 page 的時間，相對於網址改變的毫秒數"
        />
        <span style={{ fontFamily: MONO, minWidth: 70, color: t < 0 ? C.orange600 : C.n900 }}>
          {t > 0 ? "+" : ""}
          {t} ms
        </span>
      </label>

      <svg
        ref={ref}
        viewBox={`0 0 ${width} ${H}`}
        width="100%"
        role="img"
        aria-label={`時間軸：網址在 0 ms 改變，網頁在 ${t} ms 送 page，錄製檔寫入 ${entries.length} 筆 page，路線 ${stations} 站。`}
        style={{ display: "block" }}
      >
        {/* 合併範圍 */}
        <rect x={bandL} y={axisY - 44} width={Math.max(0, bandR - bandL)} height={60} fill={C.blue50} stroke={C.blue100} />
        <text x={(bandL + bandR) / 2} y={axisY - 50} fontSize={11} fill={C.blue500} textAnchor="middle">
          網頁 page 前後 300 ms
        </text>

        {/* 軸 */}
        <line x1={padL} x2={width - padR} y1={axisY} y2={axisY} stroke={C.n300} />
        {ticks.map((v) => (
          <g key={v}>
            <line x1={x(v)} x2={x(v)} y1={axisY} y2={axisY + 5} stroke={C.n300} />
            <text x={x(v)} y={axisY + 18} fontSize={10.5} fill={C.n500} textAnchor="middle" fontFamily={MONO}>
              {v > 0 ? `+${v}` : v}
            </text>
          </g>
        ))}
        <text x={width - padR} y={axisY + 34} fontSize={10.5} fill={C.n400} textAnchor="end">
          ms
        </text>

        {/* 網址改變 */}
        <line x1={x(0)} x2={x(0)} y1={axisY - 40} y2={axisY} stroke={C.n700} strokeWidth={1.5} />
        <text x={x(0) + 6} y={axisY - 28} fontSize={11.5} fill={C.n700}>
          網址改變
        </text>
        <text x={x(0) + 6} y={axisY - 14} fontSize={10.5} fill={C.n500} fontFamily={MONO}>
          {OLD_URL} → {NEW_URL}
        </text>
        {t > MERGE || t < 0 ? (
          <circle cx={x(0)} cy={axisY} r={6} fill={C.n0} stroke={C.n500} strokeWidth={1.5} />
        ) : (
          <circle cx={x(0)} cy={axisY} r={6} fill={C.n0} stroke={C.n300} strokeDasharray="2 2" />
        )}

        {/* 網頁送 page */}
        <g transform={`translate(${x(t)} 0)`}>
          <line x1={0} x2={0} y1={axisY} y2={axisY + 40} stroke={C.orange400} strokeWidth={1.5} />
          <circle cx={0} cy={axisY} r={6} fill={C.orange400} />
          <text x={0} y={axisY + 52} fontSize={11.5} fill={C.orange600} textAnchor="middle">
            trace("page")
          </text>
        </g>
      </svg>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 12 }}>
        <section style={{ border: `1px solid ${C.n200}`, borderRadius: 8, padding: 12 }}>
          <h4 style={{ margin: "0 0 8px", fontSize: 13, color: C.blue700 }}>寫進錄製檔的 page（依時間）</h4>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {entries.map((e) => (
              <motion.div
                key={e.key + e.url}
                layout={!reduce}
                initial={reduce ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                style={{
                  borderLeft: `3px solid ${e.source === "web" ? C.orange400 : C.n400}`,
                  padding: "4px 8px",
                  background: C.n0,
                  fontSize: 12,
                  fontFamily: MONO,
                  color: C.n700,
                  lineHeight: 1.5,
                }}
              >
                <div style={{ fontFamily: "inherit", color: e.source === "web" ? C.orange600 : C.n500 }}>
                  {e.source === "web" ? "網頁送的" : "自動記錄"}　{e.at >= 0 ? `+${e.at}` : e.at} ms
                </div>
                feature: {e.feature}　role: {e.role}
                <br />
                {e.source === "web" ? `page: ${e.page}　` : ""}url: {e.url}
              </motion.div>
            ))}
          </div>
        </section>

        <section style={{ border: `1px solid ${verdict.ok ? C.blue100 : C.orange400}`, background: verdict.ok ? C.n0 : C.orange50, borderRadius: 8, padding: 12 }}>
          <h4 style={{ margin: "0 0 8px", fontSize: 13, color: verdict.ok ? C.blue700 : C.orange600, display: "flex", alignItems: "center", gap: 6 }}>
            {verdict.ok ? <CircleCheck size={14} /> : <TriangleAlert size={14} />}
            事件清單和路線：{stations} 站
          </h4>
          <div style={{ display: "flex", alignItems: "center", gap: 6, margin: "6px 0 10px" }} aria-hidden="true">
            {Array.from({ length: stations }).map((_, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                {i > 0 && <div style={{ width: 28, height: 1.5, background: C.n300 }} />}
                <MapPin size={18} color={i === 0 && stations === 2 ? C.n500 : C.blue500} />
              </div>
            ))}
          </div>
          <div style={{ fontSize: 13, lineHeight: 1.6, color: C.n700 }}>{verdict.text}</div>
        </section>
      </div>

      <div role="group" aria-label="自動記錄的條件" style={{ display: "flex", flexWrap: "wrap", gap: 12, fontSize: 12.5, color: C.n700 }}>
        <label style={{ display: "inline-flex", gap: 6, alignItems: "center", cursor: "pointer" }}>
          <input type="checkbox" checked={domainKnown} onChange={(e) => setDomainKnown(e.target.checked)} style={{ accentColor: C.blue500 }} />
          同一個網域裡網頁送過 page（feature、role 沿用）
        </label>
        <label
          style={{
            display: "inline-flex",
            gap: 6,
            alignItems: "center",
            cursor: t > MERGE ? "pointer" : "not-allowed",
            opacity: t > MERGE ? 1 : 0.5,
          }}
        >
          <input
            type="checkbox"
            disabled={t <= MERGE}
            checked={sameStation}
            onChange={(e) => setSameStation(e.target.checked)}
            style={{ accentColor: C.blue500 }}
          />
          兩筆的功能、頁面名稱、網址都相同
        </label>
      </div>
    </div>
  );
}
