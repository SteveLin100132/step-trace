import { browser } from "wxt/browser";

/**
 * 錄製清單變動的廣播。
 *
 * 做法：每次清單變動，就在 chrome.storage.session 寫一筆新的 RecordingsChange。
 * storage.onChanged 會送到所有擴充功能的頁面和 service worker（包含寫入的那一頁自己），
 * 不用管哪些頁面開著，也不會像 runtime.sendMessage 在沒有接收者時拋錯。
 * 只有擴充功能自己的頁面和 service worker 讀得到 storage.session（content script 讀不到），剛好就是需要同步的範圍。
 */
export const RECORDINGS_CHANGE_KEY = "steptrace:recordings-change";

export type RecordingsChangeKind = "saved" | "deleted";

export interface RecordingsChange {
  kind: RecordingsChangeKind;
  /** 變動的錄製 id */
  ids: string[];
  /** 寫入時間（ms）；加上 nonce 確保每次寫入的值都不同，onChanged 才一定會觸發 */
  at: number;
  nonce: string;
}

/** 廣播錄製清單變動。saveMeta、saveRecording、deleteRecordings 會自動呼叫，一般不用自己呼叫 */
export async function notifyRecordingsChanged(kind: RecordingsChangeKind, ids: readonly string[]): Promise<void> {
  const change: RecordingsChange = { kind, ids: [...ids], at: Date.now(), nonce: Math.random().toString(36).slice(2) };
  await browser.storage.session.set({ [RECORDINGS_CHANGE_KEY]: change });
}

/**
 * 訂閱錄製清單變動（任何頁面或 service worker 存檔、匯入、刪除時觸發）。
 * 回傳取消訂閱的函式，React 裡放在 useEffect 的 cleanup。
 */
export function onRecordingsChanged(listener: (change: RecordingsChange) => void): () => void {
  return onStorageKeyChanged<RecordingsChange>("session", RECORDINGS_CHANGE_KEY, (value) => {
    if (value) listener(value);
  });
}

/** 監聽某個 storage 區域的某個 key；值被刪掉時 listener 收到 undefined */
export function onStorageKeyChanged<T>(
  area: "local" | "session",
  key: string,
  listener: (newValue: T | undefined, oldValue: T | undefined) => void,
): () => void {
  const handler = (changes: Record<string, { newValue?: unknown; oldValue?: unknown }>, areaName: string) => {
    const change = changes[key];
    if (areaName !== area || !change) return;
    listener(change.newValue as T | undefined, change.oldValue as T | undefined);
  };
  browser.storage.onChanged.addListener(handler);
  return () => browser.storage.onChanged.removeListener(handler);
}
