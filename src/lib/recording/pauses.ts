import { customDataOf } from "./summarize";
import type { CurrentRecording, eventWithTime } from "./types";

/**
 * 暫停（任務 21）：錄製檔不新增事件種類，暫停時寫 `recording-stop`、繼續時寫 `recording-start`（resumed: true）。
 * 「暫停區間」＝一筆 `recording-stop` 到它後面下一筆 `recording-start` 之間。最後的 `recording-stop`（停止錄製）後面沒有
 * `recording-start`，不算暫停。換頁接續只有 `recording-start`、前面沒有 `recording-stop`，也不算暫停。
 *
 * 錄製檔保留真實時間戳；回放、計時點、長度用「扣掉暫停區間」的時間軸（compressPauses）。
 */

export interface PauseGap {
  /** recording-stop 的時間 */
  from: number;
  /** 下一筆 recording-start 的時間 */
  to: number;
}

/** 錄製檔裡的暫停區間（依時間先後） */
export function pauseGapsOf(events: readonly eventWithTime[]): PauseGap[] {
  const gaps: PauseGap[] = [];
  let stoppedAt: number | null = null;
  for (const event of events) {
    const tag = customDataOf(event)?.tag;
    if (tag === "recording-stop") stoppedAt ??= event.timestamp;
    else if (tag === "recording-start" && stoppedAt !== null) {
      if (event.timestamp > stoppedAt) gaps.push({ from: stoppedAt, to: event.timestamp });
      stoppedAt = null;
    }
  }
  return gaps;
}

/** 某個真實時間在「扣掉暫停」的時間軸上是多少（暫停區間裡的時間都對到區間開頭） */
export function shiftOf(gaps: readonly PauseGap[], timestamp: number): number {
  let shift = 0;
  for (const gap of gaps) {
    if (timestamp <= gap.from) break;
    shift += Math.min(timestamp, gap.to) - gap.from;
  }
  return shift;
}

/**
 * 把暫停區間之後的事件時間往前平移，回放時就不會出現暫停的空白。沒有暫停時原樣回傳同一個陣列。
 * 已經平移過的事件再平移一次結果不變（暫停區間長度變成 0）。
 */
export function compressPauses(events: eventWithTime[]): eventWithTime[] {
  const gaps = pauseGapsOf(events);
  if (gaps.length === 0) return events;
  return events.map((event) => {
    const shift = shiftOf(gaps, event.timestamp);
    return shift === 0 ? event : ({ ...event, timestamp: event.timestamp - shift } as eventWithTime);
  });
}

/** 長度：最後一個事件減第一個事件，扣掉暫停區間 */
export function activeDurationOf(events: readonly eventWithTime[]): number {
  const first = events[0];
  const last = events[events.length - 1];
  if (events.length < 2 || !first || !last) return 0;
  const gaps = pauseGapsOf(events);
  return Math.max(0, last.timestamp - first.timestamp - (shiftOf(gaps, last.timestamp) - shiftOf(gaps, first.timestamp)));
}

/**
 * 錄製中的已錄時間（毫秒）：現在 − 開始時間 − 暫停的時間。暫停中時間停住。
 * 計時板、膠囊、小選單都用這個，和存檔後的長度一致。
 */
export function elapsedOf(
  recording: Pick<CurrentRecording, "startedAt" | "paused" | "pausedAt" | "pausedMs">,
  now: number,
): number {
  const start = Date.parse(recording.startedAt);
  if (Number.isNaN(start)) return 0;
  const current = recording.paused && typeof recording.pausedAt === "number" ? Math.max(0, now - recording.pausedAt) : 0;
  return Math.max(0, now - start - (recording.pausedMs ?? 0) - current);
}
