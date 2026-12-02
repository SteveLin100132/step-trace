import type { eventWithTime } from "@/lib/recording";
import {
  EventAssembler,
  REPLAY_PING_MS,
  type OverlayToReplayPage,
  type ReplayPageSession,
  type ReplayPageToOverlay,
} from "@/lib/replay/page-transfer";

/**
 * 回放覆蓋層和 service worker 的長連線（任務 17）。不碰 DOM，測試時換成假的 port。
 *
 * - 連上就送 hello；service worker 送 start → 一批批 events／event-part → end。
 * - 每 20 秒送 ping：Chrome 收到長連線訊息時不會讓 service worker 休眠，回放期間暫停錄製的狀態才不會遺失。
 * - service worker 還是被停掉（長連線斷線，不是自己關的）時重新連線一次，hello 帶著正在播的錄製 id，
 *   service worker 從 storage.session 接回狀態。重新連線也失敗（擴充功能被重新載入）就關掉覆蓋層。
 */

export interface LinkPort {
  postMessage(message: OverlayToReplayPage): void;
  disconnect(): void;
  onMessage: { addListener(callback: (message: unknown) => void): void };
  onDisconnect: { addListener(callback: () => void): void };
}

export interface LinkHandlers {
  /** 開始讀一段（換一段時也會再呼叫） */
  onStart(session: ReplayPageSession): void;
  /** 讀取進度 */
  onProgress(received: number, total: number): void;
  /** 收齊了 */
  onEvents(session: ReplayPageSession, events: eventWithTime[]): void;
  onError(message: string): void;
  /** service worker 要求關閉，或連線再也接不回來 */
  onClose(): void;
}

export interface LinkTimers {
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

const realTimers: LinkTimers = {
  setInterval: (callback, ms) => globalThis.setInterval(callback, ms),
  clearInterval: (handle) => globalThis.clearInterval(handle as ReturnType<typeof setInterval>),
};

export class OverlayLink {
  private port: LinkPort | null = null;
  private ping: unknown = null;
  private disposed = false;
  private reconnected = false;
  private session: ReplayPageSession | null = null;
  private assembler: EventAssembler | null = null;
  /** 播放中的錄製（重新連線時告訴 service worker） */
  private attached: string | null = null;

  constructor(
    private readonly connect: () => LinkPort,
    private readonly handlers: LinkHandlers,
    private readonly timers: LinkTimers = realTimers,
  ) {}

  start(): void {
    this.open(null);
    this.ping = this.timers.setInterval(() => this.send({ type: "ping" }), REPLAY_PING_MS);
  }

  ready(): void {
    this.send({ type: "ready" });
  }

  /** 播放器載入失敗（CSP 等）：請 service worker 改用小視窗，從 `t` 接著播 */
  failed(reason: string, t: number, speed?: number): void {
    this.send({ type: "failed", reason, t: Math.max(0, Math.round(t)), ...(speed === undefined ? {} : { speed }) });
  }

  /** 使用者按「改用小視窗」 */
  switchToWindow(t: number, speed?: number): void {
    this.send({ type: "switch-to-window", t: Math.max(0, Math.round(t)), ...(speed === undefined ? {} : { speed }) });
  }

  /** 關掉覆蓋層時呼叫：斷線（service worker 收到後繼續錄製） */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.ping !== null) this.timers.clearInterval(this.ping);
    try {
      this.port?.disconnect();
    } catch {
      // 已經斷了
    }
    this.port = null;
  }

  private open(attached: string | null): void {
    let port: LinkPort;
    try {
      port = this.connect();
    } catch (error) {
      console.warn("[StepTrace] 回放覆蓋層無法連到背景程式", error);
      this.closeFromBackground();
      return;
    }
    this.port = port;
    port.onMessage.addListener((message) => this.handle(message as ReplayPageToOverlay));
    port.onDisconnect.addListener(() => {
      if (this.disposed || this.port !== port) return;
      this.port = null;
      if (this.reconnected || this.attached === null) {
        this.closeFromBackground();
        return;
      }
      this.reconnected = true;
      this.open(this.attached);
    });
    this.send({ type: "hello", attached });
  }

  private handle(message: ReplayPageToOverlay): void {
    if (this.disposed || typeof message !== "object" || message === null) return;
    switch (message.type) {
      case "start":
        this.session = message.session;
        this.assembler = new EventAssembler();
        this.attached = message.session.recordingId;
        this.handlers.onStart(message.session);
        return;
      case "events":
      case "event-part":
        if (!this.assembler || !this.session) return;
        try {
          this.assembler.add(message);
        } catch (error) {
          this.fail(error);
          return;
        }
        this.handlers.onProgress(this.assembler.count, this.session.total);
        return;
      case "end": {
        if (!this.assembler || !this.session) return;
        let events: eventWithTime[];
        try {
          events = this.assembler.finish();
        } catch (error) {
          this.fail(error);
          return;
        }
        this.assembler = null;
        this.handlers.onEvents(this.session, events);
        return;
      }
      case "error":
        this.assembler = null;
        this.handlers.onError(message.message);
        return;
      case "close":
        this.closeFromBackground();
        return;
    }
  }

  private fail(error: unknown): void {
    this.assembler = null;
    this.handlers.onError(`讀取錄製失敗：${error instanceof Error ? error.message : String(error)}`);
  }

  private closeFromBackground(): void {
    if (this.disposed) return;
    this.dispose();
    this.handlers.onClose();
  }

  private send(message: OverlayToReplayPage): void {
    if (this.disposed || !this.port) return;
    try {
      this.port.postMessage(message);
    } catch {
      // 斷線由 onDisconnect 處理
    }
  }
}
