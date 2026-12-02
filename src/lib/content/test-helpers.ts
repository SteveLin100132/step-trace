import type { BackgroundToContent, ContentToBackground, RecordingSession } from "@/lib/background/messages";
import type { eventWithTime } from "@/lib/recording";
import { ContentRecorder, type ContentRecorderDeps } from "./controller";
import { PageContextStore, type PageSignalSource, type PageSnapshot, type StorageAreaLike } from "./page-events";
import { PendingStore, type ContentPortLike } from "./port";
import { RrwebRecorder, type RrwebApi, type StepTraceRecordOptions } from "./record";

/** 測試用：記憶體裡的 storage.session */
export class MemoryArea implements StorageAreaLike {
  data: Record<string, unknown> = {};
  async get(keys: string | null): Promise<Record<string, unknown>> {
    if (keys === null) return structuredClone(this.data);
    return keys in this.data ? { [keys]: structuredClone(this.data[keys]) } : {};
  }
  async set(items: Record<string, unknown>): Promise<void> {
    Object.assign(this.data, structuredClone(items));
  }
  async remove(keys: string | string[]): Promise<void> {
    for (const key of Array.isArray(keys) ? keys : [keys]) delete this.data[key];
  }
}

/** 測試用：content script 這一端的長連線（service worker 那一端由測試操作） */
export class FakeContentPort implements ContentPortLike {
  sent: ContentToBackground[] = [];
  disconnected = false;
  private messageListeners: Array<(message: unknown) => void> = [];
  private disconnectListeners: Array<() => void> = [];

  postMessage(message: ContentToBackground): void {
    if (this.disconnected) throw new Error("Attempting to use a disconnected port object");
    this.sent.push(structuredClone(message));
  }
  disconnect(): void {
    this.disconnected = true;
  }
  onMessage = { addListener: (callback: (message: unknown) => void) => void this.messageListeners.push(callback) };
  onDisconnect = { addListener: (callback: () => void) => void this.disconnectListeners.push(callback) };

  /** service worker 送訊息 */
  reply(message: BackgroundToContent): void {
    for (const listener of this.messageListeners) listener(message);
  }
  /** service worker 那一端斷線（休眠、呼叫 disconnect） */
  drop(): void {
    this.disconnected = true;
    for (const listener of this.disconnectListeners) listener();
  }
  /** 送出的所有事件 */
  events(): eventWithTime[] {
    return this.sent.flatMap((message) => (message.type === "events" ? message.events : []));
  }
}

/** 測試用：假的 rrweb。record() 同步送出 Meta 和完整快照，和真的 rrweb 一樣 */
export class FakeRrweb implements RrwebApi {
  options: StepTraceRecordOptions | null = null;
  starts = 0;
  clock = 1_700_000_000_000;
  constructor(private readonly href: () => string = () => "https://a.example.com/") {}

  record(options: StepTraceRecordOptions): () => void {
    this.options = options;
    this.starts += 1;
    const emit = options.emit;
    emit(this.event(4, { href: this.href(), width: 1280, height: 720 }));
    emit(this.event(2, { node: { type: 0, childNodes: [], id: 1 }, initialOffset: { top: 0, left: 0 } }));
    return () => {
      if (this.options === options) this.options = null;
    };
  }

  addCustomEvent(tag: string, payload: unknown): void {
    if (!this.options) throw new Error("please add custom event after start recording");
    this.options.emit(this.event(5, { tag, payload }));
  }

  /** 模擬使用者操作（IncrementalSnapshot） */
  interact(): void {
    this.options?.emit(this.event(3, { source: 2, type: 2, id: 1 }));
  }

  private event(type: number, data: unknown): eventWithTime {
    this.clock += 10;
    return { type, data, timestamp: this.clock } as eventWithTime;
  }
}

export const session: RecordingSession = { id: "rec-1", name: "請假流程", project: "人資系統", maskInputs: true };

/** 測試用的網頁：目前的網址與標題，和手動觸發的換頁訊號 */
export class FakePage {
  snapshot: PageSnapshot = { url: "https://a.example.com/", title: "首頁" };
  private listeners = new Set<() => void>();
  signals: PageSignalSource = (onSignal) => {
    this.listeners.add(onSignal);
    return () => this.listeners.delete(onSignal);
  };
  navigate(url: string, title = this.snapshot.title): void {
    this.snapshot = { url, title };
    for (const listener of this.listeners) listener();
  }
  get watching(): number {
    return this.listeners.size;
  }
}

export interface Harness {
  recorder: ContentRecorder;
  rrweb: FakeRrweb;
  ports: FakeContentPort[];
  port(): FakeContentPort;
  area: MemoryArea;
  page: FakePage;
  frames: { starts: boolean[]; stops: number };
  /** 設成 true 之後 connect 都會拋錯（模擬擴充功能被重新載入） */
  control: { failConnect: boolean };
}

/** 一個「頁面載入」：新的 ContentRecorder，共用同一個 storage（模擬換頁） */
export function createHarness(
  area = new MemoryArea(),
  extra: Partial<ContentRecorderDeps> = {},
): Harness {
  const page = new FakePage();
  const rrweb = new FakeRrweb(() => page.snapshot.url);
  const ports: FakeContentPort[] = [];
  const frames = { starts: [] as boolean[], stops: 0 };
  const control = { failConnect: false };
  const recorder = new ContentRecorder({
    connect: () => {
      if (control.failConnect) throw new Error("Extension context invalidated.");
      const port = new FakeContentPort();
      ports.push(port);
      return port;
    },
    rrweb: new RrwebRecorder(rrweb),
    snapshot: () => page.snapshot,
    pageSignals: page.signals,
    pageContext: new PageContextStore(area),
    pending: new PendingStore(area),
    frames: {
      start: async (maskInputs) => void frames.starts.push(maskInputs),
      stop: () => void (frames.stops += 1),
    },
    mayBeRecording: async () => "steptrace:current-recording" in area.data,
    batchMs: 50,
    pageDebounceMs: 300,
    reconnectDelayMs: () => 10,
    ...extra,
  });
  return {
    recorder,
    rrweb,
    ports,
    port: () => {
      const last = ports[ports.length - 1];
      if (!last) throw new Error("沒有連線");
      return last;
    },
    area,
    page,
    frames,
    control,
  };
}

/** 事件的簡短描述：Meta→"meta"、完整快照→"full"、自訂事件→tag、其他→"inc" */
export function shape(events: eventWithTime[]): string[] {
  return events.map((event) => {
    if (event.type === 4) return "meta";
    if (event.type === 2) return "full";
    if (event.type === 5) return (event.data as { tag: string }).tag;
    return "inc";
  });
}

export function customPayload(events: eventWithTime[], tag: string, index = 0): Record<string, unknown> | undefined {
  const found = events.filter((event) => event.type === 5 && (event.data as { tag: string }).tag === tag)[index];
  return found ? ((found.data as { payload: Record<string, unknown> }).payload ?? {}) : undefined;
}
