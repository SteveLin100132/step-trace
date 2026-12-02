import type { eventWithTime } from "rrweb";

export type { eventWithTime };

/** 清單裡的一段錄製（不含事件） */
export interface RecordingMeta {
  id: string;
  /** 使用者在開始錄製前輸入的操作情境名稱 */
  name: string;
  /**
   * 專案名稱：開始錄製時填的值（預設是起始分頁的網域），跨網域接續時不變。
   * 參考實作整個專案共用一個名稱，擴充功能每段各有自己的 project；匯入的錄製取 recording-start 的 project，沒有就是「匯入」。
   */
  project: string;
  /** ISO 字串 */
  startedAt: string;
  /** 停止錄製的時間，也是錄製檔檔名裡的時間 */
  stoppedAt: string;
  durationMs: number;
  /**
   * 錄製中經過的功能代號（取自 page 事件，和參考實作的計算相同）；沒有就是空陣列。
   * 含擴充功能以網域代替的預設值，畫面上的「功能」改用 `pageFeatures`。
   */
  features: string[];
  /**
   * 開始錄製時的網域（含 port，例如 `127.0.0.1:4321`），中途跳到其他網域仍是起始網域；空字串＝未知網域（任務 19）。
   * 存檔、匯入時從錄製檔第一個頁面網址算出；舊的錄製沒有這個欄位，第一次讀清單時讀事件補上（`@/lib/storage` 的 `readMetas`）。
   */
  host?: string;
  /**
   * 網頁真正送來的功能（`features` 扣掉以網域代替的預設值，見 `pageFeaturesOf`）；沒有就是空陣列（任務 19）。
   * 和 `host` 一起寫入與補寫。
   */
  pageFeatures?: string[];
  /** 錄製中出現過的角色名稱（取自 page、role 事件）；沒有就是空陣列 */
  roles: string[];
  /** 匯出成 JSON 的大小（位元組） */
  size: number;
  /** 從錄製檔匯入的為 "imported"；在這個瀏覽器錄的沒有這個欄位 */
  source?: "imported";
  /** 判斷重複用：開始錄製的時間（recording-start 事件，沒有就用第一個事件）加上名稱 */
  fingerprint?: string;
  /** 錄製編號（號碼布的 NO. 0043）：在這個瀏覽器錄的依序遞增；匯入的錄製沒有 */
  number?: number;
  /**
   * 全部錄製頁每列的縮圖資料（計時點、rrweb 版本），從事件算出來的快取。
   * 存檔、匯入時不寫；全部錄製頁第一次顯示這一列時讀事件算出並回寫（`@/lib/storage` 的 `ensurePreview`）。
   */
  preview?: RecordingPreview;
}

/** 從事件算出的列表縮圖資料（見 RecordingMeta.preview） */
export interface RecordingPreview {
  /** 計時點：和第一個事件的時間差與重要性（toMarkers 的結果） */
  marks: Array<{ offset: number; level: MarkLevel }>;
  /** recording-start 記錄的 rrweb 版本；沒有記錄時省略 */
  rrwebVersion?: string;
}

/** 錄製中的那一段（存在 chrome.storage.session，service worker 重啟後讀回） */
export interface CurrentRecording {
  id: string;
  name: string;
  project: string;
  startedAt: string;
  /** 按下開始錄製的分頁；只錄這個分頁 */
  tabId: number;
  /** 是否遮罩所有輸入（密碼一律遮罩）；一段錄製中固定不變 */
  maskInputs: boolean;
  /** 使用者開始錄製前填的角色（選填）；沒填時沒有這個欄位 */
  role?: string;
  /** 錄製編號，停止時寫進 RecordingMeta.number */
  number: number;
  /** 暫停中（手動暫停，或回放錄製中的那一段時自動暫停） */
  paused: boolean;
  /** 任務 21：使用者手動按了暫停（關掉回放也不自動繼續）；舊的狀態沒有這個欄位 */
  manualPause?: boolean;
  /** 任務 21：這次暫停開始的時間（ms）；沒在暫停時沒有 */
  pausedAt?: number;
  /** 任務 21：之前已結束的暫停加總（ms），不算進已錄時間 */
  pausedMs?: number;
}

/** 一次匯入的結果 */
export interface ImportSummary {
  /** 加入清單的錄製名稱 */
  added: string[];
  /** 已經在清單裡、略過的檔案 */
  duplicates: string[];
  /** 格式錯誤的檔案與原因 */
  errors: Array<{ fileName: string; reason: string }>;
  /** rrweb 版本和目前不同、仍然加入的檔案 */
  versionMismatch: Array<{ fileName: string; rrwebVersion: string }>;
}

/** 寫進錄製檔的自訂事件（rrweb 的 type 5） */
export type RecordingEventTag =
  | "recording-start"
  | "recording-stop"
  | "role"
  | "page"
  | "scenario"
  | "action"
  | "reset";

export interface RecordingStartPayload {
  name: string;
  project?: string;
  /** 重新整理、換頁、回放完繼續錄時為 true */
  resumed: boolean;
  rrwebVersion: string;
  /** 擴充功能才有：是否遮罩所有輸入（密碼一律遮罩）；參考實作的錄製檔沒有這個欄位 */
  maskInputs?: boolean;
  /** 擴充功能才有：使用者開始錄製前填的角色，沒填就沒有這個欄位；參考實作讀不到這個欄位不影響相容 */
  role?: string;
}

export interface RecordingStopPayload {
  name: string;
}

/**
 * 參考實作的 page 是 role、feature、page（沒有權限時加 denied）。
 * 擴充功能自動寫入的 page 另外有 url、title，page 填頁面標題（沒有標題就填路徑）。
 */
export interface PagePayload {
  role?: string;
  feature?: string;
  page?: string;
  denied?: boolean;
  url?: string;
  title?: string;
}

export interface RolePayload {
  from: string;
  to: string;
}

export interface ScenarioPayload {
  label: string;
}

export interface ActionPayload {
  label: string;
}

export type ResetPayload = Record<string, never>;

export interface RecordingEventPayloads {
  "recording-start": RecordingStartPayload;
  "recording-stop": RecordingStopPayload;
  page: PagePayload;
  role: RolePayload;
  scenario: ScenarioPayload;
  action: ActionPayload;
  reset: ResetPayload;
}

/**
 * 自訂事件的 data。讀進來的錄製檔可能是其他版本或其他工具寫的，
 * 所以讀取時一律當成任意 tag 和任意欄位，用到時再檢查型別。
 */
export interface CustomEventData {
  tag: string;
  payload?: Record<string, unknown>;
}

/** 計時點的重要性：1＝換頁與開始錄製、2＝角色與情境、3＝動作與重設 */
export type MarkLevel = 1 | 2 | 3;

/** parseRecordingFile 的結果 */
export interface ImportedRecording {
  events: eventWithTime[];
  /** recording-start 事件的操作情境名稱（有的話） */
  name?: string;
  /** recording-start 事件的專案名稱（有的話） */
  project?: string;
  /** 錄製檔裡記錄的 rrweb 版本；舊的錄製檔沒有 */
  rrwebVersion?: string;
}
