import { activeDurationOf, customDataOf, MARK_LEVELS, RRWEB_VERSION, type eventWithTime, type MarkLevel } from "@/lib/recording";

/**
 * 回放時加進錄到的畫面（iframe）裡的樣式。錄製時浮動膠囊等元素加了 rr-block，
 * 回放時只剩一個保留原本 class 的空元素：rrweb 預設把它塗成色塊。用 visibility: hidden 整個藏起來。
 */
export const REPLAY_STYLE_RULES = [".rr-block { visibility: hidden !important; }"];

/** 播放速度選項（控制列的 1×／2×／4×） */
export const SPEED_OPTIONS = [1, 2, 4] as const;
export type ReplaySpeed = (typeof SPEED_OPTIONS)[number];

/** 看不懂的速度（路由、訊息帶來的）當成 1× */
export function normalizeSpeed(value: unknown): ReplaySpeed {
  return (SPEED_OPTIONS as readonly unknown[]).includes(value) ? (value as ReplaySpeed) : 1;
}

/** 往快（+1）或慢（-1）一格；已經到頭就不動 */
export function stepSpeed(current: ReplaySpeed, direction: 1 | -1): ReplaySpeed {
  const index = SPEED_OPTIONS.indexOf(current);
  const next = Math.min(SPEED_OPTIONS.length - 1, Math.max(0, (index < 0 ? 0 : index) + direction));
  return SPEED_OPTIONS[next]!;
}

/** rrweb 完整快照的事件類型；沒有完整快照就沒有畫面可以播 */
const FULL_SNAPSHOT = 2;

/** 計時點階級的顏色（和 EventMark 相同的 token） */
const LEVEL_COLORS: Record<MarkLevel, string> = {
  1: "var(--st-mark-1-color)",
  2: "var(--st-mark-2-color)",
  3: "var(--st-mark-3-color)",
};

/**
 * rrweb-player 的 `tags`：自訂事件 tag → 進度條色點顏色，依計時點階級。
 * 步跡把內建控制列藏起來、自己畫進度條，色點由同一份計時點畫；這份對照仍然傳給播放器，
 * 之後如果改回內建控制列，顏色也會一致。
 */
export const MARKER_TAG_COLORS: Record<string, string> = Object.fromEntries(
  Object.entries(MARK_LEVELS).map(([tag, level]) => [tag, LEVEL_COLORS[level]]),
);

/** 有沒有東西可以播：至少兩個事件，而且有完整快照 */
export function isPlayable(events: readonly eventWithTime[]): boolean {
  return events.length >= 2 && events.some((event) => event.type === FULL_SNAPSHOT);
}

/** 錄製長度：最後一個事件減第一個事件，扣掉暫停區間（任務 21） */
export function durationOf(events: readonly eventWithTime[]): number {
  return activeDurationOf(events);
}

/** 錄製檔裡 recording-start 帶的資訊（頁首的遮罩、rrweb 版本標籤用） */
export interface RecordingFileInfo {
  /** 是否遮罩所有輸入；參考實作的錄製檔沒有這個欄位 */
  maskInputs?: boolean;
  /** 錄製時的 rrweb 版本；其他工具錄的檔案沒有 */
  rrwebVersion?: string;
  /** 版本有記錄而且和目前的 rrweb 不同 */
  versionMismatch: boolean;
}

/** 取第一筆不是接續的 recording-start（沒有就用第一筆 recording-start） */
export function fileInfoOf(events: readonly eventWithTime[]): RecordingFileInfo {
  let payload: Record<string, unknown> | undefined;
  for (const event of events) {
    const data = customDataOf(event);
    if (data?.tag !== "recording-start") continue;
    payload ??= data.payload;
    if (!data.payload?.resumed) {
      payload = data.payload;
      break;
    }
  }
  const maskInputs = typeof payload?.maskInputs === "boolean" ? payload.maskInputs : undefined;
  const rrwebVersion = typeof payload?.rrwebVersion === "string" ? payload.rrwebVersion : undefined;
  return { maskInputs, rrwebVersion, versionMismatch: rrwebVersion !== undefined && rrwebVersion !== RRWEB_VERSION };
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * 錄到的畫面在舞台裡的位置（舞台座標）。`frame` 是 iframe 的 getBoundingClientRect（已含縮放），
 * 超出舞台的部分切掉。提示放在這個框的右上角，就不會超出錄到的畫面。
 */
export function frameBoxIn(stage: Box, frame: Box): Box {
  const left = Math.max(frame.left, stage.left);
  const top = Math.max(frame.top, stage.top);
  const right = Math.min(frame.left + frame.width, stage.left + stage.width);
  const bottom = Math.min(frame.top + frame.height, stage.top + stage.height);
  return {
    left: left - stage.left,
    top: top - stage.top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

/** 播放器的大小：舞台扣掉內距，不小於 1px（rrweb-player 用它算等比縮放） */
export function playerSizeOf(stageWidth: number, stageHeight: number, padding = 0): { width: number; height: number } {
  return {
    width: Math.max(1, Math.floor(stageWidth - padding * 2)),
    height: Math.max(1, Math.floor(stageHeight - padding * 2)),
  };
}

/** 進度條上的位置（0–100）；長度 0 時都在 0 */
export function percentOf(offset: number, total: number): number {
  if (!(total > 0)) return 0;
  return Math.min(100, Math.max(0, (offset / total) * 100));
}

/** 鍵盤操作進度條：左右鍵 ±5 秒、Home／End；其他鍵回傳 null */
export const KEY_SEEK_STEP_MS = 5000;
export function keySeekTarget(key: string, current: number, total: number): number | null {
  let next: number;
  switch (key) {
    case "ArrowLeft":
    case "ArrowDown":
      next = current - KEY_SEEK_STEP_MS;
      break;
    case "ArrowRight":
    case "ArrowUp":
      next = current + KEY_SEEK_STEP_MS;
      break;
    case "Home":
      next = 0;
      break;
    case "End":
      next = total;
      break;
    default:
      return null;
  }
  return Math.min(total, Math.max(0, next));
}
