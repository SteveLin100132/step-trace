import type { ScreenArea } from "@/lib/manager/bounds";
import type { CurrentRecording, eventWithTime, RecordingMeta } from "@/lib/recording";

/**
 * service worker 和其他地方溝通用的訊息型別。
 *
 * 兩種管道：
 * 1. 一次性請求（`runtime.sendMessage`）：side panel、回放頁、管理頁、浮動膠囊呼叫 start／stop／pause／resume／getState。
 *    頁面不要直接送，改用 `@/lib/background/client` 的函式。
 * 2. 錄製長連線（`runtime.connect({ name: RECORDING_PORT })`）：起始分頁頂層 frame 的 content script 送 rrweb 事件。
 *    另外 service worker 會用 `tabs.sendMessage`（frameId 0）送 `ContentCommand` 給 content script。
 */

/** 執行中的資料（計時點、最後一筆、接續次數）存在 storage.session 的這個 key；只由 service worker 寫入 */
export const RECORDER_RUNTIME_KEY = "steptrace:recorder-runtime";

// ─── 一次性請求（頁面 → service worker） ───────────────────────────────

export interface StartOptions {
  /** 操作情境名稱（必填，前後空白會去掉） */
  name: string;
  /** 專案名稱（必填，前後空白會去掉） */
  project: string;
  /** 是否遮罩所有輸入（密碼一律遮罩） */
  maskInputs: boolean;
  /** 角色（選填，前後空白會去掉）；成功開始錄製時記到這個網域，寫進 recording-start 和自動 page 的預設角色 */
  role?: string;
  /**
   * 要錄的分頁。side panel 沒有 sender.tab，要自己帶目前分頁的 id；
   * 省略時用送出請求的分頁（例如 content script），再沒有就用目前視窗的作用中分頁。
   */
  tabId?: number;
}

export type RecorderRequest =
  | { type: "steptrace:start"; options: StartOptions }
  | { type: "steptrace:stop" }
  | { type: "steptrace:pause" }
  | { type: "steptrace:resume" }
  /** 手動暫停、繼續（任務 21）：手動暫停後回放、關掉回放也維持暫停 */
  | { type: "steptrace:pause-manual" }
  | { type: "steptrace:resume-manual" }
  /** 取消錄製（任務 20）：不存檔，刪掉這段的事件，回到待命 */
  | { type: "steptrace:cancel" }
  | { type: "steptrace:get-state" };

export type RecorderRequestType = RecorderRequest["type"];

export const RECORDER_REQUEST_TYPES: readonly RecorderRequestType[] = [
  "steptrace:start",
  "steptrace:stop",
  "steptrace:pause",
  "steptrace:resume",
  "steptrace:pause-manual",
  "steptrace:resume-manual",
  "steptrace:cancel",
  "steptrace:get-state",
];

export function isRecorderRequest(message: unknown): message is RecorderRequest {
  return (
    typeof message === "object" &&
    message !== null &&
    RECORDER_REQUEST_TYPES.includes((message as { type?: unknown }).type as RecorderRequestType)
  );
}

/** 錯誤代碼；畫面要顯示的中文在 `message` */
export type RecorderErrorCode =
  | "already-recording"
  | "not-recording"
  | "invalid-options"
  | "tab-unavailable"
  | "internal";

export class RecorderError extends Error {
  constructor(
    readonly code: RecorderErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "RecorderError";
  }
}

export type RecorderResponse<T> = { ok: true; value: T } | { ok: false; code: RecorderErrorCode; message: string };

/** 「最後一筆」說明 */
export interface LastAction {
  kind: "click" | "input" | "navigate" | "event";
  /** 例如「點擊「送出」按鈕」「輸入「Email」」「前往 hr.example.com/leave」「動作：送出申請」 */
  text: string;
  /** 事件的時間（毫秒） */
  timestamp: number;
}

export type RecorderStatus = "idle" | "recording" | "paused";

export interface RecorderState {
  status: RecorderStatus;
  /** 錄製中的那一段；待命時為 null */
  recording: CurrentRecording | null;
  /**
   * 已錄時間（毫秒）＝現在 − 開始時間 − 暫停的時間（任務 21；和存檔後的 durationMs 一致），暫停中時間停住。
   * 畫面要每秒更新時，用 `elapsedOf(recording, Date.now())` 自己算，不用每秒呼叫 getState。
   */
  elapsedMs: number;
  /** 最後一筆說明；還沒有可以說明的事件時為 null */
  lastAction: LastAction | null;
  /**
   * 計時點資料：這段錄製的第一個事件，加上之後所有的自訂事件（type 5）。
   * 直接交給 `toMarkers(timeline)`／`toRoute(timeline)`，offset 和存檔後的錄製一致。
   */
  timeline: eventWithTime[];
  /** 起始分頁的 content script 目前是否連著 */
  connected: boolean;
}

/** stop() 的結果：存進清單的中繼資料；沒有任何完整快照（錄不到畫面）時不存檔，meta 為 null */
export interface StopResult {
  meta: RecordingMeta | null;
}

/** cancel() 的結果：捨棄的那段錄製 id */
export interface CancelResult {
  recordingId: string;
}

/**
 * 取消錄製進行中的標記（storage.session）：先寫這個 key 再清錄製狀態、刪事件，刪完才移除。
 * service worker 在中途被關掉時，下次喚醒看到它就把沒刪完的事件刪掉。只由 service worker 寫入。
 */
export const CANCELLED_RECORDING_KEY = "steptrace:cancelled-recording";

export interface RecorderRequestResults {
  "steptrace:start": RecorderState;
  "steptrace:stop": StopResult;
  "steptrace:pause": RecorderState;
  "steptrace:resume": RecorderState;
  "steptrace:pause-manual": RecorderState;
  "steptrace:resume-manual": RecorderState;
  "steptrace:cancel": CancelResult;
  "steptrace:get-state": RecorderState;
}

// ─── 獨立小視窗（頁面 → service worker） ───────────────────────────────

/** 小視窗的狀態存在 storage.session 的這個 key；只由 service worker 寫入 */
export const MANAGER_WINDOW_KEY = "steptrace:manager-window";

export interface ManagerWindowState {
  /** 目前開著的小視窗；沒開時為 null */
  windowId: number | null;
  /** 回放錄製中的那一段時，由小視窗暫停的錄製 id；關掉小視窗或離開回放時要繼續 */
  pausedRecordingId: string | null;
}

export type ManagerRequest =
  /** 打開（或帶到最前面並切換到）獨立小視窗。`route` 是 hash（`#/recordings`、`#/replay/<id>?t=<毫秒>`） */
  | { type: "steptrace:open-manager"; route: string; area?: ScreenArea }
  /** 回放路由進入時：如果 `recordingId` 正是錄製中的那段，就暫停錄製，並記下由小視窗暫停 */
  | { type: "steptrace:manager-pause-recording"; recordingId: string }
  /** 離開回放路由時：如果錄製是由小視窗暫停的，就繼續 */
  | { type: "steptrace:manager-resume-recording" };

export type ManagerRequestType = ManagerRequest["type"];

export const MANAGER_REQUEST_TYPES: readonly ManagerRequestType[] = [
  "steptrace:open-manager",
  "steptrace:manager-pause-recording",
  "steptrace:manager-resume-recording",
];

export function isManagerRequest(message: unknown): message is ManagerRequest {
  return (
    typeof message === "object" &&
    message !== null &&
    MANAGER_REQUEST_TYPES.includes((message as { type?: unknown }).type as ManagerRequestType)
  );
}

export interface OpenManagerResult {
  windowId: number;
  /** true＝新開的視窗；false＝已經開著，帶到最前面並切換路由 */
  created: boolean;
}

export interface ManagerRequestResults {
  "steptrace:open-manager": OpenManagerResult;
  "steptrace:manager-pause-recording": RecorderState;
  "steptrace:manager-resume-recording": RecorderState;
}

// ─── 回放（頁面 → service worker，任務 17） ────────────────────────────

/** 回放模式；和偏好 `replayMode` 相同 */
export type ReplayModeChoice = "window" | "page";

export interface OpenReplayOptions {
  recordingId: string;
  /** 從哪個時間點開始（毫秒） */
  t?: number;
  /** 播放速度（1、2、4）；省略時 1×。回放中切換模式時帶著，兩邊用同一個速度 */
  speed?: number;
  /**
   * 指定模式（回放中「改在網頁上播」用）；省略時照偏好 `replayMode`。
   * 指定了也不會改偏好。
   */
  mode?: ReplayModeChoice;
}

export type ReplayRequest = {
  type: "steptrace:open-replay";
  options: OpenReplayOptions;
  /** 呼叫端所在的視窗（side panel、工具列小選單）；網頁上回放蓋在這個視窗的目前分頁。小視窗或沒有時用最後使用的一般視窗 */
  windowId?: number;
  area?: ScreenArea;
};

export function isReplayRequest(message: unknown): message is ReplayRequest {
  return (
    typeof message === "object" && message !== null && (message as { type?: unknown }).type === "steptrace:open-replay"
  );
}

export interface OpenReplayResult {
  /** 實際用的模式 */
  mode: ReplayModeChoice;
  /** 想在網頁上播但沒辦法、改用小視窗時的原因（也會顯示在小視窗的回放頁） */
  fallbackReason?: string;
}

/**
 * 「沒辦法在網頁上播、改用小視窗」的說明存在 storage.session 的這個 key，小視窗的回放頁讀到後顯示並刪掉。
 * 只由 service worker 寫入。
 */
export const REPLAY_NOTICE_KEY = "steptrace:replay-notice";

export interface ReplayNotice {
  recordingId: string;
  message: string;
  /** 寫入時間（毫秒）；太舊的不顯示 */
  at: number;
}

/** 網頁上回放的狀態存在 storage.session 的這個 key（service worker 重新啟動後接回）；只由 service worker 寫入 */
export const REPLAY_PAGE_KEY = "steptrace:replay-page";

// ─── 錄製長連線（content script ⇄ service worker） ────────────────────

/** content script 用 `runtime.connect({ name: RECORDING_PORT })` 連線 */
export const RECORDING_PORT = "steptrace:recording";

/** content script 開始錄製需要的設定 */
export interface RecordingSession {
  id: string;
  name: string;
  project: string;
  maskInputs: boolean;
  /** 使用者填的角色；沒填就沒有這個欄位（向下相容：舊的 content script 忽略它） */
  role?: string;
}

/** content script → service worker */
export type ContentToBackground =
  /**
   * 連線後第一則訊息。`recordingId` 是這個 content script 正在錄的那段（rrweb 正在跑），沒有就是 null。
   * service worker 休眠後重新連線時帶著原本的 id，service worker 就回 `continue`，不用重新產生完整快照。
   */
  | { type: "hello"; recordingId: string | null; url: string }
  /** 一批 rrweb 事件（依時間順序） */
  | { type: "events"; events: eventWithTime[] }
  /** 收到 pause／stop 後，把剩下的事件都送出了 */
  | { type: "ack"; requestId: string };

/** service worker → content script（透過長連線） */
export type BackgroundToContent =
  /** 不是起始分頁或沒在錄製：不要錄，service worker 接著會斷線 */
  | { type: "idle" }
  /**
   * 開始 rrweb（已經在跑就重新開始），產生新的完整快照，
   * 先寫 `recording-start`（`resumed` 照這裡的值）再寫一筆 `page`。
   */
  | { type: "record"; session: RecordingSession; resumed: boolean }
  /** 同一段錄製、rrweb 還在跑（只是重新連線）：照常送事件 */
  | { type: "continue"; session: RecordingSession }
  /** 錄製暫停中：保持連線但不要錄（rrweb 在跑就停掉），等 `record` */
  | { type: "standby"; session: RecordingSession }
  /** 暫停：停掉 rrweb，送完剩下的事件後回 ack */
  | { type: "pause"; requestId: string }
  /** 停止：寫 `recording-stop`，停掉 rrweb，送完剩下的事件後回 ack */
  | { type: "stop"; requestId: string }
  /** 停止完成（浮動膠囊顯示「已存檔」用）；saved 為 false 表示錄不到畫面、沒有存檔。之後 service worker 會斷線 */
  | { type: "saved"; recordingId: string; name: string; saved: boolean }
  /**
   * 取消錄製（任務 20）：停掉 rrweb（含子 frame），丟掉還沒送出和暫存的事件，回到待命。
   * 浮動膠囊顯示「已捨棄，這段沒有存檔」。之後 service worker 會斷線。
   */
  | { type: "discarded"; recordingId: string };

/** service worker → content script（`tabs.sendMessage`，只送頂層 frame） */
export type ContentCommand =
  /** 確認這個分頁有 content script；回應 `{ ok: true }` */
  | { type: "steptrace:ping" }
  /** 開始錄製了：請用 RECORDING_PORT 連線（連上後照 hello 的流程） */
  | { type: "steptrace:connect" };

export function isContentToBackground(message: unknown): message is ContentToBackground {
  if (typeof message !== "object" || message === null) return false;
  const type = (message as { type?: unknown }).type;
  return type === "hello" || type === "events" || type === "ack";
}

export function isContentCommand(message: unknown): message is ContentCommand {
  if (typeof message !== "object" || message === null) return false;
  const type = (message as { type?: unknown }).type;
  return type === "steptrace:ping" || type === "steptrace:connect";
}
