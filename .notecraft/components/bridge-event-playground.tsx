import { useMemo, useState, type CSSProperties } from "react";
import { Check, CircleSlash, FileJson, Send, X } from "lucide-react";

const C = {
  blue700: "#1b4f9c",
  blue500: "#2c6ebb",
  blue50: "#eef4fb",
  blue100: "#d6e4f5",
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
  success50: "#e7f6ee",
};

const MONO = "ui-monospace, SFMono-Regular, Menlo, monospace";
const LIMIT = 10 * 1024;

type TagOption = "role" | "scenario" | "action" | "reset" | "page" | "recording-start" | "Action";
const TAGS: { value: TagOption; note: string }[] = [
  { value: "role", note: "切換角色" },
  { value: "scenario", note: "開始情境" },
  { value: "action", note: "完成動作" },
  { value: "reset", note: "重設資料" },
  { value: "page", note: "目前位置" },
  { value: "recording-start", note: "擴充功能專用" },
  { value: "Action", note: "大小寫不同" },
];
const VALID_TAGS = ["role", "scenario", "action", "reset", "page"];

type Denied = "omit" | "true" | "false";

interface Fields {
  from: string;
  to: string;
  label: string;
  feature: string;
  role: string;
  page: string;
  denied: Denied;
}

const INITIAL: Fields = {
  from: "員工",
  to: "主管",
  label: "送出申請",
  feature: "LV-01",
  role: "主管",
  page: "請假單",
  denied: "omit",
};

const FAKE_URL = "https://hr.example.com/leave";
const FAKE_TITLE = "請假單 - HR";

function q(s: string): string {
  return JSON.stringify(s);
}

function bytes(s: string): number {
  return new TextEncoder().encode(s).length;
}

interface CheckItem {
  label: string;
  ok: boolean;
  why: string;
}

export default function BridgeEventPlayground() {
  const [tag, setTag] = useState<TagOption>("action");
  const [f, setF] = useState<Fields>(INITIAL);
  const [wrongType, setWrongType] = useState(false);
  const [withId, setWithId] = useState(false);
  const [resetPayload, setResetPayload] = useState(false);
  const [sendUrl, setSendUrl] = useState(false);
  const [padding, setPadding] = useState(0);
  const [recording, setRecording] = useState(true);
  const [fromIframe, setFromIframe] = useState(false);
  const [wrongSource, setWrongSource] = useState(false);

  const set = (k: keyof Fields) => (v: string) => setF((p) => ({ ...p, [k]: v }));

  // 組出網頁要送的 payload（用字串描述，方便顯示 label 為數字的情況）
  const payloadEntries = useMemo((): [string, string][] | null => {
    const e: [string, string][] = [];
    const labelVal = wrongType ? "3" : q(f.label);
    switch (tag) {
      case "role":
        e.push(["from", wrongType ? "3" : q(f.from)], ["to", q(f.to)]);
        break;
      case "scenario":
      case "action":
      case "Action":
        e.push(["label", labelVal]);
        if (withId) e.push(["id", q(tag === "scenario" ? "S-01" : "A-03")]);
        break;
      case "reset":
        if (!resetPayload) return null;
        break;
      case "page":
      case "recording-start":
        e.push(["feature", wrongType ? "3" : q(f.feature)], ["role", q(f.role)], ["page", q(f.page)]);
        if (f.denied !== "omit") e.push(["denied", f.denied]);
        if (sendUrl) e.push(["url", q("/whatever")], ["title", q("網頁自己給的標題")]);
        break;
    }
    if (padding > 0) e.push(["note", q("說".repeat(padding))]);
    return e;
  }, [tag, f, wrongType, withId, resetPayload, sendUrl, padding]);

  const payloadJson = payloadEntries ? `{${payloadEntries.map(([k, v]) => `${q(k)}:${v}`).join(",")}}` : "";
  const size = payloadEntries ? bytes(payloadJson) : 2;

  const requiredOk = (() => {
    if (wrongType && tag !== "reset") return false;
    return true;
  })();

  const checks: CheckItem[] = [
    {
      label: "頂層頁面自己的 window 送的",
      ok: !fromIframe,
      why: "從 iframe 送的不收，請讓頂層頁面送。",
    },
    {
      label: 'source 是 "rrweb-recorder"',
      ok: !wrongSource,
      why: 'source 不是 "rrweb-recorder"，整則忽略。',
    },
    {
      label: "tag 在清單裡（大小寫一樣）",
      ok: VALID_TAGS.includes(tag),
      why:
        tag === "recording-start"
          ? "recording-start、recording-stop 只由擴充功能自己寫，網頁送的會被忽略。"
          : "tag 不在清單裡（大小寫要一樣）。",
    },
    {
      label: "payload 轉 JSON 後不超過 10 KB",
      ok: size <= LIMIT,
      why: "超過 10 KB（UTF-8，中文一個字 3 個位元組）。不要把表單內容、清單資料放進來。",
    },
    {
      label: "必要欄位齊全、型別正確",
      ok: requiredOk,
      why: "必要欄位缺少或型別不對（例如 label 是數字），整則忽略。",
    },
    {
      label: "正在錄製這個分頁",
      ok: recording,
      why: "沒有在錄製、錄製暫停中，或不是正在錄製的分頁。",
    },
  ];
  const firstFail = checks.findIndex((c) => !c.ok);
  const accepted = firstFail === -1;

  // 寫進錄製檔的 payload
  const recorded = useMemo(() => {
    if (!accepted) return null;
    const obj: Record<string, unknown> = {};
    (payloadEntries ?? []).forEach(([k, v]) => {
      obj[k] = JSON.parse(v) as unknown;
    });
    if (tag === "page") {
      delete obj.url;
      delete obj.title;
      obj.url = FAKE_URL;
      obj.title = FAKE_TITLE;
    }
    if (typeof obj.note === "string" && obj.note.length > 12) obj.note = `${obj.note.slice(0, 12)}…（共 ${padding} 字）`;
    return obj;
  }, [accepted, payloadEntries, tag, padding]);

  const replayText = (() => {
    switch (tag) {
      case "role":
        return `切換角色：${f.from} → ${f.to}`;
      case "scenario":
        return `情境：${f.label}`;
      case "action":
        return `動作：${f.label}`;
      case "reset":
        return "重設資料";
      case "page":
        return `頁面：${f.page}${f.denied === "true" ? "（沒有權限）" : ""}`;
      default:
        return "";
    }
  })();

  const target = fromIframe ? "parent" : "window";
  const src = wrongSource ? q("steptrace") : q("rrweb-recorder");
  const payloadCode = payloadEntries
    ? `{ ${payloadEntries.map(([k, v]) => `${k}: ${k === "note" && padding > 12 ? `"${"說".repeat(6)}…"` : v}`).join(", ")} }`
    : null;
  const code = `${target}.postMessage({\n  source: ${src},\n  tag: ${q(tag)},${payloadCode ? `\n  payload: ${payloadCode},` : ""}\n}, "*");`;

  const label: CSSProperties = { fontSize: 12, color: C.n500, display: "block", marginBottom: 4 };
  const input: CSSProperties = {
    width: "100%",
    border: `1px solid ${C.n300}`,
    borderRadius: 6,
    padding: "6px 8px",
    fontSize: 13,
    color: C.n900,
    background: C.n0,
    boxSizing: "border-box",
  };
  const toggle = (on: boolean, onChange: (v: boolean) => void, text: string, warn = false) => (
    <label
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        fontSize: 12.5,
        color: on && warn ? C.orange600 : C.n700,
        cursor: "pointer",
        padding: "4px 8px",
        borderRadius: 999,
        border: `1px solid ${on ? (warn ? C.orange400 : C.blue500) : C.n200}`,
        background: on ? (warn ? C.orange50 : C.blue50) : C.n0,
      }}
    >
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} style={{ accentColor: C.blue500 }} />
      {text}
    </label>
  );

  const textField = (k: keyof Fields, name: string) => (
    <div style={{ flex: "1 1 120px", minWidth: 0 }}>
      <span style={label}>
        <code style={{ fontFamily: MONO }}>{name}</code>
      </span>
      <input style={input} value={f[k]} onChange={(e) => set(k)(e.target.value)} />
    </div>
  );

  return (
    <div className="not-prose" style={{ width: "100%", display: "flex", flexDirection: "column", gap: 14, color: C.n900 }}>
      {/* tag 選擇 */}
      <div role="group" aria-label="選擇 tag" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {TAGS.map((t) => {
          const on = t.value === tag;
          const invalid = !VALID_TAGS.includes(t.value);
          return (
            <button
              key={t.value}
              type="button"
              onClick={() => setTag(t.value)}
              aria-pressed={on}
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "flex-start",
                padding: "6px 10px",
                borderRadius: 8,
                border: `1px solid ${on ? C.blue700 : invalid ? C.n300 : C.n200}`,
                borderStyle: invalid ? "dashed" : "solid",
                background: on ? C.blue700 : C.n0,
                color: on ? C.n0 : C.n900,
                cursor: "pointer",
              }}
            >
              <span style={{ fontFamily: MONO, fontSize: 13, fontWeight: 600 }}>{t.value}</span>
              <span style={{ fontSize: 11, opacity: 0.75 }}>{t.note}</span>
            </button>
          );
        })}
      </div>

      {/* 欄位 */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        {tag === "role" && (
          <>
            {textField("from", "from")}
            {textField("to", "to")}
          </>
        )}
        {(tag === "scenario" || tag === "action" || tag === "Action") && textField("label", "label")}
        {(tag === "page" || tag === "recording-start") && (
          <>
            {textField("feature", "feature")}
            {textField("role", "role")}
            {textField("page", "page")}
            <div style={{ flex: "1 1 120px" }}>
              <span style={label}>
                <code style={{ fontFamily: MONO }}>denied</code>（可省略）
              </span>
              <select style={input} value={f.denied} onChange={(e) => set("denied")(e.target.value)}>
                <option value="omit">省略</option>
                <option value="true">true</option>
                <option value="false">false</option>
              </select>
            </div>
          </>
        )}
        {tag === "reset" && (
          <div style={{ fontSize: 13, color: C.n500, alignSelf: "center" }}>reset 不需要必要欄位，可以不帶 payload。</div>
        )}
      </div>

      <div role="group" aria-label="其他情況" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {tag !== "reset" && toggle(wrongType, setWrongType, tag === "role" ? "from 改成數字" : tag === "page" || tag === "recording-start" ? "feature 改成數字" : "label 改成數字", true)}
        {(tag === "scenario" || tag === "action") && toggle(withId, setWithId, "多帶 id 欄位")}
        {tag === "reset" && toggle(resetPayload, setResetPayload, "帶空的 payload")}
        {tag === "page" && toggle(sendUrl, setSendUrl, "也送 url、title")}
        {toggle(!recording, (v) => setRecording(!v), "沒在錄製／暫停中", true)}
        {toggle(fromIframe, setFromIframe, "從 iframe 送", true)}
        {toggle(wrongSource, setWrongSource, "source 寫錯", true)}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={{ fontSize: 12.5, color: C.n700 }}>在 payload 多塞中文字</span>
        <input
          type="range"
          min={0}
          max={4000}
          step={50}
          value={padding}
          onChange={(e) => setPadding(Number(e.target.value))}
          aria-label="在 payload 多塞幾個中文字"
          style={{ flex: "1 1 160px", accentColor: C.blue500 }}
        />
        <span style={{ fontFamily: MONO, fontSize: 12.5, color: size > LIMIT ? C.orange600 : C.n700, minWidth: 150 }}>
          {padding} 字 → {size.toLocaleString()} / {LIMIT.toLocaleString()} bytes
        </span>
      </div>
      <div style={{ height: 6, borderRadius: 3, background: C.n100, overflow: "hidden" }} aria-hidden="true">
        <div
          style={{
            height: "100%",
            width: `${Math.min(100, (size / LIMIT) * 100)}%`,
            background: size > LIMIT ? C.orange400 : C.blue500,
            transition: "width 120ms",
          }}
        />
      </div>

      {/* 三欄：程式碼 → 檢查 → 結果 */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 12 }}>
        <section style={{ border: `1px solid ${C.n200}`, borderRadius: 8, padding: 12, minWidth: 0 }}>
          <h4 style={{ margin: "0 0 8px", fontSize: 13, color: C.blue700, display: "flex", alignItems: "center", gap: 6 }}>
            <Send size={14} /> 網頁送出
          </h4>
          <pre
            style={{
              margin: 0,
              fontFamily: MONO,
              fontSize: 12,
              lineHeight: 1.55,
              whiteSpace: "pre-wrap",
              wordBreak: "break-all",
              color: C.n700,
            }}
          >
            {code}
          </pre>
        </section>

        <section style={{ border: `1px solid ${C.n200}`, borderRadius: 8, padding: 12 }}>
          <h4 style={{ margin: "0 0 8px", fontSize: 13, color: C.blue700 }}>content script 檢查</h4>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {checks.map((c, i) => {
              const skipped = firstFail !== -1 && i > firstFail;
              const fail = i === firstFail;
              return (
                <div
                  key={c.label}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    fontSize: 12.5,
                    color: skipped ? C.n400 : fail ? C.orange600 : C.n700,
                    fontWeight: fail ? 600 : 400,
                  }}
                >
                  {skipped ? (
                    <CircleSlash size={14} color={C.n300} />
                  ) : fail ? (
                    <X size={14} color={C.orange600} />
                  ) : (
                    <Check size={14} color={C.success} />
                  )}
                  {c.label}
                </div>
              );
            })}
          </div>
        </section>

        <section
          style={{
            border: `1px solid ${accepted ? C.blue100 : C.orange400}`,
            background: accepted ? C.n0 : C.orange50,
            borderRadius: 8,
            padding: 12,
            minWidth: 0,
          }}
          aria-live="polite"
        >
          <h4 style={{ margin: "0 0 8px", fontSize: 13, color: accepted ? C.blue700 : C.orange600, display: "flex", alignItems: "center", gap: 6 }}>
            <FileJson size={14} /> {accepted ? "寫進錄製檔" : "直接忽略"}
          </h4>
          {accepted && recorded ? (
            <>
              <pre style={{ margin: 0, fontFamily: MONO, fontSize: 12, lineHeight: 1.55, whiteSpace: "pre-wrap", wordBreak: "break-all", color: C.n700 }}>
                {`tag: ${tag}\npayload: ${JSON.stringify(recorded, null, 2)}`}
              </pre>
              <div style={{ marginTop: 10, fontSize: 12, color: C.n500 }}>回放時顯示</div>
              <div
                style={{
                  marginTop: 4,
                  display: "inline-block",
                  padding: "4px 10px",
                  borderRadius: 999,
                  background: C.blue50,
                  color: C.blue700,
                  fontSize: 13,
                  fontWeight: 600,
                }}
              >
                {replayText}
              </div>
              {tag === "page" && (
                <div style={{ marginTop: 8, fontSize: 12, color: C.n500 }}>
                  url、title 由擴充功能補上目前的網址和 document.title{sendUrl ? "，網頁送的已被換掉" : ""}。
                </div>
              )}
            </>
          ) : (
            <div style={{ fontSize: 13, color: C.n700, lineHeight: 1.6 }}>
              {checks[firstFail]?.why}
              <div style={{ marginTop: 6, fontSize: 12, color: C.n500 }}>不會有錯誤，也不會回應網頁。</div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
