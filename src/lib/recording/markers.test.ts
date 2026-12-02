import { describe, expect, it } from "vitest";
import { T0, fixtures } from "./__fixtures__";
import * as reference from "./__fixtures__/reference";
import { describeEvent, toMarkers, toRoute, type Marker } from "./markers";
import { parseRecordingFile } from "./parse";
import type { eventWithTime } from "./types";

const custom = (t: number, tag: string, payload: Record<string, unknown> = {}) =>
  ({ type: 5, data: { tag, payload }, timestamp: T0 + t }) as eventWithTime;
const snapshot = (t: number) => ({ type: 2, data: {}, timestamp: T0 + t }) as unknown as eventWithTime;
const eventsOf = (text: string) => parseRecordingFile(text).events;
const brief = (markers: Array<{ offset: number; text: string }>) => markers.map(({ offset, text }) => [offset, text]);

describe("describeEvent", () => {
  it("畫面稿的事件文字", () => {
    expect(describeEvent({ tag: "page", payload: { role: "員工", feature: "leave", page: "請假申請" } })).toBe("頁面：請假申請");
    expect(describeEvent({ tag: "page", payload: { role: "主管", page: "簽核", denied: true } })).toBe("頁面：簽核（沒有權限）");
    expect(describeEvent({ tag: "role", payload: { from: "員工", to: "主管" } })).toBe("切換角色：員工 → 主管");
    expect(describeEvent({ tag: "scenario", payload: { label: "假期餘額不足" } })).toBe("情境：假期餘額不足");
    expect(describeEvent({ tag: "action", payload: { label: "送出申請" } })).toBe("動作：送出申請");
    expect(describeEvent({ tag: "reset" })).toBe("重設資料");
    expect(describeEvent({ tag: "recording-start", payload: { resumed: false } })).toBe("開始錄製");
    expect(describeEvent({ tag: "recording-start", payload: { resumed: true } })).toBe("重新載入後繼續錄製");
    expect(describeEvent({ tag: "recording-stop", payload: { name: "x" } })).toBeNull();
    expect(describeEvent({ tag: "unknown", payload: {} })).toBeNull();
  });

  it("擴充功能的 page：沒有 page 用 title、網址路徑", () => {
    expect(describeEvent({ tag: "page", payload: { url: "https://a.com/x", title: "標題", page: "標題", role: "未記錄" } })).toBe(
      "頁面：標題",
    );
    expect(describeEvent({ tag: "page", payload: { url: "https://a.com/x", title: "標題" } })).toBe("頁面：標題");
    expect(describeEvent({ tag: "page", payload: { url: "https://a.com/x/y?q=1", title: "" } })).toBe("頁面：/x/y?q=1");
    expect(describeEvent({ tag: "page", payload: {} })).toBe("頁面：未記錄");
  });
});

/** 「開始錄製」是參考實作沒有列的，比對時拿掉 */
const withoutStart = (markers: Marker[]) => markers.filter((marker) => marker.text !== "開始錄製");

describe("toMarkers", () => {
  it("和參考實作列出的事件數量與時間位置相同（不比對文字）", () => {
    for (const [file, text] of Object.entries(fixtures)) {
      const events = eventsOf(text);
      const ours = withoutStart(toMarkers(events)).map((marker) => marker.offset);
      const theirs = reference.toMarkers(events).map((marker) => marker.offset);
      expect(ours, file).toEqual(theirs);
    }
  });

  it("開始錄製、換頁、角色、情境、動作、重設；功能和頁面都沒變的 page 不列", () => {
    const markers = toMarkers(eventsOf(fixtures.referenceBasic));
    expect(markers.map(({ offset, text, tag, level }) => [offset, text, tag, level])).toEqual([
      [10, "開始錄製", "recording-start", 1],
      [12, "頁面：請假申請", "page", 1],
      [21000, "切換角色：員工 → 主管", "role", 2],
      [48000, "頁面：待簽核清單", "page", 1],
      [90000, "動作：核准申請", "action", 3],
      [112000, "情境：假期餘額不足", "scenario", 2],
      [123000, "重設資料", "reset", 3],
      [129000, "頁面：申請紀錄（沒有權限）", "page", 1],
    ]);
  });

  it("接續錄製：連續的「重新載入後繼續錄製」只留第一筆", () => {
    expect(brief(toMarkers(eventsOf(fixtures.referenceResumed)))).toEqual([
      [10, "開始錄製"],
      [12, "頁面：首頁"],
      [10010, "重新載入後繼續錄製"],
      [20000, "動作：送出"],
      [30010, "重新載入後繼續錄製"],
      [30012, "頁面：清單"],
    ]);
  });

  it("「開始錄製」只列第一筆非接續的 recording-start", () => {
    expect(
      brief(
        toMarkers([
          custom(0, "recording-start", { resumed: true }),
          custom(1, "recording-start", { resumed: false }),
          custom(2, "recording-start", { resumed: false }),
        ]),
      ),
    ).toEqual([
      [0, "重新載入後繼續錄製"],
      [1, "開始錄製"],
    ]);
  });

  it("換網域：page 帶網址、網域與路徑", () => {
    const pages = toMarkers(eventsOf(fixtures.extensionCrossDomain)).filter((marker) => marker.tag === "page");
    expect(pages.map(({ text, host, path }) => [text, host, path])).toEqual([
      ["頁面：首頁", "hr-staging.example.com", "/"],
      ["頁面：登入", "sso.example.com", "/login"],
      ["頁面：年度考核", "hr-staging.example.com", "/review/2026"],
      ["頁面：填寫自評", "hr-staging.example.com", "/review/2026/self?step=1"],
    ]);
    expect(pages[1]?.url).toBe("https://sso.example.com/login");
  });

  it("功能不同、或網址不同的同名頁面都算換頁", () => {
    const markers = toMarkers([
      custom(0, "page", { feature: "a", page: "清單", role: "r" }),
      custom(1, "page", { feature: "b", page: "清單", role: "r" }),
      custom(2, "page", { feature: "b", page: "清單", role: "r", url: "https://x.com/1" }),
      custom(3, "page", { feature: "b", page: "清單", role: "r", url: "https://x.com/2" }),
      custom(4, "page", { feature: "b", page: "清單", role: "r", url: "https://x.com/2" }),
    ]);
    expect(markers.map((marker) => marker.offset)).toEqual([0, 1, 2, 3]);
  });

  it("連續兩次相同的動作都會列出", () => {
    expect(toMarkers([custom(0, "action", { label: "送出" }), custom(1, "action", { label: "送出" })])).toHaveLength(2);
  });

  it("沒有事件、沒有自訂事件、不認得的 tag", () => {
    expect(toMarkers([])).toEqual([]);
    expect(toMarkers(eventsOf(fixtures.noRecordingStart))).toEqual([]);
    expect(toMarkers([snapshot(0), custom(1, "constructor"), custom(2, "other")])).toEqual([]);
  });
});

describe("toRoute", () => {
  const summary = (events: eventWithTime[]) => {
    const route = toRoute(events);
    return {
      before: brief(route.before),
      stations: route.stations.map((station) => ({
        at: station.offset,
        title: station.title,
        events: brief(station.events),
      })),
      hosts: route.hosts,
    };
  };

  it("換頁是車站，其他事件掛在所屬車站下；重複的 page 不另外成站", () => {
    expect(summary(eventsOf(fixtures.referenceBasic))).toEqual({
      before: [],
      stations: [
        { at: 12, title: "請假申請", events: [[21000, "切換角色：員工 → 主管"]] },
        {
          at: 48000,
          title: "待簽核清單",
          events: [
            [90000, "動作：核准申請"],
            [112000, "情境：假期餘額不足"],
            [123000, "重設資料"],
          ],
        },
        { at: 129000, title: "申請紀錄", events: [] },
      ],
      hosts: [],
    });
    const last = toRoute(eventsOf(fixtures.referenceBasic)).stations[2];
    expect(last).toMatchObject({ feature: "leave", role: "員工", denied: true, tag: "page", level: 1 });
  });

  it("接續錄製：同一頁重新整理掛在這一站，換頁前的那筆不掛在上一站", () => {
    expect(summary(eventsOf(fixtures.referenceResumed))).toEqual({
      before: [],
      stations: [
        {
          at: 12,
          title: "首頁",
          events: [
            [10010, "重新載入後繼續錄製"],
            [20000, "動作：送出"],
          ],
        },
        { at: 30012, title: "清單", events: [] },
      ],
      hosts: [],
    });
  });

  it("換網域：路線不中斷，列出經過的網域", () => {
    expect(summary(eventsOf(fixtures.extensionCrossDomain))).toEqual({
      before: [],
      stations: [
        { at: 12, title: "首頁", events: [] },
        { at: 12012, title: "登入", events: [[31000, "動作：使用測試帳號"]] },
        {
          at: 65012,
          title: "年度考核",
          events: [
            [66000, "切換角色：訪客 → 員工"],
            [80000, "情境：考核期間內"],
          ],
        },
        { at: 220012, title: "填寫自評", events: [[230010, "重新載入後繼續錄製"]] },
      ],
      hosts: ["hr-staging.example.com", "sso.example.com"],
    });
    const login = toRoute(eventsOf(fixtures.extensionCrossDomain)).stations[1];
    expect(login).toMatchObject({ url: "https://sso.example.com/login", host: "sso.example.com", path: "/login", feature: "sso.example.com", role: "未記錄", denied: false });
  });

  it("第一個車站之前的事件放在 before", () => {
    expect(
      summary([snapshot(0), custom(1, "action", { label: "a" }), custom(2, "recording-start", { resumed: true }), custom(3, "recording-start", { resumed: true }), custom(4, "page", { page: "p", feature: "f" })]),
    ).toEqual({
      before: [[1, "動作：a"]],
      stations: [{ at: 4, title: "p", events: [] }],
      hosts: [],
    });
  });

  it("沒有 page 的錄製檔沒有車站", () => {
    expect(summary(eventsOf(fixtures.noRecordingStart))).toEqual({ before: [], stations: [], hosts: [] });
    expect(summary([])).toEqual({ before: [], stations: [], hosts: [] });
  });

  it("列表的計時點和路線的車站加事件一一對應（除了開始錄製和換頁前的重新載入）", () => {
    for (const [file, text] of Object.entries(fixtures)) {
      const events = eventsOf(text);
      const route = toRoute(events);
      const flattened = [...route.before, ...route.stations.flatMap((station) => [station, ...station.events])].map((m) => m.offset);
      const listed = withoutStart(toMarkers(events))
        .filter((marker, index, all) => !(marker.tag === "recording-start" && all[index + 1]?.tag === "page"))
        .map((m) => m.offset);
      expect(flattened, file).toEqual(listed);
    }
  });
});
