// 元件內部用的時間格式。任務 02 的 src/lib/recording/format.ts 完成後，
// 主 session 可以把這裡換成 formatOffset；輸出格式要一致（mm:ss、+m:ss）。

/** 毫秒 → 「02:13」；超過一小時 → 「1:02:13」 */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** 與上一點的間隔：毫秒 → 「+0:21」「+12:05」 */
export function formatGap(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `+${m}:${String(s).padStart(2, "0")}`;
}

/** 給螢幕閱讀器：毫秒 → 「2 分 13 秒」 */
export function formatSpoken(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const parts: string[] = [];
  if (h) parts.push(`${h} 小時`);
  if (m) parts.push(`${m} 分`);
  if (s || parts.length === 0) parts.push(`${s} 秒`);
  return parts.join(" ");
}

/** 號碼布編號補到 4 位：43 → 「0043」 */
export function formatBibNumber(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(4, "0");
}
