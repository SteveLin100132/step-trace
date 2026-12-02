/** 頁首的時間範圍：「11/30 16:40 – 16:42」；跨日時結束也寫日期。日期不合法回傳空字串 */
export function formatTimeRange(startedAt: string, stoppedAt?: string): string {
  const start = new Date(startedAt);
  if (Number.isNaN(start.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  const day = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`;
  const time = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const head = `${day(start)} ${time(start)}`;
  if (!stoppedAt) return head;
  const stop = new Date(stoppedAt);
  if (Number.isNaN(stop.getTime())) return head;
  const sameDay = day(start) === day(stop) && start.getFullYear() === stop.getFullYear();
  return `${head} – ${sameDay ? time(stop) : `${day(stop)} ${time(stop)}`}`;
}
