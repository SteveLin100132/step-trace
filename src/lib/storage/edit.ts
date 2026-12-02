import { editRecordingEvents, startHostOf, type eventWithTime, type RecordingEdit, type RecordingMeta } from "@/lib/recording";
import { BY_RECORDING, EVENT_STORE, META_STORE, openDb, type StoredEvent } from "./db";

/**
 * 在同一個 transaction 裡讀出一段錄製的中繼資料和事件、改寫（`editRecordingEvents`）、寫回。
 * 回傳新的中繼資料和起始網域（記住角色用）。事件依原本的主鍵寫回，順序不變；任何一步失敗整個 transaction 取消，資料維持原樣。不廣播。
 * `rewrite` 讓測試可以換掉改寫函式（例如故意拋錯）。
 */
export async function rewriteRecording(
  id: string,
  edit: RecordingEdit,
  rewrite: typeof editRecordingEvents = editRecordingEvents,
): Promise<{ meta: RecordingMeta; startHost: string }> {
  const db = await openDb();
  return new Promise<{ meta: RecordingMeta; startHost: string }>((resolve, reject) => {
    const tx = db.transaction([META_STORE, EVENT_STORE], "readwrite");
    const metaStore = tx.objectStore(META_STORE);
    const eventStore = tx.objectStore(EVENT_STORE);
    let result: { meta: RecordingMeta; startHost: string } | null = null;
    let failure: unknown = null;

    const fail = (error: unknown) => {
      failure = error;
      try {
        tx.abort();
      } catch {
        // transaction 已經結束
      }
    };

    const metaRequest = metaStore.get(id);
    metaRequest.onsuccess = () => {
      const meta = metaRequest.result as RecordingMeta | undefined;
      if (!meta) {
        fail(new Error("找不到這段錄製，可能已經被刪除"));
        return;
      }
      const keys: IDBValidKey[] = [];
      const events: eventWithTime[] = [];
      const cursorRequest = eventStore.index(BY_RECORDING).openCursor(IDBKeyRange.only(id));
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (cursor) {
          keys.push(cursor.primaryKey);
          events.push((cursor.value as StoredEvent).event);
          cursor.continue();
          return;
        }
        try {
          const edited = rewrite(events, edit);
          edited.events.forEach((event, index) => {
            if (event !== events[index]) eventStore.put({ recordingId: id, event } satisfies StoredEvent, keys[index]);
          });
          const next: RecordingMeta = {
            ...meta,
            name: edited.name,
            roles: edited.roles,
            features: edited.features,
            size: edited.size,
            fingerprint: edited.fingerprint,
          };
          metaStore.put(next);
          result = { meta: next, startHost: startHostOf(events) };
        } catch (error) {
          fail(error);
        }
      };
    };

    tx.oncomplete = () => (result ? resolve(result) : reject(new Error("沒有寫入任何資料")));
    tx.onerror = () => reject(failure ?? tx.error);
    tx.onabort = () => reject(failure ?? tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}
