import { customDataOf, describeEvent, MARK_LEVELS, type eventWithTime, type MarkLevel } from "@/lib/recording";

/**
 * 回放時的事件提示（播到角色、情境、動作、重設時在錄到的畫面右上角跳出）。純函式，元件只管計時與顯示。
 * 規則照參考實作 ReplayDialog.tsx：換頁看得到畫面變化，不另外提示。
 */

/** 會跳提示的自訂事件 */
export const TOAST_TAGS: ReadonlySet<string> = new Set(["role", "scenario", "action", "reset"]);
/** 提示顯示多久 */
export const TOAST_DURATION_MS = 3000;
/** 同時最多幾則（新的擠掉舊的） */
export const TOAST_LIMIT = 3;
/**
 * 事件的時間比目前播放位置早超過這麼多就不提示。拖動進度條或點計時點跳轉時，
 * rrweb 會一口氣重播跳轉點之前的所有事件，靠這個條件只留下跳轉點附近的事件，不會跳出一大串提示。
 */
export const TOAST_MAX_LAG_MS = 1000;

export interface ReplayToast {
  id: number;
  text: string;
  level: MarkLevel;
  /** 事件距離錄製開始的毫秒數（提示右邊的小時間） */
  offset: number;
}

/**
 * rrweb 播到（event-cast）一個事件時，要不要提示、提示什麼。
 * `start` 是第一個事件的時間，`currentTime` 是 replayer 目前的播放位置（毫秒）。
 */
export function toastOf(
  event: eventWithTime,
  start: number,
  currentTime: number,
): Omit<ReplayToast, "id"> | null {
  const data = customDataOf(event);
  if (!data || !TOAST_TAGS.has(data.tag)) return null;
  const offset = event.timestamp - start;
  if (currentTime - offset > TOAST_MAX_LAG_MS) return null;
  const text = describeEvent(data);
  if (!text) return null;
  return { text, level: MARK_LEVELS[data.tag as keyof typeof MARK_LEVELS], offset };
}

/** 加一則提示，超過上限時丟掉最舊的 */
export function pushToast(list: readonly ReplayToast[], toast: ReplayToast, limit = TOAST_LIMIT): ReplayToast[] {
  return [...list, toast].slice(-limit);
}
