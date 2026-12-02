import { domainInfoOf, needsDomainInfo, type RecordingMeta } from "@/lib/recording";
import { META_STORE, openDb, readEvents, readMetas as readStoredMetas } from "./db";

/**
 * 補寫中繼資料的 `host`、`pageFeatures`（任務 19）。
 *
 * 任務 19 之前存的錄製沒有這兩個欄位：讀清單時讀一次事件算出來，回寫中繼資料（和 `fingerprint`、`preview` 補寫的做法一致）。
 * 之後就有欄位，不會再讀事件。推不出網域的寫空字串（未知網域），也不會重算。
 * 只是補欄位，不廣播：每個頁面讀清單時都會經過這裡，拿到的都是補好的值。
 */

/** 把 `patch` 寫進既有的中繼資料（同一個 transaction 讀出再寫回，不會蓋掉其他欄位）；已經被刪掉時什麼都不做 */
async function patchMeta(id: string, patch: Partial<RecordingMeta>): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([META_STORE], "readwrite");
    const store = tx.objectStore(META_STORE);
    const request = store.get(id);
    request.onsuccess = () => {
      const meta = request.result as RecordingMeta | undefined;
      if (meta) store.put({ ...meta, ...patch } satisfies RecordingMeta);
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

/** 缺欄位的讀事件補上並回寫；回傳補好的中繼資料（原本就有的原樣回傳）。某一段失敗時那段維持原樣 */
export async function ensureDomainInfo(metas: RecordingMeta[]): Promise<RecordingMeta[]> {
  if (!metas.some(needsDomainInfo)) return metas;
  const result: RecordingMeta[] = [];
  for (const meta of metas) {
    if (!needsDomainInfo(meta)) {
      result.push(meta);
      continue;
    }
    try {
      const info = domainInfoOf(await readEvents(meta.id));
      await patchMeta(meta.id, info);
      result.push({ ...meta, ...info });
    } catch (error) {
      console.warn("[StepTrace] 無法補上錄製的網域", meta.id, error);
      result.push(meta);
    }
  }
  return result;
}

/** 所有錄製的中繼資料（由新到舊），缺 `host`、`pageFeatures` 的先補上 */
export async function readMetas(): Promise<RecordingMeta[]> {
  return ensureDomainInfo(await readStoredMetas());
}
