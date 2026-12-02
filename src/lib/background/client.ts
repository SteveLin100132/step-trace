import { browser } from "wxt/browser";
import { formatRoute, RECORDINGS_ROUTE, type ManagerRoute, type ScreenArea } from "@/lib/manager";
import { CURRENT_RECORDING_KEY } from "@/lib/storage";
import { onStorageKeyChanged } from "@/lib/storage/events";
import {
  RECORDER_RUNTIME_KEY,
  RecorderError,
  type CancelResult,
  type ManagerRequest,
  type ManagerRequestResults,
  type OpenManagerResult,
  type OpenReplayOptions,
  type OpenReplayResult,
  type RecorderRequest,
  type RecorderRequestResults,
  type RecorderResponse,
  type ReplayRequest,
  type RecorderState,
  type StartOptions,
  type StopResult,
} from "./messages";

/**
 * 給 side panel、回放頁、管理頁、浮動膠囊用的錄製控制與開窗函式（透過 runtime.sendMessage 問 service worker）。
 * 失敗時拋出 RecorderError（`code` 判斷種類，`message` 是可以直接顯示的中文）。
 *
 * 這個檔案不能 import `./recorder`（那是 service worker 的程式）。
 */

type BackgroundRequest = RecorderRequest | ManagerRequest | ReplayRequest;
type BackgroundResults = RecorderRequestResults & ManagerRequestResults & { "steptrace:open-replay": OpenReplayResult };

async function request<T extends BackgroundRequest>(message: T): Promise<BackgroundResults[T["type"]]> {
  let response: RecorderResponse<BackgroundResults[T["type"]]> | undefined;
  try {
    response = await browser.runtime.sendMessage(message);
  } catch (error) {
    throw new RecorderError("internal", `無法連到背景程式：${error instanceof Error ? error.message : String(error)}`);
  }
  if (!response) throw new RecorderError("internal", "背景程式沒有回應。");
  if (!response.ok) throw new RecorderError(response.code, response.message);
  return response.value;
}

/** 開始錄製。side panel 要帶 `tabId`（目前分頁） */
export function startRecording(options: StartOptions): Promise<RecorderState> {
  return request({ type: "steptrace:start", options });
}

/** 停止並存檔；回傳存進清單的中繼資料（錄不到畫面時為 null） */
export function stopRecording(): Promise<StopResult> {
  return request({ type: "steptrace:stop" });
}

/** 暫停（回放錄製中的那一段前呼叫）。回傳時事件都已寫進 IndexedDB，可以直接 readEvents */
export function pauseRecording(): Promise<RecorderState> {
  return request({ type: "steptrace:pause" });
}

/** 繼續（關閉回放時呼叫） */
export function resumeRecording(): Promise<RecorderState> {
  return request({ type: "steptrace:resume" });
}

/** 手動暫停（任務 21）：寫 recording-stop，之後的時間不算長度；回放再關掉也維持暫停 */
export function pauseRecordingManually(): Promise<RecorderState> {
  return request({ type: "steptrace:pause-manual" });
}

/** 手動繼續（任務 21）：寫 recording-start（resumed）並重新拍完整快照 */
export function resumeRecordingManually(): Promise<RecorderState> {
  return request({ type: "steptrace:resume-manual" });
}

/**
 * 取消錄製（任務 20）：不存檔，這段的事件全部刪掉，所有介面回到待命。錄製中、暫停中都可以。
 * 呼叫前一定要先讓使用者確認。沒在錄製時拋出 `not-recording`。
 */
export function cancelRecording(): Promise<CancelResult> {
  return request({ type: "steptrace:cancel" });
}

export function getRecorderState(): Promise<RecorderState> {
  return request({ type: "steptrace:get-state" });
}

/**
 * 訂閱錄製狀態：先送一次目前狀態，之後開始、暫停、繼續、停止，以及計時點和最後一筆更新時（最多每秒一次）都會再送。
 * 已錄時間請用 `state.recording.startedAt` 自己每秒算。回傳取消訂閱函式。
 * 需要讀得到 storage.session：擴充功能頁面可以；content script 要等 service worker 設好存取層級（setupBackground 會設）。
 */
export function watchRecorderState(
  listener: (state: RecorderState) => void,
  onError: (error: unknown) => void = (error) => console.warn("[StepTrace] 無法取得錄製狀態", error),
): () => void {
  let disposed = false;
  let latest = 0;
  const refresh = () => {
    const seq = ++latest;
    getRecorderState().then(
      (state) => {
        // 只送最新一次的結果，避免舊的回應蓋掉新的
        if (!disposed && seq === latest) listener(state);
      },
      (error: unknown) => {
        if (!disposed) onError(error);
      },
    );
  };
  const offCurrent = onStorageKeyChanged("session", CURRENT_RECORDING_KEY, refresh);
  const offRuntime = onStorageKeyChanged("session", RECORDER_RUNTIME_KEY, refresh);
  refresh();
  return () => {
    disposed = true;
    offCurrent();
    offRuntime();
  };
}

// ─── 獨立小視窗 ──────────────────────────────────────────────────────

/**
 * 打開「管理與回放」小視窗並切到指定畫面；已經開著就帶到最前面並切換，不會開第二個。
 * side panel、工具列小選單、浮動膠囊（content script）都可以呼叫。
 *
 * ```ts
 * openManager();                                                  // 全部錄製
 * openManager({ name: "replay", recordingId: meta.id });          // 從頭回放
 * openManager({ name: "replay", recordingId: meta.id, t: 83000 }); // 從 01:23 開始
 * ```
 */
export function openManager(route: ManagerRoute = RECORDINGS_ROUTE): Promise<OpenManagerResult> {
  return request({ type: "steptrace:open-manager", route: formatRoute(route), area: currentScreenArea() });
}

/**
 * 回放頁進入時呼叫：`recordingId` 正是錄製中的那段、而且正在錄時，暫停錄製（回傳時事件都已寫進 IndexedDB），
 * 並記下是由小視窗暫停的；不是的話什麼都不做。回傳最新的錄製狀態。
 * 離開回放時呼叫 `resumeRecordingAfterReplay()`；直接關掉小視窗時 service worker 會自己繼續。
 */
export function pauseRecordingForReplay(recordingId: string): Promise<RecorderState> {
  return request({ type: "steptrace:manager-pause-recording", recordingId });
}

/** 離開回放時呼叫：錄製是 `pauseRecordingForReplay` 暫停的才繼續 */
export function resumeRecordingAfterReplay(): Promise<RecorderState> {
  return request({ type: "steptrace:manager-resume-recording" });
}

// ─── 回放（任務 17） ──────────────────────────────────────────────────

/**
 * 所有回放入口都用這個：依偏好 `replayMode` 開小視窗回放，或蓋在目前分頁上播放（網頁上）。
 * 網頁上播不了（chrome:// 頁面、CSP 等）時 service worker 會自動改用小視窗，回傳的 `fallbackReason` 寫著原因。
 *
 * ```ts
 * openReplay({ recordingId: meta.id });                 // 從頭
 * openReplay({ recordingId: meta.id, t: 83000 });       // 從 01:23
 * openReplay({ recordingId, t, mode: "page" });          // 回放中「改在網頁上播」（不改偏好）
 * ```
 */
export async function openReplay(options: OpenReplayOptions): Promise<OpenReplayResult> {
  return request({ type: "steptrace:open-replay", options, windowId: await currentWindowId(), area: currentScreenArea() });
}

/** 呼叫端所在的視窗（side panel、小選單、小視窗）；content script 沒有 windows API，回傳 undefined */
async function currentWindowId(): Promise<number | undefined> {
  try {
    const win = await browser.windows?.getCurrent();
    return win?.id;
  } catch {
    return undefined;
  }
}

/** 呼叫端所在螢幕的可用範圍（讓新視窗置中）；拿不到時 undefined */
function currentScreenArea(): ScreenArea | undefined {
  const s = (globalThis as { screen?: Screen & { availLeft?: number; availTop?: number } }).screen;
  if (!s || !s.availWidth || !s.availHeight) return undefined;
  return { left: s.availLeft ?? 0, top: s.availTop ?? 0, width: s.availWidth, height: s.availHeight };
}

export { RecorderError };
export { REPLAY_NOTICE_KEY } from "./messages";
export type { ReplayNotice } from "./messages";
export type { CancelResult, ManagerRoute, OpenManagerResult, OpenReplayOptions, OpenReplayResult, RecorderState, StartOptions, StopResult };
