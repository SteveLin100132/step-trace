/** 編輯錄製對話框（任務 18）的文字與純函式 */

/** 沒有資料的角色顯示的文字（同 `@/lib/recording` 的 NOT_RECORDED） */
const NOT_RECORDED = "未記錄";

export const EDIT_ROLE_HINT = "錄到的頁面原本標上開始時的角色，會一起改成新的角色；網頁自己送出的角色不會改。清空就恢復「未記錄」。";
export const EDIT_SAVE_HINT_NOT_READY = "先輸入操作情境名稱，才能儲存。";
export const RENAME_DUPLICATE_NOTICE =
  "改了名稱後，原本匯出的檔案再匯入時不會被判斷為重複（重複判斷用的是開始時間＋名稱）。";

/** 錄製中出現的一個角色與來源（`@/lib/recording` 的 recordingRoleSources） */
export type EditRoleSource = { role: string; fromStart: boolean; fromPage: boolean };

export type EditRoleRow = EditRoleSource & {
  /** 開始時填的角色儲存後會變成的值；不會變時是 undefined */
  next?: string;
};

/** 說明區的每一列：開始時填的角色，依目前輸入算出儲存後的值 */
export function roleRowsOf(sources: readonly EditRoleSource[], input: string): EditRoleRow[] {
  const next = input.trim() || NOT_RECORDED;
  return sources.map((source) =>
    source.fromStart && source.role !== next ? { ...source, next } : { ...source },
  );
}
