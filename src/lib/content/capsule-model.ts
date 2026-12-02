import { elapsedOf } from "@/lib/recording/pauses";
import type { CurrentRecording } from "@/lib/recording";
import type { ContentRecorderState, SavedNotice } from "./controller";

/**
 * 浮動膠囊（任務 07）不碰 DOM 的部分：要顯示哪個狀態、時間格式、拖放後停在哪個角落。
 * DOM 在 `capsule.ts`。
 */

/** 膠囊停靠的角落：右下（預設）、左下、右上、左上 */
export type CapsuleCorner = "br" | "bl" | "tr" | "tl";

export const CAPSULE_CORNERS: readonly CapsuleCorner[] = ["br", "bl", "tr", "tl"];
export const DEFAULT_CORNER: CapsuleCorner = "br";

/** 已存檔要顯示多久 */
export const SAVED_NOTICE_MS = 3000;
/** 「捨棄這段錄製？」多久沒有動作就自動返回（任務 20） */
export const DISCARD_CONFIRM_MS = 5000;
/** 「已捨棄，這段沒有存檔」要顯示多久 */
export const DISCARDED_NOTICE_MS = 3000;

/** 存在 chrome.storage.local 的膠囊位置與收合狀態 */
export const CAPSULE_PREFS_KEY = "steptrace:capsule";

export interface CapsulePrefs {
  corner: CapsuleCorner;
  /** 收合的是哪一段錄製；換一段錄製就回到展開 */
  collapsedFor: string | null;
}

export const DEFAULT_CAPSULE_PREFS: Readonly<CapsulePrefs> = Object.freeze({ corner: DEFAULT_CORNER, collapsedFor: null });

export function isCorner(value: unknown): value is CapsuleCorner {
  return typeof value === "string" && (CAPSULE_CORNERS as readonly string[]).includes(value);
}

/** 讀回來的值不可信（可能是舊版或被改過），不對的欄位用預設值 */
export function normalizeCapsulePrefs(value: unknown): CapsulePrefs {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Partial<Record<keyof CapsulePrefs, unknown>>;
  return {
    corner: isCorner(raw.corner) ? raw.corner : DEFAULT_CORNER,
    collapsedFor: typeof raw.collapsedFor === "string" ? raw.collapsedFor : null,
  };
}

/** 放開拖曳時，依膠囊中心在視窗的哪一半決定角落 */
export function nearestCorner(centerX: number, centerY: number, viewportWidth: number, viewportHeight: number): CapsuleCorner {
  const top = centerY < viewportHeight / 2;
  const left = centerX < viewportWidth / 2;
  return `${top ? "t" : "b"}${left ? "l" : "r"}` as CapsuleCorner;
}

/** 膠囊要顯示的畫面 */
export type CapsuleView =
  | { kind: "hidden" }
  /**
   * 錄製中（stopping＝已按停止、等存檔，停止鈕停用）。
   * paused＝手動暫停（任務 21）：狀態與時間改成灰色「已暫停」，暫停鈕換成淺藍底的播放圖示。
   */
  | { kind: "recording"; collapsed: boolean; stopping: boolean; paused: boolean }
  /** 按了垃圾桶：「● 捨棄這段錄製？ 03:15 ［捨棄］［返回］」，錄製照常進行（busy＝已按捨棄、等背景處理） */
  | { kind: "confirm-discard"; busy: boolean; paused: boolean }
  /** 回放錄製中的那一段，自動暫停錄製 */
  | { kind: "paused" }
  /** 停止後顯示 3 秒；saved 為 false 是沒錄到畫面、沒有存檔 */
  | { kind: "saved"; saved: boolean; durationMs: number | null }
  /** 取消錄製後顯示 3 秒：「已捨棄，這段沒有存檔」 */
  | { kind: "discarded" };

/**
 * 錄製狀態 → 膠囊畫面（已存檔、已捨棄的通知另外產生）。
 * `confirming`：正在問「捨棄這段錄製？」；只在展開、錄製中或手動暫停中（不是存檔中）才成立，其他狀態一律回到原本的畫面。
 * `manualPause`：錄製狀態是手動暫停（任務 21）；暫停中但不是手動的，是回放造成的暫停。
 */
export function viewOf(
  state: ContentRecorderState,
  collapsedFor: string | null,
  confirming: { busy: boolean } | null = null,
  manualPause = false,
): CapsuleView {
  const collapsed = !!state.session && state.session.id === collapsedFor;
  switch (state.status) {
    case "recording":
    case "stopping": {
      const stopping = state.status === "stopping";
      if (confirming && !collapsed && !stopping) return { kind: "confirm-discard", busy: confirming.busy, paused: false };
      return { kind: "recording", collapsed, stopping, paused: false };
    }
    case "paused":
      if (!manualPause) return { kind: "paused" };
      if (confirming && !collapsed) return { kind: "confirm-discard", busy: confirming.busy, paused: true };
      return { kind: "recording", collapsed, stopping: false, paused: true };
    case "idle":
      return { kind: "hidden" };
  }
}

export function savedView(notice: SavedNotice, durationMs: number | null): CapsuleView {
  return { kind: "saved", saved: notice.saved, durationMs };
}

/** 錄製狀態 → 已錄毫秒；暫停的時間不算（任務 21），和存檔後的 durationMs 一致。沒有錄製狀態時回傳 null */
export function elapsedSince(
  recording: Pick<CurrentRecording, "startedAt" | "paused" | "pausedAt" | "pausedMs"> | null,
  now: number,
): number | null {
  if (!recording || Number.isNaN(Date.parse(recording.startedAt))) return null;
  return elapsedOf(recording, now);
}
