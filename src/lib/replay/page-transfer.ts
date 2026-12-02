import type { eventWithTime } from "@/lib/recording";

/**
 * 「網頁上回放」（任務 17）service worker ⇄ 回放覆蓋層的長連線協定，以及把事件分段傳送的純函式。
 *
 * 為什麼要分段：content script（覆蓋層）讀不到擴充功能的 IndexedDB，事件只能由 service worker 讀出來傳過去。
 * runtime 的訊息會整個 JSON 序列化，單一訊息上限 64 MiB，大的錄製一次送會失敗，也會讓兩邊卡住很久。
 * 所以依 JSON 長度把事件切成一批一批（預設每批約 512 KB）；單一事件（通常是很大的完整快照）超過
 * 單則上限（預設 8 MB）時，把它的 JSON 字串切成幾段，覆蓋層收齊後再 JSON.parse。
 */

/** 覆蓋層用 `runtime.connect({ name: REPLAY_PAGE_PORT })` 連線 */
export const REPLAY_PAGE_PORT = "steptrace:replay-page";

/** 一批事件的目標大小（JSON 字元數） */
export const CHUNK_TARGET_CHARS = 512 * 1024;
/** 單一事件超過這個大小就拆成字串片段 */
export const PART_MAX_CHARS = 8 * 1024 * 1024;
/** 覆蓋層每隔多久送一次 ping（有訊息往來時 Chrome 不會讓 service worker 休眠） */
export const REPLAY_PING_MS = 20_000;

/** 開始播放需要的資訊 */
export interface ReplayPageSession {
  recordingId: string;
  /** 從哪個時間點開始（毫秒）；沒有就從頭 */
  t?: number;
  /** 播放速度（1、2、4）；沒有就 1×（從小視窗切過來時帶著） */
  speed?: number;
  /** 錄製名稱（螢幕閱讀器的說明用） */
  name: string;
  /** 是不是錄製中的那段（已暫停） */
  live: boolean;
  /** 事件總數（覆蓋層顯示讀取進度、確認收齊） */
  total: number;
}

/** service worker → 覆蓋層 */
export type ReplayPageToOverlay =
  /** 要播哪一段；接著會送 events／event-part，最後 end */
  | { type: "start"; session: ReplayPageSession }
  | { type: "events"; events: eventWithTime[] }
  /** 一個很大的事件的其中一段 JSON 字串；`last` 為 true 時收齊，接起來 JSON.parse */
  | { type: "event-part"; text: string; last: boolean }
  | { type: "end" }
  /** 讀不到或沒有內容可以播放：顯示訊息後關閉 */
  | { type: "error"; message: string }
  /** 請覆蓋層關閉（例如已經改用小視窗） */
  | { type: "close" };

/** 覆蓋層 → service worker */
export type OverlayToReplayPage =
  /**
   * 連線後第一則。`attached` 是覆蓋層正在播的錄製（service worker 重新啟動後重新連線時帶著），
   * 新注入的覆蓋層為 null，service worker 會送等著播的那段。
   */
  | { type: "hello"; attached: string | null }
  /** 播放器建好、畫面正常 */
  | { type: "ready" }
  /** 播放器載入失敗（CSP 等）：service worker 改用小視窗，從 `t` 接著播 */
  | { type: "failed"; reason: string; t: number; speed?: number }
  /** 使用者按「改用小視窗」：從 `t` 接著播 */
  | { type: "switch-to-window"; t: number; speed?: number }
  | { type: "ping" };

export function isOverlayMessage(message: unknown): message is OverlayToReplayPage {
  if (typeof message !== "object" || message === null) return false;
  const type = (message as { type?: unknown }).type;
  return type === "hello" || type === "ready" || type === "failed" || type === "switch-to-window" || type === "ping";
}

export interface ChunkLimits {
  /** 一批的目標大小（JSON 字元數） */
  chunkChars: number;
  /** 單一事件超過就拆成字串片段 */
  partChars: number;
}

const DEFAULT_LIMITS: ChunkLimits = { chunkChars: CHUNK_TARGET_CHARS, partChars: PART_MAX_CHARS };

/**
 * 把事件依序切成要送的訊息（`events` 或連續幾則 `event-part`），順序和原本相同。
 * 一批至少一個事件；放不下下一個事件就先送出這批。
 */
export function* chunkEvents(
  events: readonly eventWithTime[],
  limits: ChunkLimits = DEFAULT_LIMITS,
): Generator<Extract<ReplayPageToOverlay, { type: "events" | "event-part" }>> {
  let batch: eventWithTime[] = [];
  let size = 0;
  for (const event of events) {
    const json = JSON.stringify(event);
    if (json.length > limits.partChars) {
      if (batch.length) yield { type: "events", events: batch };
      batch = [];
      size = 0;
      for (let at = 0; at < json.length; at += limits.partChars) {
        const text = json.slice(at, at + limits.partChars);
        yield { type: "event-part", text, last: at + limits.partChars >= json.length };
      }
      continue;
    }
    if (batch.length && size + json.length > limits.chunkChars) {
      yield { type: "events", events: batch };
      batch = [];
      size = 0;
    }
    batch.push(event);
    size += json.length;
  }
  if (batch.length) yield { type: "events", events: batch };
}

/** 覆蓋層這邊把分段收回來 */
export class EventAssembler {
  private readonly events: eventWithTime[] = [];
  private parts: string[] = [];

  add(message: Extract<ReplayPageToOverlay, { type: "events" | "event-part" }>): void {
    if (message.type === "events") {
      if (this.parts.length) throw new Error("事件片段還沒收齊就收到下一批");
      this.events.push(...message.events);
      return;
    }
    this.parts.push(message.text);
    if (message.last) {
      const json = this.parts.join("");
      this.parts = [];
      this.events.push(JSON.parse(json) as eventWithTime);
    }
  }

  get count(): number {
    return this.events.length;
  }

  /** 收完（`end`）時取出；還有沒收齊的片段時拋錯 */
  finish(): eventWithTime[] {
    if (this.parts.length) throw new Error("最後一個事件的片段沒有收齊");
    return this.events;
  }
}
