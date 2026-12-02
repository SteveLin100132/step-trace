import { browser } from "wxt/browser";
import { formatRoute, type ManagerRoute, type ScreenArea } from "@/lib/manager";
import type { eventWithTime, RecordingMeta } from "@/lib/recording";
import { isPlayable, normalizeSpeed } from "@/lib/replay/player";
import {
  chunkEvents,
  isOverlayMessage,
  type ChunkLimits,
  type ReplayPageToOverlay,
} from "@/lib/replay/page-transfer";
import { getReplayMode, readEvents, readMeta } from "@/lib/storage";
import type { RecorderControl } from "./manager-window";
import {
  REPLAY_NOTICE_KEY,
  REPLAY_PAGE_KEY,
  type OpenManagerResult,
  type OpenReplayOptions,
  type OpenReplayResult,
  type ReplayNotice,
} from "./messages";

/**
 * 回放的統一入口與「網頁上回放」（任務 17）。在 service worker 裡執行。
 *
 * - `open`：依指定或偏好 `replayMode` 開小視窗（ManagerWindow），或在目前分頁上播放。
 * - 網頁上：用 `scripting.executeScript` 把 `replay-overlay.js` 注入目標分頁的頂層 frame（按需注入，
 *   沒在回放的網頁不會多載入 rrweb 的 replayer）。覆蓋層連上 REPLAY_PAGE_PORT 後，這裡暫停錄製（需要時）、
 *   從 IndexedDB 讀事件，分段送過去（見 `@/lib/replay/page-transfer`）。
 * - 不能注入（chrome:// 等）、注入失敗、覆蓋層回報載入失敗（CSP）時，改開小視窗並留下說明（REPLAY_NOTICE_KEY）。
 * - 錄製：回放錄製中的那段，或蓋在正在錄的分頁上時，先暫停錄製；覆蓋層關掉（長連線斷線）時繼續。
 *   和小視窗之間切換時，暫停的責任跟著交接（ManagerWindow 的 takeReplayPause／giveReplayPause），不會中途繼續。
 */

/** 網頁上回放需要的小視窗操作（ManagerWindow 的一部分） */
export interface ManagerLink {
  open(routeHash: string, area?: ScreenArea): Promise<OpenManagerResult>;
  takeReplayPause(recordingId: string): Promise<string | null>;
  giveReplayPause(recordingId: string): Promise<void>;
}

/** 覆蓋層長連線（chrome.runtime.Port 的一部分） */
export interface OverlayPort {
  sender?: { tab?: { id?: number; windowId?: number }; frameId?: number };
  postMessage(message: ReplayPageToOverlay): void;
  disconnect(): void;
  onMessage: { addListener(callback: (message: unknown) => void): void };
  onDisconnect: { addListener(callback: () => void): void };
}

export interface TargetTab {
  tabId: number;
  windowId: number;
  url?: string;
}

/** 用到的瀏覽器 API 與資料（測試換成假的） */
export interface ReplayPageDeps {
  /** 網頁上回放要蓋的分頁：`windowId` 是一般視窗就用它的作用中分頁，否則用最後使用的一般視窗 */
  targetTab(windowId?: number): Promise<TargetTab | undefined>;
  /** 注入覆蓋層；失敗時 reject（錯誤訊息會寫進說明） */
  inject(tabId: number): Promise<void>;
  /** 把分頁和它的視窗帶到最前面 */
  focus(target: TargetTab): Promise<void>;
  readMeta(recordingId: string): Promise<RecordingMeta | undefined>;
  readEvents(recordingId: string): Promise<eventWithTime[]>;
  getReplayMode(): Promise<"window" | "page">;
  now(): number;
}

/** executeScript 用的檔案（WXT unlisted script `src/entrypoints/replay-overlay.ts` 的輸出） */
export const REPLAY_OVERLAY_FILE = "/replay-overlay.js";

export const browserReplayPageDeps: ReplayPageDeps = {
  targetTab: async (windowId) => {
    let winId: number | undefined;
    if (windowId !== undefined) {
      const win = await browser.windows.get(windowId).catch(() => undefined);
      if (win?.type === "normal") winId = win.id;
    }
    if (winId === undefined) {
      const win = await browser.windows.getLastFocused({ windowTypes: ["normal"] }).catch(() => undefined);
      if (win?.type === "normal") winId = win.id;
    }
    if (winId === undefined) return undefined;
    const [tab] = await browser.tabs.query({ windowId: winId, active: true });
    if (tab?.id === undefined) return undefined;
    return { tabId: tab.id, windowId: winId, url: tab.url };
  },
  inject: async (tabId) => {
    await browser.scripting.executeScript({ target: { tabId, frameIds: [0] }, files: [REPLAY_OVERLAY_FILE] });
  },
  focus: async ({ tabId, windowId }) => {
    const win = await browser.windows.get(windowId).catch(() => undefined);
    await browser.windows.update(windowId, win?.state === "minimized" ? { state: "normal", focused: true } : { focused: true });
    await browser.tabs.update(tabId, { active: true });
  },
  readMeta,
  readEvents,
  getReplayMode,
  now: () => Date.now(),
};

/** 不能在上面播的網址：回傳原因（會顯示在小視窗），可以試試看時回傳 null */
export function pageReplayBlockReason(url: string | undefined): string | null {
  if (!url) return "讀不到目前分頁的網址，";
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "讀不到目前分頁的網址，";
  }
  const protocol = parsed.protocol;
  if (["chrome:", "chrome-untrusted:", "chrome-search:", "edge:", "about:", "devtools:", "view-source:"].includes(protocol)) {
    return "目前分頁是瀏覽器的內部頁面，擴充功能不能在上面播放，";
  }
  if (protocol === "chrome-extension:" || protocol === "extension:") {
    return "目前分頁是擴充功能的頁面，不能在上面播放，";
  }
  const host = parsed.hostname;
  if (host === "chromewebstore.google.com" || (host === "chrome.google.com" && parsed.pathname.startsWith("/webstore"))) {
    return "Chrome 線上應用程式商店不允許擴充功能在上面播放，";
  }
  return null;
}

const FALLBACK_SUFFIX = "改用小視窗播放。";

/** 一個分頁上的覆蓋層 */
interface OverlayEntry {
  tabId: number;
  port: OverlayPort;
  recordingId: string | null;
  /** 這個覆蓋層暫停的錄製（覆蓋層關掉時繼續） */
  pausedRecordingId: string | null;
  /** 換一段播放時，舊的傳送不再送 */
  generation: number;
}

interface PendingReplay {
  recordingId: string;
  t?: number;
  speed?: number;
}

type StoredOverlays = Record<string, { recordingId: string | null; pausedRecordingId: string | null }>;

export class ReplayPage {
  private readonly overlays = new Map<number, OverlayEntry>();
  /** 已注入、等覆蓋層連線的 */
  private readonly pending = new Map<number, PendingReplay>();

  constructor(
    private readonly recorder: RecorderControl,
    private readonly manager: ManagerLink,
    private readonly deps: ReplayPageDeps = browserReplayPageDeps,
    private readonly limits?: ChunkLimits,
  ) {}

  /** 統一的回放入口 */
  async open(options: OpenReplayOptions, windowId?: number, area?: ScreenArea): Promise<OpenReplayResult> {
    const mode = options.mode ?? (await this.deps.getReplayMode());
    if (mode !== "page") {
      await this.openWindow(options.recordingId, options.t, options.speed, area);
      return { mode: "window" };
    }

    const target = await this.deps.targetTab(windowId);
    const blocked = target ? pageReplayBlockReason(target.url) : "找不到可以播放的分頁，";
    if (!target || blocked) return this.fallback(options, blocked ?? "", area);

    const request: PendingReplay = { recordingId: options.recordingId, t: options.t, speed: options.speed };
    const existing = this.overlays.get(target.tabId);
    if (existing) {
      // 已經在這個分頁上播：直接換成這段（或跳到這個時間）
      void this.startSession(existing, request);
    } else {
      this.pending.set(target.tabId, request);
      try {
        await this.deps.inject(target.tabId);
      } catch (error) {
        this.pending.delete(target.tabId);
        const detail = error instanceof Error ? error.message : String(error);
        console.warn("[StepTrace] 無法注入回放覆蓋層", detail);
        return this.fallback(options, `沒辦法在這個網頁上播放（${detail}），`, area);
      }
    }
    await this.deps.focus(target).catch((error: unknown) => console.warn("[StepTrace] 無法把分頁帶到最前面", error));
    return { mode: "page" };
  }

  /** runtime.onConnect（REPLAY_PAGE_PORT） */
  handleConnect(port: OverlayPort): void {
    const tabId = port.sender?.tab?.id;
    if (tabId === undefined || (port.sender?.frameId ?? 0) !== 0) {
      port.disconnect();
      return;
    }
    const entry: OverlayEntry = { tabId, port, recordingId: null, pausedRecordingId: null, generation: 0 };
    let helloDone = false;
    port.onMessage.addListener((message) => {
      if (!isOverlayMessage(message)) return;
      switch (message.type) {
        case "hello":
          if (helloDone) return;
          helloDone = true;
          void this.handleHello(entry, message.attached);
          return;
        case "failed":
          void this.toWindow(entry, message.t, message.speed, `${message.reason}，`);
          return;
        case "switch-to-window":
          void this.toWindow(entry, message.t, message.speed);
          return;
        case "ready":
        case "ping":
          return;
      }
    });
    port.onDisconnect.addListener(() => {
      void this.handleDisconnect(entry);
    });
  }

  private async handleHello(entry: OverlayEntry, attached: string | null): Promise<void> {
    const previous = this.overlays.get(entry.tabId);
    if (previous && previous !== entry) {
      // 同一個分頁的舊覆蓋層（例如重新注入）：以新的為準
      this.overlays.delete(entry.tabId);
      safePost(previous.port, { type: "close" });
    }
    this.overlays.set(entry.tabId, entry);
    const pending = this.pending.get(entry.tabId);
    this.pending.delete(entry.tabId);
    if (pending) {
      await this.startSession(entry, pending);
      return;
    }
    if (attached !== null) {
      // service worker 重新啟動後覆蓋層重新連線：接回原本的狀態（暫停的錄製）
      const stored = (await readStoredOverlays())[String(entry.tabId)];
      entry.recordingId = attached;
      entry.pausedRecordingId = stored?.recordingId === attached ? stored.pausedRecordingId : null;
      await this.persist();
      return;
    }
    safePost(entry.port, { type: "error", message: "回放已經結束，請重新開始回放。" });
  }

  /** 暫停錄製（需要時）、讀事件、分段送給覆蓋層 */
  private async startSession(entry: OverlayEntry, request: PendingReplay): Promise<void> {
    const generation = ++entry.generation;
    const { recordingId } = request;
    try {
      await this.holdRecording(entry, recordingId);
      entry.recordingId = recordingId;
      await this.persist();

      const meta = await this.deps.readMeta(recordingId);
      const state = await this.recorder.getState();
      const live = !meta && state.recording?.id === recordingId ? state.recording : null;
      if (!meta && !live) {
        safePost(entry.port, { type: "error", message: "找不到這段錄製，可能已經被刪除。" });
        return;
      }
      const events = await this.deps.readEvents(recordingId);
      if (generation !== entry.generation) return;
      if (!isPlayable(events)) {
        safePost(entry.port, { type: "error", message: "這段錄製沒有內容可以播放。" });
        return;
      }
      const name = meta?.name ?? live?.name ?? "";
      if (!safePost(entry.port, { type: "start", session: { recordingId, t: request.t, speed: request.speed === undefined ? undefined : normalizeSpeed(request.speed), name, live: !!live, total: events.length } })) return;
      for (const message of chunkEvents(events, this.limits)) {
        if (generation !== entry.generation) return;
        if (!safePost(entry.port, message)) return;
      }
      safePost(entry.port, { type: "end" });
    } catch (error) {
      console.error("[StepTrace] 網頁上回放讀取失敗", error);
      safePost(entry.port, {
        type: "error",
        message: `讀取錄製失敗：${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }

  /**
   * 這個覆蓋層播放 `recordingId` 前：
   * - 小視窗正因為回放這段而暫停錄製 → 接手（之後由覆蓋層關掉時繼續）。
   * - 這段正在錄、或覆蓋層蓋在正在錄的分頁上 → 暫停（回傳時事件都已寫進 IndexedDB）。
   */
  private async holdRecording(entry: OverlayEntry, recordingId: string): Promise<void> {
    if (entry.pausedRecordingId !== null) return;
    const taken = await this.manager.takeReplayPause(recordingId);
    if (taken !== null) {
      entry.pausedRecordingId = taken;
      return;
    }
    const state = await this.recorder.getState();
    const current = state.recording;
    if (state.status !== "recording" || !current) return;
    if (current.id !== recordingId && current.tabId !== entry.tabId) return;
    await this.recorder.pause();
    entry.pausedRecordingId = current.id;
  }

  /** 覆蓋層改用小視窗（使用者按的，或載入失敗）：交接暫停、開小視窗、關掉覆蓋層 */
  private async toWindow(entry: OverlayEntry, t: number, speed: number | undefined, reason?: string): Promise<void> {
    const recordingId = entry.recordingId;
    entry.generation++;
    if (recordingId === null) {
      safePost(entry.port, { type: "close" });
      return;
    }
    try {
      if (entry.pausedRecordingId !== null) {
        await this.manager.giveReplayPause(entry.pausedRecordingId);
        entry.pausedRecordingId = null;
        await this.persist();
      }
      if (reason !== undefined) await this.writeNotice(recordingId, reason);
      await this.openWindow(recordingId, t, speed);
    } catch (error) {
      console.error("[StepTrace] 無法改用小視窗", error);
    } finally {
      safePost(entry.port, { type: "close" });
    }
  }

  private async handleDisconnect(entry: OverlayEntry): Promise<void> {
    entry.generation++;
    if (this.overlays.get(entry.tabId) === entry) this.overlays.delete(entry.tabId);
    const paused = entry.pausedRecordingId;
    entry.pausedRecordingId = null;
    await this.persist();
    if (paused === null) return;
    try {
      const state = await this.recorder.getState();
      if (state.status === "paused" && state.recording?.id === paused) await this.recorder.resume();
    } catch (error) {
      console.warn("[StepTrace] 網頁上回放結束後無法繼續錄製", error);
    }
  }

  private async fallback(options: OpenReplayOptions, reason: string, area?: ScreenArea): Promise<OpenReplayResult> {
    const message = `${reason}${FALLBACK_SUFFIX}`;
    await this.writeNotice(options.recordingId, reason);
    await this.openWindow(options.recordingId, options.t, options.speed, area);
    return { mode: "window", fallbackReason: message };
  }

  private async writeNotice(recordingId: string, reason: string): Promise<void> {
    const notice: ReplayNotice = { recordingId, message: `${reason}${FALLBACK_SUFFIX}`, at: this.deps.now() };
    await browser.storage.session.set({ [REPLAY_NOTICE_KEY]: notice });
  }

  private async openWindow(recordingId: string, t: number | undefined, speed: number | undefined, area?: ScreenArea): Promise<void> {
    const route: ManagerRoute = { name: "replay", recordingId };
    if (t !== undefined) route.t = Math.max(0, Math.round(t));
    // 速度跟著帶過去（1× 不寫進網址）
    if (speed !== undefined) route.speed = normalizeSpeed(speed);
    await this.manager.open(formatRoute(route), area);
  }

  private async persist(): Promise<void> {
    const value: StoredOverlays = {};
    for (const entry of this.overlays.values()) {
      value[String(entry.tabId)] = { recordingId: entry.recordingId, pausedRecordingId: entry.pausedRecordingId };
    }
    if (Object.keys(value).length) await browser.storage.session.set({ [REPLAY_PAGE_KEY]: value });
    else await browser.storage.session.remove(REPLAY_PAGE_KEY);
  }
}

async function readStoredOverlays(): Promise<StoredOverlays> {
  const result = await browser.storage.session.get(REPLAY_PAGE_KEY);
  return (result[REPLAY_PAGE_KEY] as StoredOverlays | undefined) ?? {};
}

/** 送訊息；長連線已經斷了就回傳 false（不拋錯） */
function safePost(port: OverlayPort, message: ReplayPageToOverlay): boolean {
  try {
    port.postMessage(message);
    return true;
  } catch {
    return false;
  }
}
