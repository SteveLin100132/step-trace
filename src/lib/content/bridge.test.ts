import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BRIDGE_PAYLOAD_LIMIT, NOT_RECORDED, toMarkers, toRoute, type eventWithTime } from "@/lib/recording";
import {
  applyBridgeEvent,
  listenPageBridge,
  PageBridge,
  parseBridgeMessage,
  serializedSize,
  STARTUP_BUFFER_LIMIT,
  type BridgeEvent,
  type BridgeRecorder,
} from "./bridge";
import type { SegmentHooks } from "./controller";
import { createHarness, MemoryArea, session, shape, type Harness } from "./test-helpers";

const msg = (tag: unknown, payload?: unknown) => ({ source: "rrweb-recorder", tag, payload });

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ─── 驗證 ─────────────────────────────────────────────────────────

describe("parseBridgeMessage：合法的訊息", () => {
  it("五種 tag", () => {
    expect(parseBridgeMessage(msg("role", { from: "員工", to: "主管" }))).toEqual({
      tag: "role",
      payload: { from: "員工", to: "主管" },
    });
    expect(parseBridgeMessage(msg("scenario", { label: "請假三天" }))).toEqual({
      tag: "scenario",
      payload: { label: "請假三天" },
    });
    expect(parseBridgeMessage(msg("action", { label: "送出申請" }))).toEqual({
      tag: "action",
      payload: { label: "送出申請" },
    });
    expect(parseBridgeMessage(msg("reset", {}))).toEqual({ tag: "reset", payload: {} });
    expect(parseBridgeMessage(msg("page", { feature: "LV-01", role: "員工", page: "請假單" }))).toEqual({
      tag: "page",
      payload: { feature: "LV-01", role: "員工", page: "請假單" },
    });
  });

  it("reset 可以不帶 payload；page 的 denied 可以是布林值", () => {
    expect(parseBridgeMessage({ source: "rrweb-recorder", tag: "reset" })).toEqual({ tag: "reset", payload: {} });
    expect(parseBridgeMessage(msg("page", { feature: "f", role: "r", page: "p", denied: true }))?.payload).toEqual({
      feature: "f",
      role: "r",
      page: "p",
      denied: true,
    });
  });

  it("其他欄位照原樣保留（參考實作的 wireframe 每個事件都帶 role、feature、page，scenario／action 帶 id）", () => {
    expect(
      parseBridgeMessage(msg("action", { role: "員工", feature: "LV-01", page: "請假單", id: "submit", label: "送出" })),
    ).toEqual({
      tag: "action",
      payload: { role: "員工", feature: "LV-01", page: "請假單", id: "submit", label: "送出" },
    });
    expect(
      parseBridgeMessage(msg("role", { role: "主管", feature: "LV-01", page: "請假單", from: "員工", to: "主管" }))
        ?.payload,
    ).toMatchObject({ role: "主管", from: "員工", to: "主管" });
    expect(parseBridgeMessage(msg("reset", { role: "員工", feature: "LV-01", page: "請假單" }))?.payload).toEqual({
      role: "員工",
      feature: "LV-01",
      page: "請假單",
    });
  });

  it("空字串也是字串", () => {
    expect(parseBridgeMessage(msg("action", { label: "" }))).not.toBeNull();
  });

  it("page 的 url、title 由擴充功能補，網頁送的丟掉", () => {
    expect(
      parseBridgeMessage(msg("page", { feature: "f", role: "r", page: "p", url: "https://evil/", title: "假" }))?.payload,
    ).toEqual({ feature: "f", role: "r", page: "p" });
  });

  it("轉成 JSON 再讀回來：undefined 欄位去掉、Date 變字串", () => {
    const payload = parseBridgeMessage(msg("action", { label: "x", extra: undefined, at: new Date(0) }))?.payload;
    expect(payload).toEqual({ label: "x", at: "1970-01-01T00:00:00.000Z" });
    expect(payload && "extra" in payload).toBe(false);
  });

  it("剛好 10 KB 可以", () => {
    const base = serializedSize({ label: "" }) ?? 0;
    const payload = { label: "a".repeat(BRIDGE_PAYLOAD_LIMIT - base) };
    expect(serializedSize(payload)).toBe(BRIDGE_PAYLOAD_LIMIT);
    expect(parseBridgeMessage(msg("action", payload))).not.toBeNull();
  });
});

describe("parseBridgeMessage：不合法的訊息直接忽略", () => {
  it.each<[string, unknown]>([
    ["不是物件", "hello"],
    ["null", null],
    ["陣列", [1, 2]],
    ["source 不對", { source: "other", tag: "action", payload: { label: "x" } }],
    ["沒有 source", { tag: "action", payload: { label: "x" } }],
    ["rrweb 跨網域 iframe 的訊息", { type: "rrweb", event: {}, origin: "https://x" }],
    ["子 frame 控制訊息", { source: "steptrace-frame", type: "start", token: "t" }],
  ])("%s", (_name, data) => {
    expect(parseBridgeMessage(data)).toBeNull();
  });

  it.each<[string, unknown]>([
    ["recording-start 只由擴充功能寫", "recording-start"],
    ["recording-stop 只由擴充功能寫", "recording-stop"],
    ["不認識的 tag", "click"],
    ["大小寫不同", "Action"],
    ["tag 不是字串", 1],
    ["沒有 tag", undefined],
  ])("tag 不在白名單：%s", (_name, tag) => {
    expect(parseBridgeMessage(msg(tag, { label: "x", name: "x", resumed: true, rrwebVersion: "2.2.2" }))).toBeNull();
  });

  it.each<[string, unknown, unknown]>([
    ["role 少了 to", "role", { from: "員工" }],
    ["role 的 from 不是字串", "role", { from: 1, to: "主管" }],
    ["scenario 沒有 label", "scenario", {}],
    ["scenario 的 label 是 null", "scenario", { label: null }],
    ["action 的 label 是數字", "action", { label: 3 }],
    ["action 沒有 payload", "action", undefined],
    ["page 少了 page", "page", { feature: "f", role: "r" }],
    ["page 少了 role", "page", { feature: "f", page: "p" }],
    ["page 的 feature 是數字", "page", { feature: 1, role: "r", page: "p" }],
    ["page 的 denied 不是布林值", "page", { feature: "f", role: "r", page: "p", denied: "yes" }],
    ["payload 是陣列", "action", ["送出"]],
    ["payload 是字串", "action", "送出"],
    ["reset 的 payload 是字串", "reset", "x"],
    ["reset 的 payload 是 null", "reset", null],
  ])("欄位型別不對：%s", (_name, tag, payload) => {
    expect(parseBridgeMessage(msg(tag, payload))).toBeNull();
  });

  it("序列化超過 10 KB（以 UTF-8 位元組計算）", () => {
    const base = serializedSize({ label: "" }) ?? 0;
    expect(parseBridgeMessage(msg("action", { label: "a".repeat(BRIDGE_PAYLOAD_LIMIT - base + 1) }))).toBeNull();
    // 中文一個字 3 個位元組：3500 字只有 3500 個字元，但超過 10 KB
    expect(parseBridgeMessage(msg("action", { label: "送".repeat(3500) }))).toBeNull();
    // 其他欄位也算
    expect(parseBridgeMessage(msg("action", { label: "x", blob: "a".repeat(BRIDGE_PAYLOAD_LIMIT) }))).toBeNull();
  });

  it("不能序列化（BigInt）", () => {
    expect(parseBridgeMessage(msg("action", { label: "x", n: BigInt(1) }))).toBeNull();
  });
});

// ─── 寫進錄製（假的 recorder） ─────────────────────────────────────

class FakeBridgeRecorder implements BridgeRecorder {
  recording = true;
  starting = false;
  hooks: SegmentHooks = {};
  setSegmentHooks(hooks: SegmentHooks): void {
    this.hooks = hooks;
  }
  written: Array<{ tag: string; payload: unknown }> = [];
  updates: Array<{ url: string; patch: unknown }> = [];
  addCustomEvent(tag: string, payload: unknown): boolean {
    if (!this.recording) return false;
    this.written.push({ tag, payload });
    return true;
  }
  addBridgePage(payload: unknown): boolean {
    return this.addCustomEvent("page", payload);
  }
  pageContext = {
    update: async (url: string, patch: unknown) => void this.updates.push({ url, patch }),
  };
}

const here = { url: "https://hr.example.com/leave", title: " 請假單 " };
const parse = (tag: string, payload?: unknown) => parseBridgeMessage(msg(tag, payload)) as BridgeEvent;

describe("applyBridgeEvent", () => {
  it("page 補上 url、title（去掉前後空白），並更新同網域的 feature／role", () => {
    const r = new FakeBridgeRecorder();
    expect(applyBridgeEvent(r, parse("page", { feature: "LV-01", role: "員工", page: "請假單" }), here)).toBe(true);
    expect(r.written).toEqual([
      {
        tag: "page",
        payload: { feature: "LV-01", role: "員工", page: "請假單", url: here.url, title: "請假單" },
      },
    ]);
    expect(r.updates).toEqual([{ url: here.url, patch: { feature: "LV-01", role: "員工" } }]);
  });

  it("role 的 to 更新同網域的 role", () => {
    const r = new FakeBridgeRecorder();
    applyBridgeEvent(r, parse("role", { from: "員工", to: "主管" }), here);
    expect(r.written).toEqual([{ tag: "role", payload: { from: "員工", to: "主管" } }]);
    expect(r.updates).toEqual([{ url: here.url, patch: { role: "主管" } }]);
  });

  it("scenario、action、reset 不更新 feature／role", () => {
    const r = new FakeBridgeRecorder();
    applyBridgeEvent(r, parse("scenario", { label: "s" }), here);
    applyBridgeEvent(r, parse("action", { label: "a" }), here);
    applyBridgeEvent(r, parse("reset"), here);
    expect(r.written.map((w) => w.tag)).toEqual(["scenario", "action", "reset"]);
    expect(r.updates).toEqual([]);
  });

  it("沒在錄製：不寫、也不更新 feature／role", () => {
    const r = new FakeBridgeRecorder();
    r.recording = false;
    expect(applyBridgeEvent(r, parse("page", { feature: "f", role: "r", page: "p" }), here)).toBe(false);
    expect(applyBridgeEvent(r, parse("role", { from: "a", to: "b" }), here)).toBe(false);
    expect(r.written).toEqual([]);
    expect(r.updates).toEqual([]);
  });
});

describe("listenPageBridge", () => {
  function setup() {
    const win = {} as Window;
    let handler: (event: Event) => void = () => undefined;
    const r = new FakeBridgeRecorder();
    listenPageBridge(win, r, () => here, (_target, _type, h) => (handler = h));
    const post = (data: unknown, source: unknown = win) => handler({ data, source } as unknown as Event);
    return { win, r, post };
  }

  it("同一個頁面送的才處理", () => {
    const t = setup();
    t.post(msg("action", { label: "送出" }));
    t.post(msg("action", { label: "iframe 送的" }), {} as Window);
    t.post(msg("action", { label: "沒有 source" }), null);
    expect(t.r.written).toEqual([{ tag: "action", payload: { label: "送出" } }]);
  });

  it("不合法的訊息不寫", () => {
    const t = setup();
    t.post(msg("recording-stop", { name: "x" }));
    t.post(msg("action", { label: 1 }));
    t.post("hello");
    expect(t.r.written).toEqual([]);
  });
});

// ─── 和 ContentRecorder 一起：網頁送的 page 與自動偵測的 page 合併 ────────

async function tick(h: Harness, ms = 0): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await h.recorder.settled();
  await vi.advanceTimersByTimeAsync(0);
}

async function startRecording(h: Harness, role?: string) {
  h.recorder.handleConnectCommand();
  const port = h.port();
  port.reply({ type: "record", session: role ? { ...session, role } : session, resumed: false });
  await tick(h, 60);
  return port;
}

const custom = (events: eventWithTime[]) =>
  events
    .filter((e) => e.type === 5)
    .map((e) => e.data as { tag: string; payload: Record<string, unknown> });

const pages = (events: eventWithTime[]) => custom(events).filter((d) => d.tag === "page").map((d) => d.payload);

function bridge(h: Harness, tag: string, payload?: unknown): boolean {
  return applyBridgeEvent(h.recorder, parse(tag, payload), h.page.snapshot);
}

describe("網頁送的 page 與自動偵測的 page", () => {
  it("SPA 先換網址、馬上送 page：自動偵測不再寫，只有網頁那一筆", async () => {
    const h = createHarness();
    const port = await startRecording(h);
    h.page.navigate("https://a.example.com/leave", "請假");
    await tick(h, 50);
    bridge(h, "page", { feature: "LV-01", role: "員工", page: "請假單" });
    await tick(h, 400);
    expect(pages(port.events())).toEqual([
      expect.objectContaining({ url: "https://a.example.com/", feature: "a.example.com" }),
      { feature: "LV-01", role: "員工", page: "請假單", url: "https://a.example.com/leave", title: "請假" },
    ]);
  });

  it("先送 page、稍後才改標題（300 ms 內）：不再寫", async () => {
    const h = createHarness();
    const port = await startRecording(h);
    h.page.snapshot = { url: "https://a.example.com/leave", title: "載入中" };
    bridge(h, "page", { feature: "LV-01", role: "員工", page: "請假單" });
    await tick(h, 200);
    h.page.navigate("https://a.example.com/leave", "請假");
    await tick(h, 400);
    expect(pages(port.events())).toHaveLength(2);
    expect(pages(port.events())[1]).toMatchObject({ page: "請假單", title: "載入中" });
  });

  it("自動寫入的 page 已經寫出後網頁才送：照常寫，toMarkers／toRoute 依 feature＋page＋url 判斷", async () => {
    const h = createHarness();
    const port = await startRecording(h);
    h.page.navigate("https://a.example.com/leave", "請假");
    await tick(h, 400);
    bridge(h, "page", { feature: "LV-01", role: "員工", page: "請假單" });
    // 同一頁又送一次同樣的 page（例如切換角色時記目前位置）
    bridge(h, "page", { feature: "LV-01", role: "主管", page: "請假單" });
    await tick(h, 400);
    const events = port.events();
    expect(pages(events).map((p) => p.feature)).toEqual(["a.example.com", "a.example.com", "LV-01", "LV-01"]);
    expect(toMarkers(events).filter((m) => m.tag === "page")).toHaveLength(3);
    expect(toRoute(events).stations.map((s) => s.title)).toEqual(["首頁", "請假", "請假單"]);
  });

  it("超過 300 ms 後的換頁照常寫，沿用網頁送的 feature／role", async () => {
    const h = createHarness();
    const port = await startRecording(h);
    bridge(h, "page", { feature: "LV-01", role: "員工", page: "首頁" });
    await tick(h, 500);
    h.page.navigate("https://a.example.com/", "首頁（2）");
    await tick(h, 400);
    h.page.navigate("https://a.example.com/list", "清單");
    await tick(h, 400);
    expect(pages(port.events()).slice(1)).toEqual([
      expect.objectContaining({ feature: "LV-01", page: "首頁", url: "https://a.example.com/" }),
      expect.objectContaining({ feature: "LV-01", role: "員工", title: "首頁（2）", url: "https://a.example.com/" }),
      expect.objectContaining({ feature: "LV-01", role: "員工", page: "清單" }),
    ]);
  });

  it("送 page 之後 300 ms 內換到別的網址：照常寫", async () => {
    const h = createHarness();
    const port = await startRecording(h);
    bridge(h, "page", { feature: "LV-01", role: "員工", page: "首頁" });
    h.page.navigate("https://a.example.com/other", "別頁");
    await tick(h, 400);
    expect(pages(port.events()).map((p) => p.url)).toEqual([
      "https://a.example.com/",
      "https://a.example.com/",
      "https://a.example.com/other",
    ]);
  });

  it("role 的 to 給之後自動寫的 page 沿用", async () => {
    const h = createHarness();
    const port = await startRecording(h);
    bridge(h, "role", { from: "員工", to: "主管" });
    h.page.navigate("https://a.example.com/approve", "簽核");
    await tick(h, 400);
    expect(pages(port.events()).at(-1)).toMatchObject({ feature: "a.example.com", role: "主管" });
  });

  it("使用者填了角色：網頁送的角色優先，之後同網域沿用網頁的值，別的網域用使用者填的", async () => {
    const h = createHarness();
    const port = await startRecording(h, "員工");
    h.page.navigate("https://a.example.com/leave", "請假");
    await tick(h, 400);
    bridge(h, "page", { feature: "LV-01", role: "主管", page: "簽核" });
    h.page.navigate("https://a.example.com/approve", "簽核清單");
    await tick(h, 400);
    bridge(h, "role", { from: "主管", to: "人資" });
    h.page.navigate("https://a.example.com/hr", "人資");
    await tick(h, 400);
    h.page.navigate("https://b.example.com/", "別站");
    await tick(h, 400);
    expect(pages(port.events()).map((p) => [p.url, p.role])).toEqual([
      ["https://a.example.com/", "員工"],
      ["https://a.example.com/leave", "員工"],
      ["https://a.example.com/leave", "主管"],
      ["https://a.example.com/approve", "主管"],
      ["https://a.example.com/hr", "人資"],
      ["https://b.example.com/", "員工"],
    ]);
    expect(custom(port.events())[0]).toMatchObject({ tag: "recording-start", payload: { role: "員工" } });
  });

  it("依序送五種事件：寫進錄製、計時點正確", async () => {
    const h = createHarness();
    const port = await startRecording(h);
    bridge(h, "role", { from: "員工", to: "主管" });
    bridge(h, "scenario", { label: "請假三天" });
    bridge(h, "action", { label: "送出申請" });
    bridge(h, "reset");
    bridge(h, "page", { feature: "LV-01", role: "主管", page: "簽核", denied: true });
    await tick(h, 400);
    const events = port.events();
    expect(shape(events)).toEqual(["meta", "full", "recording-start", "page", "role", "scenario", "action", "reset", "page"]);
    expect(toMarkers(events).map((m) => m.text)).toEqual([
      "開始錄製",
      "頁面：首頁",
      "切換角色：員工 → 主管",
      "情境：請假三天",
      "動作：送出申請",
      "重設資料",
      "頁面：簽核（沒有權限）",
    ]);
    const route = toRoute(events);
    expect(route.stations.map((s) => [s.title, s.feature, s.role, s.denied])).toEqual([
      ["首頁", "a.example.com", NOT_RECORDED, false],
      ["簽核", "LV-01", "主管", true],
    ]);
    expect(route.stations[0]?.events.map((m) => m.tag)).toEqual(["role", "scenario", "action", "reset"]);
  });

  it("暫停中、待命時忽略", async () => {
    const h = createHarness();
    expect(bridge(h, "action", { label: "待命" })).toBe(false);
    const port = await startRecording(h);
    port.reply({ type: "pause", requestId: "r1" });
    await tick(h);
    expect(bridge(h, "action", { label: "暫停" })).toBe(false);
    expect(bridge(h, "page", { feature: "X", role: "Y", page: "Z" })).toBe(false);
    expect(h.recorder.pageContext.get(h.page.snapshot.url)).toBeUndefined();
    expect(custom(port.events()).map((d) => d.tag)).toEqual(["recording-start", "page"]);
  });
});

// ─── 載入時的暫存 ─────────────────────────────────────────────────

const CURRENT = "steptrace:current-recording";

/** 錄製中重新載入頁面：storage 有錄製中的狀態，新的 content script 會連線，等 record */
function reloadedPage(area = new MemoryArea()) {
  area.data[CURRENT] = { id: "rec-1" };
  const h = createHarness(area);
  const bridge = new PageBridge(h.recorder, () => h.page.snapshot);
  const send = (tag: string, payload?: unknown) => bridge.handle(parse(tag, payload));
  return { h, bridge, send };
}

describe("載入時網頁送的事件：確認錄製後補寫", () => {
  it("讀 storage 時、連線後還沒收到 record：暫存；record 後接在 recording-start 後面，不寫自動的 page", async () => {
    const { h, bridge, send } = reloadedPage();
    const init = h.recorder.init();
    expect(h.recorder.starting).toBe(true);
    expect(send("page", { feature: "HR-HOME", role: "員工", page: "人資首頁" })).toBe(true);
    await init;
    expect(h.ports).toHaveLength(1);
    expect(send("action", { label: "載入後" })).toBe(true);
    expect(bridge.buffered).toBe(2);

    h.port().reply({ type: "record", session, resumed: true });
    await tick(h, 400);
    const events = h.port().events();
    expect(shape(events)).toEqual(["meta", "full", "recording-start", "page", "action"]);
    expect(pages(events)).toEqual([
      { feature: "HR-HOME", role: "員工", page: "人資首頁", url: "https://a.example.com/", title: "首頁" },
    ]);
    expect(bridge.buffered).toBe(0);
    // feature／role 也更新了，之後自動寫的 page 沿用
    h.page.navigate("https://a.example.com/list", "清單");
    await tick(h, 400);
    expect(pages(h.port().events()).at(-1)).toMatchObject({ feature: "HR-HOME", role: "員工", page: "清單" });
  });

  it("暫存裡沒有 page：先寫自動的 page，再補寫暫存的事件", async () => {
    const { h, send } = reloadedPage();
    await h.recorder.init();
    send("role", { from: "員工", to: "主管" });
    send("action", { label: "送出" });
    h.port().reply({ type: "record", session, resumed: true });
    await tick(h, 400);
    const events = h.port().events();
    expect(shape(events)).toEqual(["meta", "full", "recording-start", "page", "role", "action"]);
    expect(pages(events)[0]).toMatchObject({ feature: "a.example.com", role: NOT_RECORDED });
    expect(h.recorder.pageContext.get("https://a.example.com/")).toEqual({ role: "主管" });
  });

  it("暫存的 page 是別的網址：自動的 page 照常寫", async () => {
    const { h, send } = reloadedPage();
    await h.recorder.init();
    h.page.snapshot = { url: "https://a.example.com/old", title: "舊頁" };
    send("page", { feature: "F", role: "R", page: "舊頁" });
    h.page.snapshot = { url: "https://a.example.com/", title: "首頁" };
    h.port().reply({ type: "record", session, resumed: true });
    await tick(h, 400);
    expect(pages(h.port().events()).map((p) => p.url)).toEqual(["https://a.example.com/", "https://a.example.com/old"]);
  });

  it.each(["idle", "standby"] as const)("收到 %s 就丟掉", async (type) => {
    const { h, bridge, send } = reloadedPage();
    await h.recorder.init();
    send("action", { label: "載入時" });
    h.port().reply(type === "idle" ? { type: "idle" } : { type: "standby", session });
    await tick(h);
    expect(bridge.buffered).toBe(0);
    expect(h.recorder.starting).toBe(false);
    expect(send("action", { label: "之後" })).toBe(false);
    // 之後按下開始，不會帶出載入時的事件
    if (type === "idle") h.recorder.handleConnectCommand();
    h.port().reply({ type: "record", session, resumed: type === "standby" });
    await tick(h, 400);
    expect(custom(h.port().events()).map((d) => d.tag)).toEqual(["recording-start", "page"]);
  });

  it("離開頁面就丟掉", async () => {
    const { h, bridge, send } = reloadedPage();
    await h.recorder.init();
    send("action", { label: "載入時" });
    h.recorder.handlePageHide();
    expect(bridge.buffered).toBe(0);
  });

  it("超過 5 秒還沒收到 record 就丟掉", async () => {
    const { h, bridge, send } = reloadedPage();
    await h.recorder.init();
    send("action", { label: "很早" });
    await vi.advanceTimersByTimeAsync(4000);
    send("action", { label: "比較晚" });
    await vi.advanceTimersByTimeAsync(1500);
    expect(send("action", { label: "最後" })).toBe(true);
    expect(bridge.buffered).toBe(2);
    h.port().reply({ type: "record", session, resumed: true });
    await tick(h, 400);
    expect(custom(h.port().events()).filter((d) => d.tag === "action").map((d) => d.payload.label)).toEqual([
      "比較晚",
      "最後",
    ]);
  });

  it(`最多暫存 ${STARTUP_BUFFER_LIMIT} 則，多的忽略`, async () => {
    const { h, bridge, send } = reloadedPage();
    await h.recorder.init();
    for (let i = 0; i < STARTUP_BUFFER_LIMIT + 5; i += 1) send("action", { label: String(i) });
    expect(bridge.buffered).toBe(STARTUP_BUFFER_LIMIT);
    h.port().reply({ type: "record", session, resumed: true });
    await tick(h, 400);
    const labels = custom(h.port().events()).filter((d) => d.tag === "action").map((d) => d.payload.label);
    expect(labels).toHaveLength(STARTUP_BUFFER_LIMIT);
    expect(labels.at(-1)).toBe(String(STARTUP_BUFFER_LIMIT - 1));
  });

  it("沒在錄製的分頁（storage 沒有錄製）：讀完 storage 後不暫存", async () => {
    const h = createHarness();
    const bridge = new PageBridge(h.recorder, () => h.page.snapshot);
    const init = h.recorder.init();
    bridge.handle(parse("action", { label: "讀 storage 時" }));
    await init;
    expect(h.ports).toHaveLength(0);
    expect(bridge.buffered).toBe(0);
    expect(bridge.handle(parse("action", { label: "之後" }))).toBe(false);
    expect(bridge.buffered).toBe(0);
  });

  it("暫停中（standby 之後）不暫存", async () => {
    const { h, bridge, send } = reloadedPage();
    await h.recorder.init();
    h.port().reply({ type: "standby", session });
    await tick(h);
    expect(send("action", { label: "暫停中" })).toBe(false);
    expect(bridge.buffered).toBe(0);
  });
});

describe("開頭的自動 page 最多延後 300 ms", () => {
  it("record 後 300 ms 內網頁送同網址的 page：只有網頁那一筆，接在 recording-start 後面", async () => {
    const { h, send } = reloadedPage();
    await h.recorder.init();
    h.port().reply({ type: "record", session, resumed: true });
    await tick(h, 100);
    expect(send("page", { feature: "HR-HOME", role: "員工", page: "人資首頁" })).toBe(true);
    send("action", { label: "載入時" });
    await tick(h, 400);
    const events = h.port().events();
    expect(custom(events).map((d) => d.tag)).toEqual(["recording-start", "page", "action"]);
    expect(pages(events)).toEqual([
      { feature: "HR-HOME", role: "員工", page: "人資首頁", url: "https://a.example.com/", title: "首頁" },
    ]);
    expect(toRoute(events).stations.map((s) => [s.title, s.role])).toEqual([["人資首頁", "員工"]]);
  });

  it("等待中送的其他事件、record 前暫存的事件：排在網頁送的 page 後面", async () => {
    const { h, send } = reloadedPage();
    await h.recorder.init();
    send("scenario", { label: "record 前" });
    h.port().reply({ type: "record", session, resumed: true });
    await tick(h, 50);
    send("action", { label: "等待中" });
    expect(custom(h.port().events()).map((d) => d.tag)).toEqual(["recording-start"]);
    send("page", { feature: "F", role: "R", page: "P" });
    await tick(h, 60);
    expect(custom(h.port().events()).map((d) => d.tag)).toEqual(["recording-start", "page", "scenario", "action"]);
  });

  it("300 ms 內沒送 page：300 ms 後寫自動 page，再寫等待中送的事件", async () => {
    const { h, send } = reloadedPage();
    await h.recorder.init();
    h.port().reply({ type: "record", session, resumed: true });
    await tick(h, 100);
    send("action", { label: "等待中" });
    await tick(h, 150);
    expect(custom(h.port().events()).map((d) => d.tag)).toEqual(["recording-start"]);
    await tick(h, 200);
    const events = h.port().events();
    expect(custom(events).map((d) => d.tag)).toEqual(["recording-start", "page", "action"]);
    expect(pages(events)[0]).toMatchObject({ feature: "a.example.com" });
    // 300 ms 後才送的 page：照常寫（自動的已經寫出）
    send("page", { feature: "F", role: "R", page: "P" });
    await tick(h, 60);
    expect(pages(h.port().events())).toHaveLength(2);
  });

  it("等待中送別的網址的 page：當成一般事件，自動 page 照常寫在前面", async () => {
    const { h, send } = reloadedPage();
    await h.recorder.init();
    h.port().reply({ type: "record", session, resumed: true });
    await tick(h, 50);
    h.page.snapshot = { url: "https://a.example.com/next", title: "下一頁" };
    send("page", { feature: "F", role: "R", page: "下一頁" });
    await tick(h, 400);
    expect(pages(h.port().events()).map((p) => p.url)).toEqual(["https://a.example.com/", "https://a.example.com/next"]);
  });

  it("等待中 stop：先寫自動 page 和等待中的事件，再寫 recording-stop", async () => {
    const { h, send } = reloadedPage();
    await h.recorder.init();
    h.port().reply({ type: "record", session, resumed: true });
    await tick(h, 50);
    send("action", { label: "等待中" });
    h.port().reply({ type: "stop", requestId: "r1" });
    await tick(h, 400);
    expect(custom(h.port().events()).map((d) => d.tag)).toEqual(["recording-start", "page", "action", "recording-stop"]);
  });

  it("等待中 pause：先寫完再暫停，之後不會再寫", async () => {
    const { h, send } = reloadedPage();
    await h.recorder.init();
    h.port().reply({ type: "record", session, resumed: true });
    await tick(h, 50);
    send("action", { label: "等待中" });
    h.port().reply({ type: "pause", requestId: "r1" });
    await tick(h, 400);
    expect(custom(h.port().events()).map((d) => d.tag)).toEqual(["recording-start", "page", "action"]);
  });

  it("等待中離開頁面：先寫完，事件跟著暫存到下一頁", async () => {
    const { h, send } = reloadedPage();
    await h.recorder.init();
    h.port().reply({ type: "record", session, resumed: true });
    await tick(h, 50);
    send("action", { label: "等待中" });
    h.recorder.handlePageHide();
    await tick(h, 400);
    const sent = h.port().events();
    const saved = Object.values(h.area.data).flatMap((v) =>
      v && typeof v === "object" && "events" in v ? (v as { events: eventWithTime[] }).events : [],
    );
    expect(custom([...sent, ...saved]).map((d) => d.tag)).toEqual(["recording-start", "page", "action"]);
  });

  it("沒有橋接（沒接 PageBridge）時開頭的 page 照舊馬上寫", async () => {
    const h = createHarness();
    await startRecording(h);
    expect(custom(h.port().events()).map((d) => d.tag)).toEqual(["recording-start", "page"]);
  });
});
