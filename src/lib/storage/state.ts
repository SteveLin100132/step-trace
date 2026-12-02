import { browser } from "wxt/browser";
import type { CurrentRecording } from "@/lib/recording";
import { onStorageKeyChanged } from "./events";

/**
 * 錄製中的狀態存在 chrome.storage.session：
 * - service worker 休眠或重啟後讀得回來（瀏覽器關掉才清空）。
 * - 只有擴充功能的頁面和 service worker 讀得到，content script 要問 service worker。
 * 寫入只由 service worker（任務 04）負責；頁面用 getCurrentRecording／onCurrentRecordingChanged 讀取。
 */
export const CURRENT_RECORDING_KEY = "steptrace:current-recording";

/** 錄製中的那一段；沒在錄製時回傳 null */
export async function getCurrentRecording(): Promise<CurrentRecording | null> {
  const result = await browser.storage.session.get(CURRENT_RECORDING_KEY);
  return (result[CURRENT_RECORDING_KEY] as CurrentRecording | undefined) ?? null;
}

/** 開始錄製時寫入 */
export async function setCurrentRecording(current: CurrentRecording): Promise<void> {
  await browser.storage.session.set({ [CURRENT_RECORDING_KEY]: current });
}

/** 改錄製中的部分欄位（例如 paused）；沒在錄製時不做事並回傳 null */
export async function updateCurrentRecording(
  patch: Partial<Omit<CurrentRecording, "id">>,
): Promise<CurrentRecording | null> {
  const current = await getCurrentRecording();
  if (!current) return null;
  const next = { ...current, ...patch };
  await setCurrentRecording(next);
  return next;
}

/** 停止錄製時清掉 */
export async function clearCurrentRecording(): Promise<void> {
  await browser.storage.session.remove(CURRENT_RECORDING_KEY);
}

/** 訂閱錄製狀態（開始、暫停、繼續、停止）；停止時 listener 收到 null */
export function onCurrentRecordingChanged(listener: (current: CurrentRecording | null) => void): () => void {
  return onStorageKeyChanged<CurrentRecording>("session", CURRENT_RECORDING_KEY, (value) => listener(value ?? null));
}
