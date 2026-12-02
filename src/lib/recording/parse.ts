import { customDataOf } from "./summarize";
import type { ImportedRecording, eventWithTime } from "./types";

/**
 * 解析匯入的錄製檔。格式不對時丟出錯誤，訊息直接顯示給使用者看（和參考實作相同的句子）。
 */
export function parseRecordingFile(text: string): ImportedRecording {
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
  // type 2 是完整快照，沒有它就沒有畫面可以播放
  if (!events.some((event) => event.type === 2)) {
    throw new Error("這個錄製檔沒有完整快照，沒辦法播放。");
  }
  const start = events.map(customDataOf).find((custom) => custom?.tag === "recording-start");
  const payload = start?.payload;
  const stringOf = (value: unknown) => (typeof value === "string" ? value : undefined);
  return {
    events,
    name: stringOf(payload?.name),
    project: stringOf(payload?.project),
    rrwebVersion: stringOf(payload?.rrwebVersion),
  };
}
