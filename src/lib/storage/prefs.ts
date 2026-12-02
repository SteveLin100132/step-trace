import { browser } from "wxt/browser";
import { SIZE_WARNING_STEP } from "@/lib/recording";
import { getCurrentRecording } from "./state";

/**
 * 使用者偏好存在 chrome.storage.local（瀏覽器重開也還在，不會同步到其他電腦）。
 * 每個偏好各一個 key，改一個不會蓋掉另一個。
 */

/** 計時點的顯示方式 */
export type MarkerView = "list" | "route";

/** 回放模式：獨立小視窗，或蓋在目前分頁上（網頁上） */
export type ReplayMode = "window" | "page";

/** side panel「最近的錄製」的頁籤：這個網域、全部（任務 19） */
export type RecentScope = "host" | "all";

/** 視窗的位置和大小（螢幕座標，單位和 chrome.windows 相同） */
export interface WindowBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Prefs {
  /** 「遮罩所有輸入」上次的勾選（預設勾選） */
  maskInputs: boolean;
  /** 各網域上次填的專案名稱，key 是網域（含 port），例如 hr.example.com、localhost:5173 */
  projectByHost: Record<string, string>;
  /** 各網域記住的角色（最近用的在前，每個網域最多 MAX_ROLES_PER_HOST 個），key 同 projectByHost */
  rolesByHost: Record<string, string[]>;
  /** 計時點的顯示方式：列表或路線 */
  markerView: MarkerView;
  /** 已經提醒過的容量級距（SIZE_WARNING_STEP 的倍數） */
  sizeWarnedLevel: number;
  /** 下一段錄製的編號（從 1 開始） */
  nextNumber: number;
  /** 獨立小視窗（管理與回放）上次的位置和大小；沒開過時為 null（用預設 1100×720） */
  managerBounds: WindowBounds | null;
  /** 回放模式（side panel「最近的錄製」與全部錄製小視窗頂部的切換鈕）；預設小視窗 */
  replayMode: ReplayMode;
  /** 網頁上回放的控制列「固定」：播放時不自動收起（預設不固定） */
  replayBarPinned: boolean;
  /** side panel「最近的錄製」的頁籤（任務 19）：這個網域或全部；預設這個網域 */
  recentScope: RecentScope;
}

export type PrefKey = keyof Prefs;

export const DEFAULT_PREFS: Readonly<Prefs> = Object.freeze({
  maskInputs: true,
  projectByHost: {},
  rolesByHost: {},
  markerView: "list",
  sizeWarnedLevel: 0,
  nextNumber: 1,
  managerBounds: null,
  replayMode: "window",
  replayBarPinned: false,
  recentScope: "host",
});

const PREF_KEYS = Object.keys(DEFAULT_PREFS) as PrefKey[];

/** 存在 storage.local 的 key */
export function prefStorageKey(key: PrefKey): string {
  return `steptrace:pref:${key}`;
}

/** 讀出所有偏好，沒存過的用預設值 */
export async function getPrefs(): Promise<Prefs> {
  const result = await browser.storage.local.get(PREF_KEYS.map(prefStorageKey));
  const prefs = { ...DEFAULT_PREFS } as Prefs;
  for (const key of PREF_KEYS) {
    const value = result[prefStorageKey(key)];
    if (value !== undefined) (prefs as unknown as Record<PrefKey, unknown>)[key] = value;
  }
  return prefs;
}

/** 讀出一個偏好 */
export async function getPref<K extends PrefKey>(key: K): Promise<Prefs[K]> {
  const storageKey = prefStorageKey(key);
  const result = await browser.storage.local.get(storageKey);
  return (result[storageKey] as Prefs[K] | undefined) ?? DEFAULT_PREFS[key];
}

/** 寫入一個偏好 */
export async function setPref<K extends PrefKey>(key: K, value: Prefs[K]): Promise<void> {
  await browser.storage.local.set({ [prefStorageKey(key)]: value });
}

/**
 * 訂閱偏好變動（任何頁面改了都會收到，包含自己）。listener 收到變動的那幾個偏好。
 * 回傳取消訂閱的函式。
 */
export function onPrefsChanged(listener: (changed: Partial<Prefs>) => void): () => void {
  const handler = (changes: Record<string, { newValue?: unknown }>, areaName: string) => {
    if (areaName !== "local") return;
    const changed: Partial<Prefs> = {};
    let any = false;
    for (const key of PREF_KEYS) {
      const change = changes[prefStorageKey(key)];
      if (!change) continue;
      (changed as Record<PrefKey, unknown>)[key] = change.newValue ?? DEFAULT_PREFS[key];
      any = true;
    }
    if (any) listener(changed);
  };
  browser.storage.onChanged.addListener(handler);
  return () => browser.storage.onChanged.removeListener(handler);
}

// ---- 回放模式 ----

/** 看不懂的值（舊版、手動改壞）一律當成小視窗 */
export function normalizeReplayMode(value: unknown): ReplayMode {
  return value === "page" ? "page" : "window";
}

/** 目前的回放模式 */
export async function getReplayMode(): Promise<ReplayMode> {
  return normalizeReplayMode(await getPref("replayMode"));
}

// ---- 各網域的專案名稱 ----

/** 這個網域上次填的專案名稱；沒填過時回傳 undefined（side panel 改用網域當預設值） */
export async function getProjectForHost(host: string): Promise<string | undefined> {
  const map = await getPref("projectByHost");
  return map[host];
}

/** 記住這個網域的專案名稱（開始錄製時呼叫）；空白名稱不記 */
export async function rememberProjectForHost(host: string, project: string): Promise<void> {
  const trimmed = project.trim();
  if (!host || !trimmed) return;
  const map = await getPref("projectByHost");
  if (map[host] === trimmed) return;
  await setPref("projectByHost", { ...map, [host]: trimmed });
}

/** 顯示用的專案名稱：這個網域記住的值，沒有就是網域 */
export function projectOf(map: Record<string, string> | undefined, host: string): string {
  const saved = map?.[host];
  return typeof saved === "string" && saved.trim() ? saved : host;
}

/** 忘掉這個網域的專案名稱（恢復成網域） */
export async function forgetProjectForHost(host: string): Promise<void> {
  if (!host) return;
  const map = (await getPref("projectByHost")) ?? {};
  if (!(host in map)) return;
  const rest = { ...map };
  delete rest[host];
  await setPref("projectByHost", rest);
}

export type SaveProjectResult =
  /** 已儲存；`project` 是儲存後實際使用的名稱（清空時是網域） */
  | { ok: true; project: string; reset: boolean }
  /** 錄製中不能改（一段錄製的專案以開始那一刻的值為準） */
  | { ok: false; reason: "recording" | "no-host" };

/**
 * 不用開始錄製就單獨設定專案名稱（side panel 的專案欄位、小選單的色帶，2026-12-01 追加）。
 * - 去掉空白後是空的，或和網域相同：移除這個網域的記錄（恢復成網域）。
 * - 錄製中不能改：回傳 `{ ok: false, reason: "recording" }`，不寫入。
 * 開始錄製時 service worker 仍用 rememberProjectForHost 記住（那時已經在錄製中，所以不走這裡）。
 */
export async function saveProjectForHost(host: string, value: string): Promise<SaveProjectResult> {
  if (!host) return { ok: false, reason: "no-host" };
  if (await getCurrentRecording()) return { ok: false, reason: "recording" };
  const trimmed = value.trim();
  if (!trimmed || trimmed === host) {
    await forgetProjectForHost(host);
    return { ok: true, project: host, reset: true };
  }
  await rememberProjectForHost(host, trimmed);
  return { ok: true, project: trimmed, reset: false };
}

// ---- 各網域記住的角色 ----

/** 每個網域最多記住的角色數；超過時移除最久沒用的 */
export const MAX_ROLES_PER_HOST = 20;

function cleanRoles(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((role): role is string => typeof role === "string" && !!role) : [];
}

/** 把角色移到最前面（已存在就移動，不重複），最多 MAX_ROLES_PER_HOST 個 */
export function withRoleFirst(roles: readonly string[], role: string): string[] {
  const trimmed = role.trim();
  if (!trimmed) return [...roles];
  return [trimmed, ...roles.filter((item) => item !== trimmed)].slice(0, MAX_ROLES_PER_HOST);
}

/** 這個網域記住的角色，最近用的在前；沒有就是空陣列 */
export async function getRolesForHost(host: string): Promise<string[]> {
  if (!host) return [];
  const map = await getPref("rolesByHost");
  return cleanRoles(map?.[host]);
}

/** 記住這個網域的角色並移到最前面（service worker 成功開始錄製時呼叫）；空白不記 */
export async function rememberRoleForHost(host: string, role: string): Promise<void> {
  const trimmed = role.trim();
  if (!host || !trimmed) return;
  const map = (await getPref("rolesByHost")) ?? {};
  const current = cleanRoles(map[host]);
  if (current[0] === trimmed) return;
  await setPref("rolesByHost", { ...map, [host]: withRoleFirst(current, trimmed) });
}

/** 刪除這個網域記住的一個角色（不影響已存的錄製） */
export async function forgetRoleForHost(host: string, role: string): Promise<void> {
  if (!host) return;
  const map = (await getPref("rolesByHost")) ?? {};
  const current = cleanRoles(map[host]);
  if (!current.includes(role)) return;
  const next = current.filter((item) => item !== role);
  const rest = { ...map };
  delete rest[host];
  await setPref("rolesByHost", next.length ? { ...rest, [host]: next } : rest);
}

// ---- 錄製編號 ----

/**
 * 取得下一段錄製的編號並把計數加一（開始錄製時由 service worker 呼叫）。
 * 讀和寫不是原子操作，所以只能由 service worker 一個地方呼叫。
 */
export async function takeRecordingNumber(): Promise<number> {
  const raw = await getPref("nextNumber");
  const number = Number.isInteger(raw) && raw > 0 ? raw : 1;
  await setPref("nextNumber", number + 1);
  return number;
}

// ---- 容量提醒 ----

/** 總容量所在的級距：0 表示不到 100 MB，1 表示 100–200 MB… */
export function sizeLevelOf(totalBytes: number): number {
  return Math.max(0, Math.floor(totalBytes / SIZE_WARNING_STEP));
}

/** 總容量超過一個還沒提醒過的級距時為 true */
export function shouldWarnSize(totalBytes: number, warnedLevel: number): boolean {
  return sizeLevelOf(totalBytes) > warnedLevel;
}

/** 使用者按「知道了」：把目前的級距記成已提醒 */
export async function dismissSizeWarning(totalBytes: number): Promise<void> {
  await setPref("sizeWarnedLevel", sizeLevelOf(totalBytes));
}

/**
 * 刪除後容量降回去時，已提醒的級距跟著降，下次超過時會重新提醒。
 * deleteRecordings 會自動呼叫。回傳更新後的已提醒級距。
 */
export async function syncSizeWarnedLevel(totalBytes: number): Promise<number> {
  const warned = await getPref("sizeWarnedLevel");
  const level = sizeLevelOf(totalBytes);
  if (level < warned) {
    await setPref("sizeWarnedLevel", level);
    return level;
  }
  return warned;
}
