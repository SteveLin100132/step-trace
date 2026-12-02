/**
 * 參考實作（wireframe 專案 tweaks/recorder.ts、ReplayDialog.tsx）的函式，原樣抄過來只為了在測試裡比對結果。
 * 只改了型別（noUncheckedIndexedAccess）；不要在產品程式碼裡用。
 */
import type { eventWithTime } from "rrweb";

export function summarize(events: eventWithTime[]) {
  const features = new Set<string>();
  const roles = new Set<string>();
  for (const event of events) {
    if (event.type !== 5) continue;
    const { tag, payload } = event.data as { tag: string; payload?: Record<string, unknown> };
    if (typeof payload?.feature === "string" && tag !== "recording-start") features.add(payload.feature);
    if (typeof payload?.role === "string") roles.add(payload.role);
  }
  const durationMs = events.length > 1 ? events[events.length - 1]!.timestamp - events[0]!.timestamp : 0;
  const size = new Blob([JSON.stringify(events)]).size;
  return { features: [...features], roles: [...roles], durationMs, size };
}

export function startTimestampOf(events: eventWithTime[]) {
  const start = events.find((event) => {
    if (event.type !== 5) return false;
    const data = event.data as { tag?: string; payload?: { resumed?: boolean } };
    return data.tag === "recording-start" && !data.payload?.resumed;
  });
  return (start ?? events[0]!).timestamp;
}

export function fingerprintOf(events: eventWithTime[], name: string) {
  return events.length ? `${startTimestampOf(events)}|${name}` : `empty|${name}`;
}

export function parseRecordingFile(text: string) {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("這個檔案不是 JSON 格式。");
  }
  const isEvent = (item: unknown) =>
    typeof item === "object" &&
    item !== null &&
    typeof (item as { type?: unknown }).type === "number" &&
    typeof (item as { timestamp?: unknown }).timestamp === "number";
  if (!Array.isArray(data) || data.length === 0 || !data.every(isEvent)) {
    throw new Error("這個檔案不是 rrweb 的錄製檔（應該是一個事件陣列）。");
  }
  const events = data as eventWithTime[];
  if (!events.some((event) => event.type === 2)) {
    throw new Error("這個錄製檔沒有完整快照，沒辦法播放。");
  }
  const start = events.find(
    (event) => event.type === 5 && (event.data as { tag?: string }).tag === "recording-start",
  );
  const payload = (start?.data as { payload?: { name?: unknown; rrwebVersion?: unknown } } | undefined)?.payload;
  return {
    events,
    name: typeof payload?.name === "string" ? payload.name : undefined,
    rrwebVersion: typeof payload?.rrwebVersion === "string" ? payload.rrwebVersion : undefined,
  };
}

type CustomEventData = { tag: string; payload: Record<string, unknown> };

export function describeEvent({ tag, payload }: CustomEventData): string | null {
  switch (tag) {
    case "page":
      return `頁面：${payload.page}（${payload.role}${payload.denied ? "，沒有權限" : ""}）`;
    case "role":
      return `切換角色：${payload.from} → ${payload.to}`;
    case "scenario":
      return `切換情境：${payload.label}`;
    case "action":
      return `模擬動作：${payload.label}`;
    case "reset":
      return "重設資料";
    case "recording-start":
      return payload.resumed ? "重新載入後繼續錄製" : null;
    default:
      return null;
  }
}

export function toMarkers(events: eventWithTime[]): Array<{ offset: number; text: string }> {
  if (events.length === 0) {
    return [];
  }
  const start = events[0]!.timestamp;
  let lastPage: string | undefined;
  const markers = events.flatMap((event): Array<{ offset: number; text: string }> => {
    if (event.type !== 5) {
      return [];
    }
    const data = event.data as CustomEventData;
    if (data.tag === "page") {
      const place = `${data.payload.feature} ${data.payload.page}`;
      if (place === lastPage) {
        return [];
      }
      lastPage = place;
    }
    const text = describeEvent(data);
    return text ? [{ offset: event.timestamp - start, text }] : [];
  });
  return markers.filter((marker, index) => marker.text !== markers[index - 1]?.text);
}

export function formatOffset(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
