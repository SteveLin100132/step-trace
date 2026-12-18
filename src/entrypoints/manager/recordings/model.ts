import { hostLabel, NOT_RECORDED, type ImportSummary } from "@/lib/recording";

/**
 * 全部錄製頁的純函式：篩選、篩選選項、日期分組、依欄位排序、全選狀態、匯入摘要與刪除確認的文字。
 * 不碰 chrome API 與 IndexedDB，方便測試。
 */

export const ALL = "__all__";

/** 網域篩選的「未知網域」（錄製推不出網域時，見 `RecordingMeta.host`） */
export const UNKNOWN_HOST = "__unknown_host__";

export type SourceFilter = typeof ALL | "local" | "imported";

export interface Filters {
  /** 操作情境名稱的關鍵字 */
  query: string;
  /** 網域（任務 19）；`ALL` 是全部，`UNKNOWN_HOST` 是未知網域 */
  host: string;
  /** 網頁送的功能；`ALL` 是全部，`NOT_RECORDED` 是沒有功能的錄製 */
  feature: string;
  /** 角色名稱；`ALL` 是全部，`NOT_RECORDED` 是沒有角色的錄製 */
  role: string;
  source: SourceFilter;
}

export const EMPTY_FILTERS: Filters = { query: "", host: ALL, feature: ALL, role: ALL, source: ALL };

/** sessionStorage 讀回的篩選（任務 19 之前存的沒有 host）補上預設值 */
export function normalizeFilters(value: Partial<Filters> | null | undefined): Filters {
  const merged = { ...EMPTY_FILTERS, ...value };
  return typeof merged.host === "string" ? merged : { ...merged, host: ALL };
}

/** 篩選時看的欄位（錄製中的那段沒有中繼資料，也用這個形狀） */
export interface Filterable {
  name: string;
  /** 起始網域；空字串或還沒補上時算未知網域 */
  host?: string;
  /** 網頁送的功能（不含以網域代替的預設值）；還沒補上時當作沒有 */
  pageFeatures?: readonly string[];
  roles: readonly string[];
  source?: "imported";
}

/** 錄製的網域篩選值：有網域就是網域，沒有是 `UNKNOWN_HOST` */
export function hostFilterValueOf(host: string | undefined): string {
  return host ? host : UNKNOWN_HOST;
}

/** 網域篩選值的顯示文字 */
export function hostFilterLabel(value: string): string {
  return value === UNKNOWN_HOST ? hostLabel("") : value;
}

/** 網頁送的功能（沒有就是空陣列） */
export function featuresOf(item: Pick<Filterable, "pageFeatures">): readonly string[] {
  return item.pageFeatures ?? [];
}

export function isFiltering(filters: Filters): boolean {
  return (
    filters.query.trim() !== "" ||
    filters.host !== ALL ||
    filters.feature !== ALL ||
    filters.role !== ALL ||
    filters.source !== ALL
  );
}

/** 沒有資料時當成「未記錄」一個值，篩選與顯示都用 */
export function valuesOrNotRecorded(values: readonly string[]): readonly string[] {
  return values.length ? values : [NOT_RECORDED];
}

/** 顯示用：leave、review；沒有資料時是「未記錄」 */
export function joinValues(values: readonly string[]): string {
  return valuesOrNotRecorded(values).join("、");
}

export function matchesHost(item: Pick<Filterable, "host">, host: string): boolean {
  return host === ALL || hostFilterValueOf(item.host) === host;
}

export function matchesFilters(item: Filterable, filters: Filters): boolean {
  const keyword = filters.query.trim().toLowerCase();
  if (keyword && !item.name.toLowerCase().includes(keyword)) return false;
  if (!matchesHost(item, filters.host)) return false;
  if (filters.feature !== ALL && !valuesOrNotRecorded(featuresOf(item)).includes(filters.feature)) return false;
  if (filters.role !== ALL && !valuesOrNotRecorded(item.roles).includes(filters.role)) return false;
  if (filters.source !== ALL && (item.source ?? "local") !== filters.source) return false;
  return true;
}

export function filterRecordings<T extends Filterable>(items: readonly T[], filters: Filters): T[] {
  return items.filter((item) => matchesFilters(item, filters));
}

/**
 * 功能、角色篩選的選項：出現過的值依字母排序，「未記錄」放最後（有錄製沒有資料時才有）。
 * 目前選的值即使已經沒有錄製（例如剛刪掉）也保留，下拉選單才不會顯示空白。
 *
 * 任務 19：功能只計網頁送的功能（`pageFeatures`）。呼叫端傳入符合網域篩選的錄製，選項跟著網域。
 * `showFeature` 為 false（這些錄製都沒有網頁送的功能，也沒有選著功能）時不顯示功能篩選。
 */
export function filterOptions(items: readonly Filterable[], selected: Pick<Filters, "feature" | "role">) {
  const collect = (pick: (item: Filterable) => readonly string[], current: string) => {
    const values = new Set<string>();
    let notRecorded = false;
    for (const item of items) {
      const list = pick(item);
      if (list.length === 0) notRecorded = true;
      for (const value of list) values.add(value);
    }
    if (current !== ALL && current !== NOT_RECORDED) values.add(current);
    const sorted = [...values].sort((a, b) => a.localeCompare(b, "zh-Hant"));
    if (notRecorded || current === NOT_RECORDED) sorted.push(NOT_RECORDED);
    return sorted;
  };
  const features = collect(featuresOf, selected.feature);
  return {
    features,
    showFeature: selected.feature !== ALL || features.some((value) => value !== NOT_RECORDED),
    roles: collect((item) => item.roles, selected.role),
  };
}

export interface HostOption {
  /** 篩選值（網域或 `UNKNOWN_HOST`） */
  value: string;
  /** 顯示文字（未知網域是「未知網域」） */
  label: string;
  count: number;
}

/**
 * 網域篩選的選項：所有出現過的網域與段數，段數多的在前（同段數依網域名稱），未知網域放最後。
 * 目前選的網域即使已經沒有錄製也保留（段數 0）。
 */
export function hostOptions(items: readonly Pick<Filterable, "host">[], selected: string): HostOption[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    const value = hostFilterValueOf(item.host);
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  if (selected !== ALL && !counts.has(selected)) counts.set(selected, 0);
  return [...counts.entries()]
    .map(([value, count]) => ({ value, label: hostFilterLabel(value), count }))
    .sort((a, b) => {
      if ((a.value === UNKNOWN_HOST) !== (b.value === UNKNOWN_HOST)) return a.value === UNKNOWN_HOST ? 1 : -1;
      return b.count - a.count || a.label.localeCompare(b.label);
    });
}

/** 篩選中時表格上方的結果列：「顯示 N / 全部 N 段」 */
export function resultCountText(shown: number, total: number): string {
  return `顯示 ${shown} / 全部 ${total} 段`;
}

// ─── 日期分組 ─────────────────────────────────────────────────────────

const WEEKDAYS = ["週日", "週一", "週二", "週三", "週四", "週五", "週六"];
const pad = (n: number) => String(n).padStart(2, "0");

/** 時間欄：16:40 */
export function formatTimeOfDay(iso: string): string {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 11/25 */
export function formatMonthDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

/** 長度欄：38 秒、1 分 05 秒（有分鐘時秒數補兩位，數字才對齊；和畫面稿相同） */
export function formatLength(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return seconds >= 60 ? `${Math.floor(seconds / 60)} 分 ${pad(seconds % 60)} 秒` : `${seconds} 秒`;
}

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

/** 11/25；不是今年時加上年份 2025/11/25 */
function shortDate(d: Date, now: Date): string {
  const md = `${d.getMonth() + 1}/${d.getDate()}`;
  return d.getFullYear() === now.getFullYear() ? md : `${d.getFullYear()}/${md}`;
}

export function isToday(iso: string, now: Date = new Date()): boolean {
  return dayKey(new Date(iso)) === dayKey(now);
}

export interface DateGroup<T> {
  key: string;
  /** 組頭的粗體：今天、11/29 */
  title: string;
  /** 組頭的小字：「11/30 · 3 段 · 09:12 – 16:40」「週六 · 2 段 · 14:02 – 16:40」；只有一段時不寫時間範圍 */
  detail: string;
  items: T[];
}

/**
 * 依開始時間的日期分組，新的日期在上面，組內維持傳入的順序（readMetas 已經由新到舊）。
 * 組頭的時間範圍由早到晚。
 */
export function groupByDate<T extends { startedAt: string }>(items: readonly T[], now: Date = new Date()): DateGroup<T>[] {
  const groups = new Map<string, { date: Date; items: T[] }>();
  for (const item of items) {
    const date = new Date(item.startedAt);
    const key = dayKey(date);
    const group = groups.get(key);
    if (group) group.items.push(item);
    else groups.set(key, { date, items: [item] });
  }
  const today = dayKey(now);
  return [...groups.entries()]
    .sort(([, a], [, b]) => b.date.getTime() - a.date.getTime())
    .map(([key, { date, items: groupItems }]) => {
      const times = groupItems.map((item) => new Date(item.startedAt).getTime());
      const earliest = new Date(Math.min(...times)).toISOString();
      const latest = new Date(Math.max(...times)).toISOString();
      const parts = [key === today ? shortDate(date, now) : WEEKDAYS[date.getDay()]!, `${groupItems.length} 段`];
      if (groupItems.length > 1) {
        const [from, to] = [formatTimeOfDay(earliest), formatTimeOfDay(latest)];
        parts.push(from === to ? from : `${from} – ${to}`);
      }
      return {
        key,
        title: key === today ? "今天" : shortDate(date, now),
        detail: parts.join(" · "),
        items: groupItems,
      };
    });
}

// ─── 檢視方式與排序 ───────────────────────────────────────────────────

/**
 * 檢視方式：「依日期」是日期分組（預設）；「依欄位」取消分組，攤平成一張清單，點表頭排序。
 */
export type ViewMode = "date" | "column";

/** 可以排序的欄位（計時點不能排） */
export type SortKey = "name" | "source" | "host" | "role" | "time" | "length";
export type SortDirection = "asc" | "desc";
export interface RecordingSort {
  key: SortKey;
  direction: SortDirection;
}

/** 換到另一欄時先用的方向：時間、長度由大到小，文字欄由 A 到 Z */
export const DEFAULT_SORT_DIRECTION: Record<SortKey, SortDirection> = {
  name: "asc",
  source: "asc",
  host: "asc",
  role: "asc",
  time: "desc",
  length: "desc",
};

/** 切到「依欄位」時的排序：時間新到舊，和日期分組的順序一樣，畫面不會跳 */
export const DEFAULT_SORT: RecordingSort = { key: "time", direction: "desc" };

/** 點表頭：同一欄就反向，換欄就用那欄的預設方向 */
export function nextSort(current: RecordingSort, key: SortKey): RecordingSort {
  if (current.key === key) return { key, direction: current.direction === "asc" ? "desc" : "asc" };
  return { key, direction: DEFAULT_SORT_DIRECTION[key] };
}

const collator = new Intl.Collator("zh-Hant", { numeric: true, sensitivity: "base" });

type Sortable = Filterable & { startedAt: string; durationMs: number };

/** 文字欄的排序值；空字串＝沒有資料（未知網域、未記錄的角色） */
function sortText(item: Sortable, key: "name" | "source" | "host" | "role"): string {
  switch (key) {
    case "name":
      return item.name;
    case "source":
      return item.source === "imported" ? "匯入" : "本機";
    case "host":
      return item.host ?? "";
    case "role":
      return item.roles.join("、");
  }
}

/**
 * 依欄位排序（回傳新陣列）。名稱用台灣中文排序，數字照大小（「情境 2」在「情境 10」前面）。
 * 沒有資料的（未知網域、未記錄的角色）不管升冪降冪都排在最後；相同的再依開始時間新到舊。
 */
export function sortRecordings<T extends Sortable>(items: readonly T[], sort: RecordingSort): T[] {
  const sign = sort.direction === "asc" ? 1 : -1;
  const byTimeDesc = (a: T, b: T) => Date.parse(b.startedAt) - Date.parse(a.startedAt);
  return [...items].sort((a, b) => {
    let diff: number;
    if (sort.key === "time") diff = Date.parse(a.startedAt) - Date.parse(b.startedAt);
    else if (sort.key === "length") diff = a.durationMs - b.durationMs;
    else {
      const [x, y] = [sortText(a, sort.key), sortText(b, sort.key)];
      if (!x || !y) diff = x === y ? 0 : x ? -1 : 1;
      else diff = collator.compare(x, y);
      if (!x || !y) return diff || byTimeDesc(a, b);
    }
    return sign * diff || byTimeDesc(a, b);
  });
}

/** 依欄位檢視時的時間欄：今天 14:05、12/15 16:40（沒有日期組頭，所以帶日期） */
export function formatDateTime(iso: string, now: Date = new Date()): string {
  return `${isToday(iso, now) ? "今天" : formatMonthDay(iso)} ${formatTimeOfDay(iso)}`;
}

// ─── 勾選 ─────────────────────────────────────────────────────────────

/** 表頭勾選框：全部勾了 true、勾了一部分 "indeterminate"、都沒勾 false */
export function selectAllState(visibleIds: readonly string[], selected: ReadonlySet<string>): boolean | "indeterminate" {
  const count = visibleIds.filter((id) => selected.has(id)).length;
  if (count === 0) return false;
  return count === visibleIds.length ? true : "indeterminate";
}

/** 只留下還看得到的勾選（篩選條件改變、錄製被刪掉時） */
export function keepVisible(selected: ReadonlySet<string>, visibleIds: readonly string[]): Set<string> {
  const visible = new Set(visibleIds);
  return new Set([...selected].filter((id) => visible.has(id)));
}

// ─── 文字 ─────────────────────────────────────────────────────────────

/** 容量提醒的門檻文字：超過 100 MB、200 MB… */
export function sizeThresholdText(totalBytes: number, step: number): string {
  return `${Math.max(1, Math.floor(totalBytes / step)) * Math.round(step / 1024 / 1024)} MB`;
}

const quoted = (name: string) => `「${name}」`;

/**
 * 刪除確認的文字：最多列出 5 個名稱，其他用「等 N 段」。
 * 一段時（列上的刪除、或只勾一段）另外的動作是「先下載」（下載 JSON），多段是「先匯出」（zip）。
 */
export function deleteConfirmText(names: readonly string[], limit = 5) {
  const count = names.length;
  const listed = names.slice(0, limit).map(quoted).join("");
  const single = count === 1;
  return {
    title: single ? `刪除${quoted(names[0]!)}？` : `刪除所選的 ${count} 段錄製？`,
    names: count > limit ? `${listed}等 ${count} 段` : listed,
    confirmLabel: single ? "刪除" : `刪除 ${count} 段`,
    secondaryLabel: single ? "先下載" : "先匯出",
  };
}

/**
 * 刪除後焦點要移到哪一列：被刪的第一列之後、第一個沒被刪的列；後面沒有就往前找；都沒有回傳 null（移到搜尋框）。
 * `rowIds` 是畫面上由上到下的順序。
 */
export function focusAfterDelete(rowIds: readonly string[], removed: ReadonlySet<string>): string | null {
  const first = rowIds.findIndex((id) => removed.has(id));
  if (first < 0) return null;
  const after = rowIds.slice(first + 1).find((id) => !removed.has(id));
  if (after) return after;
  return [...rowIds.slice(0, first)].reverse().find((id) => !removed.has(id)) ?? null;
}

export interface ImportSummaryView {
  tone: "success" | "warn" | "error";
  text: string;
  details: string[];
}

/**
 * 匯入結果：沒有錯誤、重複、版本不同時是短暫的「已加入 N 段」（details 是空的）；
 * 否則一行摘要，details 一行一個檔案。
 */
export function importSummaryView(summary: ImportSummary): ImportSummaryView {
  const { added, duplicates, errors, versionMismatch } = summary;
  const details = [
    ...errors.map((e) => `錯誤：${e.fileName}：${e.reason}`),
    ...versionMismatch.map((v) => `版本不同：${v.fileName}（rrweb ${v.rrwebVersion}）`),
    ...duplicates.map((name) => `重複，已略過：${name}`),
  ];
  if (details.length === 0) {
    return { tone: "success", text: added.length ? `已加入 ${added.length} 段。` : "沒有找到錄製檔。", details };
  }
  const parts = [`已加入 ${added.length} 段`];
  if (versionMismatch.length) parts.push(`${versionMismatch.length} 段的 rrweb 版本和目前不同，回放可能有差異`);
  if (duplicates.length) parts.push(`${duplicates.length} 段已經在清單裡，已略過`);
  if (errors.length) parts.push(`${errors.length} 個檔案沒辦法匯入`);
  return { tone: errors.length ? "error" : "warn", text: `${parts.join("，")}。`, details };
}
