import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { RoleField } from "./RoleCombobox";
import { RENAME_DUPLICATE_NOTICE, roleRowsOf } from "./edit-model";

const noop = () => undefined;

describe("編輯錄製：錄製中出現的角色", () => {
  const sources = [
    { role: "員工", fromStart: true, fromPage: false },
    { role: "主管", fromStart: false, fromPage: true },
  ];

  it("開始時填的角色顯示儲存後的值；網頁送的不變", () => {
    expect(roleRowsOf(sources, " 人資 ")).toEqual([
      { role: "員工", fromStart: true, fromPage: false, next: "人資" },
      { role: "主管", fromStart: false, fromPage: true },
    ]);
  });

  it("沒改角色時沒有箭頭；清空時開始時的角色變「未記錄」", () => {
    expect(roleRowsOf(sources, "員工")[0]).not.toHaveProperty("next");
    expect(roleRowsOf(sources, "")[0]!.next).toBe("未記錄");
    expect(roleRowsOf([{ role: "未記錄", fromStart: true, fromPage: false }], "")[0]).not.toHaveProperty("next");
  });

  it("改名稱的提醒文字照需求", () => {
    expect(RENAME_DUPLICATE_NOTICE).toBe(
      "改了名稱後，原本匯出的檔案再匯入時不會被判斷為重複（重複判斷用的是開始時間＋名稱）。",
    );
  });

  it("RoleField 可以換標籤文字", () => {
    const html = renderToStaticMarkup(
      <RoleField label="開始錄製時的角色" value="" onValueChange={noop} roles={[]} onRemoveRole={noop} />,
    );
    expect(html).toContain("開始錄製時的角色<span");
    expect(html).toContain("（選填）");
  });
});
