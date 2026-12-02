import { browser } from "wxt/browser";
import { browserManagerDeps, ManagerWindow, type ManagerWindowDeps } from "./manager-window";
import {
  isManagerRequest,
  isRecorderRequest,
  isReplayRequest,
  RECORDING_PORT,
  RecorderError,
  type ManagerRequest,
  type ManagerRequestResults,
  type RecorderRequest,
  type RecorderRequestResults,
  type RecorderResponse,
  type OpenReplayResult,
  type ReplayRequest,
} from "./messages";
import { browserDeps, Recorder, type RecorderDeps } from "./recorder";
import { browserReplayPageDeps, ReplayPage, type ReplayPageDeps } from "./replay-page";
import { setupActionIcon } from "./action-icon";
import { REPLAY_PAGE_PORT } from "@/lib/replay/page-transfer";

/**
 * service worker 的接線：把 runtime.onMessage、runtime.onConnect、tabs.onRemoved 接到 Recorder，
 * windows.onRemoved、windows.onBoundsChanged 接到 ManagerWindow（獨立小視窗）。
 * 監聽要在 service worker 啟動時同步註冊（`defineBackground` 的 main 裡呼叫），被喚醒時才收得到事件。
 */

export { Recorder, browserDeps, FLUSH_INTERVAL_MS, ACK_TIMEOUT_MS } from "./recorder";
export * from "./messages";
export type { PortLike, RecorderDeps, RecorderRuntime } from "./recorder";
export { LastActionTracker, shortUrl } from "./last-action";
export { ManagerWindow, browserManagerDeps, readManagerWindowState } from "./manager-window";
export type { ManagerWindowDeps, ManagerWindowInfo, RecorderControl } from "./manager-window";
export { ReplayPage, browserReplayPageDeps, pageReplayBlockReason, REPLAY_OVERLAY_FILE } from "./replay-page";
export type { ManagerLink, OverlayPort, ReplayPageDeps, TargetTab } from "./replay-page";
export { ActionIcon, actionIconStateOf, setupActionIcon, ACTION_ICON_PATHS, ACTION_TITLES } from "./action-icon";
export type { ActionIconDeps, ActionIconState } from "./action-icon";

/** 處理一則頁面送來的請求，錯誤轉成 `{ ok: false }`（sendMessage 不能傳 Error） */
export async function handleRecorderRequest(
  recorder: Recorder,
  request: RecorderRequest,
  senderTabId?: number,
): Promise<RecorderResponse<RecorderRequestResults[RecorderRequest["type"]]>> {
  try {
    switch (request.type) {
      case "steptrace:start":
        return { ok: true, value: await recorder.start(request.options, senderTabId) };
      case "steptrace:stop":
        return { ok: true, value: await recorder.stop() };
      case "steptrace:pause":
        return { ok: true, value: await recorder.pause() };
      case "steptrace:resume":
        return { ok: true, value: await recorder.resume() };
      case "steptrace:pause-manual":
        return { ok: true, value: await recorder.pauseManually() };
      case "steptrace:resume-manual":
        return { ok: true, value: await recorder.resumeManually() };
      case "steptrace:cancel":
        return { ok: true, value: await recorder.cancel() };
      case "steptrace:get-state":
        return { ok: true, value: await recorder.getState() };
    }
  } catch (error) {
    if (error instanceof RecorderError) return { ok: false, code: error.code, message: error.message };
    console.error("[StepTrace] 處理請求失敗", request.type, error);
    return { ok: false, code: "internal", message: "背景程式發生錯誤，請再試一次。" };
  }
}

/** 處理獨立小視窗的請求，錯誤轉成 `{ ok: false }` */
export async function handleManagerRequest(
  manager: ManagerWindow,
  request: ManagerRequest,
): Promise<RecorderResponse<ManagerRequestResults[ManagerRequest["type"]]>> {
  try {
    switch (request.type) {
      case "steptrace:open-manager":
        return { ok: true, value: await manager.open(request.route, request.area) };
      case "steptrace:manager-pause-recording":
        return { ok: true, value: await manager.pauseForReplay(request.recordingId) };
      case "steptrace:manager-resume-recording":
        return { ok: true, value: await manager.resumeAfterReplay() };
    }
  } catch (error) {
    if (error instanceof RecorderError) return { ok: false, code: error.code, message: error.message };
    console.error("[StepTrace] 處理請求失敗", request.type, error);
    return { ok: false, code: "internal", message: "無法打開 StepTrace 視窗，請再試一次。" };
  }
}

/** 處理回放請求（任務 17：依偏好開小視窗或在網頁上播），錯誤轉成 `{ ok: false }` */
export async function handleReplayRequest(
  replay: ReplayPage,
  request: ReplayRequest,
): Promise<RecorderResponse<OpenReplayResult>> {
  try {
    return { ok: true, value: await replay.open(request.options, request.windowId, request.area) };
  } catch (error) {
    if (error instanceof RecorderError) return { ok: false, code: error.code, message: error.message };
    console.error("[StepTrace] 處理請求失敗", request.type, error);
    return { ok: false, code: "internal", message: "無法打開回放，請再試一次。" };
  }
}

/**
 * 接上獨立小視窗：windows.onRemoved（清掉記錄、繼續錄製）、windows.onBoundsChanged（記住位置大小）。
 * setupBackground 會呼叫；回傳 ManagerWindow（測試用）。
 */
export function setupManagerWindow(recorder: Recorder, deps: ManagerWindowDeps = browserManagerDeps): ManagerWindow {
  const manager = new ManagerWindow(recorder, deps);
  browser.windows.onRemoved.addListener((windowId) => {
    void manager.handleWindowRemoved(windowId);
  });
  browser.windows.onBoundsChanged.addListener((win) => {
    void manager.handleBoundsChanged(win);
  });
  return manager;
}

export function setupBackground(
  deps: RecorderDeps = browserDeps,
  managerDeps: ManagerWindowDeps = browserManagerDeps,
  replayDeps: ReplayPageDeps = browserReplayPageDeps,
): Recorder {
  const recorder = new Recorder(deps);
  const manager = setupManagerWindow(recorder, managerDeps);
  const replay = new ReplayPage(recorder, manager, replayDeps);

  browser.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    if (isRecorderRequest(message)) {
      void handleRecorderRequest(recorder, message, sender.tab?.id).then(sendResponse);
      // 非同步回應
      return true;
    }
    if (isManagerRequest(message)) {
      void handleManagerRequest(manager, message).then(sendResponse);
      return true;
    }
    if (isReplayRequest(message)) {
      void handleReplayRequest(replay, message).then(sendResponse);
      return true;
    }
  });

  browser.runtime.onConnect.addListener((port) => {
    if (port.name === RECORDING_PORT) recorder.handleConnect(port);
    // 網頁上回放的覆蓋層（任務 17）
    else if (port.name === REPLAY_PAGE_PORT) replay.handleConnect(port);
  });

  browser.tabs.onRemoved.addListener((tabId) => {
    void recorder.handleTabRemoved(tabId);
  });

  // 工具列圖示：錄製中換成金橘游標，待命與暫停用一般圖示
  setupActionIcon();

  // 讓 content script 也能用 storage.session（預設只有擴充功能頁面可以）：
  // 任務 05 把來不及送出的事件暫存在這裡，下次載入補送；浮動膠囊也可以直接訂閱錄製狀態。
  browser.storage.session
    .setAccessLevel({ accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" })
    .catch((error: unknown) => console.warn("[StepTrace] 無法設定 storage.session 的存取層級", error));

  return recorder;
}
