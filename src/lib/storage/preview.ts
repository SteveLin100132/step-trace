import {
  customDataOf,
  toMarkers,
  type eventWithTime,
  type RecordingMeta,
  type RecordingPreview,
} from "@/lib/recording";
import { META_STORE, openDb, readEvents } from "./db";

/**
 * 全部錄製頁每列的縮圖資料（計時點縮圖、rrweb 版本不同的標記）。
 *
 * 中繼資料本來沒有計時點，所以第一次顯示時讀事件算出來，存回中繼資料的 `preview` 欄位當快取，
 * 之後直接用。存檔流程（service worker）和匯入都不用改；錄製停止後內容不會再變，快取不會過期。
 */

/** 從事件算出縮圖資料（錄製中的 `state.timeline` 也可以） */
export function previewOf(events: eventWithTime[]): RecordingPreview {
  const marks = toMarkers(events).map(({ offset, level }) => ({ offset, level }));
  let rrwebVersion: string | undefined;
  for (const event of events) {
    const data = customDataOf(event);
    if (data?.tag !== "recording-start") continue;
    const version = data.payload?.rrwebVersion;
    if (typeof version === "string") rrwebVersion = version;
    break;
  }
  return rrwebVersion ? { marks, rrwebVersion } : { marks };
}

/**
 * 把縮圖資料寫進既有的中繼資料（同一個 transaction 讀出再寫回，只改 `preview`，不會蓋掉其他欄位）。
 * 不廣播：只是快取，其他頁面不用重新讀清單。中繼資料已經被刪掉時什麼都不做。
 */
export async function savePreview(id: string, preview: RecordingPreview): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([META_STORE], "readwrite");
    const store = tx.objectStore(META_STORE);
    const request = store.get(id);
    request.onsuccess = () => {
      const meta = request.result as RecordingMeta | undefined;
      if (meta) store.put({ ...meta, preview } satisfies RecordingMeta);
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

/** 有快取就直接回傳；沒有就讀事件算出來並回寫 */
export async function ensurePreview(meta: RecordingMeta): Promise<RecordingPreview> {
  if (meta.preview) return meta.preview;
  const preview = previewOf(await readEvents(meta.id));
  await savePreview(meta.id, preview);
  return preview;
}
