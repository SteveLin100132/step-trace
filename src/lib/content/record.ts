import { record as rrwebRecord } from "rrweb";
import type { eventWithTime, RecordingEventPayloads, RecordingEventTag } from "@/lib/recording";

/**
 * rrweb 的薄包裝：只負責「用步跡的選項開始／停止 rrweb、寫自訂事件」。
 * rrweb 的 record 在一個 JavaScript 環境裡只能跑一份，所以一個 frame 只建一個 RrwebRecorder。
 */

/** 傳給 rrweb record() 的選項（只列步跡用到的欄位） */
export interface StepTraceRecordOptions {
  emit: (event: eventWithTime) => void;
  blockClass: string;
  maskInputOptions: { password: true };
  maskAllInputs?: true;
  recordCrossOriginIframes: true;
  recordAfter: "DOMContentLoaded";
}

/** rrweb 的介面（測試換成假的） */
export interface RrwebApi {
  record(options: StepTraceRecordOptions): (() => void) | undefined;
  addCustomEvent(tag: string, payload: unknown): void;
}

export const defaultRrwebApi: RrwebApi = {
  record: (options) => rrwebRecord<eventWithTime>(options),
  addCustomEvent: (tag, payload) => rrwebRecord.addCustomEvent(tag, payload),
};

/**
 * 步跡的 rrweb 選項：
 * - `rr-block`：步跡自己的介面（浮動膠囊）和網頁自己標記的元素不錄。
 * - 密碼一律遮罩；勾選「遮罩所有輸入」時再加 `maskAllInputs`（密碼仍然遮罩）。
 * - `recordCrossOriginIframes`：頂層 frame 接收跨網域 iframe 送上來的事件；子 frame 的 rrweb 會把事件交給父 frame。
 * - `recordAfter: "DOMContentLoaded"`：content script 在 document_end 注入，不用等到 load 才產生完整快照。
 */
export function recordOptionsOf(maskInputs: boolean, emit: (event: eventWithTime) => void): StepTraceRecordOptions {
  return {
    emit,
    blockClass: "rr-block",
    maskInputOptions: { password: true },
    ...(maskInputs ? { maskAllInputs: true as const } : {}),
    recordCrossOriginIframes: true,
    recordAfter: "DOMContentLoaded",
  };
}

export class RrwebRecorder {
  private stopFn: (() => void) | null = null;

  constructor(private readonly api: RrwebApi = defaultRrwebApi) {}

  get running(): boolean {
    return this.stopFn !== null;
  }

  /**
   * 開始錄製（已經在跑就先停掉再開始，會產生新的完整快照）。
   * rrweb 在 record() 裡就會同步送出 Meta 和完整快照。回傳 false 表示 rrweb 沒有啟動（例如子 frame 和父 frame 同網域，由父 frame 錄）。
   */
  start(maskInputs: boolean, emit: (event: eventWithTime) => void): boolean {
    this.stop();
    let stop: (() => void) | undefined;
    try {
      stop = this.api.record(recordOptionsOf(maskInputs, emit));
    } catch (error) {
      console.warn("[StepTrace] 無法開始錄製", error);
      return false;
    }
    this.stopFn = stop ?? null;
    return this.running;
  }

  stop(): void {
    const stop = this.stopFn;
    this.stopFn = null;
    if (!stop) return;
    try {
      stop();
    } catch (error) {
      console.warn("[StepTrace] 停止錄製時發生錯誤", error);
    }
  }

  /** 寫一筆自訂事件（rrweb type 5）；沒在錄製時不寫並回傳 false */
  addCustomEvent<T extends RecordingEventTag>(tag: T, payload: RecordingEventPayloads[T]): boolean {
    if (!this.running) return false;
    try {
      this.api.addCustomEvent(tag, payload);
      return true;
    } catch (error) {
      console.warn("[StepTrace] 無法寫入自訂事件", tag, error);
      return false;
    }
  }
}
