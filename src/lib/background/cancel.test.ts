import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import type { eventWithTime } from "@/lib/recording";
import { FRAME_TOKEN_KEY } from "@/lib/content/frames";
import { PAGE_CONTEXT_KEY } from "@/lib/content/page-events";
import { PENDING_EVENTS_PREFIX } from "@/lib/content/port";
import {
  closeDb,
  countEvents,
  getCurrentRecording,
  onRecordingsChanged,
  readMetas,
  readSizeStatus,
  type RecordingsChange,
} from "@/lib/storage";
import { putMeta } from "@/lib/storage/db";
import { ACTION_ICON_PATHS, ACTION_TITLES, setupActionIcon } from "./action-icon";
import { cancelRecording, getRecorderState, RecorderError, startRecording, watchRecorderState } from "./client";
import { handleRecorderRequest, setupBackground } from "./index";
import { ManagerWindow, type ManagerWindowDeps } from "./manager-window";
import {
  CANCELLED_RECORDING_KEY,
  MANAGER_WINDOW_KEY,
  RECORDER_RUNTIME_KEY,
  type BackgroundToContent,
  type RecorderState,
} from "./messages";
import { Recorder } from "./recorder";
import { ev, FakePort, fakeDeps, sleep, type FakeTabs } from "./test-helpers";

/** 任務 20：取消錄製（不存檔、刪掉事件、回到待命） */

const TAB = 7;
const OTHER_TAB = 8;
const NAME = "請假申請";
const START = { name: NAME, project: "人資系統", maskInputs: true, tabId: TAB };

let tabs: FakeTabs;

beforeEach(() => {
  fakeBrowser.reset();
  closeDb();
  vi.stubGlobal("indexedDB", new IDBFactory());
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

/** 模擬 content script：連線、打招呼，收到 pause 時回 ack */
function connect(recorder: Recorder, options: { tabId?: number; frameId?: number; recordingId?: string | null } = {}) {
  const port = new FakePort({ tab: { id: options.tabId ?? TAB }, frameId: options.frameId ?? 0 });
  port.onPost = (message: BackgroundToContent) => {
    if (message.type === "pause" || message.type === "stop")
      queueMicrotask(() => port.emit({ type: "ack", requestId: message.requestId }));
  };
  recorder.handleConnect(port);
  port.emit({ type: "hello", recordingId: options.recordingId ?? null, url: "https://hr.example.com/home" });
  return port;
}

function pageLoad(resumed: boolean, url: string, title: string): eventWithTime[] {
  return [ev.start(NAME, resumed), ev.meta(url), ev.snapshot(), ev.page(url, title)];
}

async function startedRecorder() {
  const recorder = new Recorder(fakeDeps(tabs));
  const state = await recorder.start(START);
  return { recorder, id: state.recording!.id };
}

async function sessionKeys(): Promise<string[]> {
  return Object.keys(await fakeBrowser.storage.session.get(null));
}

describe("取消錄製（背景流程）", () => {
  it("錄製中取消：不存檔、事件全部刪掉、錄製狀態清掉，content script 收到 discarded 後斷線", async () => {
    const { recorder, id } = await startedRecorder();
    const port = connect(recorder);
    port.emit({ type: "events", events: pageLoad(false, "https://hr.example.com/home", "首頁") });
    port.emit({ type: "events", events: [ev.action("送出申請")] });
    await sleep(60); // 批次寫進 IndexedDB
    expect(await countEvents(id)).toBe(5);

    const changes: RecordingsChange[] = [];
    const off = onRecordingsChanged((change) => changes.push(change));
    expect(await recorder.cancel()).toEqual({ recordingId: id });
    off();

    expect(port.sent.map((m) => m.type)).toEqual(["record", "discarded"]);
    expect(port.last()).toEqual({ type: "discarded", recordingId: id });
    expect(port.disconnected).toBe(true);
    expect(await countEvents(id)).toBe(0);
    expect(await readMetas()).toEqual([]);
    expect((await readSizeStatus()).totalSize).toBe(0);
    expect(await getCurrentRecording()).toBeNull();
    const keys = await sessionKeys();
    expect(keys).not.toContain(RECORDER_RUNTIME_KEY);
    expect(keys).not.toContain(CANCELLED_RECORDING_KEY);
    expect(await recorder.getState()).toMatchObject({ status: "idle", recording: null, timeline: [] });
    // 正開著這段回放的頁面會收到 deleted
    await vi.waitFor(() => expect(changes).toEqual([expect.objectContaining({ kind: "deleted", ids: [id] })]));
  });

  it("還在記憶體、還沒寫進 IndexedDB 的事件也一起丟掉", async () => {
    const { recorder, id } = await startedRecorder();
    const port = connect(recorder);
    port.emit({ type: "events", events: pageLoad(false, "https://hr.example.com/home", "首頁") });
    // 不等批次寫入，馬上取消
    await recorder.cancel();
    await sleep(60);
    expect(await countEvents(id)).toBe(0);
  });

  it("正在寫入 IndexedDB 的那批寫完後才刪，不會留下事件", async () => {
    const { recorder, id } = await startedRecorder();
    const port = connect(recorder);
    port.emit({ type: "events", events: pageLoad(false, "https://hr.example.com/home", "首頁") });
    await sleep(22); // 批次寫入剛開始
    await recorder.cancel();
    await sleep(60);
    expect(await countEvents(id)).toBe(0);
  });

  it("取消後晚到的事件不寫回：舊連線還在送、用同一個 id 重新連線、子 frame、其他分頁", async () => {
    const { recorder, id } = await startedRecorder();
    const port = connect(recorder);
    port.emit({ type: "events", events: pageLoad(false, "https://hr.example.com/home", "首頁") });
    await recorder.cancel();

    // content script 還沒處理 discarded，又送了一批
    port.emit({ type: "events", events: [ev.click(3), ev.action("晚到")] });
    // 重新連線（例如換頁、或還沒收到 discarded 就斷線）：收到 idle
    const again = connect(recorder, { recordingId: id });
    expect(again.sent).toEqual([{ type: "idle" }]);
    again.emit({ type: "events", events: [ev.snapshot(), ev.action("重新連線後")] });
    const frame = connect(recorder, { frameId: 2 });
    frame.emit({ type: "events", events: [ev.action("子 frame")] });
    const other = connect(recorder, { tabId: OTHER_TAB });
    other.emit({ type: "events", events: [ev.action("其他分頁")] });

    await sleep(60);
    expect(await countEvents(id)).toBe(0);
    expect(await readMetas()).toEqual([]);
  });

  it("清掉 content script 暫存在 storage.session 的事件、頁面資訊、子 frame token（跨分頁換頁時留下的）", async () => {
    const { recorder, id } = await startedRecorder();
    await fakeBrowser.storage.session.set({
      [`${PENDING_EVENTS_PREFIX}000000000000001-000001`]: { recordingId: id, events: [ev.action("上一頁")] },
      [PAGE_CONTEXT_KEY]: { recordingId: id, hosts: {} },
      [FRAME_TOKEN_KEY]: "token",
    });
    await recorder.cancel();
    const keys = await sessionKeys();
    expect(keys.filter((key) => key.startsWith(PENDING_EVENTS_PREFIX))).toEqual([]);
    expect(keys).not.toContain(PAGE_CONTEXT_KEY);
    expect(keys).not.toContain(FRAME_TOKEN_KEY);
  });

  it("沒有連線時（content script 正在換頁）也能取消；之後新頁面連過來收到 idle", async () => {
    const { recorder, id } = await startedRecorder();
    const port = connect(recorder);
    port.emit({ type: "events", events: pageLoad(false, "https://hr.example.com/home", "首頁") });
    port.drop();
    await recorder.cancel();
    expect(port.sent.map((m) => m.type)).toEqual(["record"]);
    const next = connect(recorder);
    expect(next.sent).toEqual([{ type: "idle" }]);
    expect(await countEvents(id)).toBe(0);
  });

  it("不影響其他已存檔的錄製", async () => {
    await putMeta({
      id: "old",
      name: "舊的",
      project: "人資系統",
      startedAt: "2026-11-30T00:00:00.000Z",
      stoppedAt: "2026-11-30T00:01:00.000Z",
      durationMs: 60000,
      features: [],
      roles: [],
      size: 100,
    } as never);
    const { recorder } = await startedRecorder();
    connect(recorder).emit({ type: "events", events: pageLoad(false, "https://hr.example.com/home", "首頁") });
    await recorder.cancel();
    expect((await readMetas()).map((meta) => meta.id)).toEqual(["old"]);
  });

  it("沒在錄製時取消會拒絕；取消後可以馬上開始新的錄製", async () => {
    const recorder = new Recorder(fakeDeps(tabs));
    await expect(recorder.cancel()).rejects.toMatchObject({ code: "not-recording" });
    await recorder.start(START);
    await recorder.cancel();
    await expect(recorder.cancel()).rejects.toMatchObject({ code: "not-recording" });
    const next = await recorder.start(START);
    expect(next.status).toBe("recording");
  });

  it("停止和取消同時按：依序處理，後到的那個拒絕", async () => {
    const { recorder } = await startedRecorder();
    connect(recorder).emit({ type: "events", events: pageLoad(false, "https://hr.example.com/home", "首頁") });
    const [stopped, cancelled] = await Promise.allSettled([recorder.stop(), recorder.cancel()]);
    expect(stopped.status).toBe("fulfilled");
    expect(cancelled).toMatchObject({ status: "rejected", reason: { code: "not-recording" } });
    expect(await readMetas()).toHaveLength(1);
  });
});

describe("暫停中（回放目前錄製時）取消", () => {
  it("可以取消；之後關掉回放不會再繼續錄", async () => {
    const managerDeps: ManagerWindowDeps = {
      managerUrl: (hash) => `chrome-extension://x/manager.html${hash}`,
      createWindow: vi.fn(async () => ({ id: 99 })),
      getWindow: vi.fn(async () => ({ id: 99 })),
      focusWindow: vi.fn(async () => undefined),
      navigateWindow: vi.fn(async () => undefined),
    };
    const { recorder, id } = await startedRecorder();
    const port = connect(recorder);
    port.emit({ type: "events", events: pageLoad(false, "https://hr.example.com/home", "首頁") });
    const manager = new ManagerWindow(recorder, managerDeps);

    expect((await manager.pauseForReplay(id)).status).toBe("paused");
    await recorder.cancel();
    expect(await countEvents(id)).toBe(0);

    // 離開回放、或直接關掉小視窗：不會繼續（也不會拋錯）
    expect((await manager.resumeAfterReplay()).status).toBe("idle");
    await fakeBrowser.storage.session.set({ [MANAGER_WINDOW_KEY]: { windowId: 99, pausedRecordingId: id } });
    await manager.handleWindowRemoved(99);
    expect((await recorder.getState()).status).toBe("idle");
    expect(await getCurrentRecording()).toBeNull();
  });
});

describe("service worker 重啟", () => {
  it("重啟後（從 storage.session 恢復的錄製）取消：連同重啟前寫入的事件一起刪掉", async () => {
    const { recorder: before, id } = await startedRecorder();
    const port = connect(before);
    port.emit({ type: "events", events: pageLoad(false, "https://hr.example.com/home", "首頁") });
    await sleep(60);
    port.drop();

    const after = new Recorder(fakeDeps(tabs));
    expect((await after.getState()).recording?.id).toBe(id);
    const same = connect(after, { recordingId: id });
    expect(same.last()).toMatchObject({ type: "continue" });
    same.emit({ type: "events", events: [ev.click(4)] });

    await after.cancel();
    expect(same.last()).toEqual({ type: "discarded", recordingId: id });
    expect(await countEvents(id)).toBe(0);
    expect(await getCurrentRecording()).toBeNull();
  });

  it("取消到一半 service worker 被關掉：下次喚醒把沒刪完的刪掉，不會恢復成錄製中", async () => {
    const { recorder, id } = await startedRecorder();
    connect(recorder).emit({ type: "events", events: pageLoad(false, "https://hr.example.com/home", "首頁") });
    await sleep(60);
    expect(await countEvents(id)).toBe(4);
    // 模擬：已寫下取消標記，錄製狀態和事件都還沒清
    await fakeBrowser.storage.session.set({ [CANCELLED_RECORDING_KEY]: id });

    const after = new Recorder(fakeDeps(tabs));
    await after.restored;
    expect((await after.getState()).status).toBe("idle");
    expect(await getCurrentRecording()).toBeNull();
    expect(await countEvents(id)).toBe(0);
    expect(await sessionKeys()).not.toContain(CANCELLED_RECORDING_KEY);
    expect(await sessionKeys()).not.toContain(RECORDER_RUNTIME_KEY);
  });

  it("重啟後才晚到的事件（content script 帶舊 id 重新連線）不寫回", async () => {
    const { recorder, id } = await startedRecorder();
    connect(recorder).emit({ type: "events", events: pageLoad(false, "https://hr.example.com/home", "首頁") });
    await recorder.cancel();

    const after = new Recorder(fakeDeps(tabs));
    const late = connect(after, { recordingId: id });
    await after.restored;
    await sleep(0);
    expect(late.sent).toEqual([{ type: "idle" }]);
    late.emit({ type: "events", events: [ev.snapshot(), ev.action("晚到")] });
    await sleep(60);
    expect(await countEvents(id)).toBe(0);
  });
});

describe("工具列圖示", () => {
  it("取消後回到平常的圖示與提示文字", async () => {
    const setIcon = vi.fn(async () => undefined);
    const setTitle = vi.fn(async () => undefined);
    const { ready } = setupActionIcon({ setIcon, setTitle });
    await ready;
    const { recorder } = await startedRecorder();
    await vi.waitFor(() => expect(setIcon).toHaveBeenLastCalledWith(ACTION_ICON_PATHS.recording));
    await recorder.cancel();
    await vi.waitFor(() => expect(setIcon).toHaveBeenLastCalledWith(ACTION_ICON_PATHS.idle));
    expect(setTitle).toHaveBeenLastCalledWith(ACTION_TITLES.idle);
  });
});

describe("訊息接線", () => {
  it("cancelRecording 經由 runtime 訊息取消；訂閱的頁面收到待命；沒在錄製時拋出 RecorderError", async () => {
    Object.assign(fakeBrowser.runtime, { onConnect: { addListener: vi.fn() } });
    Object.assign(fakeBrowser.storage.session, { setAccessLevel: vi.fn(async () => undefined) });
    Object.assign(fakeBrowser.windows, { onBoundsChanged: { addListener: vi.fn() } });
    setupBackground(fakeDeps(tabs));

    await expect(cancelRecording()).rejects.toBeInstanceOf(RecorderError);
    const states: RecorderState[] = [];
    const unwatch = watchRecorderState((state) => states.push(state));
    const started = await startRecording(START);
    await vi.waitFor(() => expect(states.at(-1)?.status).toBe("recording"));
    expect(await cancelRecording()).toEqual({ recordingId: started.recording!.id });
    await vi.waitFor(() => expect(states.at(-1)?.status).toBe("idle"));
    expect((await getRecorderState()).status).toBe("idle");
    unwatch();
  });

  it("handleRecorderRequest 把 not-recording 轉成 { ok: false }", async () => {
    const recorder = new Recorder(fakeDeps(tabs));
    expect(await handleRecorderRequest(recorder, { type: "steptrace:cancel" })).toMatchObject({
      ok: false,
      code: "not-recording",
    });
  });
});
