import { activeDurationOf } from "./pauses";
import type { CustomEventData, eventWithTime } from "./types";

/** rrweb 的自訂事件（type 5）就回傳它的 data，其他事件回傳 null */
export function customDataOf(event: eventWithTime): CustomEventData | null {
  if (event.type !== 5) return null;
  const data = event.data as Partial<CustomEventData> | null | undefined;
  if (!data || typeof data.tag !== "string") return null;
  const payload = data.payload;
  return {
    tag: data.tag,
    payload: typeof payload === "object" && payload !== null ? (payload as Record<string, unknown>) : undefined,
  };
}

/** 匯出成 JSON 的大小（位元組，UTF-8），和參考實作的 new Blob([JSON.stringify(events)]).size 相同 */
export function jsonSizeOf(events: eventWithTime[]): number {
  return new TextEncoder().encode(JSON.stringify(events)).length;
}

/** 從事件整理出清單要顯示的功能、角色、長度、大小 */
export function summarize(events: eventWithTime[]) {
  const features = new Set<string>();
  const roles = new Set<string>();
  for (const event of events) {
    const data = customDataOf(event);
    if (!data) continue;
    const payload = data.payload;
    if (typeof payload?.feature === "string" && data.tag !== "recording-start") features.add(payload.feature);
    if (typeof payload?.role === "string") roles.add(payload.role);
  }
  // 任務 21：暫停區間不算長度
  const durationMs = activeDurationOf(events);
  return { features: [...features], roles: [...roles], durationMs, size: jsonSizeOf(events) };
}

/**
 * 開始錄製的時間：第一個不是接續的 recording-start 事件；沒有（例如其他工具錄的 rrweb 檔）就用第一個事件。
 * 空陣列回傳 undefined。
 */
export function startTimestampOf(events: eventWithTime[]): number | undefined {
  const start = events.find((event) => {
    const data = customDataOf(event);
    return data?.tag === "recording-start" && !data.payload?.resumed;
  });
  return (start ?? events[0])?.timestamp;
}

/** 判斷重複用的指紋：開始錄製的時間加上名稱 */
export function fingerprintOf(events: eventWithTime[], name: string): string {
  return events.length ? `${startTimestampOf(events)}|${name}` : `empty|${name}`;
}
