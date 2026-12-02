import { browser } from "wxt/browser";
import { isContentCommand } from "@/lib/background/messages";
import { CURRENT_RECORDING_KEY } from "@/lib/storage/state";
import { ContentRecorder } from "./controller";
import { browserFrameEnv, ChildFrameRecorder, TopFrameCoordinator } from "./frames";
import { browserPageSignals, browserPageSnapshot, PageContextStore, sessionStorageArea } from "./page-events";
import { connectToBackground, PendingStore } from "./port";
import { RrwebRecorder } from "./record";
import { listenPageBridge } from "./bridge";

export { ContentRecorder } from "./controller";
export type { ContentRecorderListener, ContentRecorderState, ContentStatus, DiscardedNotice, SavedNotice } from "./controller";
export { PageContextStore, pagePayloadOf, hostOf } from "./page-events";
export type { PageContext, PageSnapshot } from "./page-events";
export { parseBridgeMessage, listenPageBridge } from "./bridge";
export type { BridgeEvent, BridgeTag } from "./bridge";

/** content script 的生命週期（WXT 的 ContentScriptContext 的最小介面） */
export interface ContentLifecycle {
  addEventListener(target: Window | Document, type: string, handler: (event: Event) => void): void;
  onInvalidated(callback: () => void): void;
}

/**
 * 頂層 frame：建立 ContentRecorder 並接上瀏覽器事件。回傳的 recorder 給任務 06（橋接）、07（浮動膠囊）使用。
 */
export function setupTopFrame(lifecycle: ContentLifecycle): ContentRecorder {
  const area = sessionStorageArea();
  const frames = new TopFrameCoordinator(browserFrameEnv(window), area);
  const recorder = new ContentRecorder({
    connect: connectToBackground,
    rrweb: new RrwebRecorder(),
    snapshot: () => browserPageSnapshot(window),
    pageSignals: browserPageSignals(window),
    pageContext: new PageContextStore(area),
    pending: new PendingStore(area),
    frames,
    mayBeRecording: async () => {
      // 沒在錄製時不連線，免得每個分頁載入都叫醒 service worker；讀不到（存取層級還沒開放）就當成可能在錄
      const result = await area.get(CURRENT_RECORDING_KEY);
      return !!result[CURRENT_RECORDING_KEY];
    },
  });

  const onMessage = (message: unknown, _sender: unknown, sendResponse: (response: unknown) => void) => {
    if (!isContentCommand(message)) return false;
    if (message.type === "steptrace:connect") recorder.handleConnectCommand();
    sendResponse({ ok: true });
    return false;
  };
  browser.runtime.onMessage.addListener(onMessage);

  lifecycle.addEventListener(window, "pagehide", () => recorder.handlePageHide());
  lifecycle.addEventListener(window, "pageshow", (event) => recorder.handlePageShow((event as PageTransitionEvent).persisted));
  lifecycle.addEventListener(document, "visibilitychange", () => {
    if (document.visibilityState === "hidden") recorder.handleHidden();
  });
  lifecycle.onInvalidated(() => {
    browser.runtime.onMessage.removeListener(onMessage);
    recorder.dispose();
    frames.dispose();
  });

  void recorder.init();
  return recorder;
}

/** 子 frame：等父 frame 通知，起始分頁正在錄製時才啟動 rrweb（跨 frame 模式） */
export function setupChildFrame(lifecycle: ContentLifecycle): ChildFrameRecorder {
  const child = new ChildFrameRecorder(browserFrameEnv(window), new RrwebRecorder(), sessionStorageArea());
  lifecycle.addEventListener(window, "pagehide", () => child.stop());
  lifecycle.addEventListener(window, "pageshow", (event) => {
    if ((event as PageTransitionEvent).persisted) child.relay.queryParent();
  });
  lifecycle.onInvalidated(() => child.dispose());
  child.init();
  return child;
}

/** 頂層 frame：接上網頁自訂事件橋接（任務 06，見 docs/bridge.md） */
export function setupPageBridge(lifecycle: ContentLifecycle, recorder: ContentRecorder): void {
  listenPageBridge(window, recorder, () => browserPageSnapshot(window), (target, type, handler) =>
    lifecycle.addEventListener(target, type, handler),
  );
}
