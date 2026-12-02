import { describe, expect, it, vi } from "vitest";
import { fixtures } from "@/lib/recording/__fixtures__";
import type { eventWithTime } from "@/lib/recording";
import { chunkEvents, REPLAY_PING_MS, type OverlayToReplayPage, type ReplayPageToOverlay } from "@/lib/replay/page-transfer";
import { OverlayLink, type LinkHandlers, type LinkPort, type LinkTimers } from "./replay-overlay-link";
import {
  AUTO_COLLAPSE_MS,
  BarCollapse,
  canAutoCollapse,
  checkpointIndexAt,
  clampTime,
  fitStage,
  nextFocusIndex,
  overlayKeyAction,
  type CollapseTimers,
} from "./replay-overlay-model";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { DEFAULT_PREFS, getPref, setPref } from "@/lib/storage/prefs";
import { isReplayOverlayActive, onReplayOverlayChange, setReplayOverlayActive } from "./replay-presence";
import { normalizeSpeed, stepSpeed } from "@/lib/replay/player";

const EVENTS = JSON.parse(fixtures.referenceBasic) as eventWithTime[];

describe("縮放置中", () => {
  it("和錄製時一樣大：1:1、不留邊", () => {
    expect(fitStage({ width: 1100, height: 720 }, { width: 1100, height: 720 })).toEqual({ scale: 1, left: 0, top: 0 });
  });
  it("錄到的比較小：1:1 置中，周圍留邊（不放大）", () => {
    expect(fitStage({ width: 1440, height: 900 }, { width: 1100, height: 720 })).toEqual({ scale: 1, left: 170, top: 90 });
  });
  it("錄到的比較大：等比縮小到放得下，置中", () => {
    const fit = fitStage({ width: 1000, height: 700 }, { width: 2000, height: 1000 });
    expect(fit.scale).toBe(0.5);
    expect(fit).toMatchObject({ left: 0, top: 100 });
  });
  it("大小還不知道時不縮放", () => {
    expect(fitStage({ width: 1000, height: 700 }, { width: 0, height: 0 })).toEqual({ scale: 1, left: 0, top: 0 });
  });
});

describe("控制列的鍵盤", () => {
  const base = { focus: "other" as const, checkpointsOpen: false, time: 10_000, total: 60_000 };

  it("Esc：計時點清單開著先關清單，否則離開回放", () => {
    expect(overlayKeyAction({ ...base, key: "Escape", checkpointsOpen: true })).toEqual({ kind: "close-checkpoints" });
    expect(overlayKeyAction({ ...base, key: "Escape" })).toEqual({ kind: "exit" });
    expect(overlayKeyAction({ ...base, key: "Escape", focus: "track" })).toEqual({ kind: "exit" });
  });

  it("進度條：左右鍵 ±5 秒、Home／End，不超出範圍", () => {
    expect(overlayKeyAction({ ...base, focus: "track", key: "ArrowRight" })).toEqual({ kind: "seek", ms: 15_000 });
    expect(overlayKeyAction({ ...base, focus: "track", key: "ArrowLeft", time: 2000 })).toEqual({ kind: "seek", ms: 0 });
    expect(overlayKeyAction({ ...base, focus: "track", key: "End" })).toEqual({ kind: "seek", ms: 60_000 });
    expect(overlayKeyAction({ ...base, focus: "track", key: "Home" })).toEqual({ kind: "seek", ms: 0 });
    expect(overlayKeyAction({ ...base, focus: "track", key: "x" })).toEqual({ kind: "none" });
  });

  it("計時點清單：上下鍵循環、Home／End", () => {
    const cp = { ...base, focus: "checkpoint" as const, checkpointsOpen: true, checkpointCount: 4 };
    expect(overlayKeyAction({ ...cp, key: "ArrowDown", checkpointIndex: 1 })).toEqual({ kind: "move-checkpoint", index: 2 });
    expect(overlayKeyAction({ ...cp, key: "ArrowDown", checkpointIndex: 3 })).toEqual({ kind: "move-checkpoint", index: 0 });
    expect(overlayKeyAction({ ...cp, key: "ArrowUp", checkpointIndex: 0 })).toEqual({ kind: "move-checkpoint", index: 3 });
    expect(overlayKeyAction({ ...cp, key: "End", checkpointIndex: 0 })).toEqual({ kind: "move-checkpoint", index: 3 });
    expect(overlayKeyAction({ ...cp, key: "Home", checkpointIndex: 2 })).toEqual({ kind: "move-checkpoint", index: 0 });
  });

  it("k 播放／暫停；其他鍵交給按鈕本身", () => {
    expect(overlayKeyAction({ ...base, key: "k" })).toEqual({ kind: "toggle" });
    expect(overlayKeyAction({ ...base, key: " " })).toEqual({ kind: "none" });
    expect(overlayKeyAction({ ...base, key: "Enter" })).toEqual({ kind: "none" });
  });

  it("Tab 焦點限制在控制列裡，頭尾循環", () => {
    expect(nextFocusIndex(5, 0, false)).toBe(1);
    expect(nextFocusIndex(5, 4, false)).toBe(0);
    expect(nextFocusIndex(5, 0, true)).toBe(4);
    expect(nextFocusIndex(5, -1, false)).toBe(0);
    expect(nextFocusIndex(5, -1, true)).toBe(4);
    expect(nextFocusIndex(0, 0, false)).toBe(-1);
  });

  it("目前位置所在的計時點、時間不超出範圍", () => {
    const items = [{ offset: 0 }, { offset: 5000 }, { offset: 9000 }];
    expect(checkpointIndexAt(items, 0)).toBe(0);
    expect(checkpointIndexAt(items, 8999)).toBe(1);
    expect(checkpointIndexAt(items, 20_000)).toBe(2);
    expect(checkpointIndexAt([{ offset: 100 }], 50)).toBe(-1);
    expect(clampTime(70_000, 60_000)).toBe(60_000);
    expect(clampTime(-5, 60_000)).toBe(0);
    expect(clampTime(Number.NaN, 60_000)).toBe(0);
  });
});

describe("控制列的播放速度", () => {
  const base = { checkpointsOpen: false, time: 10_000, total: 60_000 };

  it("> 加快、< 放慢一格，到頭不動；在進度條、計時點清單上也可以用", () => {
    expect(overlayKeyAction({ ...base, focus: "other", key: ">", speed: 1 })).toEqual({ kind: "speed", speed: 2, focus: false });
    expect(overlayKeyAction({ ...base, focus: "track", key: ">", speed: 2 })).toEqual({ kind: "speed", speed: 4, focus: false });
    expect(overlayKeyAction({ ...base, focus: "other", key: ">", speed: 4 })).toEqual({ kind: "none" });
    expect(overlayKeyAction({ ...base, focus: "other", key: "<", speed: 4 })).toEqual({ kind: "speed", speed: 2, focus: false });
    expect(overlayKeyAction({ ...base, focus: "other", key: "<", speed: 1 })).toEqual({ kind: "none" });
    expect(overlayKeyAction({ ...base, focus: "checkpoint", checkpointsOpen: true, checkpointCount: 3, key: ">", speed: 1 })).toMatchObject({ kind: "speed", speed: 2 });
  });

  it("焦點在速度群組：左右鍵切換（頭尾循環），焦點跟著移動", () => {
    expect(overlayKeyAction({ ...base, focus: "speed", key: "ArrowRight", speed: 1 })).toEqual({ kind: "speed", speed: 2, focus: true });
    expect(overlayKeyAction({ ...base, focus: "speed", key: "ArrowRight", speed: 4 })).toEqual({ kind: "speed", speed: 1, focus: true });
    expect(overlayKeyAction({ ...base, focus: "speed", key: "ArrowLeft", speed: 1 })).toEqual({ kind: "speed", speed: 4, focus: true });
    expect(overlayKeyAction({ ...base, focus: "speed", key: ">", speed: 1 })).toEqual({ kind: "speed", speed: 2, focus: true });
  });

  it("不和現有的鍵衝突：進度條左右鍵仍是跳轉、Esc、k 不變", () => {
    expect(overlayKeyAction({ ...base, focus: "track", key: "ArrowRight", speed: 2 })).toEqual({ kind: "seek", ms: 15_000 });
    expect(overlayKeyAction({ ...base, focus: "speed", key: "Escape", speed: 2 })).toEqual({ kind: "exit" });
    expect(overlayKeyAction({ ...base, focus: "speed", key: "k", speed: 2 })).toEqual({ kind: "toggle" });
  });

  it("看不懂的速度當成 1×；一格一格加減", () => {
    expect(normalizeSpeed(2)).toBe(2);
    expect(normalizeSpeed("2")).toBe(1);
    expect(normalizeSpeed(8)).toBe(1);
    expect(normalizeSpeed(undefined)).toBe(1);
    expect(stepSpeed(1, 1)).toBe(2);
    expect(stepSpeed(4, 1)).toBe(4);
    expect(stepSpeed(2, -1)).toBe(1);
  });
});

describe("控制列收起與固定", () => {
  /** 手動推進的計時器 */
  function fakeTimers() {
    let now = 0;
    let seq = 0;
    const pending = new Map<number, { at: number; cb: () => void }>();
    const timers: CollapseTimers = {
      setTimeout: (cb, ms) => {
        const id = ++seq;
        pending.set(id, { at: now + ms, cb });
        return id;
      },
      clearTimeout: (id) => void pending.delete(id as number),
    };
    const advance = (ms: number) => {
      now += ms;
      for (const [id, t] of [...pending].sort((a, b) => a[1].at - b[1].at)) {
        if (t.at <= now && pending.has(id)) {
          pending.delete(id);
          t.cb();
        }
      }
    };
    return { timers, advance };
  }
  const setup = () => {
    const { timers, advance } = fakeTimers();
    const changes: Array<[boolean, string]> = [];
    const bar = new BarCollapse((collapsed, reason) => changes.push([collapsed, reason]), timers);
    return { bar, advance, changes };
  };
  const idle = { playing: true, pinned: false, hovering: false, dragging: false, checkpointsOpen: false, keyboardInBar: false };

  it("自動收起的條件：只有播放中、沒固定、沒在用控制列", () => {
    expect(canAutoCollapse(idle)).toBe(true);
    expect(canAutoCollapse({ ...idle, playing: false })).toBe(false);
    expect(canAutoCollapse({ ...idle, pinned: true })).toBe(false);
    expect(canAutoCollapse({ ...idle, hovering: true })).toBe(false);
    expect(canAutoCollapse({ ...idle, dragging: true })).toBe(false);
    expect(canAutoCollapse({ ...idle, checkpointsOpen: true })).toBe(false);
    expect(canAutoCollapse({ ...idle, keyboardInBar: true })).toBe(false);
  });

  it("播放中、滑鼠離開控制列 2 秒後收起；中途回到控制列就重新計時", () => {
    const { bar, advance, changes } = setup();
    bar.update({ playing: true, hovering: true });
    advance(5000);
    expect(bar.collapsed).toBe(false);
    bar.update({ hovering: false });
    advance(AUTO_COLLAPSE_MS - 100);
    bar.update({ hovering: true });
    bar.update({ hovering: false });
    advance(AUTO_COLLAPSE_MS - 100);
    expect(bar.collapsed).toBe(false);
    advance(100);
    expect(bar.collapsed).toBe(true);
    expect(changes).toEqual([[true, "auto"]]);
  });

  it("暫停、拖動、計時點清單打開、鍵盤操作時不收", () => {
    for (const patch of [{ playing: false }, { dragging: true }, { checkpointsOpen: true }, { keyboardInBar: true }]) {
      const { bar, advance } = setup();
      bar.update({ ...idle, ...patch });
      advance(10_000);
      expect(bar.collapsed).toBe(false);
    }
  });

  it("「收起」／H 不管條件都會收（固定、暫停時也是）；展開後照條件重新計時", () => {
    const { bar, advance, changes } = setup();
    bar.update({ ...idle, pinned: true });
    bar.toggle();
    expect(bar.collapsed).toBe(true);
    bar.toggle();
    expect(bar.collapsed).toBe(false);
    advance(10_000);
    expect(bar.collapsed).toBe(false); // 固定：展開後不會再自動收
    bar.update({ pinned: false });
    advance(AUTO_COLLAPSE_MS);
    expect(bar.collapsed).toBe(true);
    expect(changes).toEqual([
      [true, "manual"],
      [false, "manual"],
      [true, "auto"],
    ]);
  });

  it("已經收起時不會重複通知；dispose 後不再收", () => {
    const { bar, advance, changes } = setup();
    bar.collapse();
    bar.collapse();
    expect(changes).toHaveLength(1);
    bar.expand();
    bar.update(idle);
    bar.dispose();
    advance(10_000);
    expect(bar.collapsed).toBe(false);
  });

  it("H 收起／展開，不和 Esc、k、左右鍵、速度快捷鍵衝突", () => {
    const base = { checkpointsOpen: false, time: 10_000, total: 60_000, speed: 1 as const };
    expect(overlayKeyAction({ ...base, focus: "other", key: "h" })).toEqual({ kind: "toggle-bar" });
    expect(overlayKeyAction({ ...base, focus: "track", key: "H" })).toEqual({ kind: "toggle-bar" });
    expect(overlayKeyAction({ ...base, focus: "other", key: "Escape" })).toEqual({ kind: "exit" });
    expect(overlayKeyAction({ ...base, focus: "other", key: "k" })).toEqual({ kind: "toggle" });
    expect(overlayKeyAction({ ...base, focus: "track", key: "ArrowLeft" })).toEqual({ kind: "seek", ms: 5000 });
    expect(overlayKeyAction({ ...base, focus: "other", key: ">" })).toMatchObject({ kind: "speed", speed: 2 });
  });

  it("固定是偏好：預設不固定，寫入後讀得回來", async () => {
    fakeBrowser.reset();
    expect(DEFAULT_PREFS.replayBarPinned).toBe(false);
    expect(await getPref("replayBarPinned")).toBe(false);
    await setPref("replayBarPinned", true);
    expect(await getPref("replayBarPinned")).toBe(true);
  });
});

describe("膠囊隱藏的旗標", () => {
  it("覆蓋層顯示／關閉時通知訂閱者，只在改變時通知", () => {
    const seen: boolean[] = [];
    const off = onReplayOverlayChange((active) => seen.push(active));
    setReplayOverlayActive(true);
    setReplayOverlayActive(true);
    expect(isReplayOverlayActive()).toBe(true);
    setReplayOverlayActive(false);
    off();
    setReplayOverlayActive(true);
    setReplayOverlayActive(false);
    expect(seen).toEqual([true, false]);
  });
});

/** service worker 那一端 */
class FakeLinkPort implements LinkPort {
  sent: OverlayToReplayPage[] = [];
  disconnected = false;
  private messageListeners: Array<(m: unknown) => void> = [];
  private disconnectListeners: Array<() => void> = [];
  postMessage(message: OverlayToReplayPage): void {
    this.sent.push(message);
  }
  disconnect(): void {
    this.disconnected = true;
  }
  onMessage = { addListener: (cb: (m: unknown) => void) => void this.messageListeners.push(cb) };
  onDisconnect = { addListener: (cb: () => void) => void this.disconnectListeners.push(cb) };
  deliver(message: ReplayPageToOverlay): void {
    for (const cb of this.messageListeners) cb(JSON.parse(JSON.stringify(message)));
  }
  drop(): void {
    for (const cb of this.disconnectListeners) cb();
  }
}

function setupLink(ports: FakeLinkPort[] = [new FakeLinkPort()]) {
  const queue = [...ports];
  const handlers: LinkHandlers = {
    onStart: vi.fn(),
    onProgress: vi.fn(),
    onEvents: vi.fn(),
    onError: vi.fn(),
    onClose: vi.fn(),
  };
  let ping: (() => void) | null = null;
  const timers: LinkTimers = {
    setInterval: (cb, ms) => {
      expect(ms).toBe(REPLAY_PING_MS);
      ping = cb;
      return 1;
    },
    clearInterval: vi.fn(),
  };
  const connect = vi.fn(() => {
    const port = queue.shift();
    if (!port) throw new Error("Extension context invalidated.");
    return port;
  });
  const link = new OverlayLink(connect, handlers, timers);
  return { link, handlers, connect, timers, ping: () => ping?.() };
}

describe("覆蓋層的長連線", () => {
  const session = { recordingId: "r1", t: 3000, name: "請假申請", live: false, total: EVENTS.length };

  it("連上送 hello；收到分段的事件，收齊後交給播放器", () => {
    const port = new FakeLinkPort();
    const { link, handlers, ping } = setupLink([port]);
    link.start();
    expect(port.sent).toEqual([{ type: "hello", attached: null }]);
    port.deliver({ type: "start", session });
    for (const message of chunkEvents(EVENTS, { chunkChars: 300, partChars: 200 })) port.deliver(message);
    port.deliver({ type: "end" });
    expect(handlers.onStart).toHaveBeenCalledWith(session);
    expect(handlers.onProgress).toHaveBeenLastCalledWith(EVENTS.length, EVENTS.length);
    expect(handlers.onEvents).toHaveBeenCalledWith(session, EVENTS);
    ping();
    expect(port.sent.at(-1)).toEqual({ type: "ping" });
  });

  it("改用小視窗、載入失敗都帶著目前時間點", () => {
    const port = new FakeLinkPort();
    const { link } = setupLink([port]);
    link.start();
    link.switchToWindow(12_345.6);
    link.failed("CSP", 999.4);
    link.switchToWindow(500, 2);
    link.failed("CSP", 600, 4);
    expect(port.sent.slice(1)).toEqual([
      { type: "switch-to-window", t: 12_346 },
      { type: "failed", reason: "CSP", t: 999 },
      { type: "switch-to-window", t: 500, speed: 2 },
      { type: "failed", reason: "CSP", t: 600, speed: 4 },
    ]);
  });

  it("離開回放：斷線、停止 ping，不再呼叫 onClose", () => {
    const port = new FakeLinkPort();
    const { link, handlers, timers } = setupLink([port]);
    link.start();
    link.dispose();
    expect(port.disconnected).toBe(true);
    expect(timers.clearInterval).toHaveBeenCalled();
    port.drop();
    expect(handlers.onClose).not.toHaveBeenCalled();
  });

  it("service worker 要求關閉時關掉覆蓋層", () => {
    const port = new FakeLinkPort();
    const { link, handlers } = setupLink([port]);
    link.start();
    port.deliver({ type: "close" });
    expect(handlers.onClose).toHaveBeenCalledTimes(1);
    expect(port.disconnected).toBe(true);
  });

  it("service worker 被停掉：帶著正在播的錄製重新連線一次；再斷就關掉覆蓋層", () => {
    const first = new FakeLinkPort();
    const second = new FakeLinkPort();
    const { link, handlers, connect } = setupLink([first, second]);
    link.start();
    first.deliver({ type: "start", session });
    first.drop();
    expect(connect).toHaveBeenCalledTimes(2);
    expect(second.sent).toEqual([{ type: "hello", attached: "r1" }]);
    expect(handlers.onClose).not.toHaveBeenCalled();
    second.drop();
    expect(handlers.onClose).toHaveBeenCalledTimes(1);
  });

  it("還沒開始播就斷線、或擴充功能被重新載入：關掉覆蓋層", () => {
    const port = new FakeLinkPort();
    const { link, handlers } = setupLink([port]);
    link.start();
    port.drop();
    expect(handlers.onClose).toHaveBeenCalledTimes(1);

    const broken = setupLink([]);
    broken.link.start();
    expect(broken.handlers.onClose).toHaveBeenCalledTimes(1);
  });

  it("讀取錯誤：顯示訊息", () => {
    const port = new FakeLinkPort();
    const { link, handlers } = setupLink([port]);
    link.start();
    port.deliver({ type: "error", message: "找不到這段錄製，可能已經被刪除。" });
    expect(handlers.onError).toHaveBeenCalledWith("找不到這段錄製，可能已經被刪除。");
    port.deliver({ type: "start", session });
    port.deliver({ type: "event-part", text: "{bad", last: true });
    expect(handlers.onError).toHaveBeenCalledTimes(2);
  });
});
