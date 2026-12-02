import { browser } from "wxt/browser";
import { RECORDING_PORT, type BackgroundToContent, type ContentToBackground } from "@/lib/background/messages";
import type { eventWithTime } from "@/lib/recording";
import { sessionStorageArea, type StorageAreaLike } from "./page-events";

/**
 * 和 service worker 的錄製長連線（`steptrace:recording`），以及送不出去的事件的暫存。
 *
 * - rrweb 的事件先放進 outbox，每 `batchMs` 送一批；連線還沒準備好（剛連上、還沒收到 record／continue／standby）時留著。
 * - service worker 休眠時連線會斷：由 ContentRecorder 決定要不要重新連線（帶同一個 recordingId），重新連上後補送。
 * - 頁面要關掉時連線不在，就把 outbox 存進 storage.session（PendingStore），下次載入補送。
 */

/** chrome.runtime.Port 的最小介面（測試換成假的） */
export interface ContentPortLike {
  postMessage(message: ContentToBackground): void;
  disconnect(): void;
  onMessage: { addListener(callback: (message: unknown) => void): void };
  onDisconnect: { addListener(callback: () => void): void };
}

export function connectToBackground(): ContentPortLike {
  return browser.runtime.connect({ name: RECORDING_PORT }) as unknown as ContentPortLike;
}

export interface ConnectionHandlers {
  onMessage(message: BackgroundToContent): void;
  /** 連線斷了（不是自己呼叫 close 的） */
  onDisconnect(): void;
}

function isBackgroundToContent(message: unknown): message is BackgroundToContent {
  if (typeof message !== "object" || message === null) return false;
  const type = (message as { type?: unknown }).type;
  return (
    type === "idle" ||
    type === "record" ||
    type === "continue" ||
    type === "standby" ||
    type === "pause" ||
    type === "stop" ||
    type === "saved" ||
    type === "discarded"
  );
}

export class RecordingConnection {
  private port: ContentPortLike | null = null;
  private ready = false;
  private outbox: eventWithTime[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly connectFn: () => ContentPortLike,
    private readonly handlers: ConnectionHandlers,
    private readonly batchMs = 100,
  ) {}

  get connected(): boolean {
    return this.port !== null;
  }

  /** 連上並已收到 service worker 的回覆，可以送事件 */
  get isReady(): boolean {
    return this.port !== null && this.ready;
  }

  /** 還沒送出的事件數 */
  get unsentCount(): number {
    return this.outbox.length;
  }

  /**
   * 連線並送 hello。連不上（例如擴充功能被重新載入，舊的 content script 失效）時拋錯。
   */
  open(recordingId: string | null, url: string): void {
    this.close();
    const port = this.connectFn();
    this.port = port;
    this.ready = false;
    port.onMessage.addListener((message) => {
      if (this.port !== port || !isBackgroundToContent(message)) return;
      this.handlers.onMessage(message);
    });
    port.onDisconnect.addListener(() => {
      if (this.port !== port) return;
      this.port = null;
      this.ready = false;
      this.handlers.onDisconnect();
    });
    this.post({ type: "hello", recordingId, url });
  }

  /** 自己斷線（不會呼叫 onDisconnect） */
  close(): void {
    const port = this.port;
    this.port = null;
    this.ready = false;
    if (!port) return;
    try {
      port.disconnect();
    } catch {
      // 已經斷線
    }
  }

  /** 收到 service worker 的回覆後呼叫：之後的事件可以直接送 */
  markReady(): void {
    if (!this.port) return;
    this.ready = true;
    this.flush();
  }

  /** 放進 outbox，稍後一批送出 */
  enqueue(event: eventWithTime): void {
    this.outbox.push(event);
    if (this.timer === null && this.isReady) {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.flush();
      }, this.batchMs);
    }
  }

  /**
   * 直接送出一批事件，不經過 outbox、不管是否 ready（例如收到回覆後、markReady 之前，先補送上一頁留下的事件）。
   * 沒連線時回傳 false。
   */
  sendNow(events: eventWithTime[]): boolean {
    if (events.length === 0) return true;
    return this.post({ type: "events", events });
  }

  /** 馬上把 outbox 送出；回傳是否都送出了（沒連線時留在 outbox） */
  flush(): boolean {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    if (this.outbox.length === 0) return true;
    if (!this.isReady) return false;
    const events = this.outbox;
    this.outbox = [];
    if (this.post({ type: "events", events })) return true;
    this.outbox = events.concat(this.outbox);
    return false;
  }

  /** 取出還沒送出的事件（頁面要關掉時存起來） */
  takeUnsent(): eventWithTime[] {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    const events = this.outbox;
    this.outbox = [];
    return events;
  }

  /** 丟掉還沒送出的事件（錄製已經結束） */
  discardUnsent(): void {
    this.takeUnsent();
  }

  ack(requestId: string): void {
    this.post({ type: "ack", requestId });
  }

  private post(message: ContentToBackground): boolean {
    const port = this.port;
    if (!port) return false;
    try {
      port.postMessage(message);
      return true;
    } catch {
      // 斷線了；onDisconnect 會接著處理
      return false;
    }
  }
}

// ─── 送不出去的事件 ───────────────────────────────────────────────

/**
 * storage.session 的 key 前綴：每次暫存一個新 key（`<前綴><時間>-<序號>`），值是 `{ recordingId, events }`。
 * pagehide 裡只能同步「送出」一個請求（頁面關掉後 callback 不會再跑），所以不能先讀再寫，改成每次寫一個新 key。
 */
export const PENDING_EVENTS_PREFIX = "steptrace:pending-events:";

interface StoredPending {
  recordingId: string;
  events: eventWithTime[];
}

let pendingSeq = 0;

export class PendingStore {
  constructor(
    private readonly area: StorageAreaLike = sessionStorageArea(),
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * 暫存一批事件。在 pagehide 裡呼叫：請求在呼叫的當下就送出，不用等它完成。
   */
  save(recordingId: string, events: eventWithTime[]): Promise<void> {
    if (events.length === 0) return Promise.resolve();
    pendingSeq += 1;
    const key = `${PENDING_EVENTS_PREFIX}${String(this.now()).padStart(15, "0")}-${String(pendingSeq).padStart(6, "0")}`;
    const value: StoredPending = { recordingId, events };
    try {
      return this.area.set({ [key]: value }).catch((error: unknown) => {
        console.warn("[StepTrace] 無法暫存錄製事件", error);
      });
    } catch (error) {
      console.warn("[StepTrace] 無法暫存錄製事件", error);
      return Promise.resolve();
    }
  }

  /** 讀出並清掉所有暫存，回傳這段錄製的事件（依暫存順序）；別段錄製的直接丟掉 */
  async take(recordingId: string): Promise<eventWithTime[]> {
    try {
      const all = await this.area.get(null);
      const keys = Object.keys(all)
        .filter((key) => key.startsWith(PENDING_EVENTS_PREFIX))
        .sort();
      if (keys.length === 0) return [];
      await this.area.remove(keys);
      const events: eventWithTime[] = [];
      for (const key of keys) {
        const stored = all[key] as StoredPending | undefined;
        if (stored?.recordingId === recordingId && Array.isArray(stored.events)) events.push(...stored.events);
      }
      return events;
    } catch (error) {
      console.warn("[StepTrace] 無法讀取暫存的錄製事件", error);
      return [];
    }
  }

  async clear(): Promise<void> {
    try {
      const all = await this.area.get(null);
      const keys = Object.keys(all).filter((key) => key.startsWith(PENDING_EVENTS_PREFIX));
      if (keys.length) await this.area.remove(keys);
    } catch {
      // 不影響錄製
    }
  }
}
