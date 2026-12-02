import { browser } from "wxt/browser";
import {
  defaultManagerBounds,
  isUsableBounds,
  normalizeRouteHash,
  type CreateBounds,
  type ScreenArea,
  type WindowBounds,
} from "@/lib/manager";
import { getPref, setPref } from "@/lib/storage";
import {
  MANAGER_WINDOW_KEY,
  type ManagerWindowState,
  type OpenManagerResult,
  type RecorderState,
} from "./messages";

/**
 * 獨立小視窗（manager.html，管理與回放共用）的開窗與清理。在 service worker 裡執行。
 *
 * - 同時只有一個：視窗 id 存在 storage.session（service worker 休眠後還在，瀏覽器關掉清空）。
 *   已開著時帶到最前面（最小化的會還原），並把那個分頁的網址換成新的 hash（只換 hash 不會重新載入頁面，頁面收到 hashchange）。
 * - 記住位置和大小：windows.onBoundsChanged 寫進偏好 `managerBounds`，下次照著開；記錄不能用時退回預設 1100×720。
 *   「超出螢幕」由頁面打開後自己檢查（service worker 拿不到螢幕資訊，見 manager 入口的 useFitWindowToScreen）。
 * - 回放錄製中的那一段：回放路由進入時 pauseForReplay、離開時 resumeAfterReplay；視窗被關掉時也會繼續。
 */

/** 小視窗需要的錄製控制（Recorder 的一部分，測試時可以換成假的） */
export interface RecorderControl {
  getState(): Promise<RecorderState>;
  pause(): Promise<RecorderState>;
  resume(): Promise<RecorderState>;
}

export interface ManagerWindowInfo {
  id?: number;
  state?: string;
  left?: number;
  top?: number;
  width?: number;
  height?: number;
}

/** 用到的瀏覽器 API（測試換成假的；WXT fake browser 沒有 windows.update、onBoundsChanged） */
export interface ManagerWindowDeps {
  /** 小視窗的完整網址（hash 含 `#`） */
  managerUrl(hash: string): string;
  createWindow(options: { url: string } & CreateBounds): Promise<ManagerWindowInfo>;
  /** 視窗已經不在時回傳 undefined（不要拋錯） */
  getWindow(windowId: number): Promise<ManagerWindowInfo | undefined>;
  /** 帶到最前面；`restore` 為 true 時先從最小化還原 */
  focusWindow(windowId: number, restore: boolean): Promise<void>;
  /** 把視窗裡的分頁換到這個網址 */
  navigateWindow(windowId: number, url: string): Promise<void>;
}

export const browserManagerDeps: ManagerWindowDeps = {
  managerUrl: (hash) => `${browser.runtime.getURL("/manager.html")}${hash}`,
  createWindow: async ({ url, width, height, left, top }) => {
    const win = await browser.windows.create({ type: "popup", url, width, height, left, top, focused: true });
    return win ?? {};
  },
  getWindow: async (windowId) => {
    try {
      return await browser.windows.get(windowId);
    } catch {
      return undefined;
    }
  },
  focusWindow: async (windowId, restore) => {
    await browser.windows.update(windowId, restore ? { state: "normal", focused: true } : { focused: true });
  },
  navigateWindow: async (windowId, url) => {
    const [tab] = await browser.tabs.query({ windowId });
    if (tab?.id !== undefined) await browser.tabs.update(tab.id, { url });
  },
};

const EMPTY_STATE: ManagerWindowState = { windowId: null, pausedRecordingId: null };

export async function readManagerWindowState(): Promise<ManagerWindowState> {
  const result = await browser.storage.session.get(MANAGER_WINDOW_KEY);
  const value = result[MANAGER_WINDOW_KEY] as Partial<ManagerWindowState> | undefined;
  return {
    windowId: typeof value?.windowId === "number" ? value.windowId : null,
    pausedRecordingId: typeof value?.pausedRecordingId === "string" ? value.pausedRecordingId : null,
  };
}

async function writeManagerWindowState(state: ManagerWindowState): Promise<void> {
  if (state.windowId === null && state.pausedRecordingId === null) {
    await browser.storage.session.remove(MANAGER_WINDOW_KEY);
  } else {
    await browser.storage.session.set({ [MANAGER_WINDOW_KEY]: state });
  }
}

export class ManagerWindow {
  /** 所有操作依序執行（連點兩次「管理全部」不會開出兩個視窗） */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly recorder: RecorderControl,
    private readonly deps: ManagerWindowDeps = browserManagerDeps,
  ) {}

  /**
   * 打開小視窗並切到 `routeHash`；已經開著就帶到最前面並切換路由。
   * `area` 是呼叫端所在螢幕的可用範圍，用來把預設大小的視窗置中（沒有就交給 Chrome 決定位置）。
   */
  open(routeHash: string, area?: ScreenArea): Promise<OpenManagerResult> {
    return this.enqueue(async () => {
      const url = this.deps.managerUrl(normalizeRouteHash(routeHash));
      const state = await readManagerWindowState();

      if (state.windowId !== null) {
        const existing = await this.deps.getWindow(state.windowId);
        if (existing) {
          await this.deps.focusWindow(state.windowId, existing.state === "minimized");
          await this.deps.navigateWindow(state.windowId, url);
          return { windowId: state.windowId, created: false };
        }
        // 視窗已經不在但沒收到 onRemoved（例如 service worker 沒來得及處理）：當作已關閉
        await this.cleanup(state);
      }

      const saved = await getPref("managerBounds");
      const bounds: CreateBounds = isUsableBounds(saved) ? saved : defaultManagerBounds(area);
      const created = await this.deps.createWindow({ url, ...bounds });
      if (created.id === undefined) throw new Error("windows.create 沒有回傳視窗 id");
      const latest = await readManagerWindowState();
      await writeManagerWindowState({ ...latest, windowId: created.id });
      return { windowId: created.id, created: true };
    });
  }

  /** windows.onRemoved：是小視窗就清掉記錄，並繼續由小視窗暫停的錄製 */
  handleWindowRemoved(windowId: number): Promise<void> {
    return this.enqueue(async () => {
      const state = await readManagerWindowState();
      if (state.windowId !== windowId) return;
      await this.cleanup(state);
    });
  }

  /** windows.onBoundsChanged：記住小視窗的位置和大小（最小化、最大化、全螢幕時不記） */
  handleBoundsChanged(win: ManagerWindowInfo): Promise<void> {
    return this.enqueue(async () => {
      if (win.id === undefined) return;
      if (win.state !== undefined && win.state !== "normal") return;
      const state = await readManagerWindowState();
      if (state.windowId !== win.id) return;
      const bounds = { left: win.left, top: win.top, width: win.width, height: win.height };
      if (!isUsableBounds(bounds)) return;
      await setPref("managerBounds", bounds satisfies WindowBounds);
    });
  }

  /**
   * 回放路由進入時呼叫：`recordingId` 是錄製中的那一段、而且正在錄，就暫停並記下「由小視窗暫停」。
   * 不是錄製中的那段、或已經被別的原因暫停時，什麼都不做。回傳最新的錄製狀態。
   */
  pauseForReplay(recordingId: string): Promise<RecorderState> {
    return this.enqueue(async () => {
      const current = await this.recorder.getState();
      if (current.recording?.id !== recordingId || current.status !== "recording") return current;
      const paused = await this.recorder.pause();
      const state = await readManagerWindowState();
      await writeManagerWindowState({ ...state, pausedRecordingId: recordingId });
      return paused;
    });
  }

  /** 離開回放路由時呼叫：錄製是由小視窗暫停的就繼續。回傳最新的錄製狀態 */
  resumeAfterReplay(): Promise<RecorderState> {
    return this.enqueue(async () => {
      const state = await readManagerWindowState();
      const result = await this.resumeIfPausedByManager(state.pausedRecordingId);
      if (state.pausedRecordingId !== null) await writeManagerWindowState({ ...state, pausedRecordingId: null });
      return result;
    });
  }

  /**
   * 回放從小視窗改到網頁上（任務 17）：`recordingId` 正是由小視窗暫停的那段時，交出來並清掉記錄，
   * 之後小視窗離開回放路由或被關掉時就不會繼續錄製（改由網頁上回放負責）。沒有時回傳 null。
   */
  takeReplayPause(recordingId: string): Promise<string | null> {
    return this.enqueue(async () => {
      const state = await readManagerWindowState();
      if (state.pausedRecordingId === null || state.pausedRecordingId !== recordingId) return null;
      await writeManagerWindowState({ ...state, pausedRecordingId: null });
      return state.pausedRecordingId;
    });
  }

  /** 回放從網頁上改到小視窗（任務 17）：接手網頁上回放暫停的錄製，離開回放路由或關掉小視窗時繼續 */
  giveReplayPause(recordingId: string): Promise<void> {
    return this.enqueue(async () => {
      const state = await readManagerWindowState();
      await writeManagerWindowState({ ...state, pausedRecordingId: recordingId });
    });
  }

  private async cleanup(state: ManagerWindowState): Promise<void> {
    try {
      await this.resumeIfPausedByManager(state.pausedRecordingId);
    } catch (error) {
      console.warn("[StepTrace] 關閉小視窗時無法繼續錄製", error);
    }
    await writeManagerWindowState(EMPTY_STATE);
  }

  private async resumeIfPausedByManager(pausedRecordingId: string | null): Promise<RecorderState> {
    const current = await this.recorder.getState();
    // 錄製已經停止或換了一段（期間有人按停止）就不動
    if (pausedRecordingId === null || current.recording?.id !== pausedRecordingId || current.status !== "paused") {
      return current;
    }
    return this.recorder.resume();
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }
}
