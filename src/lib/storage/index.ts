import type { eventWithTime, RecordingEdit, RecordingMeta } from "@/lib/recording";
import { putMeta, putRecording, removeRecordings, sumSize } from "./db";
import { readMetas } from "./domain";
import { rewriteRecording } from "./edit";
import { notifyRecordingsChanged } from "./events";
import { getPref, rememberRoleForHost, shouldWarnSize, syncSizeWarnedLevel } from "./prefs";
import { getCurrentRecording } from "./state";

/**
 * 步跡的資料存放。service worker 和擴充功能頁面都從 `@/lib/storage` 引入。
 * 會改到錄製清單的函式（saveMeta、saveRecording、deleteRecordings）寫完後自動廣播，
 * 已開啟的頁面用 onRecordingsChanged 收到後重新讀 readMetas。
 */

export {
  appendEvents,
  closeDb,
  countEvents,
  DB_NAME,
  EVENT_STORE,
  META_STORE,
  openDb,
  readEvents,
  readMeta,
  sortMetas,
  sumSize,
  totalSize,
} from "./db";
export type { StoredEvent } from "./db";
// 任務 19：readMetas 會先補上舊錄製缺的 host、pageFeatures（讀一次事件後回寫）
export { ensureDomainInfo, readMetas } from "./domain";
export { notifyRecordingsChanged, onRecordingsChanged, RECORDINGS_CHANGE_KEY } from "./events";
export type { RecordingsChange, RecordingsChangeKind } from "./events";
export {
  clearCurrentRecording,
  CURRENT_RECORDING_KEY,
  getCurrentRecording,
  onCurrentRecordingChanged,
  setCurrentRecording,
  updateCurrentRecording,
} from "./state";
export {
  DEFAULT_PREFS,
  dismissSizeWarning,
  forgetProjectForHost,
  forgetRoleForHost,
  getPref,
  getPrefs,
  getProjectForHost,
  getReplayMode,
  getRolesForHost,
  MAX_ROLES_PER_HOST,
  normalizeReplayMode,
  onPrefsChanged,
  prefStorageKey,
  projectOf,
  rememberProjectForHost,
  rememberRoleForHost,
  saveProjectForHost,
  setPref,
  shouldWarnSize,
  sizeLevelOf,
  syncSizeWarnedLevel,
  takeRecordingNumber,
  withRoleFirst,
} from "./prefs";
export type { MarkerView, PrefKey, Prefs, RecentScope, ReplayMode, SaveProjectResult, WindowBounds } from "./prefs";
export { ensurePreview, previewOf, savePreview } from "./preview";
export { rewriteRecording } from "./edit";

/** 新增或更新一段錄製的中繼資料（停止錄製、改名時），並廣播 */
export async function saveMeta(meta: RecordingMeta): Promise<void> {
  await putMeta(meta);
  await notifyRecordingsChanged("saved", [meta.id]);
}

/** 中繼資料和事件一起寫入（匯入時用，不會留下寫一半的錄製），並廣播 */
export async function saveRecording(meta: RecordingMeta, events: readonly eventWithTime[]): Promise<void> {
  await putRecording(meta, events);
  await notifyRecordingsChanged("saved", [meta.id]);
}

/**
 * 編輯錄製（任務 18）：改操作情境名稱與開始錄製時的角色。
 * 事件與中繼資料在同一個 transaction 改寫（重算指紋、角色清單、大小），失敗時資料不變；完成後廣播 `saved`。
 * 錄製中的那段不能編輯。新角色依錄製起始網域記住（同開始錄製）。回傳新的中繼資料。
 */
export async function updateRecording(id: string, edit: RecordingEdit): Promise<RecordingMeta> {
  const current = await getCurrentRecording();
  if (current?.id === id) throw new Error("錄製中的那一段不能編輯，請先停止錄製");
  if (!edit.name.trim()) throw new Error("操作情境名稱不能空白");
  const { meta, startHost } = await rewriteRecording(id, edit);
  const role = edit.role?.trim();
  if (role && startHost) {
    try {
      await rememberRoleForHost(startHost, role);
    } catch (error) {
      console.warn("[StepTrace] 無法記住角色", error);
    }
  }
  await notifyRecordingsChanged("saved", [id]);
  return meta;
}

/**
 * 刪除錄製（中繼資料和事件），並廣播。
 * 錄製中的那段不會被刪掉（它還在寫入，也還不在清單裡）。刪除後容量降回去時，已提醒的容量級距跟著降。
 * 回傳實際刪掉的 id。
 */
export async function deleteRecordings(ids: readonly string[]): Promise<string[]> {
  const current = await getCurrentRecording();
  const targets = [...new Set(ids)].filter((id) => id !== current?.id);
  if (targets.length === 0) return [];
  await removeRecordings(targets);
  await syncSizeWarnedLevel(sumSize(await readMetas()));
  await notifyRecordingsChanged("deleted", targets);
  return targets;
}

/** 清單頁需要的容量資訊：總容量，以及要不要顯示容量提醒 */
export async function readSizeStatus(): Promise<{ totalSize: number; warn: boolean }> {
  const [metas, warned] = await Promise.all([readMetas(), getPref("sizeWarnedLevel")]);
  const total = sumSize(metas);
  return { totalSize: total, warn: shouldWarnSize(total, warned) };
}
