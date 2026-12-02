import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { DEFAULT_MANAGER_HEIGHT, DEFAULT_MANAGER_WIDTH } from "@/lib/manager";
import { getPref, setPref } from "@/lib/storage";
import type { CurrentRecording } from "@/lib/recording";
import { openManager, pauseRecordingForReplay, resumeRecordingAfterReplay } from "./client";
import { setupBackground } from "./index";
import {
  ManagerWindow,
  readManagerWindowState,
  type ManagerWindowDeps,
  type ManagerWindowInfo,
  type RecorderControl,
} from "./manager-window";
import { MANAGER_WINDOW_KEY, type RecorderState } from "./messages";
import { fakeDeps } from "./test-helpers";

const BASE_URL = "chrome-extension://test/manager.html";

/** 假的 chrome.windows：記錄開窗、聚焦、換網址 */
class FakeWindows implements ManagerWindowDeps {
  windows = new Map<number, ManagerWindowInfo & { url: string }>();
  created: Array<{ url: string; width: number; height: number; left?: number; top?: number }> = [];
  focused: Array<{ windowId: number; restore: boolean }> = [];
  navigated: Array<{ windowId: number; url: string }> = [];
  private nextId = 100;

  managerUrl = (hash: string) => `${BASE_URL}${hash}`;

  createWindow = async (options: { url: string; width: number; height: number; left?: number; top?: number }) => {
    // 模擬 Chrome 開窗要一點時間，測試連續呼叫不會開兩個
    await new Promise((resolve) => setTimeout(resolve, 5));
    const id = this.nextId++;
    this.created.push(options);
    this.windows.set(id, { id, state: "normal", ...options });
    return { id };
  };

  getWindow = async (windowId: number) => this.windows.get(windowId);

  focusWindow = async (windowId: number, restore: boolean) => {
    this.focused.push({ windowId, restore });
    const win = this.windows.get(windowId);
    if (win && restore) win.state = "normal";
  };

  navigateWindow = async (windowId: number, url: string) => {
    this.navigated.push({ windowId, url });
    const win = this.windows.get(windowId);
    if (win) win.url = url;
  };

  /** 使用者關掉視窗（呼叫端再觸發 handleWindowRemoved） */
  close(windowId: number): void {
    this.windows.delete(windowId);
  }
}

function recording(id: string): CurrentRecording {
  return {
    id,
    name: "請假申請",
    project: "人資系統",
    startedAt: new Date(1_700_000_000_000).toISOString(),
    tabId: 7,
    maskInputs: true,
    number: 1,
    paused: false,
  } as CurrentRecording;
}

/** 假的 Recorder：只管狀態，記錄 pause／resume 的呼叫 */
class FakeRecorder implements RecorderControl {
  status: RecorderState["status"] = "idle";
  current: CurrentRecording | null = null;
  pause = vi.fn(async () => {
    if (this.status === "recording") this.status = "paused";
    return this.state();
  });
  resume = vi.fn(async () => {
    if (this.status === "paused") this.status = "recording";
    return this.state();
  });
  getState = async () => this.state();

  start(id: string): void {
    this.status = "recording";
    this.current = recording(id);
  }

  stop(): void {
    this.status = "idle";
    this.current = null;
  }

  private state(): RecorderState {
    return {
      status: this.status,
      recording: this.current,
      elapsedMs: 0,
      lastAction: null,
      timeline: [],
      connected: true,
    };
  }
}

let wins: FakeWindows;
let recorder: FakeRecorder;
let manager: ManagerWindow;

beforeEach(() => {
  fakeBrowser.reset();
  wins = new FakeWindows();
  recorder = new FakeRecorder();
  manager = new ManagerWindow(recorder, wins);
});

describe("開窗與重用", () => {
  it("第一次開新的 popup 視窗，預設 1100×720，記下視窗 id", async () => {
    const result = await manager.open("#/recordings");
    expect(result).toEqual({ windowId: 100, created: true });
    expect(wins.created).toEqual([
      { url: `${BASE_URL}#/recordings`, width: DEFAULT_MANAGER_WIDTH, height: DEFAULT_MANAGER_HEIGHT },
    ]);
    expect(await readManagerWindowState()).toEqual({ windowId: 100, pausedRecordingId: null });
  });

  it("有螢幕資訊時預設視窗置中，螢幕太小時縮到放得下", async () => {
    await manager.open("#/recordings", { left: 0, top: 25, width: 1440, height: 875 });
    expect(wins.created[0]).toMatchObject({ width: 1100, height: 720, left: 170, top: 103 });

    await fakeBrowser.storage.session.clear();
    await manager.open("#/recordings", { left: 0, top: 0, width: 1024, height: 700 });
    expect(wins.created[1]).toMatchObject({ width: 1024, height: 700, left: 0, top: 0 });
  });

  it("已經開著時帶到最前面並切換路由，不開第二個", async () => {
    await manager.open("#/recordings");
    const result = await manager.open("#/replay/rec-1?t=83000");
    expect(result).toEqual({ windowId: 100, created: false });
    expect(wins.created).toHaveLength(1);
    expect(wins.focused).toEqual([{ windowId: 100, restore: false }]);
    expect(wins.navigated).toEqual([{ windowId: 100, url: `${BASE_URL}#/replay/rec-1?t=83000` }]);
  });

  it("最小化的視窗會還原", async () => {
    await manager.open("#/recordings");
    wins.windows.get(100)!.state = "minimized";
    await manager.open("#/recordings");
    expect(wins.focused).toEqual([{ windowId: 100, restore: true }]);
  });

  it("連續呼叫（還沒開好又按一次）也只會有一個視窗", async () => {
    const results = await Promise.all([
      manager.open("#/recordings"),
      manager.open("#/replay/rec-1"),
      manager.open("#/recordings"),
    ]);
    expect(wins.created).toHaveLength(1);
    expect(results.map((r) => r.created)).toEqual([true, false, false]);
    expect(wins.windows.get(100)!.url).toBe(`${BASE_URL}#/recordings`);
  });

  it("看不懂的路由改成全部錄製", async () => {
    await manager.open("#/nope/1/2");
    expect(wins.created[0]!.url).toBe(`${BASE_URL}#/recordings`);
  });

  it("記錄的視窗已經不在（沒收到 onRemoved）時重新開一個", async () => {
    await manager.open("#/recordings");
    wins.close(100);
    const result = await manager.open("#/recordings");
    expect(result).toEqual({ windowId: 101, created: true });
    expect(await readManagerWindowState()).toEqual({ windowId: 101, pausedRecordingId: null });
  });

  it("service worker 重啟後（新的 ManagerWindow）還認得開著的視窗", async () => {
    await manager.open("#/recordings");
    const restarted = new ManagerWindow(recorder, wins);
    expect(await restarted.open("#/recordings")).toEqual({ windowId: 100, created: false });
  });
});

describe("記住位置和大小", () => {
  it("移動、調整大小後關掉再開，照上次的位置大小開", async () => {
    await manager.open("#/recordings");
    await manager.handleBoundsChanged({ id: 100, state: "normal", left: 40, top: 60, width: 900, height: 640 });
    expect(await getPref("managerBounds")).toEqual({ left: 40, top: 60, width: 900, height: 640 });

    wins.close(100);
    await manager.handleWindowRemoved(100);
    await manager.open("#/recordings", { left: 0, top: 0, width: 1440, height: 900 });
    expect(wins.created[1]).toEqual({ url: `${BASE_URL}#/recordings`, left: 40, top: 60, width: 900, height: 640 });
  });

  it("不是小視窗、最小化／最大化、或大小不正常時不記", async () => {
    await manager.open("#/recordings");
    await manager.handleBoundsChanged({ id: 5, state: "normal", left: 0, top: 0, width: 800, height: 600 });
    await manager.handleBoundsChanged({ id: 100, state: "minimized", left: 0, top: 0, width: 800, height: 600 });
    await manager.handleBoundsChanged({ id: 100, state: "maximized", left: 0, top: 0, width: 1440, height: 900 });
    await manager.handleBoundsChanged({ id: 100, state: "normal", left: 0, top: 0, width: 120, height: 80 });
    expect(await getPref("managerBounds")).toBeNull();
  });

  it("記錄壞掉時退回預設大小", async () => {
    await setPref("managerBounds", { left: Number.NaN, top: 0, width: 900, height: 640 });
    await manager.open("#/recordings");
    expect(wins.created[0]).toMatchObject({ width: DEFAULT_MANAGER_WIDTH, height: DEFAULT_MANAGER_HEIGHT });
  });
});

describe("關閉清理與回放錄製中的那段", () => {
  it("視窗關掉時清掉記錄；別的視窗關掉不影響", async () => {
    await manager.open("#/recordings");
    await manager.handleWindowRemoved(42);
    expect((await readManagerWindowState()).windowId).toBe(100);

    wins.close(100);
    await manager.handleWindowRemoved(100);
    expect(await fakeBrowser.storage.session.get(MANAGER_WINDOW_KEY)).toEqual({});
  });

  it("回放錄製中的那段時暫停，離開回放時繼續", async () => {
    recorder.start("rec-live");
    await manager.open("#/replay/rec-live");

    const paused = await manager.pauseForReplay("rec-live");
    expect(paused.status).toBe("paused");
    expect(recorder.pause).toHaveBeenCalledTimes(1);
    expect((await readManagerWindowState()).pausedRecordingId).toBe("rec-live");

    const resumed = await manager.resumeAfterReplay();
    expect(resumed.status).toBe("recording");
    expect(recorder.resume).toHaveBeenCalledTimes(1);
    expect(await readManagerWindowState()).toEqual({ windowId: 100, pausedRecordingId: null });
  });

  it("回放別段、或沒在錄製時不暫停也不繼續", async () => {
    await manager.pauseForReplay("rec-other");
    recorder.start("rec-live");
    await manager.pauseForReplay("rec-other");
    await manager.resumeAfterReplay();
    expect(recorder.pause).not.toHaveBeenCalled();
    expect(recorder.resume).not.toHaveBeenCalled();
  });

  it("不是小視窗暫停的（已經暫停中）不會被小視窗繼續", async () => {
    recorder.start("rec-live");
    recorder.status = "paused";
    await manager.pauseForReplay("rec-live");
    await manager.resumeAfterReplay();
    expect(recorder.resume).not.toHaveBeenCalled();
  });

  it("回放錄製中的那段時直接關掉小視窗，會繼續錄製", async () => {
    recorder.start("rec-live");
    await manager.open("#/replay/rec-live");
    await manager.pauseForReplay("rec-live");

    wins.close(100);
    await manager.handleWindowRemoved(100);
    expect(recorder.resume).toHaveBeenCalledTimes(1);
    expect(recorder.status).toBe("recording");
    expect(await readManagerWindowState()).toEqual({ windowId: null, pausedRecordingId: null });
  });

  it("暫停期間錄製已經停止，關掉小視窗時不會去繼續", async () => {
    recorder.start("rec-live");
    await manager.open("#/replay/rec-live");
    await manager.pauseForReplay("rec-live");
    recorder.stop();

    await manager.handleWindowRemoved(100);
    expect(recorder.resume).not.toHaveBeenCalled();
    expect(await readManagerWindowState()).toEqual({ windowId: null, pausedRecordingId: null });
  });

  it("繼續失敗時仍然清掉記錄", async () => {
    recorder.start("rec-live");
    await manager.open("#/replay/rec-live");
    await manager.pauseForReplay("rec-live");
    recorder.resume.mockRejectedValueOnce(new Error("boom"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    await manager.handleWindowRemoved(100);
    expect(await readManagerWindowState()).toEqual({ windowId: null, pausedRecordingId: null });
    warn.mockRestore();
  });
});

describe("訊息接線（setupBackground ＋ client）", () => {
  it("頁面用 openManager 開窗，windows 事件接到 ManagerWindow", async () => {
    // fake browser 沒有 onConnect、setAccessLevel、windows.onBoundsChanged，補上
    Object.assign(fakeBrowser.runtime, { onConnect: { addListener: vi.fn() } });
    Object.assign(fakeBrowser.storage.session, { setAccessLevel: vi.fn(async () => undefined) });
    const boundsListeners: Array<(win: ManagerWindowInfo) => void> = [];
    Object.assign(fakeBrowser.windows, {
      onBoundsChanged: { addListener: (l: (win: ManagerWindowInfo) => void) => boundsListeners.push(l) },
    });
    setupBackground(fakeDeps({ tabs: new Map(), commands: [] }), wins);

    expect(await openManager()).toEqual({ windowId: 100, created: true });
    expect(await openManager({ name: "replay", recordingId: "a b", t: 1500 })).toEqual({
      windowId: 100,
      created: false,
    });
    expect(wins.navigated.at(-1)!.url).toBe(`${BASE_URL}#/replay/a%20b?t=1500`);

    // 沒在錄製：暫停／繼續什麼都不做，回傳待命狀態
    expect((await pauseRecordingForReplay("a b")).status).toBe("idle");
    expect((await resumeRecordingAfterReplay()).status).toBe("idle");

    boundsListeners.forEach((l) => l({ id: 100, state: "normal", left: 10, top: 20, width: 1000, height: 700 }));
    await vi.waitFor(async () =>
      expect(await getPref("managerBounds")).toEqual({ left: 10, top: 20, width: 1000, height: 700 }),
    );

    wins.close(100);
    await fakeBrowser.windows.onRemoved.trigger(100);
    await vi.waitFor(async () => expect((await readManagerWindowState()).windowId).toBeNull());
  });
});
