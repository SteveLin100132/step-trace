import type { ImportSummary, RecordingMeta } from "@/lib/recording";

/**
 * side panel 用的純函式（也給工具列小選單、管理頁共用）。
 */

// ─── 從其他地方打開 side panel 並捲到匯入區 ─────────────────────────────

/**
 * 工具列小選單（任務 14）「匯入錄製檔」：在點擊事件裡先呼叫 `chrome.sidePanel.open()`，再寫這個 storage.session key：
 *
 * ```ts
 * await browser.sidePanel.open({ windowId });
 * await browser.storage.session.set({ [SIDEPANEL_INTENT_KEY]: { focus: "import", at: Date.now() } });
 * ```
 *
 * side panel 開啟時會讀出並清掉它，已經開著時會收到變動，都會捲到匯入區並聚焦。
 * 另外 side panel 網址帶 `#import`（`sidepanel.html#import`）也有同樣效果。
 */
export const SIDEPANEL_INTENT_KEY = "steptrace:sidepanel-intent";

export interface SidepanelIntent {
  focus: "import";
  /** 寫入時間；超過 INTENT_TTL_MS 的旗標當作過期（例如小選單寫了但 side panel 沒打開） */
  at: number;
}

export const INTENT_TTL_MS = 30_000;

export function isFreshIntent(value: unknown, now: number): value is SidepanelIntent {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Partial<SidepanelIntent>;
  return v.focus === "import" && typeof v.at === "number" && now - v.at <= INTENT_TTL_MS && v.at - now <= INTENT_TTL_MS;
}

// ─── 目前分頁能不能錄 ─────────────────────────────────────────────────

export type TabRecordability = { ok: true; host: string } | { ok: false; host?: string; reason: string };

const WEB_STORE_HOSTS = ["chromewebstore.google.com", "chrome.google.com"];

/**
 * 依網址判斷能不能錄（只看網址；content script 沒注入這種情況要按下開始時才知道，由 service worker 回 `tab-unavailable`）。
 */
export function recordabilityOf(url: string | undefined): TabRecordability {
  if (!url) return { ok: false, reason: "找不到目前分頁的網址。請切到要錄製的網頁。" };
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, reason: "這個分頁的網址沒辦法辨識，不能錄製。" };
  }
  if (parsed.protocol === "http:" || parsed.protocol === "https:") {
    const host = parsed.host;
    if (WEB_STORE_HOSTS.includes(parsed.hostname) && (parsed.hostname !== "chrome.google.com" || parsed.pathname.startsWith("/webstore"))) {
      return { ok: false, host, reason: "Chrome 線上應用程式商店的頁面不能錄製，Chrome 不允許擴充功能在這裡執行。" };
    }
    return { ok: true, host };
  }
  if (parsed.protocol === "file:") {
    return { ok: false, reason: "本機檔案（file://）不能錄製。請改用 http 或 https 開啟網頁。" };
  }
  const scheme = parsed.protocol.replace(/:$/, "");
  return {
    ok: false,
    reason: `瀏覽器內部頁面（${scheme}://）不能錄製。請切到要錄製的網頁。`,
  };
}

/** 標題列顯示的網域：可以錄時是網域，不能錄時是協定（例如 chrome://extensions → chrome://） */
export function hostLabelOf(url: string | undefined): string {
  if (!url) return "";
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed.host;
    if (parsed.protocol === "file:") return "本機檔案";
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return "";
  }
}

// ─── 清單的時間 ──────────────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * 最近的錄製的時間：今天是「今天 16:40」、昨天「昨天 09:12」、今年「11/29 16:40」、更早「2025/11/29」。
 * 用使用者電腦的時區。
 */
export function formatRecordedAt(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((dayStart(now) - dayStart(date)) / 86_400_000);
  if (diffDays === 0) return `今天 ${time}`;
  if (diffDays === 1) return `昨天 ${time}`;
  if (date.getFullYear() === now.getFullYear()) return `${date.getMonth() + 1}/${date.getDate()} ${time}`;
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}

// ─── 匯入結果 ────────────────────────────────────────────────────────

export interface ImportNotice {
  /** success：全部加入（短暫顯示）；warn：有重複、版本不同或部分錯誤；error：一段都沒加入而且有錯誤 */
  tone: "success" | "warn" | "error";
  /** 一行摘要的各段，例如 [["已加入", 3, "段"], ["", 1, "個錯誤"]]；畫面把數字用粗體 */
  parts: Array<{ before: string; count: number; after: string }>;
  /** 可展開的細節，一行一筆 */
  details: string[];
  /** 短暫顯示後自動收起 */
  transient: boolean;
}

/** 任務 12 的摘要規則：沒有錯誤、重複、版本不同時短暫顯示「已加入 N 段」；否則一行摘要，可展開檔案與原因 */
export function importNoticeOf(summary: ImportSummary): ImportNotice {
  const { added, duplicates, errors, versionMismatch } = summary;
  const clean = errors.length === 0 && duplicates.length === 0 && versionMismatch.length === 0;
  if (clean) {
    return { tone: "success", parts: [{ before: "已加入 ", count: added.length, after: " 段。" }], details: [], transient: true };
  }
  const parts: ImportNotice["parts"] = [{ before: "已加入 ", count: added.length, after: " 段" }];
  if (errors.length) parts.push({ before: "，", count: errors.length, after: " 個錯誤" });
  if (duplicates.length) parts.push({ before: "，", count: duplicates.length, after: " 段已在清單裡" });
  if (versionMismatch.length) parts.push({ before: "，", count: versionMismatch.length, after: " 段版本不同" });
  parts[parts.length - 1]!.after += "。";
  const details = [
    ...errors.map((e) => `錯誤：${e.fileName}：${e.reason}`),
    ...duplicates.map((name) => `已在清單裡，略過：${name}`),
    ...versionMismatch.map((v) => `版本不同：${v.fileName} 使用 rrweb ${v.rrwebVersion}，仍已加入。`),
  ];
  return { tone: added.length === 0 && errors.length > 0 ? "error" : "warn", parts, details, transient: false };
}

/**
 * side panel 頂部「目前分頁」資訊列用的短原因（一行放得下）；可以錄時回傳 null。
 * 完整說明仍用 `recordabilityOf(url).reason`。
 */
export function shortUnavailableReasonOf(url: string | undefined): string | null {
  const r = recordabilityOf(url);
  if (r.ok) return null;
  if (!url) return "找不到目前分頁";
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") return "線上應用程式商店不能錄製";
    if (parsed.protocol === "file:") return "本機檔案不能錄製";
    return `${parsed.protocol}// 頁面不能錄製`;
  } catch {
    return "這個分頁不能錄製";
  }
}

// ─── 依網域顯示錄製（任務 19） ───────────────────────────────────────

/**
 * 分頁網址的網域（含 port），用來和錄製的 `host` 比對、帶給全部錄製的網域篩選。
 * 只有 http、https 有網域；其他（chrome://、file://、沒有網址）是空字串。
 */
export function tabHostOf(url: string | undefined): string {
  if (!url) return "";
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.host : "";
  } catch {
    return "";
  }
}

/** 錄製是不是這個網域的（目前分頁沒有網域時一律不是） */
export function isOfHost(meta: Pick<RecordingMeta, "host">, host: string): boolean {
  return !!host && meta.host === host;
}

export interface RecentView<T> {
  /** 這個網域的錄製段數（頁籤「這個網域 N」） */
  hostCount: number;
  /** 全部錄製段數（頁籤「全部 N」） */
  allCount: number;
  /** 依目前頁籤列出的最近幾段 */
  items: T[];
  /** 其他網域的段數（這個網域沒有錄製時的空狀態說明） */
  otherCount: number;
}

/**
 * side panel「最近的錄製」：`scope` 是「這個網域」時只列目前分頁網域的錄製，「全部」照舊。
 * `metas` 已經由新到舊；最多 `limit` 段。
 */
export function recentViewOf<T extends Pick<RecordingMeta, "host">>(
  metas: readonly T[],
  host: string,
  scope: "host" | "all",
  limit = 3,
): RecentView<T> {
  const mine = metas.filter((meta) => isOfHost(meta, host));
  const source = scope === "host" ? mine : metas;
  return {
    hostCount: mine.length,
    allCount: metas.length,
    items: source.slice(0, limit),
    otherCount: metas.length - mine.length,
  };
}

/** 看不懂的值（舊版、手動改壞）一律當成「這個網域」 */
export function normalizeRecentScope(value: unknown): "host" | "all" {
  return value === "all" ? "all" : "host";
}

/** 頁籤的左右鍵、Home、End：回傳要切到的頁籤（兩個頁籤時左右鍵互換）；其他按鍵回傳 null */
export function nextTabOnKey<T>(tabs: readonly T[], current: T, key: string): T | null {
  const index = tabs.indexOf(current);
  if (index < 0 || tabs.length === 0) return null;
  switch (key) {
    case "ArrowRight":
      return tabs[(index + 1) % tabs.length]!;
    case "ArrowLeft":
      return tabs[(index - 1 + tabs.length) % tabs.length]!;
    case "Home":
      return tabs[0]!;
    case "End":
      return tabs[tabs.length - 1]!;
    default:
      return null;
  }
}
