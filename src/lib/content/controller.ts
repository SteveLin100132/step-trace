import type { BackgroundToContent, RecordingSession } from "@/lib/background/messages";
import {
  RRWEB_VERSION,
  type eventWithTime,
  type PagePayload,
  type RecordingEventPayloads,
  type RecordingEventTag,
} from "@/lib/recording";
import { pagePayloadOf, PageWatcher, type PageContextStore, type PageSignalSource, type PageSnapshot } from "./page-events";
import { RecordingConnection, type ContentPortLike, type PendingStore } from "./port";
import type { RrwebRecorder } from "./record";

/**
 * 頂層 frame 的錄製流程（起始分頁才會真的錄）。
 *
 * 1. 載入時：storage.session 有錄製中的狀態才連線（沒在錄製就不叫醒 service worker）；
 *    收到 `steptrace:connect`（剛按下開始）也連線。連上送 hello，由 service worker 判斷是不是起始分頁。
 * 2. 收到 `record`：補送上一頁留下的事件 → 開始 rrweb（Meta＋完整快照）→ `recording-start` → `page` → 通知子 frame。
 * 3. 錄製中：rrweb 事件經 RecordingConnection 一批批送出；網址或標題改變時寫 `page`。
 * 4. `pause`／`stop`：（stop 先寫 `recording-stop`）停 rrweb → 送完 → 回 ack。
 *    `discarded`（取消錄製）：停 rrweb（含子 frame）→ 丟掉沒送出和暫存的事件 → 待命。
 * 5. 連線意外斷掉（service worker 休眠）：馬上用同一個 recordingId 重新連線，service worker 回 `continue` 後補送。
 * 6. pagehide：送完事件；連線不在就存進 storage.session，下一頁補送。
 */

export type ContentStatus = "idle" | "recording" | "paused" | "stopping";

export interface ContentRecorderState {
  status: ContentStatus;
  /** 錄製中的那一段；待命時為 null */
  session: RecordingSession | null;
}

/** 停止完成（浮動膠囊顯示「已存檔」用） */
export interface SavedNotice {
  recordingId: string;
  name: string;
  saved: boolean;
}

/** 取消錄製完成（浮動膠囊顯示「已捨棄，這段沒有存檔」用，任務 20） */
export interface DiscardedNotice {
  recordingId: string;
}

export interface ContentRecorderListener {
  onState?(state: ContentRecorderState): void;
  onSaved?(notice: SavedNotice): void;
  onDiscarded?(notice: DiscardedNotice): void;
}

/** 任務 06（橋接）的掛點：載入時網頁送的事件先暫存，確認錄製後補寫 */
export interface SegmentHooks {
  /**
   * 開始一段錄製時呼叫（已經是錄製中、寫完 recording-start），負責寫開頭的 page：
   * 沒有網頁送的同網址 page 就呼叫 writeAutoPage。
   */
  onSegmentStart?(snapshot: PageSnapshot, writeAutoPage: () => void): void;
  /**
   * 開始錄製的那一下結束了（idle、standby、pause、stop、saved、離開頁面、失效、放棄連線）。
   * 呼叫時如果還在錄製（pause、stop、離開頁面），延後的事件要在這裡先寫完，才會排在 recording-stop 前面。
   */
  onNotStarting?(): void;
}

/** 子 frame 的開始／停止（TopFrameCoordinator） */
export interface FrameControl {
  start(maskInputs: boolean): Promise<void>;
  stop(): void;
}

export interface ContentRecorderDeps {
  connect: () => ContentPortLike;
  rrweb: RrwebRecorder;
  snapshot: () => PageSnapshot;
  pageSignals: PageSignalSource;
  pageContext: PageContextStore;
  pending: PendingStore;
  frames?: FrameControl;
  /** 是否可能在錄製中（storage.session 有錄製中的狀態）；讀不到時當成 true */
  mayBeRecording: () => Promise<boolean>;
  /** 每批事件的間隔 */
  batchMs?: number;
  /** 換頁／標題改變後等多久再寫 page */
  pageDebounceMs?: number;
  /** 第 n 次重新連線前等待的時間 */
  reconnectDelayMs?: (attempt: number) => number;
}

/** 沒在錄製時，連線失敗最多重試幾次 */
const IDLE_RECONNECT_LIMIT = 3;

/**
 * 網頁透過橋接送 page 後，這段時間內自動偵測到的同一網址不再寫 page（以網頁送的為準，任務 06）。
 * 比的是自動偵測「第一個訊號」的時間，網頁先 pushState 再送、或先送再改標題都算。
 */
export const BRIDGE_PAGE_MERGE_MS = 300;

export function defaultReconnectDelay(attempt: number): number {
  return attempt <= 1 ? 0 : Math.min(500 * 2 ** (attempt - 2), 5000);
}

export class ContentRecorder {
  private readonly connection: RecordingConnection;
  private readonly watcher: PageWatcher;
  private state: ContentRecorderState = { status: "idle", session: null };
  private listeners = new Set<ContentRecorderListener>();
  /** 正在跑的 rrweb 屬於哪一段錄製 */
  private segmentId: string | null = null;
  /** 想要保持連線（收到 idle／saved、離開頁面或失效後為 false） */
  private wantConnection = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private queue: Promise<void> = Promise.resolve();
  private disposed = false;
  /** 網頁最後一次透過橋接送的 page（任務 06） */
  private bridgePage: { url: string; at: number } | null = null;
  /** 載入時正在讀 storage 判斷要不要連線 */
  private checking = false;
  private hooks: SegmentHooks = {};

  constructor(private readonly deps: ContentRecorderDeps) {
    this.connection = new RecordingConnection(
      deps.connect,
      {
        onMessage: (message) => this.enqueue(() => this.handleMessage(message)),
        onDisconnect: () => this.handleDisconnect(),
      },
      deps.batchMs,
    );
    this.watcher = new PageWatcher(
      deps.snapshot,
      deps.pageSignals,
      (snapshot, detectedAt) => this.writeDetectedPage(snapshot, detectedAt),
      deps.pageDebounceMs,
    );
  }

  // ─── 給 content.ts、任務 06（橋接）、07（浮動膠囊）用的介面 ──────────

  get current(): ContentRecorderState {
    return this.state;
  }

  /** rrweb 正在錄（可以寫自訂事件） */
  get recording(): boolean {
    return this.state.status === "recording" && this.deps.rrweb.running;
  }

  /**
   * 正在確認這一頁要不要錄（讀 storage 或已連線、還沒收到 record／idle）。任務 06 用來暫存網頁送的事件。
   */
  get starting(): boolean {
    return !this.disposed && this.state.status === "idle" && (this.checking || this.wantConnection);
  }

  /** 任務 06（橋接）設定掛點 */
  setSegmentHooks(hooks: SegmentHooks): void {
    this.hooks = hooks;
  }

  get pageContext(): PageContextStore {
    return this.deps.pageContext;
  }

  /** 訂閱狀態（立刻送一次目前狀態）；回傳取消訂閱函式 */
  subscribe(listener: ContentRecorderListener): () => void {
    this.listeners.add(listener);
    listener.onState?.(this.state);
    return () => this.listeners.delete(listener);
  }

  /**
   * 寫一筆自訂事件（任務 06 的橋接用）。沒在錄製或暫停中時不寫，回傳 false。
   */
  addCustomEvent<T extends RecordingEventTag>(tag: T, payload: RecordingEventPayloads[T]): boolean {
    if (!this.recording) return false;
    return this.deps.rrweb.addCustomEvent(tag, payload);
  }

  /**
   * 寫網頁透過橋接送的 page（已補上 url、title，任務 06）。沒在錄製時不寫，回傳 false。
   * 之後 BRIDGE_PAGE_MERGE_MS 內自動偵測到同一網址的改變就不再寫 page。
   */
  addBridgePage(payload: PagePayload & { url: string }): boolean {
    if (!this.recording) return false;
    const written = this.deps.rrweb.addCustomEvent("page", payload);
    if (written) this.bridgePage = { url: payload.url, at: Date.now() };
    return written;
  }

  /** 載入時呼叫 */
  async init(): Promise<void> {
    let may: boolean;
    this.checking = true;
    try {
      may = await this.deps.mayBeRecording();
    } catch {
      may = true;
    } finally {
      this.checking = false;
    }
    if (may && !this.disposed) this.connect();
    else this.hooks.onNotStarting?.();
  }

  /** `steptrace:connect`：開始錄製了，連過去（已經連著就不用） */
  handleConnectCommand(): void {
    if (this.disposed || this.connection.connected) return;
    this.connect();
  }

  /** 分頁隱藏時先把事件送出去 */
  handleHidden(): void {
    this.connection.flush();
  }

  /**
   * pagehide：把還沒送出的事件送完，送不出去的暫存；停掉 rrweb
   * （進 bfcache 的頁面回來時會重新連線、產生新的完整快照）。
   */
  handlePageHide(): void {
    if (this.disposed) return;
    this.hooks.onNotStarting?.();
    const session = this.state.session;
    if (this.state.status === "recording") this.watcher.checkNow();
    this.watcher.stop();
    this.deps.rrweb.stop();
    this.segmentId = null;
    this.deps.frames?.stop();
    this.connection.flush();
    const unsent = this.connection.takeUnsent();
    if (session && unsent.length) void this.deps.pending.save(session.id, unsent);
    this.wantConnection = false;
    this.clearReconnect();
    this.connection.close();
  }

  /** pageshow（從 bfcache 回來）：之前在錄製就重新連線 */
  handlePageShow(persisted: boolean): void {
    if (!persisted || this.disposed || !this.state.session) return;
    this.connect();
  }

  /** content script 失效（擴充功能重新載入或停用） */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.watcher.stop();
    this.deps.rrweb.stop();
    this.segmentId = null;
    this.deps.frames?.stop();
    this.wantConnection = false;
    this.clearReconnect();
    this.connection.close();
    this.setState({ status: "idle", session: null });
    this.hooks.onNotStarting?.();
  }

  /** 等目前排著的訊息處理完（測試用） */
  settled(): Promise<void> {
    return this.queue;
  }

  // ─── 連線 ──────────────────────────────────────────────────────

  private connect(): void {
    this.wantConnection = true;
    this.clearReconnect();
    this.open();
  }

  private open(): void {
    if (this.disposed) return;
    const recordingId = this.deps.rrweb.running ? this.segmentId : null;
    try {
      this.connection.open(recordingId, this.deps.snapshot().url);
    } catch (error) {
      // 擴充功能被重新載入：這個 content script 已經失效
      console.warn("[StepTrace] 無法連線到擴充功能", error);
      this.dispose();
    }
  }

  private handleDisconnect(): void {
    if (!this.wantConnection || this.disposed) return;
    this.reconnectAttempts += 1;
    if (!this.state.session && this.reconnectAttempts > IDLE_RECONNECT_LIMIT) {
      this.wantConnection = false;
      this.hooks.onNotStarting?.();
      return;
    }
    const delay = (this.deps.reconnectDelayMs ?? defaultReconnectDelay)(this.reconnectAttempts);
    this.clearReconnect();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.wantConnection && !this.connection.connected) this.open();
    }, delay);
  }

  private clearReconnect(): void {
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }

  // ─── service worker 的訊息 ─────────────────────────────────────

  private enqueue(operation: () => Promise<void> | void): void {
    this.queue = this.queue.then(operation).catch((error: unknown) => {
      console.error("[StepTrace] 錄製流程發生錯誤", error);
    });
  }

  private async handleMessage(message: BackgroundToContent): Promise<void> {
    if (this.disposed) return;
    if (message.type !== "idle" && message.type !== "saved" && message.type !== "discarded") this.reconnectAttempts = 0;
    if (message.type !== "record" && message.type !== "continue") this.hooks.onNotStarting?.();
    switch (message.type) {
      case "idle":
        this.wantConnection = false;
        this.stopSegment();
        this.connection.discardUnsent();
        this.setState({ status: "idle", session: null });
        return;
      case "record":
        await this.beginSegment(message.session, message.resumed);
        return;
      case "continue":
        await this.continueSegment(message.session);
        return;
      case "standby":
        this.stopSegment();
        this.setState({ status: "paused", session: message.session });
        await this.sendPending(message.session.id);
        this.connection.markReady();
        return;
      case "pause":
        this.stopSegment();
        if (this.state.session) this.setState({ status: "paused", session: this.state.session });
        this.connection.flush();
        this.connection.ack(message.requestId);
        return;
      case "stop":
        if (this.recording && this.state.session) {
          this.watcher.checkNow();
          this.deps.rrweb.addCustomEvent("recording-stop", { name: this.state.session.name });
        }
        this.stopSegment();
        if (this.state.session) this.setState({ status: "stopping", session: this.state.session });
        this.connection.flush();
        this.connection.ack(message.requestId);
        return;
      case "saved":
        this.wantConnection = false;
        this.stopSegment();
        this.connection.discardUnsent();
        void this.deps.pending.clear();
        void this.deps.pageContext.clear();
        this.setState({ status: "idle", session: null });
        for (const listener of this.listeners) {
          listener.onSaved?.({ recordingId: message.recordingId, name: message.name, saved: message.saved });
        }
        return;
      case "discarded":
        // 取消錄製：這段的事件一筆都不要再送
        this.wantConnection = false;
        this.clearReconnect();
        this.stopSegment();
        this.connection.discardUnsent();
        this.connection.close();
        void this.deps.pending.clear();
        void this.deps.pageContext.clear();
        this.setState({ status: "idle", session: null });
        for (const listener of this.listeners) listener.onDiscarded?.({ recordingId: message.recordingId });
        return;
    }
  }

  private async beginSegment(session: RecordingSession, resumed: boolean): Promise<void> {
    await this.deps.pageContext.load(session.id);
    // 上一頁留下的事件要排在這一頁的完整快照前面
    await this.sendPending(session.id);
    this.stopSegment();
    this.connection.markReady();

    const started = this.deps.rrweb.start(session.maskInputs, (event: eventWithTime) => this.connection.enqueue(event));
    if (!started) {
      this.setState({ status: "recording", session });
      this.hooks.onNotStarting?.();
      return;
    }
    this.segmentId = session.id;
    this.deps.rrweb.addCustomEvent("recording-start", {
      name: session.name,
      project: session.project,
      resumed,
      rrwebVersion: RRWEB_VERSION,
      maskInputs: session.maskInputs,
      ...(session.role ? { role: session.role } : {}),
    });
    const snapshot = this.deps.snapshot();
    // 先進入錄製中，任務 06 的掛點才能寫暫存的事件
    this.setState({ status: "recording", session });
    const writeAutoPage = () => this.writePage(snapshot);
    if (this.hooks.onSegmentStart) this.hooks.onSegmentStart(snapshot, writeAutoPage);
    else writeAutoPage();
    this.watcher.start(snapshot);
    this.connection.flush();
    await this.deps.frames?.start(session.maskInputs);
  }

  private async continueSegment(session: RecordingSession): Promise<void> {
    if (!this.deps.rrweb.running || this.segmentId !== session.id) {
      // 不應該發生（hello 帶的 id 和 service worker 的一致才會回 continue）；保險起見重新開始一段
      await this.beginSegment(session, true);
      return;
    }
    await this.deps.pageContext.load(session.id);
    await this.sendPending(session.id);
    this.setState({ status: "recording", session });
    this.connection.markReady();
  }

  private stopSegment(): void {
    this.bridgePage = null;
    this.watcher.stop();
    this.deps.frames?.stop();
    this.deps.rrweb.stop();
    this.segmentId = null;
  }

  private async sendPending(recordingId: string): Promise<void> {
    const events = await this.deps.pending.take(recordingId);
    if (events.length === 0) return;
    // 在 markReady（送出 outbox）之前直接送，上一頁的事件才會排在前面
    if (!this.connection.sendNow(events)) await this.deps.pending.save(recordingId, events);
  }

  /** 自動偵測到換頁：網頁剛為同一網址送過 page 就不寫 */
  private writeDetectedPage(snapshot: PageSnapshot, detectedAt: number): void {
    const bridge = this.bridgePage;
    if (bridge && bridge.url === snapshot.url && detectedAt <= bridge.at + BRIDGE_PAGE_MERGE_MS) return;
    this.writePage(snapshot);
  }

  private writePage(snapshot: PageSnapshot): void {
    const role = this.state.session?.role;
    this.deps.rrweb.addCustomEvent("page", pagePayloadOf(snapshot, this.deps.pageContext.get(snapshot.url), role));
  }

  private setState(state: ContentRecorderState): void {
    const changed = state.status !== this.state.status || state.session?.id !== this.state.session?.id;
    this.state = state;
    if (!changed) return;
    for (const listener of this.listeners) listener.onState?.(state);
  }
}
