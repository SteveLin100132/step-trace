import { describe, expect, it } from "vitest";
import { isOfHost, nextTabOnKey, normalizeRecentScope, recentViewOf, tabHostOf } from "./sidepanel";

const m = (id: string, host?: string) => ({ id, host });

describe("目前分頁的網域（任務 19）", () => {
  it("只有 http、https 有網域（含 port）", () => {
    expect(tabHostOf("http://127.0.0.1:4321/a?b=1")).toBe("127.0.0.1:4321");
    expect(tabHostOf("https://hr.example.com/")).toBe("hr.example.com");
    expect(tabHostOf("chrome://extensions/")).toBe("");
    expect(tabHostOf("file:///a.html")).toBe("");
    expect(tabHostOf(undefined)).toBe("");
    expect(tabHostOf("??")).toBe("");
  });

  it("isOfHost：目前分頁沒有網域時一律不是（未知網域的錄製不算任何網域）", () => {
    expect(isOfHost({ host: "a.com" }, "a.com")).toBe(true);
    expect(isOfHost({ host: "a.com" }, "a.com:8080")).toBe(false);
    expect(isOfHost({ host: "" }, "")).toBe(false);
    expect(isOfHost({}, "")).toBe(false);
  });
});

describe("最近的錄製的頁籤", () => {
  const metas = [m("1", "b.com"), m("2", "a.com"), m("3", "a.com"), m("4", ""), m("5", "a.com"), m("6", "a.com")];

  it("這個網域：只列目前網域的最近 3 段；段數分開算", () => {
    const view = recentViewOf(metas, "a.com", "host");
    expect(view.items.map((x) => x.id)).toEqual(["2", "3", "5"]);
    expect(view).toMatchObject({ hostCount: 4, allCount: 6, otherCount: 2 });
  });

  it("全部：照舊列全部最近 3 段", () => {
    expect(recentViewOf(metas, "a.com", "all").items.map((x) => x.id)).toEqual(["1", "2", "3"]);
  });

  it("換到沒有錄製的網域：這個網域是空的，其他網域的段數給空狀態用", () => {
    const view = recentViewOf(metas, "c.com", "host");
    expect(view.items).toEqual([]);
    expect(view).toMatchObject({ hostCount: 0, allCount: 6, otherCount: 6 });
    // 回到 b.com 又看得到
    expect(recentViewOf(metas, "b.com", "host").items.map((x) => x.id)).toEqual(["1"]);
  });

  it("頁籤選擇：看不懂的值當成這個網域", () => {
    expect(normalizeRecentScope("all")).toBe("all");
    expect(normalizeRecentScope("host")).toBe("host");
    expect(normalizeRecentScope(undefined)).toBe("host");
    expect(normalizeRecentScope(3)).toBe("host");
  });

  it("左右鍵切換頁籤（循環）、Home／End；其他按鍵不處理", () => {
    const tabs = ["host", "all"] as const;
    expect(nextTabOnKey(tabs, "host", "ArrowRight")).toBe("all");
    expect(nextTabOnKey(tabs, "all", "ArrowRight")).toBe("host");
    expect(nextTabOnKey(tabs, "host", "ArrowLeft")).toBe("all");
    expect(nextTabOnKey(tabs, "all", "Home")).toBe("host");
    expect(nextTabOnKey(tabs, "host", "End")).toBe("all");
    expect(nextTabOnKey(tabs, "host", "Enter")).toBeNull();
  });
});
