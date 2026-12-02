import type { StorageAreaLike } from "./page-events";
import type { RrwebRecorder } from "./record";

/**
 * 子 frame（iframe）的錄製。
 *
 * rrweb 的 `recordCrossOriginIframes`：頂層 frame 的 rrweb 接收子 frame 用 `postMessage` 送上來的事件，
 * 所以子 frame 只要在「起始分頁正在錄製」時啟動 rrweb，事件就會經由頂層 frame 送給 service worker。
 * 和父 frame 同網域的 iframe 由父 frame 的 rrweb 直接錄（子 frame 的 rrweb 會自己判斷、不做事）。
 *
 * 子 frame 不知道自己是不是在起始分頁（service worker 只接受頂層 frame 的連線），所以由父 frame 告訴它：
 * - 父 frame 開始錄製時，對每個子 frame 送 `start`；暫停、停止、離開頁面時送 `stop`。子 frame 再往下傳。
 * - 子 frame 載入時對父 frame 送 `query`，父 frame 正在錄就回 `start`。
 *
 * `postMessage` 網頁自己也送得出來：惡意網頁可以把別的網站放進 iframe，假裝叫它開始錄，
 * 讓 rrweb 把 iframe 的內容 postMessage 給父網頁。所以 `start` 帶一個 token，頂層 frame 開始錄製時寫進
 * `storage.session`（網頁讀不到，只有擴充功能讀得到），子 frame 比對一致才開始。
 */

export const FRAME_MESSAGE_SOURCE = "steptrace-frame";

/** storage.session 的 key：目前這段錄製（頂層 frame 那一段 rrweb）的 token */
export const FRAME_TOKEN_KEY = "steptrace:frame-token";

export interface FrameGrant {
  token: string;
  maskInputs: boolean;
}

export type FrameMessage =
  | { source: typeof FRAME_MESSAGE_SOURCE; type: "query" }
  | { source: typeof FRAME_MESSAGE_SOURCE; type: "start"; token: string; maskInputs: boolean }
  | { source: typeof FRAME_MESSAGE_SOURCE; type: "stop" };

export function isFrameMessage(data: unknown): data is FrameMessage {
  if (typeof data !== "object" || data === null) return false;
  const message = data as Record<string, unknown>;
  if (message.source !== FRAME_MESSAGE_SOURCE) return false;
  if (message.type === "query" || message.type === "stop") return true;
  return message.type === "start" && typeof message.token === "string" && typeof message.maskInputs === "boolean";
}

/** postMessage 的對象（Window 的最小介面） */
export interface MessageTarget {
  postMessage(message: unknown, targetOrigin: string): void;
}

/** frame 所在的環境（測試換成假的） */
export interface FrameEnv {
  /** 監聽這個 frame 收到的 message；回傳取消函式 */
  listen(callback: (data: unknown, source: unknown) => void): () => void;
  /** 父 frame；頂層 frame 是 null */
  parent: MessageTarget | null;
  /** 直接的子 frame（`window.frames`） */
  children(): MessageTarget[];
}

export function browserFrameEnv(win: Window = window): FrameEnv {
  return {
    listen(callback) {
      const handler = (event: MessageEvent) => callback(event.data, event.source);
      win.addEventListener("message", handler);
      return () => win.removeEventListener("message", handler);
    },
    parent: win.parent !== win ? win.parent : null,
    children() {
      const result: MessageTarget[] = [];
      for (let i = 0; i < win.frames.length; i += 1) {
        const child = win.frames[i];
        if (child) result.push(child);
      }
      return result;
    },
  };
}

function post(target: MessageTarget, message: FrameMessage): void {
  try {
    target.postMessage(message, "*");
  } catch {
    // frame 已經不在
  }
}

/**
 * 每個 frame 都有一個：記住目前的授權，回答子 frame 的 query，開始／停止時通知所有子 frame。
 */
export class FrameRelay {
  private grant: FrameGrant | null = null;
  private unlisten: (() => void) | null = null;

  constructor(private readonly env: FrameEnv) {}

  get active(): FrameGrant | null {
    return this.grant;
  }

  /** 開始監聽子 frame 的 query；`onParentMessage` 收父 frame 送來的 start／stop（子 frame 用） */
  listen(onParentMessage?: (message: FrameMessage) => void): void {
    this.unlisten?.();
    this.unlisten = this.env.listen((data, source) => {
      if (!isFrameMessage(data)) return;
      if (data.type === "query") {
        // 只回答自己的直接子 frame
        if (this.grant && this.isChild(source)) post(source as MessageTarget, this.startMessage(this.grant));
        return;
      }
      if (onParentMessage && this.env.parent && source === this.env.parent) onParentMessage(data);
    });
  }

  dispose(): void {
    this.unlisten?.();
    this.unlisten = null;
  }

  /** 設定授權並通知所有子 frame（null 表示停止） */
  set(grant: FrameGrant | null): void {
    const changed = this.grant?.token !== grant?.token;
    this.grant = grant;
    if (!changed) return;
    const message: FrameMessage = grant ? this.startMessage(grant) : { source: FRAME_MESSAGE_SOURCE, type: "stop" };
    for (const child of this.env.children()) post(child, message);
  }

  /** 問父 frame 是不是正在錄 */
  queryParent(): void {
    if (this.env.parent) post(this.env.parent, { source: FRAME_MESSAGE_SOURCE, type: "query" });
  }

  private isChild(source: unknown): boolean {
    return !!source && this.env.children().some((child) => child === source);
  }

  private startMessage(grant: FrameGrant): FrameMessage {
    return { source: FRAME_MESSAGE_SOURCE, type: "start", token: grant.token, maskInputs: grant.maskInputs };
  }
}

/** 頂層 frame 用：開始錄製時產生 token、通知子 frame；停止時通知並清掉 token */
export class TopFrameCoordinator {
  readonly relay: FrameRelay;

  constructor(
    env: FrameEnv,
    private readonly area: StorageAreaLike,
    private readonly randomToken: () => string = () => crypto.randomUUID(),
  ) {
    this.relay = new FrameRelay(env);
    this.relay.listen();
  }

  async start(maskInputs: boolean): Promise<void> {
    const token = this.randomToken();
    try {
      await this.area.set({ [FRAME_TOKEN_KEY]: token });
    } catch (error) {
      console.warn("[StepTrace] 無法啟動 iframe 錄製", error);
      return;
    }
    this.relay.set({ token, maskInputs });
  }

  stop(): void {
    if (!this.relay.active) return;
    this.relay.set(null);
    this.area.remove(FRAME_TOKEN_KEY).catch(() => undefined);
  }

  dispose(): void {
    this.relay.dispose();
  }
}

/**
 * 子 frame 用：收到父 frame 的 start 且 token 正確就啟動 rrweb（跨 frame 模式，事件交給父 frame），收到 stop 就停。
 */
export class ChildFrameRecorder {
  readonly relay: FrameRelay;
  private token: string | null = null;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    env: FrameEnv,
    private readonly rrweb: RrwebRecorder,
    private readonly area: StorageAreaLike,
  ) {
    this.relay = new FrameRelay(env);
  }

  /** 開始監聽並問父 frame 是否正在錄 */
  init(): void {
    this.relay.listen((message) => {
      this.queue = this.queue.then(() => this.handleParent(message)).catch(() => undefined);
    });
    this.relay.queryParent();
  }

  /** 等目前排著的訊息處理完（測試用） */
  idle(): Promise<void> {
    return this.queue;
  }

  /** 頁面要離開或 content script 失效時 */
  stop(): void {
    this.rrweb.stop();
    this.token = null;
    this.relay.set(null);
  }

  dispose(): void {
    this.stop();
    this.relay.dispose();
  }

  private async handleParent(message: FrameMessage): Promise<void> {
    if (message.type === "stop") {
      this.stop();
      return;
    }
    if (message.type !== "start" || message.token === this.token) return;
    let expected: unknown;
    try {
      expected = (await this.area.get(FRAME_TOKEN_KEY))[FRAME_TOKEN_KEY];
    } catch {
      return;
    }
    if (typeof expected !== "string" || expected !== message.token) return;
    this.token = message.token;
    // 子 frame 的 rrweb 不呼叫 emit，事件直接 postMessage 給父 frame
    this.rrweb.start(message.maskInputs, () => undefined);
    this.relay.set({ token: message.token, maskInputs: message.maskInputs });
  }
}
