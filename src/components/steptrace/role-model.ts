/**
 * 角色下拉選單與角色標籤列的純邏輯（元件和單元測試共用）。
 * 規則見 docs/requirements.md「已確認的決定 › 角色欄位與開始按鈕」。
 */

/** 還沒有記住任何角色時，選單只顯示這段說明 */
export const EMPTY_ROLES_HELP = "還沒有記住的角色。直接輸入，開始錄製後就會記住，下次可以從這裡選。";

/** 角色欄位下方的說明 */
export const ROLE_FIELD_HINT = "錄到的每一頁都會標上這個角色。網頁自己送出角色時，以網頁的為準。";

/** 開始按鈕下方的說明（aria-live） */
export const START_HINT_NOT_READY = "先輸入操作情境名稱，才能開始錄製。";
export const START_HINT_READY = "準備好了，按下開始錄製。";

/** 標籤列預設最多顯示幾個，其餘收成 +N */
export const ROLE_TAGS_MAX = 3;

export type RoleOption =
  /** 記住的角色 */
  | { kind: "role"; value: string }
  /** 輸入的值不在清單裡：「使用『<輸入值>』（新角色）」 */
  | { kind: "new"; value: string };

export function newRoleLabel(value: string): string {
  return `使用「${value}」（新角色）`;
}

/**
 * 選單的選項：記住的角色依輸入即時篩選（不分大小寫、包含即可，保持最近用的在前），
 * 輸入的值（去掉空白）不在清單裡時最下面多一個新角色選項。
 * 沒有記住任何角色時回傳空陣列（選單只顯示說明）。
 */
export function roleOptionsOf(roles: readonly string[], input: string): RoleOption[] {
  if (roles.length === 0) return [];
  const query = input.trim();
  const lower = query.toLowerCase();
  const options: RoleOption[] = roles
    .filter((role) => !lower || role.toLowerCase().includes(lower))
    .map((value) => ({ kind: "role", value }));
  if (query && !roles.includes(query)) options.push({ kind: "new", value: query });
  return options;
}

/** 上下鍵移動目前選項（頭尾循環）；沒有選項時為 -1 */
export function moveActive(current: number, count: number, direction: 1 | -1): number {
  if (count <= 0) return -1;
  if (current < 0 || current >= count) return direction === 1 ? 0 : count - 1;
  return (current + direction + count) % count;
}

/** 標籤列要顯示的角色與收起來的數量 */
export function visibleTagsOf(
  roles: readonly string[],
  expanded: boolean,
  max = ROLE_TAGS_MAX,
): { visible: string[]; hiddenCount: number; collapsible: boolean } {
  const overflow = roles.length > max;
  if (!overflow) return { visible: [...roles], hiddenCount: 0, collapsible: false };
  if (expanded) return { visible: [...roles], hiddenCount: 0, collapsible: true };
  return { visible: roles.slice(0, max), hiddenCount: roles.length - max, collapsible: false };
}
