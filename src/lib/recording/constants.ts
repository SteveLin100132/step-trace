import type { MarkLevel, RecordingEventTag } from "./types";

/**
 * 錄製用的 rrweb 版本，寫進每段錄製的 recording-start 事件；匯入別人的錄製檔時，版本不同會先提醒。
 * rrweb 沒有匯出版本號，升級 rrweb 時要一起改（package.json 固定在同一版）。
 */
export const RRWEB_VERSION = "2.2.2";

/** 總容量每超過一次這個大小就提醒一次，建議先匯出並刪除不需要的錄製 */
export const SIZE_WARNING_STEP = 100 * 1024 * 1024;

/** 所有自訂事件的 tag */
export const RECORDING_EVENT_TAGS: readonly RecordingEventTag[] = [
  "recording-start",
  "recording-stop",
  "role",
  "page",
  "scenario",
  "action",
  "reset",
];

/**
 * 網頁可以透過橋接（window.postMessage）送出的 tag。
 * recording-start、recording-stop 只由擴充功能自己寫。
 */
export const BRIDGE_EVENT_TAGS: readonly RecordingEventTag[] = ["role", "scenario", "action", "reset", "page"];

/** 橋接送來的 payload 序列化後的上限，太大的忽略 */
export const BRIDGE_PAYLOAD_LIMIT = 10 * 1024;

/** 橋接訊息的 source 欄位 */
export const BRIDGE_SOURCE = "rrweb-recorder";

/** 計時點的重要性階級：換頁與開始錄製／角色與情境／動作與重設 */
export const MARK_LEVELS: Record<RecordingEventTag, MarkLevel> = {
  "recording-start": 1,
  "recording-stop": 1,
  page: 1,
  role: 2,
  scenario: 2,
  action: 3,
  reset: 3,
};

/** 匯入的錄製檔沒有 project 時用的名稱 */
export const IMPORTED_PROJECT = "匯入";

/** zip 裡有多個 project 時，zip 檔名的專案部分 */
export const MULTIPLE_PROJECTS = "多個專案";

/** 沒有資料的欄位（例如自動寫入的 page 沒有角色）顯示的文字 */
export const NOT_RECORDED = "未記錄";
