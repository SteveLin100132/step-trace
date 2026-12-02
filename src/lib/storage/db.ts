import type { eventWithTime, RecordingMeta } from "@/lib/recording";

/**
 * 擴充功能自己的 IndexedDB（chrome-extension:// 這個 origin），不碰各網站的 storage。
 * service worker 和擴充功能頁面（side panel、回放頁、管理頁）都可以直接呼叫；content script 不行（它跑在網站的 origin），
 * 要透過 service worker 寫入。
 */
export const DB_NAME = "steptrace";
export const DB_VERSION = 1;
export const META_STORE = "recordings";
export const EVENT_STORE = "events";
export const BY_RECORDING = "recordingId";

/** events store 的一列 */
export interface StoredEvent {
  recordingId: string;
  event: eventWithTime;
}

let dbPromise: Promise<IDBDatabase> | null = null;

/** 開啟（並快取）資料庫連線；第一次開啟時建立兩個 store */
export function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(META_STORE)) {
          db.createObjectStore(META_STORE, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(EVENT_STORE)) {
          db.createObjectStore(EVENT_STORE, { autoIncrement: true }).createIndex(BY_RECORDING, "recordingId");
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        // 之後升級資料庫版本時，讓舊的連線讓路，下次呼叫再重新開
        db.onversionchange = () => closeDb();
        db.onclose = () => {
          dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("資料庫被其他頁面佔用，請關閉其他 StepTrace 頁面後再試一次"));
    });
    dbPromise.catch(() => {
      dbPromise = null;
    });
  }
  return dbPromise;
}

/** 關閉快取的連線（測試、升級資料庫時用） */
export function closeDb(): void {
  const pending = dbPromise;
  dbPromise = null;
  pending?.then((db) => db.close()).catch(() => undefined);
}

/** 開一個 transaction 跑完 run，等 transaction 完成（資料確定寫進去）才回傳 run 的結果 */
async function withTx<T>(
  stores: string[],
  mode: IDBTransactionMode,
  run: (tx: IDBTransaction) => (() => T) | void,
): Promise<T | undefined> {
  const db = await openDb();
  return new Promise<T | undefined>((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    const result = run(tx);
    tx.oncomplete = () => resolve(result ? result() : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

/** 把一批事件接在某段錄製後面（依呼叫順序存放，readEvents 依同樣順序讀回） */
export async function appendEvents(recordingId: string, events: readonly eventWithTime[]): Promise<void> {
  if (events.length === 0) return;
  await withTx([EVENT_STORE], "readwrite", (tx) => {
    const store = tx.objectStore(EVENT_STORE);
    for (const event of events) {
      store.add({ recordingId, event } satisfies StoredEvent);
    }
  });
}

/** 讀出一段錄製的所有事件（依寫入順序） */
export async function readEvents(recordingId: string): Promise<eventWithTime[]> {
  const rows = await withTx([EVENT_STORE], "readonly", (tx) => {
    const request = tx.objectStore(EVENT_STORE).index(BY_RECORDING).getAll(recordingId);
    return () => request.result as StoredEvent[];
  });
  return (rows ?? []).map((row) => row.event);
}

/** 一段錄製目前有幾個事件（不讀出內容） */
export async function countEvents(recordingId: string): Promise<number> {
  const count = await withTx([EVENT_STORE], "readonly", (tx) => {
    const request = tx.objectStore(EVENT_STORE).index(BY_RECORDING).count(recordingId);
    return () => request.result;
  });
  return count ?? 0;
}

/** 所有錄製的中繼資料，依開始時間由新到舊 */
export async function readMetas(): Promise<RecordingMeta[]> {
  const metas = await withTx([META_STORE], "readonly", (tx) => {
    const request = tx.objectStore(META_STORE).getAll();
    return () => request.result as RecordingMeta[];
  });
  return sortMetas(metas ?? []);
}

/** 一段錄製的中繼資料；不存在時回傳 undefined */
export async function readMeta(id: string): Promise<RecordingMeta | undefined> {
  return withTx([META_STORE], "readonly", (tx) => {
    const request = tx.objectStore(META_STORE).get(id);
    return () => request.result as RecordingMeta | undefined;
  });
}

/** 依開始時間由新到舊；開始時間相同時依 id，順序才穩定 */
export function sortMetas(metas: RecordingMeta[]): RecordingMeta[] {
  return metas.sort((a, b) => b.startedAt.localeCompare(a.startedAt) || a.id.localeCompare(b.id));
}

/** 新增或覆蓋一段錄製的中繼資料（只寫 IndexedDB，不廣播；廣播用 index.ts 的 saveMeta） */
export async function putMeta(meta: RecordingMeta): Promise<void> {
  await withTx([META_STORE], "readwrite", (tx) => {
    tx.objectStore(META_STORE).put(meta);
  });
}

/** 在同一個 transaction 寫入中繼資料和事件，匯入時不會留下只寫一半的錄製（不廣播） */
export async function putRecording(meta: RecordingMeta, events: readonly eventWithTime[]): Promise<void> {
  await withTx([META_STORE, EVENT_STORE], "readwrite", (tx) => {
    tx.objectStore(META_STORE).put(meta);
    const store = tx.objectStore(EVENT_STORE);
    for (const event of events) {
      store.add({ recordingId: meta.id, event } satisfies StoredEvent);
    }
  });
}

/** 刪除錄製的中繼資料和所有事件；沒有中繼資料的 id 也會清掉它的事件（不廣播） */
export async function removeRecordings(ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  await withTx([META_STORE, EVENT_STORE], "readwrite", (tx) => {
    const metaStore = tx.objectStore(META_STORE);
    const eventStore = tx.objectStore(EVENT_STORE);
    const index = eventStore.index(BY_RECORDING);
    for (const id of ids) {
      metaStore.delete(id);
      const cursorRequest = index.openKeyCursor(IDBKeyRange.only(id));
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (cursor) {
          eventStore.delete(cursor.primaryKey);
          cursor.continue();
        }
      };
    }
  });
}

/** 所有錄製的總容量（中繼資料 size 的總和，也就是匯出成 JSON 的大小）；不含錄製中的那段 */
export async function totalSize(): Promise<number> {
  const metas = await readMetas();
  return sumSize(metas);
}

export function sumSize(metas: readonly RecordingMeta[]): number {
  return metas.reduce((sum, meta) => sum + meta.size, 0);
}
