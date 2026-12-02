import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { fixtures } from "@/lib/recording/__fixtures__";
import type { CurrentRecording, eventWithTime, RecordingMeta } from "@/lib/recording";
import { EventAssembler, type ReplayPageToOverlay } from "@/lib/replay/page-transfer";
import { DEFAULT_PREFS, getReplayMode, normalizeReplayMode, setPref } from "@/lib/storage";
import { formatRoute, parseRoute } from "@/lib/manager";
import { openReplay } from "./client";
import { ManagerWindow, readManagerWindowState, type ManagerWindowDeps, type RecorderControl } from "./manager-window";
import { REPLAY_NOTICE_KEY, type RecorderState } from "./messages";
import { pageReplayBlockReason, ReplayPage, type OverlayPort, type ReplayPageDeps, type TargetTab } from "./replay-page";

const BASE_URL = "chrome-extension://test/manager.html";
const EVENTS = JSON.parse(fixtures.referenceBasic) as eventWithTime[];
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const settle = async () => {
  for (let i = 0; i < 10; i++) await tick();
};

/** 假的小視窗：只記錄開了哪個網址 */
class FakeWindows implements ManagerWindowDeps {
  urls: string[] = [];
  managerUrl = (hash: string) => `${BASE_URL}${hash}`;
  createWindow = async ({ url }: { url: string }) => {
    this.urls.push(url);
    return { id: 50 };
  };
  getWindow = async (windowId: number) => (windowId === 50 && this.urls.length ? { id: 50, state: "normal" } : undefined);
  focusWindow = async () => undefined;
  navigateWindow = async (_id: number, url: string) => void this.urls.push(url);
}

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
  start(id: string, tabId: number): void {
    this.status = "recording";
    this.current = { id, name: "錄製中", project: "p", startedAt: new Date().toISOString(), tabId, maskInputs: true, number: 3, paused: false };
  }
  private state(): RecorderState {
    return { status: this.status, recording: this.current, elapsedMs: 0, lastAction: null, timeline: [], connected: true };
  }
}

class FakeDeps implements ReplayPageDeps {
  target: TargetTab | undefined = { tabId: 7, windowId: 1, url: "https://hr.example.com/leave" };
  injected: number[] = [];
  focused: TargetTab[] = [];
  injectError: Error | null = null;
  metas = new Map<string, RecordingMeta>([["saved", { id: "saved", name: "請假申請" } as RecordingMeta]]);
  events = new Map<string, eventWithTime[]>([["saved", EVENTS], ["live", EVENTS]]);
  mode: "window" | "page" = "window";
  readOrder: string[] = [];
  targetTab = vi.fn(async () => this.target);
  inject = async (tabId: number) => {
    if (this.injectError) throw this.injectError;
    this.injected.push(tabId);
  };
  focus = async (target: TargetTab) => void this.focused.push(target);
  readMeta = async (id: string) => this.metas.get(id);
  readEvents = async (id: string) => {
    this.readOrder.push(`read:${id}`);
    return this.events.get(id) ?? [];
  };
  getReplayMode = async () => this.mode;
  now = () => Date.now();
}

/** 覆蓋層那一端 */
class FakeOverlay implements OverlayPort {
  sent: ReplayPageToOverlay[] = [];
  disconnected = false;
  private messageListeners: Array<(m: unknown) => void> = [];
  private disconnectListeners: Array<() => void> = [];
  constructor(public sender: { tab: { id: number }; frameId: number }) {}
  postMessage(message: ReplayPageToOverlay): void {
    if (this.disconnected) throw new Error("disconnected");
    // 模擬 runtime 訊息的 JSON 序列化
    this.sent.push(JSON.parse(JSON.stringify(message)) as ReplayPageToOverlay);
  }
  disconnect(): void {
    this.disconnected = true;
  }
  onMessage = { addListener: (cb: (m: unknown) => void) => void this.messageListeners.push(cb) };
  onDisconnect = { addListener: (cb: () => void) => void this.disconnectListeners.push(cb) };
  emit(message: unknown): void {
    for (const cb of this.messageListeners) cb(message);
  }
  /** 使用者離開回放、分頁換頁或關掉 */
  drop(): void {
    this.disconnected = true;
    for (const cb of this.disconnectListeners) cb();
  }
  types(): string[] {
    return this.sent.map((m) => m.type);
  }
  /** 收到的事件（照覆蓋層的方式組回來） */
  received(): eventWithTime[] {
    const assembler = new EventAssembler();
    for (const m of this.sent) if (m.type === "events" || m.type === "event-part") assembler.add(m);
    return assembler.finish();
  }
}

let wins: FakeWindows;
let recorder: FakeRecorder;
let manager: ManagerWindow;
let deps: FakeDeps;
let replay: ReplayPage;

/** 注入後覆蓋層連上來 */
async function connectOverlay(tabId = 7): Promise<FakeOverlay> {
  const port = new FakeOverlay({ tab: { id: tabId }, frameId: 0 });
  replay.handleConnect(port);
  port.emit({ type: "hello", attached: null });
  await settle();
  return port;
}

beforeEach(() => {
  fakeBrowser.reset();
  wins = new FakeWindows();
  recorder = new FakeRecorder();
  manager = new ManagerWindow(recorder, wins);
  deps = new FakeDeps();
  replay = new ReplayPage(recorder, manager, deps);
});

describe("回放模式偏好", () => {
  it("預設小視窗；只有 page 算網頁上，其他值當成小視窗；重新讀還在", async () => {
    expect(DEFAULT_PREFS.replayMode).toBe("window");
    expect(await getReplayMode()).toBe("window");
    await setPref("replayMode", "page");
    expect(await getReplayMode()).toBe("page");
    expect(normalizeReplayMode("bogus")).toBe("window");
    expect(normalizeReplayMode(undefined)).toBe("window");
  });

  it("openReplay 帶著選項、呼叫端的視窗送給 service worker", async () => {
    const send = vi
      .spyOn(fakeBrowser.runtime, "sendMessage")
      .mockResolvedValue({ ok: true, value: { mode: "page" } } as never);
    const result = await openReplay({ recordingId: "saved", t: 1500 });
    expect(result).toEqual({ mode: "page" });
    const message = send.mock.calls[0]![0] as unknown as { type: string; options: unknown };
    expect(message.type).toBe("steptrace:open-replay");
    expect(message.options).toEqual({ recordingId: "saved", t: 1500 });
  });
});

describe("openReplay 的路由", () => {
  it("偏好是小視窗：開小視窗的回放路由，不注入", async () => {
    const result = await replay.open({ recordingId: "saved", t: 83000 });
    expect(result).toEqual({ mode: "window" });
    expect(wins.urls).toEqual([`${BASE_URL}#/replay/saved?t=83000`]);
    expect(deps.injected).toEqual([]);
  });

  it("偏好是網頁上：注入目前分頁、帶到最前面；覆蓋層連上後收到全部事件", async () => {
    deps.mode = "page";
    const result = await replay.open({ recordingId: "saved", t: 1200 }, 1);
    expect(result).toEqual({ mode: "page" });
    expect(deps.targetTab).toHaveBeenCalledWith(1);
    expect(deps.injected).toEqual([7]);
    expect(deps.focused).toEqual([deps.target]);
    expect(wins.urls).toEqual([]);

    const port = await connectOverlay();
    expect(port.types()[0]).toBe("start");
    expect(port.sent[0]).toMatchObject({ session: { recordingId: "saved", t: 1200, name: "請假申請", live: false, total: EVENTS.length } });
    expect(port.types().at(-1)).toBe("end");
    expect(port.received()).toEqual(EVENTS);
  });

  it("指定 mode 時不看偏好（回放中切換）", async () => {
    deps.mode = "window";
    expect(await replay.open({ recordingId: "saved", mode: "page" })).toEqual({ mode: "page" });
    deps.mode = "page";
    expect(await replay.open({ recordingId: "saved", mode: "window" })).toEqual({ mode: "window" });
  });

  it("大的錄製分成好幾則訊息送", async () => {
    replay = new ReplayPage(recorder, manager, deps, { chunkChars: 300, partChars: 200 });
    await replay.open({ recordingId: "saved", mode: "page" });
    const port = await connectOverlay();
    expect(port.types().filter((t) => t === "events").length).toBeGreaterThan(2);
    expect(port.types()).toContain("event-part");
    expect(port.received()).toEqual(EVENTS);
  });

  it("chrome:// 頁面：不注入，改開小視窗並留下說明", async () => {
    deps.mode = "page";
    deps.target = { tabId: 7, windowId: 1, url: "chrome://extensions/" };
    const result = await replay.open({ recordingId: "saved", t: 5000 });
    expect(result.mode).toBe("window");
    expect(result.fallbackReason).toBe("目前分頁是瀏覽器的內部頁面，擴充功能不能在上面播放，改用小視窗播放。");
    expect(deps.injected).toEqual([]);
    expect(wins.urls).toEqual([`${BASE_URL}#/replay/saved?t=5000`]);
    const notice = (await fakeBrowser.storage.session.get(REPLAY_NOTICE_KEY))[REPLAY_NOTICE_KEY];
    expect(notice).toMatchObject({ recordingId: "saved", message: result.fallbackReason });
  });

  it("注入失敗：改開小視窗，說明裡有原因", async () => {
    deps.mode = "page";
    deps.injectError = new Error("Cannot access contents of the page");
    const result = await replay.open({ recordingId: "saved" });
    expect(result.mode).toBe("window");
    expect(result.fallbackReason).toContain("Cannot access contents of the page");
    expect(wins.urls).toEqual([`${BASE_URL}#/replay/saved`]);
  });

  it("沒有可以播的分頁：改開小視窗", async () => {
    deps.mode = "page";
    deps.target = undefined;
    expect((await replay.open({ recordingId: "saved" })).fallbackReason).toContain("找不到可以播放的分頁");
  });

  it("覆蓋層回報載入失敗（CSP）：從回報的時間點改開小視窗、留下說明、請覆蓋層關閉", async () => {
    await replay.open({ recordingId: "saved", mode: "page" });
    const port = await connectOverlay();
    port.emit({ type: "failed", reason: "這個網頁的安全性設定（CSP sandbox）不允許在上面播放", t: 4321 });
    await settle();
    expect(wins.urls).toEqual([`${BASE_URL}#/replay/saved?t=4321`]);
    expect(port.types().at(-1)).toBe("close");
    const notice = (await fakeBrowser.storage.session.get(REPLAY_NOTICE_KEY))[REPLAY_NOTICE_KEY] as { message: string };
    expect(notice.message).toBe("這個網頁的安全性設定（CSP sandbox）不允許在上面播放，改用小視窗播放。");
  });

  it("找不到錄製、沒有內容可以播：覆蓋層收到錯誤訊息", async () => {
    await replay.open({ recordingId: "gone", mode: "page" });
    const port = await connectOverlay();
    expect(port.sent).toEqual([{ type: "error", message: "找不到這段錄製，可能已經被刪除。" }]);
    port.drop();
    await settle();

    deps.metas.set("empty", { id: "empty", name: "空" } as RecordingMeta);
    await replay.open({ recordingId: "empty", mode: "page" });
    const again = await connectOverlay();
    expect(again.sent.at(-1)).toEqual({ type: "error", message: "這段錄製沒有內容可以播放。" });
  });

  it("已經在這個分頁上播：用原本的長連線換成新的一段，不再注入", async () => {
    await replay.open({ recordingId: "saved", mode: "page" });
    const port = await connectOverlay();
    port.sent = [];
    await replay.open({ recordingId: "saved", t: 9000, mode: "page" });
    await settle();
    expect(deps.injected).toEqual([7]);
    expect(port.sent[0]).toMatchObject({ type: "start", session: { t: 9000 } });
  });

  it("不能播的網址", () => {
    expect(pageReplayBlockReason("chrome://settings")).toContain("內部頁面");
    expect(pageReplayBlockReason("about:blank")).toContain("內部頁面");
    expect(pageReplayBlockReason("chrome-extension://abc/manager.html")).toContain("擴充功能的頁面");
    expect(pageReplayBlockReason("https://chromewebstore.google.com/detail/x")).toContain("線上應用程式商店");
    expect(pageReplayBlockReason("https://chrome.google.com/webstore/detail/x")).toContain("線上應用程式商店");
    expect(pageReplayBlockReason(undefined)).toContain("讀不到");
    expect(pageReplayBlockReason("https://hr.example.com/")).toBeNull();
    expect(pageReplayBlockReason("http://localhost:5173/")).toBeNull();
  });
});

describe("播放速度跟著帶過去", () => {
  it("小視窗模式：速度寫進回放路由（1× 不寫）", async () => {
    await replay.open({ recordingId: "saved", t: 1000, speed: 2 });
    await replay.open({ recordingId: "saved", t: 1000, speed: 1 });
    expect(wins.urls).toEqual([`${BASE_URL}#/replay/saved?t=1000&speed=2`, `${BASE_URL}#/replay/saved?t=1000`]);
  });

  it("小視窗 → 網頁上：覆蓋層收到的 start 帶著速度；看不懂的速度當成 1×", async () => {
    await replay.open({ recordingId: "saved", t: 4000, speed: 4, mode: "page" });
    const port = await connectOverlay();
    expect(port.sent[0]).toMatchObject({ type: "start", session: { t: 4000, speed: 4 } });
    port.drop();
    await settle();
    await replay.open({ recordingId: "saved", speed: 3, mode: "page" });
    const again = await connectOverlay();
    expect(again.sent[0]).toMatchObject({ type: "start", session: { speed: 1 } });
  });

  it("網頁上 → 小視窗（使用者切換、載入失敗）：路由帶著速度", async () => {
    await replay.open({ recordingId: "saved", mode: "page" });
    const port = await connectOverlay();
    port.emit({ type: "switch-to-window", t: 2500, speed: 2 });
    await settle();
    expect(wins.urls.at(-1)).toBe(`${BASE_URL}#/replay/saved?t=2500&speed=2`);
    port.drop(); // 覆蓋層收到 close 後關掉
    await settle();

    await replay.open({ recordingId: "saved", mode: "page" });
    const second = await connectOverlay();
    second.emit({ type: "failed", reason: "CSP", t: 100, speed: 4 });
    await settle();
    expect(wins.urls.at(-1)).toBe(`${BASE_URL}#/replay/saved?t=100&speed=4`);
  });

  it("不能在網頁上播、改用小視窗時也帶著速度", async () => {
    deps.mode = "page";
    deps.target = { tabId: 7, windowId: 1, url: "chrome://version" };
    await replay.open({ recordingId: "saved", t: 10, speed: 2 });
    expect(wins.urls).toEqual([`${BASE_URL}#/replay/saved?t=10&speed=2`]);
  });

  it("回放路由：speed 只認 2、4，舊的網址（沒有 speed）照樣能讀", () => {
    expect(parseRoute("#/replay/a?t=5&speed=2")).toEqual({ name: "replay", recordingId: "a", t: 5, speed: 2 });
    expect(parseRoute("#/replay/a?speed=4")).toEqual({ name: "replay", recordingId: "a", speed: 4 });
    expect(parseRoute("#/replay/a?t=5&speed=9")).toEqual({ name: "replay", recordingId: "a", t: 5 });
    expect(parseRoute("#/replay/a?t=5")).toEqual({ name: "replay", recordingId: "a", t: 5 });
    expect(formatRoute({ name: "replay", recordingId: "a", speed: 1 })).toBe("#/replay/a");
  });
});

describe("錄製中的回放", () => {
  it("回放錄製中的那段：先暫停錄製再讀事件；離開（斷線）後繼續", async () => {
    recorder.start("live", 7);
    deps.metas.delete("live");
    await replay.open({ recordingId: "live", mode: "page" });
    const order: string[] = [];
    recorder.pause.mockImplementationOnce(async () => {
      order.push("pause");
      recorder.status = "paused";
      return recorder.getState();
    });
    const port = await connectOverlay();
    order.push(...deps.readOrder);
    expect(order).toEqual(["pause", "read:live"]);
    expect(port.sent[0]).toMatchObject({ type: "start", session: { live: true, name: "錄製中" } });

    port.drop();
    await settle();
    expect(recorder.resume).toHaveBeenCalledTimes(1);
    expect(recorder.status).toBe("recording");
  });

  it("在正在錄的分頁上播別段：也先暫停（回放畫面不會被錄進去），結束後繼續", async () => {
    recorder.start("live", 7);
    await replay.open({ recordingId: "saved", mode: "page" });
    const port = await connectOverlay(7);
    expect(recorder.pause).toHaveBeenCalledTimes(1);
    port.drop();
    await settle();
    expect(recorder.status).toBe("recording");
  });

  it("在別的分頁上播別段：不暫停", async () => {
    recorder.start("live", 99);
    await replay.open({ recordingId: "saved", mode: "page" });
    const port = await connectOverlay(7);
    port.drop();
    await settle();
    expect(recorder.pause).not.toHaveBeenCalled();
    expect(recorder.resume).not.toHaveBeenCalled();
  });

  it("期間錄製被停止或換了一段：離開時不繼續", async () => {
    recorder.start("live", 7);
    await replay.open({ recordingId: "live", mode: "page" });
    const port = await connectOverlay();
    recorder.start("another", 7);
    recorder.status = "paused";
    port.drop();
    await settle();
    expect(recorder.resume).not.toHaveBeenCalled();
  });

  it("網頁上 → 小視窗：暫停交給小視窗，覆蓋層關掉時不繼續，小視窗離開回放時才繼續", async () => {
    recorder.start("live", 7);
    await replay.open({ recordingId: "live", mode: "page" });
    const port = await connectOverlay();
    port.emit({ type: "switch-to-window", t: 2500 });
    await settle();
    expect(wins.urls).toEqual([`${BASE_URL}#/replay/live?t=2500`]);
    expect(port.types().at(-1)).toBe("close");
    expect((await readManagerWindowState()).pausedRecordingId).toBe("live");
    // 沒有說明（使用者自己切的）
    expect((await fakeBrowser.storage.session.get(REPLAY_NOTICE_KEY))[REPLAY_NOTICE_KEY]).toBeUndefined();

    port.drop();
    await settle();
    expect(recorder.resume).not.toHaveBeenCalled();
    // 小視窗的回放頁進入時暫停（已經暫停，不動），離開時繼續
    await manager.pauseForReplay("live");
    await manager.resumeAfterReplay();
    expect(recorder.resume).toHaveBeenCalledTimes(1);
    expect(recorder.status).toBe("recording");
  });

  it("小視窗 → 網頁上：接手小視窗的暫停，小視窗離開回放時不繼續，覆蓋層關掉時才繼續", async () => {
    recorder.start("live", 7);
    await manager.pauseForReplay("live");
    expect(recorder.status).toBe("paused");
    await replay.open({ recordingId: "live", mode: "page" });
    const port = await connectOverlay();
    expect((await readManagerWindowState()).pausedRecordingId).toBeNull();
    // 小視窗回到清單
    await manager.resumeAfterReplay();
    expect(recorder.resume).not.toHaveBeenCalled();
    expect(recorder.status).toBe("paused");
    port.drop();
    await settle();
    expect(recorder.resume).toHaveBeenCalledTimes(1);
    expect(recorder.status).toBe("recording");
  });

  it("小視窗暫停的是別段：不接手", async () => {
    recorder.start("live", 99);
    await manager.pauseForReplay("live");
    await replay.open({ recordingId: "saved", mode: "page" });
    await connectOverlay(7);
    expect((await readManagerWindowState()).pausedRecordingId).toBe("live");
  });

  it("service worker 重新啟動後覆蓋層重新連線：接回暫停的狀態，離開時繼續", async () => {
    recorder.start("live", 7);
    await replay.open({ recordingId: "live", mode: "page" });
    await connectOverlay();
    // 新的 service worker（記憶體清空，storage.session 還在）
    replay = new ReplayPage(recorder, manager, deps);
    const port = new FakeOverlay({ tab: { id: 7 }, frameId: 0 });
    replay.handleConnect(port);
    port.emit({ type: "hello", attached: "live" });
    await settle();
    expect(port.sent).toEqual([]);
    port.drop();
    await settle();
    expect(recorder.resume).toHaveBeenCalledTimes(1);
  });

  it("子 frame 連上來：直接斷線", () => {
    const port = new FakeOverlay({ tab: { id: 7 }, frameId: 3 });
    replay.handleConnect(port);
    expect(port.disconnected).toBe(true);
  });
});
