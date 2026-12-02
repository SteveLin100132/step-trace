import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { StartButton } from "./StartButton";
import { RoleCombobox, RoleField, RoleTags } from "./RoleCombobox";
import {
  EMPTY_ROLES_HELP,
  moveActive,
  newRoleLabel,
  roleOptionsOf,
  START_HINT_NOT_READY,
  START_HINT_READY,
  visibleTagsOf,
} from "./role-model";

const noop = () => undefined;

describe("角色選單的選項", () => {
  it("沒有記住任何角色：沒有選項（選單只顯示說明）", () => {
    expect(roleOptionsOf([], "")).toEqual([]);
    expect(roleOptionsOf([], "主管")).toEqual([]);
    expect(EMPTY_ROLES_HELP).toBe("還沒有記住的角色。直接輸入，開始錄製後就會記住，下次可以從這裡選。");
  });

  it("空白輸入列出全部，保持最近用的在前", () => {
    expect(roleOptionsOf(["主管", "員工", "人資"], "  ")).toEqual([
      { kind: "role", value: "主管" },
      { kind: "role", value: "員工" },
      { kind: "role", value: "人資" },
    ]);
  });

  it("輸入時即時篩選（不分大小寫）；不在清單裡時最下面多一個新角色", () => {
    expect(roleOptionsOf(["HR Admin", "員工", "hr 助理"], "hr")).toEqual([
      { kind: "role", value: "HR Admin" },
      { kind: "role", value: "hr 助理" },
      { kind: "new", value: "hr" },
    ]);
    expect(roleOptionsOf(["主管", "員工"], " 員工 ")).toEqual([{ kind: "role", value: "員工" }]);
    expect(roleOptionsOf(["主管"], "財務")).toEqual([{ kind: "new", value: "財務" }]);
    expect(newRoleLabel("財務")).toBe("使用「財務」（新角色）");
  });

  it("上下鍵頭尾循環", () => {
    expect(moveActive(-1, 3, 1)).toBe(0);
    expect(moveActive(-1, 3, -1)).toBe(2);
    expect(moveActive(2, 3, 1)).toBe(0);
    expect(moveActive(0, 3, -1)).toBe(2);
    expect(moveActive(5, 3, 1)).toBe(0);
    expect(moveActive(0, 0, 1)).toBe(-1);
  });
});

describe("角色標籤列", () => {
  it("最多 3 個，其餘收成 +N；展開後全部並可收合", () => {
    const roles = ["a", "b", "c", "d", "e"];
    expect(visibleTagsOf(roles, false)).toEqual({ visible: ["a", "b", "c"], hiddenCount: 2, collapsible: false });
    expect(visibleTagsOf(roles, true)).toEqual({ visible: roles, hiddenCount: 0, collapsible: true });
    expect(visibleTagsOf(["a", "b", "c"], false)).toEqual({ visible: ["a", "b", "c"], hiddenCount: 0, collapsible: false });
    // 刪到剩 3 個以下時不再顯示「收合」
    expect(visibleTagsOf(["a", "b"], true)).toEqual({ visible: ["a", "b"], hiddenCount: 0, collapsible: false });
  });

  it("標籤和 × 都是按鈕，× 有 aria-label；+N 有 aria-expanded", () => {
    const html = renderToStaticMarkup(<RoleTags roles={["員工", "主管", "人資", "財務"]} onPick={noop} onRemove={noop} />);
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="刪除記住的角色「員工」"');
    expect(html).toContain('aria-label="帶入角色「人資」"');
    expect(html).not.toContain("財務");
    expect(html).toMatch(/aria-expanded="false"[^>]*>\+1</);
  });

  it("沒有角色時不顯示", () => {
    const html = renderToStaticMarkup(<RoleTags roles={[]} onPick={noop} onRemove={noop} />);
    expect(html).toContain("hidden");
    expect(html).not.toContain("button");
  });
});

describe("角色下拉選單的 ARIA", () => {
  it("combobox 有 aria-expanded、aria-controls 指向 listbox、aria-autocomplete", () => {
    const html = renderToStaticMarkup(<RoleCombobox id="role" value="" onValueChange={noop} roles={["員工"]} />);
    expect(html).toContain('role="combobox"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-autocomplete="list"');
    const controls = /aria-controls="([^"]+)"/.exec(html)?.[1];
    expect(controls).toBeTruthy();
    expect(html).toContain(`id="${controls}" role="listbox"`);
    expect(html).not.toContain("aria-activedescendant");
  });

  it("RoleField：標籤指向輸入框、說明連到 aria-describedby", () => {
    const html = renderToStaticMarkup(<RoleField value="" onValueChange={noop} roles={[]} onRemoveRole={noop} />);
    const forId = /for="([^"]+)"/.exec(html)?.[1];
    expect(html).toContain(`id="${forId}"`);
    expect(html).toContain("角色<span");
    expect(html).toContain("錄到的每一頁都會標上這個角色。網頁自己送出角色時，以網頁的為準。");
    const describedBy = /aria-describedby="([^"]+)"/.exec(html)?.[1];
    expect(html).toContain(`id="${describedBy}"`);
  });
});

describe("開始按鈕", () => {
  it("名稱沒填：aria-disabled（不是 disabled），說明在 aria-live", () => {
    const html = renderToStaticMarkup(<StartButton ready={false} />);
    expect(html).toContain('aria-disabled="true"');
    expect(html).not.toMatch(/\sdisabled=""/);
    expect(html).toContain('type="submit"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain(START_HINT_NOT_READY);
  });

  it("填了名稱：沒有 aria-disabled，說明換成準備好了", () => {
    const html = renderToStaticMarkup(<StartButton ready />);
    expect(html).not.toContain("aria-disabled");
    expect(html).toContain(START_HINT_READY);
  });
});

describe("小選單色帶的專案名稱", () => {
  it("平常是按鈕，aria-label 帶目前的名稱；儲存後有 aria-live 的「已儲存」", async () => {
    const { ProjectBand } = await import("./ProjectBand");
    const html = renderToStaticMarkup(
      <ProjectBand project="人資系統" host="hr.example.com" editing={false} onEditingChange={noop} onSave={async () => true} saved />,
    );
    expect(html).toContain('aria-label="編輯專案名稱，目前 人資系統"');
    expect(html).toContain("專案：人資系統");
    expect(html).toMatch(/aria-live="polite"[^>]*>.*已儲存/);
  });

  it("編輯中：輸入框（placeholder 提示留空會用網域）、儲存與取消按鈕", async () => {
    const { ProjectBand } = await import("./ProjectBand");
    const html = renderToStaticMarkup(
      <ProjectBand project="hr.example.com" host="hr.example.com" editing onEditingChange={noop} onSave={async () => true} />,
    );
    expect(html).toContain('placeholder="hr.example.com（留空會用網域）"');
    expect(html).toContain('aria-label="儲存專案名稱"');
    expect(html).toContain('aria-label="取消編輯專案名稱"');
    expect(html).not.toContain("編輯專案名稱，目前");
  });
});
