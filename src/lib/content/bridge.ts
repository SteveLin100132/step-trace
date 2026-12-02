import {
  BRIDGE_EVENT_TAGS,
  BRIDGE_PAYLOAD_LIMIT,
  BRIDGE_SOURCE,
  type PagePayload,
  type RecordingEventPayloads,
} from "@/lib/recording";
import { BRIDGE_PAGE_MERGE_MS, type SegmentHooks } from "./controller";
import type { PageContext, PageSnapshot } from "./page-events";

/**
 * 網頁自訂事件橋接（任務 06，給網頁開發者的說明在 docs/bridge.md）。
 *
 * 網頁送：
 *   window.postMessage({ source: "rrweb-recorder", tag: "action", payload: { label: "送出申請" } }, "*");
 *
 * - 只處理 `event.source === window`（同一個頁面自己送的）而且 `data.source === "rrweb-recorder"` 的訊息。
 * - tag 只接受 role、scenario、action、reset、page，必要欄位型別不對就忽略。
 * - payload 的其他欄位照原樣保留（參考實作的 wireframe 每個事件都多帶 role、feature、page，scenario／action 帶 id），
 *   錄出來的格式才會和參考實作一致。payload 會先轉成 JSON 再讀回來，錄製檔只會有 JSON 能表示的值。
 * - payload 序列化（UTF-8）超過 10 KB 忽略。
 * - 沒在錄製或暫停中忽略。不回應網頁。
 * - 例外：頁面剛載入、還在確認要不要錄（ContentRecorder.starting）時，先暫存在記憶體（最多 20 則、5 秒），
 *   確認錄製後接在 recording-start 後面補寫；確定不錄就丟掉。見 PageBridge。
 */

export type BridgeTag = "role" | "scenario" | "action" | "reset" | "page";

/** 驗證過的橋接事件；payload 保留網頁送的其他欄位 */
export type BridgeEvent = {
  [T in BridgeTag]: { tag: T; payload: RecordingEventPayloads[T] & Record<string, unknown> };
}[BridgeTag];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isString = (value: unknown): value is string => typeof value === "string";

/** payload 序列化後的位元組數（UTF-8）；不能序列化（例如有 BigInt）時回傳 null */
export function serializedSize(payload: unknown): number | null {
  try {
    const json = JSON.stringify(payload);
    if (json === undefined) return null;
    return new TextEncoder().encode(json).length;
  } catch {
    return null;
  }
}

/** 轉成 JSON 再讀回來：去掉 undefined、Date 變字串等，和寫進錄製檔後讀回來的樣子一樣 */
function toJsonObject(payload: unknown): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(JSON.stringify(payload));
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

/** 各 tag 的必要欄位 */
function hasRequiredFields(tag: BridgeTag, payload: Record<string, unknown>): boolean {
  switch (tag) {
    case "role":
      return isString(payload.from) && isString(payload.to);
    case "scenario":
    case "action":
      return isString(payload.label);
    case "reset":
      return true;
    case "page":
      return (
        isString(payload.feature) &&
        isString(payload.role) &&
        isString(payload.page) &&
        (payload.denied === undefined || typeof payload.denied === "boolean")
      );
  }
}

/**
 * 驗證 `postMessage` 的 data（不含 event.source 的檢查，見 isFromSamePage）。不合格回傳 null。
 * reset 可以不帶 payload；其他 tag 的 payload 要是物件。
 */
export function parseBridgeMessage(data: unknown): BridgeEvent | null {
  if (!isRecord(data) || data.source !== BRIDGE_SOURCE) return null;
  const tag = data.tag;
  if (!isString(tag) || !(BRIDGE_EVENT_TAGS as readonly string[]).includes(tag)) return null;
  const bridgeTag = tag as BridgeTag;
  const raw = data.payload === undefined && bridgeTag === "reset" ? {} : data.payload;
  if (!isRecord(raw)) return null;
  const size = serializedSize(raw);
  if (size === null || size > BRIDGE_PAYLOAD_LIMIT) return null;
  const payload = toJsonObject(raw);
  if (!payload || !hasRequiredFields(bridgeTag, payload)) return null;
  // page 的 url、title 由擴充功能補上，網頁送的不算數
  if (bridgeTag === "page") {
    delete payload.url;
    delete payload.title;
  }
  return { tag: bridgeTag, payload } as BridgeEvent;
}

/** 網頁送的 page 補上目前的網址和標題（和自動寫入的 page 一樣，標題去掉前後空白） */
export function bridgePagePayload(payload: PagePayload, snapshot: PageSnapshot): PagePayload & { url: string } {
  return { ...payload, url: snapshot.url, title: snapshot.title.trim() };
}

/** 收到這個事件時要更新的同網域 feature／role；不用更新時回傳 null */
export function contextPatchOf(event: BridgeEvent): PageContext | null {
  if (event.tag === "page") return { feature: event.payload.feature, role: event.payload.role };
  if (event.tag === "role") return { role: event.payload.to };
  return null;
}

/** 只處理同一個頁面自己送的訊息（不收 iframe、其他視窗送來的） */
export function isFromSamePage(event: Pick<MessageEvent, "source">, win: Window): boolean {
  return event.source === win;
}

// ─── 寫進錄製 ────────────────────────────────────────────────────

/** 橋接需要的 ContentRecorder 介面（測試可以換成假的） */
export interface BridgeRecorder {
  readonly recording: boolean;
  /** 正在確認這一頁要不要錄（這時送的事件先暫存） */
  readonly starting: boolean;
  setSegmentHooks(hooks: SegmentHooks): void;
  addCustomEvent<T extends BridgeTag>(tag: T, payload: RecordingEventPayloads[T]): boolean;
  /** 寫網頁送的 page，並讓之後 300 ms 內自動偵測到的同一網址不再寫（見 ContentRecorder.addBridgePage） */
  addBridgePage(payload: PagePayload & { url: string }): boolean;
  readonly pageContext: { update(url: string, patch: PageContext): Promise<void> };
}

/**
 * 處理一則驗證過的事件：沒在錄製就忽略；page 補上網址和標題；page／role 更新同網域的 feature／role。
 * 回傳是否寫進錄製。
 */
export function applyBridgeEvent(recorder: BridgeRecorder, event: BridgeEvent, snapshot: PageSnapshot): boolean {
  if (!recorder.recording) return false;
  const written =
    event.tag === "page"
      ? recorder.addBridgePage(bridgePagePayload(event.payload, snapshot))
      : recorder.addCustomEvent(event.tag, event.payload as RecordingEventPayloads[typeof event.tag]);
  if (!written) return false;
  const patch = contextPatchOf(event);
  if (patch) void recorder.pageContext.update(snapshot.url, patch);
  return true;
}

// ─── 載入時的暫存 ────────────────────────────────────────────────

/** 載入時最多暫存幾則 */
export const STARTUP_BUFFER_LIMIT = 20;
/** 暫存超過這段時間還沒確認錄製就丟掉 */
export const STARTUP_BUFFER_MS = 5000;

interface Buffered {
  event: BridgeEvent;
  snapshot: PageSnapshot;
  at: number;
}

/**
 * 橋接的狀態：錄製中直接寫；頁面剛載入、還在確認要不要錄時先暫存。
 *
 * 網頁（例如參考實作的 wireframe）通常一載入就送 page，這時 content script 還在和 service worker 確認，
 * 不暫存的話這筆會不見，自動寫的 page 會沿用同網域上一次的 feature／role（可能是錯的角色）。
 *
 * 確認錄製後（onSegmentStart，已寫完 recording-start）：
 * - 暫存裡有目前網址的 page：不寫自動的 page，以網頁送的為準，接著依序補寫暫存的事件。
 * - 沒有：開頭的自動 page 最多延後 300 ms（網頁的 load、mount 常常比確認錄製晚一點點）：
 *   - 這段時間內網頁送了同網址的 page：不寫自動 page，馬上寫網頁那筆，再依序寫暫存與這段時間送的其他事件。
 *   - 沒送：300 ms 後寫自動 page，再依序寫其他事件。
 *   - 這段時間內 stop／pause／離開頁面（onNotStarting，還在錄製中）：先寫自動 page 和其他事件。
 *   recording-start 後面緊接 page 的順序不變（toRoute 依賴這個順序）；代價是開頭 page 的時間戳最多晚 300 ms。
 * 確定不錄（onNotStarting，已經不在錄製）或超過 5 秒就丟掉；只存在記憶體。網址、標題用收到當下的值。
 */
export class PageBridge {
  private buffer: Buffered[] = [];
  /** 開頭的自動 page 延後中 */
  private hold: { url: string; writeAutoPage: () => void; timer: ReturnType<typeof setTimeout> } | null = null;

  constructor(
    private readonly recorder: BridgeRecorder,
    private readonly snapshot: () => PageSnapshot,
    private readonly now: () => number = () => Date.now(),
  ) {
    recorder.setSegmentHooks({
      onSegmentStart: (current, writeAutoPage) => this.segmentStart(current, writeAutoPage),
      onNotStarting: () => this.settle(),
    });
  }

  /** 暫存中的則數（測試用） */
  get buffered(): number {
    return this.buffer.length;
  }

  /** 處理一則驗證過的事件；回傳是否寫入或暫存 */
  handle(event: BridgeEvent): boolean {
    const snapshot = this.snapshot();
    if (this.recorder.recording && this.hold) {
      if (event.tag === "page" && snapshot.url === this.hold.url) {
        this.releaseHold(false, { event, snapshot, at: this.now() });
        return true;
      }
      this.buffer.push({ event, snapshot, at: this.now() });
      return true;
    }
    if (this.recorder.recording) return applyBridgeEvent(this.recorder, event, snapshot);
    if (!this.recorder.starting) {
      this.clear();
      return false;
    }
    this.dropExpired();
    if (this.buffer.length >= STARTUP_BUFFER_LIMIT) return false;
    this.buffer.push({ event, snapshot, at: this.now() });
    return true;
  }

  /** 丟掉暫存和延後中的自動 page */
  clear(): void {
    this.buffer = [];
    if (this.hold) clearTimeout(this.hold.timer);
    this.hold = null;
  }

  /** 開始錄製的那一下結束：還在錄製就先寫完延後的事件，否則丟掉 */
  private settle(): void {
    if (this.hold && this.recorder.recording) this.releaseHold(true);
    this.clear();
  }

  /** 結束延後：寫自動 page（或網頁送的 page），再依序寫暫存的事件 */
  private releaseHold(writeAuto: boolean, page?: Buffered): void {
    const hold = this.hold;
    if (!hold) return;
    clearTimeout(hold.timer);
    this.hold = null;
    const items = this.buffer;
    this.buffer = [];
    if (writeAuto) hold.writeAutoPage();
    if (page) applyBridgeEvent(this.recorder, page.event, page.snapshot);
    for (const item of items) applyBridgeEvent(this.recorder, item.event, item.snapshot);
  }

  private dropExpired(): void {
    const since = this.now() - STARTUP_BUFFER_MS;
    this.buffer = this.buffer.filter((item) => item.at >= since);
  }

  private segmentStart(current: PageSnapshot, writeAutoPage: () => void): void {
    // 上一段沒結束乾淨的延後（不應該發生）不帶進新的一段
    if (this.hold) clearTimeout(this.hold.timer);
    this.hold = null;
    this.dropExpired();
    const index = this.buffer.findIndex((item) => item.event.tag === "page" && item.snapshot.url === current.url);
    if (index >= 0) {
      const items = this.buffer;
      this.buffer = [];
      for (const item of items) applyBridgeEvent(this.recorder, item.event, item.snapshot);
      return;
    }
    // 網頁可能馬上要送 page：最多等 BRIDGE_PAGE_MERGE_MS，暫存的事件留到 page 之後
    this.hold = {
      url: current.url,
      writeAutoPage,
      timer: setTimeout(() => this.releaseHold(true), BRIDGE_PAGE_MERGE_MS),
    };
  }
}

/**
 * 頂層 frame 監聽 window 的 message。
 * 子 frame 不接：子 frame 的網頁要送事件，請送到頂層頁面（見 docs/bridge.md）。
 */
export function listenPageBridge(
  win: Window,
  recorder: BridgeRecorder,
  snapshot: () => PageSnapshot,
  addListener: (target: Window, type: "message", handler: (event: Event) => void) => void = (target, type, handler) =>
    target.addEventListener(type, handler),
): PageBridge {
  const bridge = new PageBridge(recorder, snapshot);
  addListener(win, "message", (event) => {
    const message = event as MessageEvent;
    if (!isFromSamePage(message, win)) return;
    const parsed = parseBridgeMessage(message.data);
    if (parsed) bridge.handle(parsed);
  });
  return bridge;
}
