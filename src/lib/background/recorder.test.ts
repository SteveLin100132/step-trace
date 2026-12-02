import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { customDataOf, toMarkers, toRoute, type eventWithTime } from "@/lib/recording";
import {
  closeDb,
  countEvents,
  getCurrentRecording,
  getPref,
  getProjectForHost,
  getRolesForHost,
  readEvents,
  readMetas,
} from "@/lib/storage";
import {
  getRecorderState,
  pauseRecording,
  RecorderError,
  resumeRecording,
  startRecording,
  stopRecording,
  watchRecorderState,
} from "./client";
import { handleRecorderRequest, setupBackground } from "./index";
import { RECORDER_RUNTIME_KEY, type BackgroundToContent, type RecorderState } from "./messages";
import { Recorder } from "./recorder";
import { ev, FakePort, fakeDeps, sleep, type FakeTabs } from "./test-helpers";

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
});

/** 模擬 content script：連線、打招呼，收到 pause／stop 時送出剩下的事件再回 ack */
function connect(
  recorder: Recorder,
  options: {
    tabId?: number;
    frameId?: number;
    recordingId?: string | null;
    /** 收到 stop 時要先送的事件（預設是 recording-stop） */
    onStop?: eventWithTime[] | null;
    onPause?: eventWithTime[];
    ack?: boolean;
    ackDelay?: number;
  } = {},
): FakePort {
  const port = new FakePort({ tab: { id: options.tabId ?? TAB }, frameId: options.frameId ?? 0 });
  port.onPost = (message: BackgroundToContent) => {
    if (message.type !== "pause" && message.type !== "stop") return;
    const events = message.type === "stop" ? (options.onStop === undefined ? [ev.stop(NAME)] : options.onStop) : options.onPause;
    const reply = () => {
      if (events?.length) port.emit({ type: "events", events });
      if (options.ack !== false) port.emit({ type: "ack", requestId: message.requestId });
    };
    if (options.ackDelay) setTimeout(reply, options.ackDelay);
    else queueMicrotask(reply);
  };
  recorder.handleConnect(port);
  port.emit({ type: "hello", recordingId: options.recordingId ?? null, url: "https://hr.example.com/home" });
  return port;
}

/** 一次載入頁面送出的事件：recording-start、Meta、完整快照、page */
function pageLoad(resumed: boolean, url: string, title: string): eventWithTime[] {
  return [ev.start(NAME, resumed), ev.meta(url), ev.snapshot(), ev.page(url, title)];
}

async function startedRecorder() {
  const recorder = new Recorder(fakeDeps(tabs));
  await recorder.start(START);
  return recorder;
}

const fullSnapshots = (events: eventWithTime[]) => events.filter((event) => event.type === 2).length;
const tags = (events: eventWithTime[]) => events.map((event) => customDataOf(event)?.tag).filter(Boolean);

describe("開始錄製", () => {
  it("記下起始分頁、取編號、存進 storage.session，並請分頁連線", async () => {
    const recorder = new Recorder(fakeDeps(tabs));
    const state = await recorder.start({ ...START, name: "  請假申請  " });

    expect(state.status).toBe("recording");
    expect(state.recording).toMatchObject({ name: NAME, project: "人資系統", tabId: TAB, maskInputs: true, number: 1, paused: false });
    expect(await getCurrentRecording()).toEqual(state.recording);
    expect(tabs.commands.map((c) => c.message.type)).toEqual(["steptrace:ping", "steptrace:connect"]);
    // 記住網域的專案名稱和遮罩選擇
    expect(await getProjectForHost("hr.example.com")).toBe("人資系統");
    expect(await getPref("maskInputs")).toBe(true);
    expect(await getPref("nextNumber")).toBe(2);
  });

  it("有填角色：放進錄製狀態和 session，成功開始時記到這個網域", async () => {
    const recorder = new Recorder(fakeDeps(tabs));
    const state = await recorder.start({ ...START, role: "  主管 " });
    expect(state.recording?.role).toBe("主管");
    expect(await getRolesForHost("hr.example.com")).toEqual(["主管"]);
    const port = connect(recorder);
    expect(port.last()).toMatchObject({ type: "record", resumed: false, session: { name: NAME, role: "主管" } });
    // 換頁接續：同樣帶角色
    const next = connect(recorder);
    expect(next.last()).toMatchObject({ type: "record", resumed: true, session: { role: "主管" } });
  });

  it("沒填角色：session 沒有 role，也不記任何角色", async () => {
    const recorder = new Recorder(fakeDeps(tabs));
    const state = await recorder.start({ ...START, role: "   " });
    expect(state.recording).not.toHaveProperty("role");
    const port = connect(recorder);
    const message = port.last() as Extract<BackgroundToContent, { type: "record" }>;
    expect(message.session).not.toHaveProperty("role");
    expect(await getRolesForHost("hr.example.com")).toEqual([]);
  });

  it("開始失敗時不記角色", async () => {
    const recorder = new Recorder(fakeDeps(tabs));
    tabs.tabs.set(9, { url: "https://broken.example.com/", hasContentScript: false });
    await expect(recorder.start({ ...START, tabId: 9, role: "主管" })).rejects.toMatchObject({ code: "tab-unavailable" });
    await expect(recorder.start({ ...START, name: " ", role: "主管" })).rejects.toMatchObject({ code: "invalid-options" });
    expect(await getRolesForHost("broken.example.com")).toEqual([]);
    expect(await getRolesForHost("hr.example.com")).toEqual([]);
  });

  it("沒帶 tabId 時用送出請求的分頁，再沒有就用作用中分頁", async () => {
    const a = new Recorder(fakeDeps(tabs));
    expect((await a.start({ name: NAME, project: "p", maskInputs: false }, OTHER_TAB)).recording?.tabId).toBe(OTHER_TAB);
    await a.stop();
    const b = new Recorder(fakeDeps(tabs));
    expect((await b.start({ name: NAME, project: "p", maskInputs: false })).recording?.tabId).toBe(TAB);
  });

  it("名稱或專案空白、已經在錄製、分頁不能錄時拒絕", async () => {
    const recorder = new Recorder(fakeDeps(tabs));
    await expect(recorder.start({ ...START, name: "  " })).rejects.toMatchObject({ code: "invalid-options" });
    await expect(recorder.start({ ...START, project: "" })).rejects.toMatchObject({ code: "invalid-options" });
    tabs.tabs.set(9, { url: "chrome://extensions", hasContentScript: false });
    await expect(recorder.start({ ...START, tabId: 9 })).rejects.toMatchObject({ code: "tab-unavailable" });
    await expect(recorder.start({ ...START, tabId: 404 })).rejects.toMatchObject({ code: "tab-unavailable" });
    // 失敗不會用掉編號，也不會留下錄製狀態
    expect(await getPref("nextNumber")).toBe(1);
    expect(await getCurrentRecording()).toBeNull();

    await recorder.start(START);
    await expect(recorder.start(START)).rejects.toMatchObject({ code: "already-recording" });
  });
});

describe("錄製流程", () => {
  it("開始 → 換頁兩次 → 停止：清單多一段，事件有三次完整快照", async () => {
    const recorder = await startedRecorder();

    const first = connect(recorder);
    expect(first.last()).toMatchObject({ type: "record", resumed: false, session: { name: NAME, maskInputs: true } });
    first.emit({ type: "events", events: pageLoad(false, "https://hr.example.com/home", "首頁") });
    first.emit({ type: "events", events: [ev.mouseMove(), ev.click(1)] });

    // 換頁：舊連線斷掉，新頁面的 content script 重新連線，被告知要接續
    first.drop();
    const second = connect(recorder);
    expect(second.last()).toMatchObject({ type: "record", resumed: true });
    second.emit({ type: "events", events: pageLoad(true, "https://hr.example.com/leave", "請假") });

    // 每秒批次寫入：還沒停止就已經寫進 IndexedDB
    await sleep(60);
    const state = await recorder.getState();
    expect(await countEvents(state.recording!.id)).toBe(10);

    // 換網域（例如 SSO）
    second.drop();
    const third = connect(recorder);
    expect(third.last()).toMatchObject({ type: "record", resumed: true });
    third.emit({ type: "events", events: pageLoad(true, "https://sso.example.org/login", "登入") });

    const { meta } = await recorder.stop();
    expect(meta).toMatchObject({ name: NAME, project: "人資系統", number: 1, features: ["hr.example.com", "sso.example.org"] });
    expect(meta!.fingerprint).toMatch(new RegExp(`\\|${NAME}$`));
    expect(meta!.durationMs).toBeGreaterThan(0);

    const events = await readEvents(meta!.id);
    expect(fullSnapshots(events)).toBe(3);
    expect(tags(events)).toEqual([
      "recording-start",
      "page",
      "recording-start",
      "page",
      "recording-start",
      "page",
      "recording-stop",
    ]);
    // 只寫一次 recording-stop（content script 寫的）
    expect(await readMetas()).toEqual([meta]);
    expect(await getCurrentRecording()).toBeNull();
    expect((await recorder.getState()).status).toBe("idle");
    // content script 收到 stop、存檔結果，然後被斷線
    expect(third.sent.map((m) => m.type)).toEqual(["record", "stop", "saved"]);
    expect(third.last()).toEqual({ type: "saved", recordingId: meta!.id, name: NAME, saved: true });
    expect(third.disconnected).toBe(true);
    expect((await fakeBrowser.storage.session.get(RECORDER_RUNTIME_KEY))[RECORDER_RUNTIME_KEY]).toBeUndefined();
  });

  it("其他分頁、子 frame 的連線和事件一律不收", async () => {
    const recorder = await startedRecorder();
    const main = connect(recorder);
    main.emit({ type: "events", events: pageLoad(false, "https://hr.example.com/home", "首頁") });

    const other = connect(recorder, { tabId: OTHER_TAB });
    expect(other.sent).toEqual([{ type: "idle" }]);
    expect(other.disconnected).toBe(true);
    other.emit({ type: "events", events: [ev.snapshot(), ev.action("不該被錄")] });

    const frame = connect(recorder, { frameId: 3 });
    expect(frame.sent).toEqual([{ type: "idle" }]);
    frame.emit({ type: "events", events: [ev.action("子 frame")] });

    // 起始分頁的連線沒有被換掉
    expect((await recorder.getState()).connected).toBe(true);
    const { meta } = await recorder.stop();
    const events = await readEvents(meta!.id);
    expect(fullSnapshots(events)).toBe(1);
    expect(events).toHaveLength(5);
  });

  it("沒在錄製時連線會收到 idle", async () => {
    const recorder = new Recorder(fakeDeps(tabs));
    const port = connect(recorder);
    await recorder.restored;
    await sleep(0);
    expect(port.sent).toEqual([{ type: "idle" }]);
    expect(port.disconnected).toBe(true);
  });

  it("關掉起始分頁會自動停止並存檔（由 service worker 補寫 recording-stop）", async () => {
    const recorder = await startedRecorder();
    const port = connect(recorder);
    port.emit({ type: "events", events: pageLoad(false, "https://hr.example.com/home", "首頁") });
    port.drop();
    tabs.tabs.delete(TAB);

    await recorder.handleTabRemoved(OTHER_TAB); // 其他分頁關掉不影響
    expect((await recorder.getState()).status).toBe("recording");

    await recorder.handleTabRemoved(TAB);
    const metas = await readMetas();
    expect(metas).toHaveLength(1);
    const events = await readEvents(metas[0]!.id);
    expect(tags(events)).toEqual(["recording-start", "page", "recording-stop"]);
    expect(await getCurrentRecording()).toBeNull();
  });

  it("content script 沒回 ack 時，等到逾時還是會存檔", async () => {
    const recorder = await startedRecorder();
    const port = connect(recorder, { ack: false, onStop: null });
    port.emit({ type: "events", events: pageLoad(false, "https://hr.example.com/home", "首頁") });
    const begin = Date.now();
    const { meta } = await recorder.stop();
    expect(Date.now() - begin).toBeGreaterThanOrEqual(70);
    expect(tags(await readEvents(meta!.id))).toEqual(["recording-start", "page", "recording-stop"]);
  });

  it("錄不到任何完整快照時不存檔，也不留下事件", async () => {
    const recorder = await startedRecorder();
    const id = (await recorder.getState()).recording!.id;
    const { meta } = await recorder.stop();
    expect(meta).toBeNull();
    expect(await readMetas()).toEqual([]);
    expect(await countEvents(id)).toBe(0);
  });

  it("停止時沒在錄製會拒絕", async () => {
    const recorder = new Recorder(fakeDeps(tabs));
    await expect(recorder.stop()).rejects.toBeInstanceOf(RecorderError);
    expect(await handleRecorderRequest(recorder, { type: "steptrace:stop" })).toMatchObject({
      ok: false,
      code: "not-recording",
    });
  });
});

describe("暫停與繼續", () => {
  it("pause 等 content script 送完、寫進 IndexedDB 才回傳；暫停中重新載入不錄；resume 接續", async () => {
    const recorder = await startedRecorder();
    const port = connect(recorder, { onPause: [ev.action("暫停前最後一筆")], ackDelay: 30 });
    port.emit({ type: "events", events: pageLoad(false, "https://hr.example.com/home", "首頁") });

    const paused = await recorder.pause();
    expect(paused.status).toBe("paused");
    expect((await getCurrentRecording())?.paused).toBe(true);
    const id = paused.recording!.id;
    // 回傳時事件都已寫入（回放頁可以直接 readEvents）；任務 21：暫停也寫一筆 recording-stop
    expect(tags(await readEvents(id))).toEqual(["recording-start", "page", "action", "recording-stop"]);
    // 重複 pause 不會再送訊息
    await recorder.pause();
    expect(port.sent.filter((m) => m.type === "pause")).toHaveLength(1);

    // 暫停中重新整理：新頁面待命，不開始錄
    port.drop();
    const reloaded = connect(recorder);
    expect(reloaded.last()).toMatchObject({ type: "standby" });

    const resumed = await recorder.resume();
    expect(resumed.status).toBe("recording");
    expect(reloaded.last()).toMatchObject({ type: "record", resumed: true });
    reloaded.emit({ type: "events", events: pageLoad(true, "https://hr.example.com/home", "首頁") });

    const { meta } = await recorder.stop();
    expect(fullSnapshots(await readEvents(meta!.id))).toBe(2);
  });

  it("暫停中停止：不等 content script，由 service worker 補寫 recording-stop", async () => {
    const recorder = await startedRecorder();
    const port = connect(recorder);
    port.emit({ type: "events", events: pageLoad(false, "https://hr.example.com/home", "首頁") });
    await recorder.pause();
    const { meta } = await recorder.stop();
    expect(port.sent.map((m) => m.type)).toEqual(["record", "pause", "saved"]);
    expect(tags(await readEvents(meta!.id))).toEqual(["recording-start", "page", "recording-stop"]);
  });

  it("沒在錄製時 pause／resume 會拒絕", async () => {
    const recorder = new Recorder(fakeDeps(tabs));
    await expect(recorder.pause()).rejects.toMatchObject({ code: "not-recording" });
    await expect(recorder.resume()).rejects.toMatchObject({ code: "not-recording" });
  });
});

describe("service worker 休眠後恢復", () => {
  it("從 storage.session 讀回狀態，content script 重新連線後接續，事件沒有遺失", async () => {
    const before = await startedRecorder();
    const port = connect(before);
    port.emit({ type: "events", events: pageLoad(false, "https://hr.example.com/home", "首頁") });
    port.emit({ type: "events", events: [ev.action("送出申請")] });
    await sleep(60); // 批次寫入
    const id = (await before.getState()).recording!.id;

    // service worker 被停掉：連線斷掉，記憶體清空；再被喚醒時是新的 Recorder
    port.drop();
    const after = new Recorder(fakeDeps(tabs));
    const restored = await after.getState();
    expect(restored.status).toBe("recording");
    expect(restored.recording?.id).toBe(id);
    expect(restored.connected).toBe(false);
    expect(restored.lastAction?.text).toBe("動作：送出申請");
    expect(toMarkers(restored.timeline).map((m) => m.text)).toEqual(["開始錄製", "頁面：首頁", "動作：送出申請"]);

    // 同一頁的 content script（rrweb 還在跑）帶著 recordingId 重新連線：照常送，不重新快照
    const same = connect(after, { recordingId: id });
    expect(same.last()).toMatchObject({ type: "continue", session: { id } });
    same.emit({ type: "events", events: [ev.click(5)] });

    // 之後換頁：算接續
    same.drop();
    const next = connect(after);
    expect(next.last()).toMatchObject({ type: "record", resumed: true });
    next.emit({ type: "events", events: pageLoad(true, "https://hr.example.com/done", "完成") });

    const { meta } = await after.stop();
    const events = await readEvents(meta!.id);
    expect(events).toHaveLength(11);
    expect(fullSnapshots(events)).toBe(2);
  });

  it("起始分頁在休眠時被關掉：喚醒後直接存檔", async () => {
    const before = await startedRecorder();
    const port = connect(before);
    port.emit({ type: "events", events: pageLoad(false, "https://hr.example.com/home", "首頁") });
    await sleep(60);
    port.drop();
    tabs.tabs.delete(TAB);

    const after = new Recorder(fakeDeps(tabs));
    await after.restored;
    await vi.waitFor(async () => expect(await readMetas()).toHaveLength(1));
    expect((await after.getState()).status).toBe("idle");
    expect(await getCurrentRecording()).toBeNull();
  });

  it("休眠期間沒有錄製時，什麼都不做", async () => {
    const recorder = new Recorder(fakeDeps(tabs));
    expect(await recorder.getState()).toMatchObject({ status: "idle", recording: null, timeline: [] });
  });
});

describe("getState", () => {
  it("回傳已錄時間、最後一筆、計時點資料", async () => {
    let now = 1_000_000;
    const recorder = new Recorder(fakeDeps(tabs, { now: () => now }));
    await recorder.start(START);
    now += 21_000;
    const port = connect(recorder);
    port.emit({
      type: "events",
      events: [
        ev.start(NAME, false),
        ev.meta("https://hr.example.com/home"),
        ev.snapshot({
          type: 0,
          id: 1,
          childNodes: [
            {
              type: 2,
              id: 2,
              tagName: "button",
              attributes: {},
              childNodes: [{ type: 3, id: 3, textContent: "送出申請" }],
            },
          ],
        }),
        ev.page("https://hr.example.com/home", "首頁"),
        ev.click(3),
        ev.click(2),
      ],
    });

    const state = await recorder.getState();
    expect(state.elapsedMs).toBe(21_000);
    expect(state.connected).toBe(true);
    expect(state.lastAction).toMatchObject({ kind: "click", text: "點擊「送出申請」按鈕" });
    expect(tags(state.timeline)).toEqual(["recording-start", "page"]);
    expect(toRoute(state.timeline).stations.map((s) => s.title)).toEqual(["首頁"]);
  });

  it("第一個事件不是自訂事件時放在計時點資料最前面（offset 從它算）", async () => {
    const recorder = await startedRecorder();
    const port = connect(recorder);
    const meta = ev.meta("https://hr.example.com/home");
    const page = ev.page("https://hr.example.com/home", "首頁");
    port.emit({ type: "events", events: [meta, ev.snapshot(), page] });
    const { timeline } = await recorder.getState();
    expect(timeline).toEqual([meta, page]);
    expect(toMarkers(timeline)[0]!.offset).toBe(page.timestamp - meta.timestamp);
  });
});

describe("訊息接線（setupBackground ＋ client）", () => {
  it("頁面用 client 函式控制錄製，錯誤轉成 RecorderError", async () => {
    // fake browser 沒有 onConnect、setAccessLevel，補上空的
    const connectListeners: Array<(port: FakePort) => void> = [];
    Object.assign(fakeBrowser.runtime, { onConnect: { addListener: (l: (port: FakePort) => void) => connectListeners.push(l) } });
    Object.assign(fakeBrowser.storage.session, { setAccessLevel: vi.fn(async () => undefined) });
    // 任務 15：setupBackground 也會接上小視窗的 windows.onBoundsChanged（fake browser 沒有）
    Object.assign(fakeBrowser.windows, { onBoundsChanged: { addListener: vi.fn() } });
    setupBackground(fakeDeps(tabs));

    expect((await getRecorderState()).status).toBe("idle");
    await expect(stopRecording()).rejects.toMatchObject({ name: "RecorderError", code: "not-recording" });

    const states: RecorderState[] = [];
    const unwatch = watchRecorderState((state) => states.push(state));
    await vi.waitFor(() => expect(states[0]?.status).toBe("idle"));

    const started = await startRecording(START);
    expect(started.status).toBe("recording");
    await vi.waitFor(() => expect(states.at(-1)?.status).toBe("recording"));

    // 長連線經由 runtime.onConnect 接到 Recorder
    const port = new FakePort({ tab: { id: TAB }, frameId: 0 });
    port.onPost = (message) => {
      if (message.type === "stop" || message.type === "pause")
        queueMicrotask(() => port.emit({ type: "ack", requestId: message.requestId }));
    };
    connectListeners.forEach((listener) => listener(port));
    port.emit({ type: "hello", recordingId: null, url: "https://hr.example.com/home" });
    await vi.waitFor(() => expect(port.last()).toMatchObject({ type: "record", resumed: false }));
    port.emit({ type: "events", events: pageLoad(false, "https://hr.example.com/home", "首頁") });

    expect((await pauseRecording()).status).toBe("paused");
    expect((await resumeRecording()).status).toBe("recording");
    const { meta } = await stopRecording();
    expect(meta?.name).toBe(NAME);
    await vi.waitFor(() => expect(states.at(-1)?.status).toBe("idle"));
    unwatch();
  });
});
