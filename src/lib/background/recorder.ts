import { browser } from "wxt/browser";
import { domainInfoOf, elapsedOf, fingerprintOf, summarize, type CurrentRecording, type eventWithTime, type RecordingMeta } from "@/lib/recording";
import {
  appendEvents,
  clearCurrentRecording,
  getCurrentRecording,
  notifyRecordingsChanged,
  readEvents,
  rememberProjectForHost,
  rememberRoleForHost,
  saveMeta,
  setCurrentRecording,
  setPref,
  takeRecordingNumber,
} from "@/lib/storage";
import { removeRecordings } from "@/lib/storage/db";
import { FRAME_TOKEN_KEY } from "@/lib/content/frames";
import { PAGE_CONTEXT_KEY } from "@/lib/content/page-events";
import { PENDING_EVENTS_PREFIX } from "@/lib/content/port";
import { LastActionTracker } from "./last-action";
import {
  CANCELLED_RECORDING_KEY,
  isContentToBackground,
  RECORDER_RUNTIME_KEY,
  RecorderError,
  type BackgroundToContent,
  type CancelResult,
  type ContentCommand,
  type ContentToBackground,
  type LastAction,
  type RecorderState,
  type RecordingSession,
  type StartOptions,
  type StopResult,
} from "./messages";

/**
 * 錄製流程的指揮中心（只在 service worker 裡有一個）。
 *
 * - 狀態機：待命 → 錄製中 ⇄ 暫停中 → 待命（停止並存檔，或取消錄製＝不存檔、刪掉事件）。錄製狀態（CurrentRecording）存在 storage.session，
 *   計時點、最後一筆等執行中的資料存在 RECORDER_RUNTIME_KEY，service worker 被喚醒時從這兩個地方恢復。
 * - 事件：起始分頁頂層 frame 的 content script 用長連線送來，先放記憶體，每 FLUSH_INTERVAL_MS 批次寫進 IndexedDB。
 * - 唯一寫入 IndexedDB（錄製中的事件、存檔）和錄製狀態的地方。
 *
 * 瀏覽器 API 都經過 RecorderDeps，單元測試可以換成假的分頁和長連線。
 */

export const FLUSH_INTERVAL_MS = 1000;
/** 等 content script 回 ack 的上限（分頁卡住或已經關掉時不要一直等） */
export const ACK_TIMEOUT_MS = 2000;

const CUSTOM_EVENT = 5;
const FULL_SNAPSHOT = 2;

/** chrome.runtime.Port 用到的部分 */
export interface PortLike {
  name: string;
  sender?: { tab?: { id?: number }; frameId?: number };
  postMessage(message: BackgroundToContent): void;
  disconnect(): void;
  onMessage: { addListener(callback: (message: unknown) => void): void };
  onDisconnect: { addListener(callback: () => void): void };
}

export interface RecorderDeps {
  /** 送給分頁的頂層 frame；沒有 content script 時要 reject */
  sendToTab(tabId: number, message: ContentCommand): Promise<unknown>;
  /** 分頁資訊；分頁不存在時回傳 undefined */
  getTab(tabId: number): Promise<{ id?: number; url?: string } | undefined>;
  /** 目前視窗的作用中分頁 */
  activeTabId(): Promise<number | undefined>;
  now(): number;
  randomId(): string;
  flushIntervalMs?: number;
  ackTimeoutMs?: number;
}

/** 存在 storage.session 的執行中資料 */
export interface RecorderRuntime {
  recordingId: string;
  /** 已經開始過幾次 rrweb（第一次之後的都是接續，recording-start 的 resumed 為 true） */
  segments: number;
  /** 這段錄製的第一個事件（計時點的 offset 從這裡算） */
  firstEvent: eventWithTime | null;
  /** 收到的所有自訂事件（type 5） */
  customEvents: eventWithTime[];
  lastAction: LastAction | null;
}

export const browserDeps: RecorderDeps = {
  sendToTab: (tabId, message) => browser.tabs.sendMessage(tabId, message, { frameId: 0 }),
  getTab: async (tabId) => {
    try {
      return await browser.tabs.get(tabId);
    } catch {
      return undefined;
    }
  },
  activeTabId: async () => (await browser.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.id,
  now: () => Date.now(),
  randomId: () => crypto.randomUUID(),
};

function isEvent(value: unknown): value is eventWithTime {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as eventWithTime).type === "number" &&
    typeof (value as eventWithTime).timestamp === "number"
  );
}

const tagOf = (event: eventWithTime) => (event.data as { tag?: unknown } | undefined)?.tag;

function hostOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.host : undefined;
  } catch {
    return undefined;
  }
}

export class Recorder {
  private current: CurrentRecording | null = null;
  private runtime: RecorderRuntime | null = null;
  private tracker: LastActionTracker | null = null;
  private buffer: eventWithTime[] = [];
  private runtimeDirty = false;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private writing: Promise<void> = Promise.resolve();
  /** 起始分頁目前的長連線 */
  private port: PortLike | null = null;
  private pendingAcks = new Map<string, () => void>();
  /** 暫停時正在等 content script 送完剩下的事件（這段時間的事件還要收） */
  private draining = false;
  /** start／stop／pause／resume／分頁關閉依序執行 */
  private operations: Promise<unknown> = Promise.resolve();
  private restoredFlag = false;
  readonly restored: Promise<void>;

  constructor(private readonly deps: RecorderDeps) {
    this.restored = this.restore()
      .catch((error: unknown) => console.error("[StepTrace] 無法恢復錄製狀態", error))
      .finally(() => {
        this.restoredFlag = true;
      });
  }

  // ─── 對外的操作 ────────────────────────────────────────────────

  async start(options: StartOptions, senderTabId?: number): Promise<RecorderState> {
    await this.restored;
    return this.enqueue(async () => {
      if (this.current) throw new RecorderError("already-recording", "已經在錄製中，請先停止目前的錄製。");
      const name = typeof options?.name === "string" ? options.name.trim() : "";
      const project = typeof options?.project === "string" ? options.project.trim() : "";
      if (!name) throw new RecorderError("invalid-options", "請輸入操作情境名稱。");
      if (!project) throw new RecorderError("invalid-options", "請輸入專案名稱。");
      const maskInputs = options.maskInputs !== false;
      const role = typeof options?.role === "string" ? options.role.trim() : "";

      const tabId = options.tabId ?? senderTabId ?? (await this.deps.activeTabId());
      const tab = tabId === undefined ? undefined : await this.deps.getTab(tabId);
      if (tabId === undefined || !tab) throw new RecorderError("tab-unavailable", "找不到要錄製的分頁。");
      try {
        await this.deps.sendToTab(tabId, { type: "steptrace:ping" });
      } catch {
        throw new RecorderError(
          "tab-unavailable",
          "這個分頁沒辦法錄製。如果分頁是在安裝或更新 StepTrace 之前打開的，請重新整理後再試。",
        );
      }

      const number = await takeRecordingNumber();
      const current: CurrentRecording = {
        id: this.deps.randomId(),
        name,
        project,
        startedAt: new Date(this.deps.now()).toISOString(),
        tabId,
        maskInputs,
        number,
        paused: false,
        ...(role ? { role } : {}),
      };
      this.current = current;
      this.runtime = { recordingId: current.id, segments: 0, firstEvent: null, customEvents: [], lastAction: null };
      this.tracker = new LastActionTracker(maskInputs);
      this.buffer = [];
      await setCurrentRecording(current);
      await this.saveRuntime();

      // 記住這個網域的專案名稱和遮罩選擇，下次開始錄製時帶入
      try {
        const host = hostOf(tab.url);
        if (host) await rememberProjectForHost(host, project);
        if (host && role) await rememberRoleForHost(host, role);
        await setPref("maskInputs", maskInputs);
      } catch (error) {
        console.warn("[StepTrace] 無法記住錄製設定", error);
      }

      // 請起始分頁連線；失敗（例如剛好在換頁）也沒關係，新頁面載入後 content script 會自己連線
      this.deps.sendToTab(tabId, { type: "steptrace:connect" }).catch(() => undefined);
      return this.snapshot();
    });
  }

  async stop(): Promise<StopResult> {
    await this.restored;
    return this.enqueue(() => this.finish(true));
  }

  /**
   * 回放錄製中的那一段時自動暫停：等 content script 送完、寫一筆 recording-stop、全部寫進 IndexedDB 才回傳。
   * 已經暫停（包括手動暫停）就不做事。
   */
  async pause(): Promise<RecorderState> {
    await this.restored;
    return this.enqueue(async () => {
      const current = this.requireCurrent();
      if (current.paused) return this.snapshot();
      await this.pauseNow(false);
      return this.snapshot();
    });
  }

  /** 關掉回放時繼續。手動暫停的不繼續（任務 21：手動暫停後回放，關掉回放仍維持暫停） */
  async resume(): Promise<RecorderState> {
    await this.restored;
    return this.enqueue(async () => {
      const current = this.requireCurrent();
      if (!current.paused || current.manualPause) return this.snapshot();
      await this.resumeNow();
      return this.snapshot();
    });
  }

  /**
   * 手動暫停（任務 21）。已經因為回放暫停時，改成手動暫停（關掉回放也不會自動繼續），不再寫一筆 recording-stop。
   */
  async pauseManually(): Promise<RecorderState> {
    await this.restored;
    return this.enqueue(async () => {
      const current = this.requireCurrent();
      if (current.paused) {
        if (!current.manualPause) {
          this.current = { ...current, manualPause: true };
          await setCurrentRecording(this.current);
        }
        return this.snapshot();
      }
      await this.pauseNow(true);
      return this.snapshot();
    });
  }

  /** 手動繼續（任務 21）：不管是哪一種暫停都繼續，寫 recording-start（resumed）並重新拍完整快照 */
  async resumeManually(): Promise<RecorderState> {
    await this.restored;
    return this.enqueue(async () => {
      const current = this.requireCurrent();
      if (!current.paused) return this.snapshot();
      await this.resumeNow();
      return this.snapshot();
    });
  }

  /**
   * 取消錄製（任務 20）：不存檔。錄製中、暫停中都可以。
   * 先停止收事件、清掉錄製狀態（各介面馬上回到待命），請 content script 停掉 rrweb 並丟掉沒送出的事件，
   * 等正在寫的事件寫完，再把這段的事件從 IndexedDB 刪掉。之後晚到的事件（content script 還在送、
   * 重新連線、上一頁暫存的）都不會再寫回去：沒有錄製中的那段就不收，暫存的事件比對 id 也對不上。
   */
  async cancel(): Promise<CancelResult> {
    await this.restored;
    return this.enqueue(() => this.discard());
  }

  async getState(): Promise<RecorderState> {
    await this.restored;
    return this.snapshot();
  }

  // ─── 瀏覽器事件 ────────────────────────────────────────────────

  /** runtime.onConnect（只轉給名稱是 RECORDING_PORT 的連線） */
  handleConnect(port: PortLike): void {
    port.onMessage.addListener((message) => {
      if (this.restoredFlag) this.handlePortMessage(port, message);
      else void this.restored.then(() => this.handlePortMessage(port, message));
    });
    port.onDisconnect.addListener(() => {
      if (this.port !== port) return;
      this.port = null;
      // 送不到了，不用再等 ack
      for (const resolve of this.pendingAcks.values()) resolve();
    });
  }

  /** tabs.onRemoved：起始分頁被關掉時自動停止並存檔 */
  async handleTabRemoved(tabId: number): Promise<void> {
    await this.restored;
    if (this.current?.tabId !== tabId) return;
    await this.enqueue(async () => {
      if (this.current?.tabId !== tabId) return;
      this.port = null;
      await this.finish(false);
    });
  }

  // ─── 內部 ──────────────────────────────────────────────────────

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.operations.then(operation);
    this.operations = result.catch(() => undefined);
    return result;
  }

  private requireCurrent(): CurrentRecording {
    if (!this.current) throw new RecorderError("not-recording", "目前沒有在錄製。");
    return this.current;
  }

  private sessionOf(current: CurrentRecording): RecordingSession {
    const session: RecordingSession = {
      id: current.id,
      name: current.name,
      project: current.project,
      maskInputs: current.maskInputs,
    };
    if (current.role) session.role = current.role;
    return session;
  }

  private isFromStartTab(port: PortLike): boolean {
    return !!this.current && port.sender?.tab?.id === this.current.tabId && (port.sender.frameId ?? 0) === 0;
  }

  private post(port: PortLike, message: BackgroundToContent): void {
    try {
      port.postMessage(message);
    } catch {
      // 已經斷線
    }
  }

  private handlePortMessage(port: PortLike, message: unknown): void {
    if (!isContentToBackground(message)) return;
    switch (message.type) {
      case "hello":
        this.handleHello(port, message);
        return;
      case "events":
        // 其他分頁、其他 frame、沒在錄製時的事件一律不收
        if (this.isFromStartTab(port) && Array.isArray(message.events)) this.receive(message.events.filter(isEvent));
        return;
      case "ack":
        this.pendingAcks.get(message.requestId)?.();
        return;
    }
  }

  private handleHello(port: PortLike, message: Extract<ContentToBackground, { type: "hello" }>): void {
    const current = this.current;
    if (!current || !this.isFromStartTab(port)) {
      this.post(port, { type: "idle" });
      port.disconnect();
      return;
    }
    this.port = port;
    const session = this.sessionOf(current);
    if (current.paused) this.post(port, { type: "standby", session });
    else if (message.recordingId === current.id) this.post(port, { type: "continue", session });
    else this.beginSegment(port);
  }

  /** 請 content script 開始一段 rrweb（第一次之後都是接續） */
  private beginSegment(port: PortLike): void {
    const current = this.current;
    const runtime = this.runtime;
    if (!current || !runtime) return;
    const resumed = runtime.segments > 0;
    runtime.segments += 1;
    this.markRuntimeDirty();
    this.post(port, { type: "record", session: this.sessionOf(current), resumed });
  }

  /** 收事件。暫停中（已經等 content script 送完之後）不收，任務 21：暫停中不錄任何事件 */
  private receive(events: eventWithTime[], fromBackground = false): void {
    const runtime = this.runtime;
    if (!this.current || !runtime || events.length === 0) return;
    if (this.current.paused && !this.draining && !fromBackground) return;
    if (!runtime.firstEvent) runtime.firstEvent = events[0] ?? null;
    for (const event of events) if (event.type === CUSTOM_EVENT) runtime.customEvents.push(event);
    this.tracker?.push(events);
    this.buffer.push(...events);
    this.markRuntimeDirty();
  }

  private markRuntimeDirty(): void {
    this.runtimeDirty = true;
    if (this.flushTimer !== null) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flush();
    }, this.deps.flushIntervalMs ?? FLUSH_INTERVAL_MS);
  }

  /** 把記憶體裡的事件寫進 IndexedDB，並存執行中的資料；依序執行，回傳時之前收到的事件都已寫入 */
  private flush(): Promise<void> {
    if (this.flushTimer !== null) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    const recordingId = this.current?.id;
    const batch = this.buffer.splice(0);
    const saveRuntime = this.runtimeDirty;
    this.runtimeDirty = false;
    this.writing = this.writing
      .then(async () => {
        if (recordingId && batch.length) await appendEvents(recordingId, batch);
        if (saveRuntime) await this.saveRuntime();
      })
      .catch((error: unknown) => console.error("[StepTrace] 無法寫入錄製事件", error));
    return this.writing;
  }

  private async saveRuntime(): Promise<void> {
    const runtime = this.runtime;
    if (!runtime) return;
    runtime.lastAction = this.tracker?.lastAction ?? runtime.lastAction;
    await browser.storage.session.set({ [RECORDER_RUNTIME_KEY]: runtime });
  }

  /**
   * 暫停：停 content script 的 rrweb、等它送完，補一筆 recording-stop（暫停區間的開頭），寫進 IndexedDB。
   * 兩種暫停都一樣（任務 21：回放造成的暫停也不算長度）。
   */
  private async pauseNow(manual: boolean): Promise<void> {
    const current = this.requireCurrent();
    const next: CurrentRecording = { ...current, paused: true, pausedAt: this.deps.now() };
    if (manual) next.manualPause = true;
    else delete next.manualPause;
    this.current = next;
    await setCurrentRecording(next);
    this.draining = true;
    try {
      await this.requestAck("pause");
    } finally {
      this.draining = false;
    }
    this.writeStopIfRecording();
    await this.flush();
  }

  /** 繼續：暫停的時間加進 pausedMs，請 content script 重新開始一段（recording-start resumed＋完整快照） */
  private async resumeNow(): Promise<void> {
    const current = this.requireCurrent();
    const now = this.deps.now();
    const pausedMs = (current.pausedMs ?? 0) + (typeof current.pausedAt === "number" ? Math.max(0, now - current.pausedAt) : 0);
    const next: CurrentRecording = { ...current, paused: false, pausedMs };
    delete next.pausedAt;
    delete next.manualPause;
    this.current = next;
    await setCurrentRecording(next);
    if (this.port) this.beginSegment(this.port);
  }

  /** 最後一筆錄製起訖事件不是 recording-stop 時補一筆（暫停、停止共用） */
  private writeStopIfRecording(): void {
    const current = this.current;
    const runtime = this.runtime;
    if (!current || !runtime) return;
    const lifecycle = runtime.customEvents.filter((event) => {
      const tag = tagOf(event);
      return tag === "recording-start" || tag === "recording-stop";
    });
    const last = lifecycle[lifecycle.length - 1];
    if (last && tagOf(last) === "recording-stop") return;
    this.receive(
      [
        {
          type: CUSTOM_EVENT,
          timestamp: this.deps.now(),
          data: { tag: "recording-stop", payload: { name: current.name } },
        } as eventWithTime,
      ],
      true,
    );
  }

  /** 請 content script 暫停或停止，等它送完剩下的事件（沒有連線或逾時就不等） */
  private async requestAck(type: "pause" | "stop"): Promise<void> {
    const port = this.port;
    if (!port) return;
    const requestId = this.deps.randomId();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const acked = new Promise<void>((resolve) => {
      this.pendingAcks.set(requestId, resolve);
      timer = setTimeout(resolve, this.deps.ackTimeoutMs ?? ACK_TIMEOUT_MS);
    });
    try {
      port.postMessage({ type, requestId });
      await acked;
    } catch {
      // 已經斷線
    } finally {
      clearTimeout(timer);
      this.pendingAcks.delete(requestId);
    }
  }

  /** 停止並存檔。notifyContent 為 false（分頁已關掉）時不等 content script */
  private async finish(notifyContent: boolean): Promise<StopResult> {
    const current = this.requireCurrent();
    if (notifyContent && !current.paused) await this.requestAck("stop");

    // content script 沒寫到 recording-stop（分頁關掉、逾時）時由這裡補一筆；暫停中已經有暫停時寫的那筆
    this.writeStopIfRecording();
    await this.flush();

    const events = await readEvents(current.id);
    let meta: RecordingMeta | null = null;
    if (events.some((event) => event.type === FULL_SNAPSHOT)) {
      const summary = summarize(events);
      meta = {
        id: current.id,
        name: current.name,
        project: current.project,
        startedAt: current.startedAt,
        stoppedAt: new Date(this.deps.now()).toISOString(),
        durationMs: summary.durationMs,
        features: summary.features,
        roles: summary.roles,
        size: summary.size,
        // 任務 19：起始網域與網頁送的功能（從錄製檔第一個頁面網址推得，和舊錄製的補寫一致）
        ...domainInfoOf(events),
        fingerprint: fingerprintOf(events, current.name),
        number: current.number,
      };
      await saveMeta(meta);
    } else {
      // 錄不到任何畫面（例如分頁一直停在不能錄的頁面）：不放進清單，丟掉零碎的事件
      await removeRecordings([current.id]);
    }

    // 先清記憶體再清 storage：訂閱 storage 變動的頁面馬上 getState 時才會拿到待命
    this.current = null;
    this.runtime = null;
    this.tracker = null;
    this.buffer = [];
    this.runtimeDirty = false;
    await clearCurrentRecording();
    await browser.storage.session.remove(RECORDER_RUNTIME_KEY);

    const port = this.port;
    this.port = null;
    if (port) {
      this.post(port, { type: "saved", recordingId: current.id, name: current.name, saved: !!meta });
      port.disconnect();
    }
    return { meta };
  }

  /** 取消錄製：見 cancel() */
  private async discard(): Promise<CancelResult> {
    const current = this.requireCurrent();
    const recordingId = current.id;

    // 1. 不再收事件：記憶體裡還沒寫的直接丟掉，排定的寫入取消
    if (this.flushTimer !== null) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    this.buffer = [];
    this.runtimeDirty = false;
    this.current = null;
    this.runtime = null;
    this.tracker = null;

    // 2. 先寫「取消中」標記，再清錄製狀態（訂閱的頁面、工具列圖示馬上回到待命）
    await browser.storage.session.set({ [CANCELLED_RECORDING_KEY]: recordingId });
    await clearCurrentRecording();
    await browser.storage.session.remove(RECORDER_RUNTIME_KEY);

    // 3. 請 content script 停掉 rrweb（含子 frame）、丟掉沒送出的事件，然後斷線
    const port = this.port;
    this.port = null;
    for (const resolve of this.pendingAcks.values()) resolve();
    if (port) {
      this.post(port, { type: "discarded", recordingId });
      port.disconnect();
    }

    // 4. 等正在寫的那批寫完，再刪掉這段的事件
    await this.writing;
    await this.purge(recordingId);
    return { recordingId };
  }

  /** 刪掉取消的那段：IndexedDB 的事件（和中繼資料，如果有）、content script 暫存在 storage.session 的資料 */
  private async purge(recordingId: string): Promise<void> {
    await removeRecordings([recordingId]);
    try {
      const all = await browser.storage.session.get(null);
      const keys = Object.keys(all).filter(
        (key) => key.startsWith(PENDING_EVENTS_PREFIX) || key === PAGE_CONTEXT_KEY || key === FRAME_TOKEN_KEY,
      );
      if (keys.length) await browser.storage.session.remove(keys);
    } catch (error) {
      console.warn("[StepTrace] 無法清掉暫存的錄製資料", error);
    }
    await browser.storage.session.remove(CANCELLED_RECORDING_KEY);
    // 這段不在清單裡，但正開著它的回放頁要知道它不見了
    await notifyRecordingsChanged("deleted", [recordingId]);
  }

  private snapshot(): RecorderState {
    const current = this.current;
    const runtime = this.runtime;
    if (!current || !runtime) {
      return { status: "idle", recording: null, elapsedMs: 0, lastAction: null, timeline: [], connected: false };
    }
    const first = runtime.firstEvent;
    const timeline = !first ? [] : first.type === CUSTOM_EVENT ? [...runtime.customEvents] : [first, ...runtime.customEvents];
    return {
      status: current.paused ? "paused" : "recording",
      recording: { ...current },
      elapsedMs: elapsedOf(current, this.deps.now()),
      lastAction: this.tracker?.lastAction ?? runtime.lastAction,
      timeline,
      connected: this.port !== null,
    };
  }

  /** service worker 被喚醒時：從 storage.session 讀回錄製狀態；起始分頁已經不在就直接存檔 */
  private async restore(): Promise<void> {
    // 上次取消到一半 service worker 就被關掉：把沒刪完的刪掉
    const cancelled = (await browser.storage.session.get(CANCELLED_RECORDING_KEY))[CANCELLED_RECORDING_KEY];
    if (typeof cancelled === "string") {
      if ((await getCurrentRecording())?.id === cancelled) await clearCurrentRecording();
      await browser.storage.session.remove(RECORDER_RUNTIME_KEY);
      await this.purge(cancelled);
    }
    const current = await getCurrentRecording();
    const stored = (await browser.storage.session.get(RECORDER_RUNTIME_KEY))[RECORDER_RUNTIME_KEY] as
      | RecorderRuntime
      | undefined;
    if (!current) {
      if (stored) await browser.storage.session.remove(RECORDER_RUNTIME_KEY);
      return;
    }
    this.current = current;
    this.runtime =
      stored?.recordingId === current.id
        ? stored
        : // 沒有執行中的資料（不應該發生）：當成已經開始過，下一次連線算接續
          { recordingId: current.id, segments: 1, firstEvent: null, customEvents: [], lastAction: null };
    this.tracker = new LastActionTracker(current.maskInputs, this.runtime.lastAction);
    if (!(await this.deps.getTab(current.tabId))) {
      // 分頁在 service worker 休眠時被關掉了
      void this.enqueue(() => this.finish(false)).catch((error: unknown) =>
        console.error("[StepTrace] 無法存檔已關閉分頁的錄製", error),
      );
    }
  }
}
