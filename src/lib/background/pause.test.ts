import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { customDataOf, toMarkers, type eventWithTime } from "@/lib/recording";
import { closeDb, countEvents, getCurrentRecording, readEvents } from "@/lib/storage";
import { ACTION_ICON_PATHS, ACTION_TITLES, setupActionIcon } from "./action-icon";
import { pauseRecordingManually, resumeRecordingManually, startRecording } from "./client";
import { handleRecorderRequest, setupBackground } from "./index";
import { ManagerWindow, type ManagerWindowDeps } from "./manager-window";
import type { BackgroundToContent } from "./messages";
import { Recorder } from "./recorder";
import { ev, FakePort, fakeDeps, type FakeTabs } from "./test-helpers";

/** 任務 21：手動暫停、繼續；回放造成的暫停也寫 recording-stop、不算長度 */

const TAB = 7;
const OTHER_TAB = 8;
const NAME = "請假申請";
const START = { name: NAME, project: "人資系統", maskInputs: true, tabId: TAB };

let tabs: FakeTabs;
/** 可以控制的時鐘（已錄時間、暫停時間用） */
let clock: number;

beforeEach(() => {
  fakeBrowser.reset();
  closeDb();
  vi.stubGlobal("indexedDB", new IDBFactory());
  clock = 1_800_000_000_000;
  tabs = {
    tabs: new Map([
      [TAB, { url: "https://hr.example.com/home", hasContentScript: true }],
      [OTHER_TAB, { url: "https://other.example.com/", hasContentScript: true }],
    ]),
    commands: [],
    activeTabId: TAB,
  };
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const deps = () => fakeDeps(tabs, { now: () => clock });

function connect(recorder: Recorder, options: { tabId?: number; recordingId?: string | null } = {}) {
  const port = new FakePort({ tab: { id: options.tabId ?? TAB }, frameId: 0 });
  port.onPost = (message: BackgroundToContent) => {
    if (message.type === "pause" || message.type === "stop") {
      queueMicrotask(() => {
        if (message.type === "stop") port.emit({ type: "events", events: [at(ev.stop(NAME))] });
        port.emit({ type: "ack", requestId: message.requestId });
      });
    }
  };
  recorder.handleConnect(port);
  port.emit({ type: "hello", recordingId: options.recordingId ?? null, url: "https://hr.example.com/home" });
  return port;
}

/** 事件的時間用測試的時鐘 */
function at(event: eventWithTime): eventWithTime {
  return { ...event, timestamp: clock } as eventWithTime;
}

function pageLoad(resumed: boolean): eventWithTime[] {
  return [ev.start(NAME, resumed), ev.meta("https://hr.example.com/home"), ev.snapshot(), ev.page("https://hr.example.com/home", "首頁")].map(at);
}

const tags = (events: eventWithTime[]) => events.map((event) => customDataOf(event)?.tag).filter(Boolean);

async function started() {
  const recorder = new Recorder(deps());
  const state = await recorder.start(START);
  const port = connect(recorder);
  port.emit({ type: "events", events: pageLoad(false) });
  return { recorder, port, id: state.recording!.id };
}

const managerDeps = (): ManagerWindowDeps => ({
  managerUrl: (hash) => `chrome-extension://x/manager.html${hash}`,
  createWindow: vi.fn(async () => ({ id: 99 })),
  getWindow: vi.fn(async () => ({ id: 99 })),
  focusWindow: vi.fn(async () => undefined),
  navigateWindow: vi.fn(async () => undefined),
});

describe("手動暫停與繼續", () => {
  it("暫停寫 recording-stop、繼續寫 recording-start（resumed）並重新拍完整快照；長度不含暫停", async () => {
    const { recorder, port, id } = await started();
    clock += 10_000;
    port.emit({ type: "events", events: [at(ev.click(3))] });

    const paused = await recorder.pauseManually();
    expect(paused).toMatchObject({ status: "paused", elapsedMs: 10_000, recording: { manualPause: true, paused: true } });
    expect(port.sent.map((m) => m.type)).toEqual(["record", "pause"]);
    expect(tags(await readEvents(id))).toEqual(["recording-start", "page", "recording-stop"]);

    // 暫停 60 秒：時間停住
    clock += 60_000;
    expect((await recorder.getState()).elapsedMs).toBe(10_000);

    const resumed = await recorder.resumeManually();
    expect(resumed.status).toBe("recording");
    expect(resumed.recording).not.toHaveProperty("manualPause");
    expect(resumed.recording).toMatchObject({ pausedMs: 60_000 });
    expect(port.last()).toMatchObject({ type: "record", resumed: true });
    port.emit({ type: "events", events: pageLoad(true) });
    clock += 5_000;
    expect((await recorder.getState()).elapsedMs).toBe(15_000);

    const { meta } = await recorder.stop();
    expect(meta!.durationMs).toBe(15_000);
    const events = await readEvents(id);
    expect(tags(events)).toEqual(["recording-start", "page", "recording-stop", "recording-start", "page", "recording-stop"]);
    expect(events.filter((e) => e.type === 2)).toHaveLength(2);
    // 計時點：暫停後接著算
    expect(toMarkers(events).find((m) => m.text === "暫停後繼續錄製")?.offset).toBe(10_000);
  });

  it("暫停中重新整理、換頁、其他分頁：都不錄", async () => {
    const { recorder, port, id } = await started();
    await recorder.pauseManually();
    const before = await countEvents(id);
    port.drop();
    const reloaded = connect(recorder);
    expect(reloaded.last()).toMatchObject({ type: "standby" });
    reloaded.emit({ type: "events", events: [ev.click(1), ev.action("暫停中")] });
    const other = connect(recorder, { tabId: OTHER_TAB });
    other.emit({ type: "events", events: [ev.snapshot()] });
    await new Promise((r) => setTimeout(r, 60));
    expect(await countEvents(id)).toBe(before);

    // 繼續：從當下的頁面重新拍完整快照
    await recorder.resumeManually();
    expect(reloaded.last()).toMatchObject({ type: "record", resumed: true });
  });

  it("重複暫停、沒暫停時繼續都不做事；沒在錄製時拒絕", async () => {
    const { recorder, port } = await started();
    await recorder.pauseManually();
    await recorder.pauseManually();
    expect(port.sent.filter((m) => m.type === "pause")).toHaveLength(1);
    await recorder.resumeManually();
    await recorder.resumeManually();
    expect(port.sent.filter((m) => m.type === "record")).toHaveLength(2);
    await recorder.cancel();
    await expect(recorder.pauseManually()).rejects.toMatchObject({ code: "not-recording" });
    await expect(recorder.resumeManually()).rejects.toMatchObject({ code: "not-recording" });
  });

  it("暫停中停止並存檔：只有暫停時那筆 recording-stop，長度到暫停為止", async () => {
    const { recorder, id } = await started();
    clock += 8_000;
    await recorder.pauseManually();
    clock += 120_000;
    const { meta } = await recorder.stop();
    expect(meta!.durationMs).toBe(8_000);
    expect(tags(await readEvents(id))).toEqual(["recording-start", "page", "recording-stop"]);
  });

  it("暫停中取消：不存檔、沒有殘留", async () => {
    const { recorder, id } = await started();
    await recorder.pauseManually();
    await recorder.cancel();
    expect(await countEvents(id)).toBe(0);
    expect(await getCurrentRecording()).toBeNull();
  });
});

describe("和回放自動暫停的關係", () => {
  it("回放造成的暫停也寫 recording-stop、不算長度；關掉回放就繼續", async () => {
    const { recorder, port, id } = await started();
    const manager = new ManagerWindow(recorder, managerDeps());
    clock += 4_000;
    expect((await manager.pauseForReplay(id)).recording).toMatchObject({ paused: true });
    expect((await recorder.getState()).recording).not.toHaveProperty("manualPause");
    expect(tags(await readEvents(id)).at(-1)).toBe("recording-stop");
    clock += 30_000;
    expect((await manager.resumeAfterReplay()).status).toBe("recording");
    port.emit({ type: "events", events: pageLoad(true) });
    clock += 1_000;
    const { meta } = await recorder.stop();
    expect(meta!.durationMs).toBe(5_000);
  });

  it("手動暫停後回放、關掉回放（離開回放或直接關小視窗）：維持暫停", async () => {
    const { recorder, id } = await started();
    await recorder.pauseManually();
    const manager = new ManagerWindow(recorder, managerDeps());
    await manager.pauseForReplay(id);
    expect((await manager.resumeAfterReplay()).status).toBe("paused");
    await manager.pauseForReplay(id);
    await manager.handleWindowRemoved(99);
    expect((await recorder.getState()).status).toBe("paused");
    // 直接呼叫回放用的 resume 也不繼續
    expect((await recorder.resume()).status).toBe("paused");
  });

  it("回放造成的暫停中按「暫停」：轉成手動暫停，不再寫一筆 recording-stop；關掉回放仍維持暫停", async () => {
    const { recorder, id } = await started();
    const manager = new ManagerWindow(recorder, managerDeps());
    await manager.pauseForReplay(id);
    const converted = await recorder.pauseManually();
    expect(converted.recording).toMatchObject({ paused: true, manualPause: true });
    expect(tags(await readEvents(id)).filter((t) => t === "recording-stop")).toHaveLength(1);
    expect((await manager.resumeAfterReplay()).status).toBe("paused");
    expect((await recorder.resumeManually()).status).toBe("recording");
  });
});

describe("service worker 重啟", () => {
  it("手動暫停中重啟：恢復成手動暫停（時間停住）；繼續後暫停時間不算", async () => {
    const { recorder, port, id } = await started();
    clock += 6_000;
    await recorder.pauseManually();
    port.drop();
    clock += 50_000;

    const after = new Recorder(deps());
    const restored = await after.getState();
    expect(restored).toMatchObject({ status: "paused", elapsedMs: 6_000, recording: { id, manualPause: true } });
    // 回放用的 resume 不會把手動暫停繼續
    expect((await after.resume()).status).toBe("paused");
    const reconnected = connect(after, { recordingId: null });
    expect(reconnected.last()).toMatchObject({ type: "standby" });
    await after.resumeManually();
    expect(reconnected.last()).toMatchObject({ type: "record", resumed: true });
    reconnected.emit({ type: "events", events: pageLoad(true) });
    clock += 2_000;
    const { meta } = await after.stop();
    expect(meta!.durationMs).toBe(8_000);
  });
});

describe("工具列圖示與訊息接線", () => {
  it("暫停時換回平常圖示，繼續後換回金橘", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const setIcon = vi.fn(async () => undefined);
    const setTitle = vi.fn(async () => undefined);
    await setupActionIcon({ setIcon, setTitle }).ready;
    const { recorder } = await started();
    await vi.waitFor(() => expect(setIcon).toHaveBeenLastCalledWith(ACTION_ICON_PATHS.recording));
    await recorder.pauseManually();
    await vi.waitFor(() => expect(setIcon).toHaveBeenLastCalledWith(ACTION_ICON_PATHS.idle));
    expect(setTitle).toHaveBeenLastCalledWith(ACTION_TITLES.paused);
    await recorder.resumeManually();
    await vi.waitFor(() => expect(setIcon).toHaveBeenLastCalledWith(ACTION_ICON_PATHS.recording));
  });

  it("pauseRecordingManually／resumeRecordingManually 經由 runtime 訊息；沒在錄製時回錯誤", async () => {
    Object.assign(fakeBrowser.runtime, { onConnect: { addListener: vi.fn() } });
    Object.assign(fakeBrowser.storage.session, { setAccessLevel: vi.fn(async () => undefined) });
    Object.assign(fakeBrowser.windows, { onBoundsChanged: { addListener: vi.fn() } });
    setupBackground(deps());
    await expect(pauseRecordingManually()).rejects.toMatchObject({ code: "not-recording" });
    await startRecording(START);
    expect((await pauseRecordingManually()).recording).toMatchObject({ manualPause: true });
    expect((await resumeRecordingManually()).status).toBe("recording");
    await fakeBrowser.storage.session.clear();
    expect(await handleRecorderRequest(new Recorder(deps()), { type: "steptrace:resume-manual" })).toMatchObject({
      ok: false,
      code: "not-recording",
    });
  });
});
