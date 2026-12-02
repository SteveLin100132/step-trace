/**
 * 全部錄製頁的摘要計時板：純函式（段數、總長度、容量、最近 14 天每天幾段）。
 * 日期一律用使用者當地時間切日（和清單的日期分組相同）。
 */

/** 計時板需要的欄位（RecordingMeta 的一部分，不依賴 src/lib/recording） */
export interface SummaryItem {
  /** ISO 字串 */
  startedAt: string;
  durationMs: number;
  /** 位元組 */
  size: number;
  source?: "imported";
}

export interface SummaryDay {
  /** 當地日期 yyyy-m-d，當 key 用 */
  key: string;
  /** 12/01 */
  label: string;
  count: number;
  isToday: boolean;
}

export interface RecordingSummary {
  count: number;
  local: number;
  imported: number;
  totalMs: number;
  totalSize: number;
  /** 由舊到新，最後一天是今天 */
  days: SummaryDay[];
  todayCount: number;
  /** 長條高度的基準：當中最多的一天，至少 3 段 */
  scale: number;
}

export const SUMMARY_DAYS = 14;
/** 長條刻度的最小值：只有 1 段時不會整根頂滿 */
export const MIN_SCALE = 3;

const pad = (n: number) => String(n).padStart(2, "0");
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

/** MM/DD（當地時間） */
export function formatMonthDayPadded(d: Date): string {
  return `${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
}

export function summarizeRecordings(
  items: readonly SummaryItem[],
  now: Date = new Date(),
  dayCount: number = SUMMARY_DAYS,
): RecordingSummary {
  const days: SummaryDay[] = [];
  for (let i = dayCount - 1; i >= 0; i--) {
    // 用 setDate 往回推，跨月、夏令時間都由 Date 處理
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    days.push({ key: dayKey(d), label: formatMonthDayPadded(d), count: 0, isToday: i === 0 });
  }
  const byKey = new Map(days.map((day) => [day.key, day]));

  let imported = 0;
  let totalMs = 0;
  let totalSize = 0;
  for (const item of items) {
    if (item.source === "imported") imported += 1;
    totalMs += Math.max(0, item.durationMs);
    totalSize += Math.max(0, item.size);
    const day = byKey.get(dayKey(new Date(item.startedAt)));
    if (day) day.count += 1;
  }
  const todayCount = days[days.length - 1]?.count ?? 0;
  return {
    count: items.length,
    local: items.length - imported,
    imported,
    totalMs,
    totalSize,
    days,
    todayCount,
    scale: Math.max(MIN_SCALE, ...days.map((d) => d.count)),
  };
}

export interface SummaryValue {
  value: string;
  unit: string;
}

/** 一位小數，.0 省略：1.5、2 */
const oneDecimal = (n: number) => (Math.round(n * 10) / 10).toString();

/** 總長度：不到 1 分鐘用秒、不到 1 小時用分（整數，捨去）、之後用小時（一位小數） */
export function formatTotalLength(ms: number): SummaryValue {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return { value: String(seconds), unit: "秒" };
  if (seconds < 3600) return { value: String(Math.floor(seconds / 60)), unit: "分" };
  return { value: oneDecimal(seconds / 3600), unit: "小時" };
}

/** 容量：MB，一位小數 */
export function formatTotalSize(bytes: number): SummaryValue {
  return { value: (Math.max(0, bytes) / 1024 / 1024).toFixed(1), unit: "MB" };
}
