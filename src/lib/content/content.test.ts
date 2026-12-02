import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NOT_RECORDED, RRWEB_VERSION, toRoute, type eventWithTime } from "@/lib/recording";
import {
  ChildFrameRecorder,
  FRAME_MESSAGE_SOURCE,
  FRAME_TOKEN_KEY,
  FrameRelay,
  TopFrameCoordinator,
  isFrameMessage,
  type FrameEnv,
  type MessageTarget,
} from "./frames";
import { PAGE_CONTEXT_KEY, PageContextStore, PageWatcher, hostOf, pagePayloadOf, type PageSnapshot } from "./page-events";
import { PENDING_EVENTS_PREFIX, PendingStore, RecordingConnection } from "./port";
import { RrwebRecorder, recordOptionsOf } from "./record";
import {
  FakeContentPort,
  FakeRrweb,
  MemoryArea,
  createHarness,
  customPayload,
  session,
  shape,
  type Harness,
} from "./test-helpers";

const CURRENT = "steptrace:current-recording";

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** 讓排隊中的 promise 和計時器跑完 */
async function tick(h: Harness, ms = 0): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await h.recorder.settled();
  await vi.advanceTimersByTimeAsync(0);
}

/** 按下開始：service worker 送 connect，content script 連過來，回 record */
async function startRecording(h: Harness, resumed = false): Promise<FakeContentPort> {
  h.recorder.handleConnectCommand();
  const port = h.port();
  port.reply({ type: "record", session, resumed });
  await tick(h, 60);
  return port;
}

// ─── record 選項 ──────────────────────────────────────────────────

describe("recordOptionsOf", () => {
  const emit = () => undefined;

  it("遮罩所有輸入時加 maskAllInputs，密碼一律遮罩", () => {
    expect(recordOptionsOf(true, emit)).toMatchObject({
      blockClass: "rr-block",
      maskInputOptions: { password: true },
      maskAllInputs: true,
      recordCrossOriginIframes: true,
    });
  });

  it("不遮罩時沒有 maskAllInputs，密碼仍然遮罩", () => {
    const options = recordOptionsOf(false, emit);
    expect(options.maskInputOptions).toEqual({ password: true });
    expect("maskAllInputs" in options).toBe(false);
    expect(options.recordCrossOriginIframes).toBe(true);
  });

  it("RrwebRecorder 沒在錄製時不寫自訂事件", () => {
    const rrweb = new RrwebRecorder(new FakeRrweb());
    expect(rrweb.addCustomEvent("action", { label: "x" })).toBe(false);
    const events: eventWithTime[] = [];
    expect(rrweb.start(false, (event) => events.push(event))).toBe(true);
    expect(rrweb.addCustomEvent("action", { label: "x" })).toBe(true);
    rrweb.stop();
    expect(rrweb.running).toBe(false);
    expect(shape(events)).toEqual(["meta", "full", "action"]);
  });
});

// ─── page 事件 ────────────────────────────────────────────────────

describe("page payload", () => {
  it("沒有網頁送來的值時，feature 填網域、role 填「未記錄」", () => {
    expect(pagePayloadOf({ url: "https://hr.example.com:8443/leave?x=1", title: " 請假 " }, undefined)).toEqual({
      url: "https://hr.example.com:8443/leave?x=1",
      title: "請假",
      page: "請假",
      feature: "hr.example.com:8443",
      role: NOT_RECORDED,
    });
  });

  it("沒有標題時 page 用路徑", () => {
    expect(pagePayloadOf({ url: "https://a.example.com/review/2026#self", title: "" }, undefined).page).toBe(
      "/review/2026#self",
    );
  });

  it("沿用網頁送來的 feature、role", () => {
    expect(
      pagePayloadOf({ url: "https://a.example.com/x", title: "X" }, { feature: "LV-01", role: "主管" }),
    ).toMatchObject({ feature: "LV-01", role: "主管" });
  });

  it("使用者填的角色當預設值；網頁送的角色優先；空白當成沒填", () => {
    const snap = { url: "https://a.example.com/x", title: "X" };
    expect(pagePayloadOf(snap, undefined, "員工").role).toBe("員工");
    expect(pagePayloadOf(snap, { feature: "LV-01" }, "員工")).toMatchObject({ feature: "LV-01", role: "員工" });
    expect(pagePayloadOf(snap, { role: "主管" }, "員工").role).toBe("主管");
    expect(pagePayloadOf(snap, undefined, "  ").role).toBe(NOT_RECORDED);
  });

  it("hostOf 含 port，不合法的網址回傳空字串", () => {
    expect(hostOf("http://localhost:5173/a")).toBe("localhost:5173");
    expect(hostOf("not a url")).toBe("");
  });
});

describe("PageContextStore", () => {
  it("同網域沿用最後一次的值，別的網域用預設，下一頁讀得回來", async () => {
    const area = new MemoryArea();
    const store = new PageContextStore(area);
    await store.load("rec-1");
    await store.update("https://a.example.com/x", { feature: "LV-01", role: "員工" });
    await store.update("https://a.example.com/y", { role: "主管" });
    expect(store.get("https://a.example.com/z")).toEqual({ feature: "LV-01", role: "主管" });
    expect(store.get("https://sso.example.com/login")).toBeUndefined();

    const next = new PageContextStore(area);
    await next.load("rec-1");
    expect(next.get("https://a.example.com/")).toEqual({ feature: "LV-01", role: "主管" });
  });

  it("別段錄製存的值不沿用；clear 會清掉", async () => {
    const area = new MemoryArea();
    const store = new PageContextStore(area);
    await store.load("rec-1");
    await store.update("https://a.example.com/", { feature: "LV-01" });
    const other = new PageContextStore(area);
    await other.load("rec-2");
    expect(other.get("https://a.example.com/")).toBeUndefined();
    await store.clear();
    expect(area.data[PAGE_CONTEXT_KEY]).toBeUndefined();
  });
});

describe("PageWatcher（SPA 換頁偵測）", () => {
  function setup() {
    let current: PageSnapshot = { url: "https://a.example.com/", title: "首頁" };
    let signal: () => void = () => undefined;
    const changes: PageSnapshot[] = [];
    const watcher = new PageWatcher(
      () => current,
      (onSignal) => {
        signal = onSignal;
        return () => (signal = () => undefined);
      },
      (snapshot) => changes.push(snapshot),
      300,
    );
    watcher.start(current);
    return {
      watcher,
      changes,
      set(next: Partial<PageSnapshot>) {
        current = { ...current, ...next };
        signal();
      },
    };
  }

  it("先改網址、稍後改標題，合成一筆", async () => {
    const t = setup();
    t.set({ url: "https://a.example.com/leave" });
    await vi.advanceTimersByTimeAsync(100);
    t.set({ title: "請假" });
    await vi.advanceTimersByTimeAsync(300);
    expect(t.changes).toEqual([{ url: "https://a.example.com/leave", title: "請假" }]);
  });

  it("hashchange 和只改標題也算；網址和標題都沒變不寫", async () => {
    const t = setup();
    t.set({});
    await vi.advanceTimersByTimeAsync(400);
    t.set({ url: "https://a.example.com/#step2" });
    await vi.advanceTimersByTimeAsync(400);
    t.set({ title: "第二步" });
    await vi.advanceTimersByTimeAsync(400);
    expect(t.changes.map((c) => c.url + " " + c.title)).toEqual([
      "https://a.example.com/#step2 首頁",
      "https://a.example.com/#step2 第二步",
    ]);
  });

  it("checkNow 不等延遲；stop 之後不再寫", async () => {
    const t = setup();
    t.set({ url: "https://a.example.com/a" });
    t.watcher.checkNow();
    expect(t.changes).toHaveLength(1);
    t.watcher.stop();
    t.set({ url: "https://a.example.com/b" });
    await vi.advanceTimersByTimeAsync(400);
    expect(t.changes).toHaveLength(1);
  });
});

// ─── 長連線與暫存 ─────────────────────────────────────────────────

describe("RecordingConnection", () => {
  it("回覆前的事件留著，markReady 後一起送；之後依批次送出", async () => {
    const port = new FakeContentPort();
    const connection = new RecordingConnection(() => port, { onMessage: () => undefined, onDisconnect: () => undefined }, 50);
    connection.open(null, "https://a.example.com/");
    connection.enqueue({ type: 3, data: {}, timestamp: 1 } as eventWithTime);
    expect(port.sent.map((m) => m.type)).toEqual(["hello"]);
    connection.markReady();
    expect(port.events()).toHaveLength(1);
    connection.enqueue({ type: 3, data: {}, timestamp: 2 } as eventWithTime);
    connection.enqueue({ type: 3, data: {}, timestamp: 3 } as eventWithTime);
    expect(port.events()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(50);
    expect(port.sent.filter((m) => m.type === "events")).toHaveLength(2);
    expect(port.events().map((e) => e.timestamp)).toEqual([1, 2, 3]);
  });

  it("斷線時事件留在 outbox，可以取出暫存", () => {
    const port = new FakeContentPort();
    let lost = 0;
    const connection = new RecordingConnection(() => port, { onMessage: () => undefined, onDisconnect: () => (lost += 1) });
    connection.open("rec-1", "https://a.example.com/");
    connection.markReady();
    port.drop();
    expect(lost).toBe(1);
    connection.enqueue({ type: 3, data: {}, timestamp: 1 } as eventWithTime);
    expect(connection.flush()).toBe(false);
    expect(connection.takeUnsent()).toHaveLength(1);
    expect(connection.unsentCount).toBe(0);
  });
});

describe("PendingStore", () => {
  it("依暫存順序取出這段錄製的事件，別段的丟掉，取出後清空", async () => {
    const area = new MemoryArea();
    let now = 1000;
    const store = new PendingStore(area, () => now);
    await store.save("rec-1", [{ type: 3, data: {}, timestamp: 1 } as eventWithTime]);
    now = 2000;
    await store.save("rec-old", [{ type: 3, data: {}, timestamp: 9 } as eventWithTime]);
    now = 3000;
    await store.save("rec-1", [{ type: 3, data: {}, timestamp: 2 } as eventWithTime]);
    expect((await store.take("rec-1")).map((e) => e.timestamp)).toEqual([1, 2]);
    expect(Object.keys(area.data).filter((k) => k.startsWith(PENDING_EVENTS_PREFIX))).toEqual([]);
    expect(await store.take("rec-1")).toEqual([]);
  });

  it("save 只送出一個 set 請求（pagehide 裡不能先讀再寫）", () => {
    const area = new MemoryArea();
    const get = vi.spyOn(area, "get");
    const set = vi.spyOn(area, "set");
    void new PendingStore(area).save("rec-1", [{ type: 3, data: {}, timestamp: 1 } as eventWithTime]);
    expect(get).not.toHaveBeenCalled();
    expect(set).toHaveBeenCalledTimes(1);
  });
});

// ─── 錄製流程 ─────────────────────────────────────────────────────

describe("ContentRecorder", () => {
  it("沒在錄製時載入頁面不連線；收到 connect 才連，hello 帶 null", async () => {
    const h = createHarness();
    await h.recorder.init();
    expect(h.ports).toHaveLength(0);
    h.recorder.handleConnectCommand();
    expect(h.port().sent).toEqual([{ type: "hello", recordingId: null, url: "https://a.example.com/" }]);
  });

  it("錄製中（storage.session 有狀態）載入頁面就連線", async () => {
    const area = new MemoryArea();
    area.data[CURRENT] = { id: "rec-1" };
    const h = createHarness(area);
    await h.recorder.init();
    expect(h.ports).toHaveLength(1);
  });

  it("收到 idle 就斷線、不錄、不重新連線", async () => {
    const area = new MemoryArea();
    area.data[CURRENT] = { id: "rec-1" };
    const h = createHarness(area);
    await h.recorder.init();
    h.port().reply({ type: "idle" });
    h.port().drop();
    await tick(h, 100);
    expect(h.ports).toHaveLength(1);
    expect(h.rrweb.starts).toBe(0);
    expect(h.recorder.current.status).toBe("idle");
  });

  it("record：完整快照 → recording-start → page，並通知子 frame", async () => {
    const h = createHarness();
    const states: string[] = [];
    h.recorder.subscribe({ onState: (s) => states.push(s.status) });
    const port = await startRecording(h);
    const events = port.events();
    expect(shape(events)).toEqual(["meta", "full", "recording-start", "page"]);
    expect(customPayload(events, "recording-start")).toEqual({
      name: "請假流程",
      project: "人資系統",
      resumed: false,
      rrwebVersion: RRWEB_VERSION,
      maskInputs: true,
    });
    expect(customPayload(events, "page")).toEqual({
      url: "https://a.example.com/",
      title: "首頁",
      page: "首頁",
      feature: "a.example.com",
      role: NOT_RECORDED,
    });
    expect(h.rrweb.options?.maskAllInputs).toBe(true);
    expect(h.frames.starts).toEqual([true]);
    expect(states).toEqual(["idle", "recording"]);
    expect(h.recorder.recording).toBe(true);
  });

  it("session 有角色：recording-start 加 role，自動 page 的 role 預設用它", async () => {
    const h = createHarness();
    h.recorder.handleConnectCommand();
    const port = h.port();
    port.reply({ type: "record", session: { ...session, role: "主管" }, resumed: false });
    await tick(h, 60);
    const events = port.events();
    expect(customPayload(events, "recording-start")).toEqual({
      name: "請假流程",
      project: "人資系統",
      resumed: false,
      rrwebVersion: RRWEB_VERSION,
      maskInputs: true,
      role: "主管",
    });
    expect(customPayload(events, "page")).toMatchObject({ feature: "a.example.com", role: "主管" });
    h.page.navigate("https://other.example.com/x", "別站");
    await tick(h, 400);
    expect(customPayload(port.events(), "page", 1)).toMatchObject({ feature: "other.example.com", role: "主管" });
  });

  it("換頁、換網域、重新整理接續錄製：每段 recording-start 都帶同一個角色", async () => {
    const area = new MemoryArea();
    const all: eventWithTime[] = [];
    const urls = [
      ["https://hr.example.com/", "首頁"],
      ["https://sso.example.com/login", "登入"],
      ["https://sso.example.com/login", "登入"],
    ] as const;
    const withRole = { ...session, role: "員工" };
    for (const [i, [url, title]] of urls.entries()) {
      const h = createHarness(area);
      h.page.snapshot = { url, title };
      if (i === 0) h.recorder.handleConnectCommand();
      else await h.recorder.init();
      const port = h.port();
      port.reply({ type: "record", session: withRole, resumed: i > 0 });
      await tick(h, 60);
      area.data[CURRENT] = { id: "rec-1" };
      h.recorder.handlePageHide();
      all.push(...port.events());
    }
    const starts = all.filter((e) => e.type === 5 && (e.data as { tag: string }).tag === "recording-start");
    expect(starts.map((e) => (e.data as { payload: Record<string, unknown> }).payload)).toEqual([
      expect.objectContaining({ resumed: false, role: "員工" }),
      expect.objectContaining({ resumed: true, role: "員工" }),
      expect.objectContaining({ resumed: true, role: "員工" }),
    ]);
    const pageRoles = all
      .filter((e) => e.type === 5 && (e.data as { tag: string }).tag === "page")
      .map((e) => (e.data as { payload: { role: string } }).payload.role);
    expect(pageRoles).toEqual(["員工", "員工", "員工"]);
  });

  it("SPA 換頁和標題改變寫 page；沿用同網域網頁送來的 feature／role", async () => {
    const h = createHarness();
    const port = await startRecording(h);
    await h.recorder.pageContext.update("https://a.example.com/", { feature: "LV-01", role: "員工" });
    h.page.navigate("https://a.example.com/leave", "請假");
    await tick(h, 400);
    h.page.navigate("https://a.example.com/leave#step2");
    await tick(h, 400);
    h.page.navigate("https://other.example.com/x", "別站");
    await tick(h, 400);
    const pages = port.events().filter((e) => e.type === 5 && (e.data as { tag: string }).tag === "page");
    expect(pages.map((e) => (e.data as { payload: Record<string, string> }).payload)).toEqual([
      expect.objectContaining({ url: "https://a.example.com/", feature: "a.example.com" }),
      expect.objectContaining({ url: "https://a.example.com/leave", page: "請假", feature: "LV-01", role: "員工" }),
      expect.objectContaining({ url: "https://a.example.com/leave#step2", page: "請假", feature: "LV-01" }),
      expect.objectContaining({ url: "https://other.example.com/x", feature: "other.example.com", role: NOT_RECORDED }),
    ]);
  });

  it("addCustomEvent（橋接用）只在錄製中寫", async () => {
    const h = createHarness();
    expect(h.recorder.addCustomEvent("action", { label: "送出" })).toBe(false);
    const port = await startRecording(h);
    expect(h.recorder.addCustomEvent("action", { label: "送出" })).toBe(true);
    await tick(h, 60);
    expect(shape(port.events()).at(-1)).toBe("action");
  });

  it("pause：停 rrweb、送完事件才回 ack；record（resumed）重新開始一段", async () => {
    const h = createHarness();
    const port = await startRecording(h);
    h.rrweb.interact();
    port.reply({ type: "pause", requestId: "r1" });
    await tick(h);
    const ackIndex = port.sent.findIndex((m) => m.type === "ack");
    expect(port.sent[ackIndex]).toEqual({ type: "ack", requestId: "r1" });
    expect(shape(port.sent.slice(0, ackIndex).flatMap((m) => (m.type === "events" ? m.events : []))).at(-1)).toBe("inc");
    expect(h.recorder.current.status).toBe("paused");
    expect(h.recorder.recording).toBe(false);
    expect(h.recorder.addCustomEvent("action", { label: "x" })).toBe(false);
    expect(h.frames.stops).toBeGreaterThan(0);

    port.reply({ type: "record", session, resumed: true });
    await tick(h, 60);
    const events = port.events();
    expect(shape(events).slice(-4)).toEqual(["meta", "full", "recording-start", "page"]);
    expect(customPayload(events, "recording-start", 1)?.resumed).toBe(true);
  });

  it("stop：寫 recording-stop、送完、回 ack；saved 後回到待命並清掉暫存", async () => {
    const h = createHarness();
    const saved: unknown[] = [];
    h.recorder.subscribe({ onSaved: (n) => saved.push(n) });
    const port = await startRecording(h);
    h.area.data[`${PENDING_EVENTS_PREFIX}x`] = { recordingId: "rec-1", events: [] };
    port.reply({ type: "stop", requestId: "r2" });
    await tick(h);
    const ackIndex = port.sent.findIndex((m) => m.type === "ack");
    const before = port.sent.slice(0, ackIndex).flatMap((m) => (m.type === "events" ? m.events : []));
    expect(shape(before).at(-1)).toBe("recording-stop");
    expect(customPayload(before, "recording-stop")).toEqual({ name: "請假流程" });
    expect(h.recorder.current.status).toBe("stopping");

    port.reply({ type: "saved", recordingId: "rec-1", name: "請假流程", saved: true });
    port.drop();
    await tick(h, 100);
    expect(saved).toEqual([{ recordingId: "rec-1", name: "請假流程", saved: true }]);
    expect(h.recorder.current).toEqual({ status: "idle", session: null });
    expect(h.ports).toHaveLength(1);
    expect(Object.keys(h.area.data).some((k) => k.startsWith(PENDING_EVENTS_PREFIX))).toBe(false);
  });

  it("discarded（取消錄製，任務 20）：停 rrweb 和子 frame、丟掉沒送出與暫存的事件、回到待命、不重新連線", async () => {
    const h = createHarness();
    const discarded: unknown[] = [];
    const saved: unknown[] = [];
    h.recorder.subscribe({ onDiscarded: (n) => discarded.push(n), onSaved: (n) => saved.push(n) });
    const port = await startRecording(h);
    h.area.data[`${PENDING_EVENTS_PREFIX}x`] = { recordingId: "rec-1", events: [] };
    h.area.data[PAGE_CONTEXT_KEY] = { recordingId: "rec-1", hosts: {} };
    const stopsBefore = h.frames.stops;
    // 還在 outbox、沒送出的操作
    h.rrweb.interact();
    const sentBefore = port.events().length;

    port.reply({ type: "discarded", recordingId: "rec-1" });
    port.drop();
    await tick(h, 200);

    expect(discarded).toEqual([{ recordingId: "rec-1" }]);
    expect(saved).toEqual([]);
    expect(h.recorder.current).toEqual({ status: "idle", session: null });
    expect(h.recorder.recording).toBe(false);
    expect(h.frames.stops).toBeGreaterThan(stopsBefore);
    // 之後的操作不會再送出，也不會重新連線
    h.rrweb.interact();
    h.page.navigate("https://a.example.com/next", "下一頁");
    await tick(h, 1000);
    expect(port.events()).toHaveLength(sentBefore);
    expect(h.ports).toHaveLength(1);
    expect(h.page.watching).toBe(0);
    expect(Object.keys(h.area.data).some((k) => k.startsWith(PENDING_EVENTS_PREFIX))).toBe(false);
    expect(PAGE_CONTEXT_KEY in h.area.data).toBe(false);
    // 換頁時也不會把這段的事件暫存下來
    h.recorder.handlePageHide();
    expect(Object.keys(h.area.data).some((k) => k.startsWith(PENDING_EVENTS_PREFIX))).toBe(false);
  });

  it("暫停中（standby）收到 discarded 也回到待命", async () => {
    const area = new MemoryArea();
    area.data[CURRENT] = { id: "rec-1" };
    const h = createHarness(area);
    await h.recorder.init();
    h.port().reply({ type: "standby", session });
    await tick(h);
    h.port().reply({ type: "discarded", recordingId: "rec-1" });
    await tick(h, 200);
    expect(h.recorder.current.status).toBe("idle");
    expect(h.rrweb.starts).toBe(0);
    expect(h.ports).toHaveLength(1);
  });

  it("standby（暫停中重新載入）：不錄，等 record", async () => {
    const area = new MemoryArea();
    area.data[CURRENT] = { id: "rec-1" };
    const h = createHarness(area);
    await h.recorder.init();
    h.port().reply({ type: "standby", session });
    await tick(h);
    expect(h.rrweb.starts).toBe(0);
    expect(h.recorder.current.status).toBe("paused");
  });

  it("service worker 休眠斷線：用同一個 recordingId 重新連線，continue 後補送，不產生新快照", async () => {
    const h = createHarness();
    const first = await startRecording(h);
    first.drop();
    h.rrweb.interact();
    h.rrweb.interact();
    await tick(h, 20);
    expect(h.ports).toHaveLength(2);
    const second = h.port();
    expect(second.sent).toEqual([{ type: "hello", recordingId: "rec-1", url: "https://a.example.com/" }]);
    second.reply({ type: "continue", session });
    await tick(h, 60);
    expect(shape(second.events())).toEqual(["inc", "inc"]);
    expect(h.rrweb.starts).toBe(1);
    h.rrweb.interact();
    await tick(h, 60);
    expect(shape(second.events())).toEqual(["inc", "inc", "inc"]);
  });

  it("重新連線失敗（擴充功能被重新載入）：停掉 rrweb、回到待命", async () => {
    const h = createHarness();
    const port = await startRecording(h);
    h.control.failConnect = true;
    port.drop();
    await tick(h, 20);
    expect(h.rrweb.options).toBeNull();
    expect(h.recorder.current.status).toBe("idle");
    expect(h.frames.stops).toBeGreaterThan(0);
  });

  it("換頁：pagehide 時連線不在就暫存；下一頁的 record 先補送再產生新快照（resumed）", async () => {
    const page1 = createHarness();
    const port1 = await startRecording(page1);
    page1.rrweb.interact();
    await tick(page1, 60);
    port1.drop(); // service worker 休眠
    page1.rrweb.interact();
    page1.rrweb.interact();
    page1.recorder.handlePageHide();
    await tick(page1, 100);
    expect(page1.ports).toHaveLength(1); // pagehide 後不再重新連線
    expect(page1.rrweb.options).toBeNull();

    page1.area.data[CURRENT] = { id: "rec-1" };
    const page2 = createHarness(page1.area);
    page2.page.snapshot = { url: "https://sso.example.com/login", title: "登入" };
    await page2.recorder.init();
    const port2 = page2.port();
    port2.reply({ type: "record", session, resumed: true });
    await tick(page2, 60);
    expect(shape(port2.events())).toEqual(["inc", "inc", "meta", "full", "recording-start", "page"]);
    expect(customPayload(port2.events(), "recording-start")?.resumed).toBe(true);
    expect(customPayload(port2.events(), "page")).toMatchObject({ feature: "sso.example.com" });
    expect(Object.keys(page1.area.data).some((k) => k.startsWith(PENDING_EVENTS_PREFIX))).toBe(false);
  });

  it("換頁兩次（含換網域）再停止：三次完整快照，自訂事件順序正確", async () => {
    const area = new MemoryArea();
    const all: eventWithTime[] = [];
    const urls = [
      ["https://hr.example.com/", "首頁"],
      ["https://sso.example.com/login", "登入"],
      ["https://hr.example.com/review", "年度考核"],
    ] as const;
    for (const [i, [url, title]] of urls.entries()) {
      const h = createHarness(area);
      h.page.snapshot = { url, title };
      if (i === 0) h.recorder.handleConnectCommand();
      else await h.recorder.init();
      const port = h.port();
      port.reply({ type: "record", session, resumed: i > 0 });
      await tick(h, 60);
      area.data[CURRENT] = { id: "rec-1" };
      h.rrweb.interact();
      if (i === urls.length - 1) {
        port.reply({ type: "stop", requestId: "s" });
        await tick(h);
      } else {
        h.recorder.handlePageHide();
      }
      all.push(...port.events());
    }
    expect(all.filter((e) => e.type === 2)).toHaveLength(3);
    expect(shape(all).filter((s) => s !== "inc" && s !== "meta" && s !== "full")).toEqual([
      "recording-start",
      "page",
      "recording-start",
      "page",
      "recording-start",
      "page",
      "recording-stop",
    ]);
    const route = toRoute(all);
    expect(route.stations.map((s) => s.host)).toEqual(["hr.example.com", "sso.example.com", "hr.example.com"]);
  });

  it("從 bfcache 回來時重新連線，產生新的完整快照", async () => {
    const h = createHarness();
    await startRecording(h);
    h.recorder.handlePageHide();
    h.recorder.handlePageShow(true);
    expect(h.ports).toHaveLength(2);
    expect(h.port().sent[0]).toEqual({ type: "hello", recordingId: null, url: "https://a.example.com/" });
  });

  it("dispose（content script 失效）停掉 rrweb 和子 frame", async () => {
    const h = createHarness();
    await startRecording(h);
    h.recorder.dispose();
    expect(h.rrweb.options).toBeNull();
    expect(h.recorder.current.status).toBe("idle");
  });
});

// ─── 子 frame ─────────────────────────────────────────────────────

class FakeWindow implements MessageTarget {
  received: unknown[] = [];
  listeners = new Set<(data: unknown, source: unknown) => void>();
  children: FakeWindow[] = [];
  constructor(public parent: FakeWindow | null = null) {
    parent?.children.push(this);
  }
  postMessage(message: unknown): void {
    this.received.push(message);
  }
  /** 模擬 window 收到 message（source 是送出的 window） */
  deliver(data: unknown, source: unknown): void {
    for (const listener of this.listeners) listener(data, source);
  }
  env(): FrameEnv {
    return {
      listen: (callback) => {
        this.listeners.add(callback);
        return () => this.listeners.delete(callback);
      },
      parent: this.parent,
      children: () => this.children,
    };
  }
}

describe("frames", () => {
  it("isFrameMessage 只接受 StepTrace 的訊息", () => {
    expect(isFrameMessage({ source: FRAME_MESSAGE_SOURCE, type: "query" })).toBe(true);
    expect(isFrameMessage({ source: FRAME_MESSAGE_SOURCE, type: "start", token: "t" })).toBe(false);
    expect(isFrameMessage({ source: "rrweb-recorder", type: "query" })).toBe(false);
    expect(isFrameMessage("x")).toBe(false);
  });

  it("頂層開始時寫 token 並通知子 frame；只回答直接子 frame 的 query；停止時清掉 token", async () => {
    const area = new MemoryArea();
    const top = new FakeWindow();
    const child = new FakeWindow(top);
    const stranger = new FakeWindow();
    const coordinator = new TopFrameCoordinator(top.env(), area, () => "token-1");
    await coordinator.start(true);
    expect(area.data[FRAME_TOKEN_KEY]).toBe("token-1");
    expect(child.received).toEqual([{ source: FRAME_MESSAGE_SOURCE, type: "start", token: "token-1", maskInputs: true }]);

    top.deliver({ source: FRAME_MESSAGE_SOURCE, type: "query" }, stranger);
    expect(stranger.received).toEqual([]);
    top.deliver({ source: FRAME_MESSAGE_SOURCE, type: "query" }, child);
    expect(child.received).toHaveLength(2);

    coordinator.stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(child.received.at(-1)).toEqual({ source: FRAME_MESSAGE_SOURCE, type: "stop" });
    expect(area.data[FRAME_TOKEN_KEY]).toBeUndefined();
  });

  it("子 frame：token 正確才開始 rrweb，並往下傳；收到 stop 就停", async () => {
    const area = new MemoryArea();
    area.data[FRAME_TOKEN_KEY] = "token-1";
    const top = new FakeWindow();
    const frame = new FakeWindow(top);
    const grandchild = new FakeWindow(frame);
    const rrweb = new FakeRrweb();
    const recorder = new ChildFrameRecorder(frame.env(), new RrwebRecorder(rrweb), area);
    recorder.init();
    expect(top.received).toEqual([{ source: FRAME_MESSAGE_SOURCE, type: "query" }]);

    // 網頁偽造的 token
    frame.deliver({ source: FRAME_MESSAGE_SOURCE, type: "start", token: "forged", maskInputs: false }, top);
    await recorder.idle();
    expect(rrweb.starts).toBe(0);
    // 不是父 frame 送來的
    frame.deliver({ source: FRAME_MESSAGE_SOURCE, type: "start", token: "token-1", maskInputs: false }, grandchild);
    await recorder.idle();
    expect(rrweb.starts).toBe(0);

    frame.deliver({ source: FRAME_MESSAGE_SOURCE, type: "start", token: "token-1", maskInputs: false }, top);
    await recorder.idle();
    expect(rrweb.starts).toBe(1);
    expect(rrweb.options?.recordCrossOriginIframes).toBe(true);
    expect(rrweb.options?.maskAllInputs).toBeUndefined();
    expect(grandchild.received).toEqual([
      { source: FRAME_MESSAGE_SOURCE, type: "start", token: "token-1", maskInputs: false },
    ]);
    // 同一個 token 重複送（query 的回覆和廣播）不重新開始
    frame.deliver({ source: FRAME_MESSAGE_SOURCE, type: "start", token: "token-1", maskInputs: false }, top);
    await recorder.idle();
    expect(rrweb.starts).toBe(1);

    frame.deliver({ source: FRAME_MESSAGE_SOURCE, type: "stop" }, top);
    await recorder.idle();
    expect(rrweb.options).toBeNull();
    expect(grandchild.received.at(-1)).toEqual({ source: FRAME_MESSAGE_SOURCE, type: "stop" });
  });

  it("FrameRelay 沒在錄時不回答 query", () => {
    const top = new FakeWindow();
    const child = new FakeWindow(top);
    const relay = new FrameRelay(top.env());
    relay.listen();
    top.deliver({ source: FRAME_MESSAGE_SOURCE, type: "query" }, child);
    expect(child.received).toEqual([]);
  });
});
