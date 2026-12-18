import { describe, expect, it } from "vitest";
import { NOT_RECORDED, SIZE_WARNING_STEP, type RecordingMeta } from "@/lib/recording";
import {
  ALL,
  deleteConfirmText,
  EMPTY_FILTERS,
  filterOptions,
  filterRecordings,
  DEFAULT_SORT,
  focusAfterDelete,
  formatDateTime,
  formatLength,
  groupByDate,
  hostFilterLabel,
  hostFilterValueOf,
  hostOptions,
  importSummaryView,
  isFiltering,
  keepVisible,
  matchesHost,
  nextSort,
  normalizeFilters,
  resultCountText,
  selectAllState,
  sizeThresholdText,
  sortRecordings,
  UNKNOWN_HOST,
} from "./model";

/** 本地時間（測試不受時區影響） */
const at = (month: number, day: number, hour: number, minute = 0) => new Date(2026, month - 1, day, hour, minute).toISOString();

function meta(id: string, extra: Partial<RecordingMeta> = {}): RecordingMeta {
  return {
    id,
    name: `情境 ${id}`,
    project: "人資系統",
    startedAt: at(11, 30, 9),
    stoppedAt: at(11, 30, 9, 5),
    durationMs: 60_000,
    features: [],
    roles: [],
    size: 1024 * 1024,
    ...extra,
  };
}

const list = [
  meta("a", {
    name: "員工申請請假後主管核准",
    host: "wireframe.local:4321",
    features: ["leave"],
    pageFeatures: ["leave"],
    roles: ["員工", "主管"],
  }),
  meta("b", { name: "主管退回請假申請", host: "wireframe.local:4321", features: ["leave"], pageFeatures: ["leave"], roles: ["主管"] }),
  meta("c", { name: "首頁公告瀏覽", host: "hr-staging.example.com", features: ["hr-staging.example.com"], pageFeatures: [] }),
  meta("d", { name: "薪資試算", host: "", features: ["payroll"], pageFeatures: ["payroll"], roles: ["人資"], source: "imported" }),
  meta("e", { name: "舊版錄製", source: "imported" }),
];
const ids = (items: readonly { id: string }[]) => items.map((m) => m.id);

describe("篩選", () => {
  it("沒有條件時全部列出", () => {
    expect(isFiltering(EMPTY_FILTERS)).toBe(false);
    expect(ids(filterRecordings(list, EMPTY_FILTERS))).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("搜尋只比對操作情境名稱，不分大小寫、忽略前後空白", () => {
    expect(ids(filterRecordings(list, { ...EMPTY_FILTERS, query: " 請假 " }))).toEqual(["a", "b"]);
    expect(ids(filterRecordings([meta("x", { name: "Login Flow" })], { ...EMPTY_FILTERS, query: "login" }))).toEqual(["x"]);
    expect(ids(filterRecordings(list, { ...EMPTY_FILTERS, query: "人資系統" }))).toEqual([]);
  });

  it("網域、功能、角色、來源與搜尋可以同時使用", () => {
    const filters = { query: "請假", host: "wireframe.local:4321", feature: "leave", role: "主管", source: "local" as const };
    expect(isFiltering(filters)).toBe(true);
    expect(ids(filterRecordings(list, filters))).toEqual(["a", "b"]);
    expect(ids(filterRecordings(list, { ...filters, role: "員工" }))).toEqual(["a"]);
    expect(ids(filterRecordings(list, { ...filters, source: "imported" }))).toEqual([]);
    expect(ids(filterRecordings(list, { ...filters, host: "hr-staging.example.com" }))).toEqual([]);
  });

  it("「未記錄」篩出沒有資料的錄製；功能只看網頁送的功能", () => {
    expect(ids(filterRecordings(list, { ...EMPTY_FILTERS, role: NOT_RECORDED }))).toEqual(["c", "e"]);
    // c 的 feature 是網域（以網域代替的預設值），不算功能
    expect(ids(filterRecordings(list, { ...EMPTY_FILTERS, feature: NOT_RECORDED }))).toEqual(["c", "e"]);
    expect(ids(filterRecordings(list, { ...EMPTY_FILTERS, feature: "hr-staging.example.com" }))).toEqual([]);
    expect(ids(filterRecordings(list, { ...EMPTY_FILTERS, source: "imported" }))).toEqual(["d", "e"]);
  });

  it("網域篩選：空字串與還沒補上的都算未知網域", () => {
    expect(isFiltering({ ...EMPTY_FILTERS, host: UNKNOWN_HOST })).toBe(true);
    expect(ids(filterRecordings(list, { ...EMPTY_FILTERS, host: UNKNOWN_HOST }))).toEqual(["d", "e"]);
    expect(ids(filterRecordings(list, { ...EMPTY_FILTERS, host: "hr-staging.example.com" }))).toEqual(["c"]);
    expect(hostFilterValueOf("")).toBe(UNKNOWN_HOST);
    expect(hostFilterValueOf(undefined)).toBe(UNKNOWN_HOST);
    expect(hostFilterValueOf("a.com:8080")).toBe("a.com:8080");
    expect(hostFilterLabel(UNKNOWN_HOST)).toBe("未知網域");
  });

  it("網域選項：段數多的在前，未知網域最後；目前選的網域沒有錄製也保留", () => {
    expect(hostOptions(list, ALL)).toEqual([
      { value: "wireframe.local:4321", label: "wireframe.local:4321", count: 2 },
      { value: "hr-staging.example.com", label: "hr-staging.example.com", count: 1 },
      { value: UNKNOWN_HOST, label: "未知網域", count: 2 },
    ]);
    expect(hostOptions([], "b.com")).toEqual([{ value: "b.com", label: "b.com", count: 0 }]);
    expect(hostOptions([meta("x", { host: "b.com" }), meta("y", { host: "a.com" })], ALL).map((o) => o.value)).toEqual([
      "a.com",
      "b.com",
    ]);
  });

  it("選項依出現過的值排序，「未記錄」放最後；目前選的值沒有錄製了也保留", () => {
    const options = filterOptions(list, { feature: ALL, role: ALL });
    expect(options.features).toEqual(["leave", "payroll", NOT_RECORDED]);
    expect(options.showFeature).toBe(true);
    expect(options.roles.at(-1)).toBe(NOT_RECORDED);
    expect(new Set(options.roles)).toEqual(new Set(["員工", "主管", "人資", NOT_RECORDED]));
    const kept = filterOptions([meta("z", { pageFeatures: ["leave"], roles: ["員工"] })], { feature: "review", role: NOT_RECORDED });
    expect(kept.features).toEqual(["leave", "review"]);
    expect(kept.roles).toEqual(["員工", NOT_RECORDED]);
  });

  it("都沒有網頁送的功能時不顯示功能篩選（選著功能時仍顯示，才能改回全部）", () => {
    const general = list.filter((m) => m.id === "c" || m.id === "e");
    expect(filterOptions(general, { feature: ALL, role: ALL })).toMatchObject({ features: [NOT_RECORDED], showFeature: false });
    expect(filterOptions(general, { feature: "leave", role: ALL }).showFeature).toBe(true);
  });

  it("matchesHost、normalizeFilters、結果列文字", () => {
    expect(matchesHost({ host: "a.com" }, ALL)).toBe(true);
    expect(matchesHost({ host: "a.com" }, "b.com")).toBe(false);
    expect(matchesHost({}, UNKNOWN_HOST)).toBe(true);
    // 任務 19 之前存在 sessionStorage 的篩選沒有 host
    expect(normalizeFilters({ query: "x", feature: ALL, role: ALL, source: ALL } as never)).toEqual({ ...EMPTY_FILTERS, query: "x" });
    expect(normalizeFilters(null)).toEqual(EMPTY_FILTERS);
    expect(resultCountText(3, 12)).toBe("顯示 3 / 全部 12 段");
  });
});

describe("依日期分組", () => {
  const now = new Date(2026, 10, 30, 17, 0);

  it("新的日期在上面；今天寫日期，其他天寫星期；時間範圍由早到晚；只有一段時不寫範圍", () => {
    const items = [
      meta("t3", { startedAt: at(11, 30, 16, 40) }),
      meta("t2", { startedAt: at(11, 30, 11, 18) }),
      meta("t1", { startedAt: at(11, 30, 9, 12) }),
      meta("s2", { startedAt: at(11, 29, 16, 40) }),
      meta("s1", { startedAt: at(11, 29, 14, 2) }),
      meta("o1", { startedAt: at(11, 25, 10, 30) }),
    ];
    const groups = groupByDate(items, now);
    expect(groups.map((g) => [g.title, g.detail, ids(g.items)])).toEqual([
      ["今天", "11/30 · 3 段 · 09:12 – 16:40", ["t3", "t2", "t1"]],
      ["11/29", "週日 · 2 段 · 14:02 – 16:40", ["s2", "s1"]],
      ["11/25", "週三 · 1 段", ["o1"]],
    ]);
  });

  it("同一分鐘開始的幾段只寫一個時間", () => {
    const items = [meta("x", { startedAt: at(11, 29, 8, 53) }), meta("y", { startedAt: at(11, 29, 8, 53) })];
    expect(groupByDate(items, now)[0]!.detail).toBe("週日 · 2 段 · 08:53");
  });

  it("不是今年的日期加上年份；傳入的順序亂了也照日期排", () => {
    const items = [meta("old", { startedAt: new Date(2025, 11, 31, 8).toISOString() }), meta("new", { startedAt: at(11, 30, 9) })];
    expect(groupByDate(items, now).map((g) => g.title)).toEqual(["今天", "2025/12/31"]);
  });
});

describe("勾選", () => {
  it("表頭勾選框只看目前看得到的錄製", () => {
    expect(selectAllState(["a", "b"], new Set())).toBe(false);
    expect(selectAllState(["a", "b"], new Set(["a", "z"]))).toBe("indeterminate");
    expect(selectAllState(["a", "b"], new Set(["a", "b", "z"]))).toBe(true);
    expect(selectAllState([], new Set(["a"]))).toBe(false);
  });

  it("篩選改變時只留下看得到的勾選", () => {
    expect([...keepVisible(new Set(["a", "b", "c"]), ["b", "c", "d"])]).toEqual(["b", "c"]);
  });
});

describe("文字", () => {
  it("長度：有分鐘時秒數補兩位", () => {
    expect(formatLength(38_400)).toBe("38 秒");
    expect(formatLength(65_000)).toBe("1 分 05 秒");
    expect(formatLength(151_000)).toBe("2 分 31 秒");
  });

  it("容量提醒的門檻", () => {
    expect(sizeThresholdText(SIZE_WARNING_STEP + 5, SIZE_WARNING_STEP)).toBe("100 MB");
    expect(sizeThresholdText(SIZE_WARNING_STEP * 2.5, SIZE_WARNING_STEP)).toBe("200 MB");
  });

  it("刪除確認：一段用名稱，多段列出名稱，超過 5 段用「等 N 段」", () => {
    expect(deleteConfirmText(["主管退回請假申請"])).toEqual({
      title: "刪除「主管退回請假申請」？",
      names: "「主管退回請假申請」",
      confirmLabel: "刪除",
      secondaryLabel: "先下載",
    });
    expect(deleteConfirmText(["甲", "乙", "丙"])).toEqual({
      title: "刪除所選的 3 段錄製？",
      names: "「甲」「乙」「丙」",
      confirmLabel: "刪除 3 段",
      secondaryLabel: "先匯出",
    });
    expect(deleteConfirmText(["1", "2", "3", "4", "5", "6", "7"]).names).toBe("「1」「2」「3」「4」「5」等 7 段");
  });

  it("匯入摘要：全部成功是短暫的「已加入 N 段」", () => {
    expect(importSummaryView({ added: ["a", "b"], duplicates: [], errors: [], versionMismatch: [] })).toEqual({
      tone: "success",
      text: "已加入 2 段。",
      details: [],
    });
  });

  it("匯入摘要：有重複、版本不同、錯誤時一行摘要加上可以展開的檔案清單", () => {
    const dupOnly = importSummaryView({ added: [], duplicates: ["x.zip › a.json"], errors: [], versionMismatch: [] });
    expect(dupOnly).toEqual({
      tone: "warn",
      text: "已加入 0 段，1 段已經在清單裡，已略過。",
      details: ["重複，已略過：x.zip › a.json"],
    });
    const mixed = importSummaryView({
      added: ["a"],
      duplicates: ["b.json"],
      errors: [{ fileName: "c.json", reason: "這個檔案不是 JSON 格式。" }],
      versionMismatch: [{ fileName: "a.json", rrwebVersion: "2.0.0" }],
    });
    expect(mixed.tone).toBe("error");
    expect(mixed.text).toBe(
      "已加入 1 段，1 段的 rrweb 版本和目前不同，回放可能有差異，1 段已經在清單裡，已略過，1 個檔案沒辦法匯入。",
    );
    expect(mixed.details).toEqual([
      "錯誤：c.json：這個檔案不是 JSON 格式。",
      "版本不同：a.json（rrweb 2.0.0）",
      "重複，已略過：b.json",
    ]);
  });
});

describe("刪除後的焦點", () => {
  const rows = ["a", "b", "c", "d"];
  it("移到下一列", () => {
    expect(focusAfterDelete(rows, new Set(["b"]))).toBe("c");
    expect(focusAfterDelete(rows, new Set(["b", "c"]))).toBe("d");
  });
  it("沒有下一列就移到上一列", () => {
    expect(focusAfterDelete(rows, new Set(["d"]))).toBe("c");
    expect(focusAfterDelete(rows, new Set(["c", "d"]))).toBe("b");
  });
  it("全部刪掉或不在畫面上時回傳 null（移到搜尋框）", () => {
    expect(focusAfterDelete(["a"], new Set(["a"]))).toBeNull();
    expect(focusAfterDelete(rows, new Set(["z"]))).toBeNull();
  });
});


describe("依欄位排序", () => {
  const ids = (items: readonly RecordingMeta[]) => items.map((m) => m.id);
  const items = [
    meta("a", { name: "情境 10", startedAt: at(12, 15, 9), durationMs: 30_000, host: "b.example", roles: ["主管"] }),
    meta("b", { name: "情境 2", startedAt: at(12, 16, 9), durationMs: 90_000, roles: [], source: "imported" }),
    meta("c", { name: "匯出報表", startedAt: at(12, 14, 9), durationMs: 60_000, host: "a.example", roles: ["員工"] }),
  ];

  it("預設是時間新到舊", () => {
    expect(DEFAULT_SORT).toEqual({ key: "time", direction: "desc" });
    expect(ids(sortRecordings(items, DEFAULT_SORT))).toEqual(["b", "a", "c"]);
    expect(ids(sortRecordings(items, { key: "time", direction: "asc" }))).toEqual(["c", "a", "b"]);
  });

  it("長度、名稱（數字照大小）", () => {
    expect(ids(sortRecordings(items, { key: "length", direction: "desc" }))).toEqual(["b", "c", "a"]);
    expect(ids(sortRecordings(items, { key: "name", direction: "asc" })).slice(0, 2)).toEqual(["b", "a"]);
  });

  it("沒有資料的不管方向都排最後", () => {
    expect(ids(sortRecordings(items, { key: "host", direction: "asc" }))).toEqual(["c", "a", "b"]);
    expect(ids(sortRecordings(items, { key: "host", direction: "desc" }))).toEqual(["a", "c", "b"]);
    expect(ids(sortRecordings(items, { key: "role", direction: "desc" })).at(-1)).toBe("b");
  });

  it("來源相同時依時間新到舊", () => {
    expect(ids(sortRecordings(items, { key: "source", direction: "asc" }))).toEqual(["a", "c", "b"]);
  });

  it("點同一欄反向，換欄用那欄的預設方向", () => {
    expect(nextSort(DEFAULT_SORT, "time")).toEqual({ key: "time", direction: "asc" });
    expect(nextSort(DEFAULT_SORT, "name")).toEqual({ key: "name", direction: "asc" });
    expect(nextSort({ key: "name", direction: "asc" }, "length")).toEqual({ key: "length", direction: "desc" });
  });

  it("時間欄帶日期", () => {
    const now = new Date(2026, 11, 16, 18);
    expect(formatDateTime(at(12, 16, 14, 5), now)).toBe("今天 14:05");
    expect(formatDateTime(at(12, 15, 16, 40), now)).toBe("12/15 16:40");
  });
});
