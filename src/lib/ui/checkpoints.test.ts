import { describe, expect, it } from "vitest";
import { toRouteStations } from "@/components/steptrace";
import type { eventWithTime, Marker } from "@/lib/recording";
import { fixtures } from "@/lib/recording/__fixtures__";
import { checkpointAt, checkpointsOf, checkpointSummary, toCheckpointItems } from "./checkpoints";

function eventsOf(raw: string): eventWithTime[] {
  return JSON.parse(raw) as eventWithTime[];
}

describe("checkpointsOf", () => {
  it("參考實作格式：開始錄製併入第一頁，沒有網址時沒有路徑", () => {
    const { items, hosts, summary } = checkpointsOf(eventsOf(fixtures.referenceBasic));
    expect(hosts).toEqual([]);
    expect(items.map((i) => [i.offset, i.label, i.detail, i.station?.name])).toEqual([
      [10, "開始錄製", "請假申請", "請假申請"],
      [21000, "切換角色：員工 → 主管", undefined, undefined],
      [48000, "頁面：待簽核清單", undefined, "待簽核清單"],
      [90000, "動作：核准申請", undefined, undefined],
      [112000, "情境：假期餘額不足", undefined, undefined],
      [123000, "重設資料", undefined, undefined],
      [129000, "頁面：申請紀錄（沒有權限）", undefined, "申請紀錄（沒有權限）"],
    ]);
    expect(items.map((i) => i.level)).toEqual([1, 2, 1, 3, 2, 3, 1]);
    expect(summary).toBe("7 個 · 3 頁");
  });

  it("擴充功能跨網域：換頁前的接續不列，同一頁重新整理才列；路徑帶網域", () => {
    const { items, hosts, summary } = checkpointsOf(eventsOf(fixtures.extensionCrossDomain));
    expect(hosts).toEqual(["hr-staging.example.com", "sso.example.com"]);
    expect(items.map((i) => [i.label, i.detail, i.station?.path])).toEqual([
      ["開始錄製", "首頁", "hr-staging.example.com/"],
      ["頁面：登入", "sso.example.com", "sso.example.com/login"],
      ["動作：使用測試帳號", undefined, undefined],
      ["頁面：年度考核", "/review/2026", "hr-staging.example.com/review/2026"],
      ["切換角色：訪客 → 員工", undefined, undefined],
      ["情境：考核期間內", undefined, undefined],
      ["頁面：填寫自評", "/review/2026/self?step=1", "hr-staging.example.com/review/2026/self?step=1"],
      ["重新載入後繼續錄製", undefined, undefined],
    ]);
    expect(summary).toBe("8 個 · 4 頁 · 2 個網域");
    // 路線：4 站，重新整理掛在最後一站下
    const stations = toRouteStations(items);
    expect(stations.map((s) => [s.name, s.events.length])).toEqual([
      ["首頁", 0],
      ["登入", 1],
      ["年度考核", 2],
      ["填寫自評", 1],
    ]);
  });

  it("錄製中 timeline 往後加時，已有的計時點 id 不變", () => {
    const events = eventsOf(fixtures.extensionCrossDomain);
    const full = checkpointsOf(events).items;
    // 剛好停在換頁前的接續之後（page 還沒到）
    const cut = events.findIndex((e) => e.timestamp - events[0]!.timestamp === 65010);
    const partial = checkpointsOf(events.slice(0, cut + 1)).items;
    expect(partial[partial.length - 1]?.label).toBe("重新載入後繼續錄製");
    for (const item of partial.slice(0, -1)) {
      expect(full.find((f) => f.id === item.id)?.label).toBe(item.label);
    }
  });

  it("只有開始錄製、還沒有換頁時，開始錄製自己是一站", () => {
    const markers: Marker[] = [{ offset: 0, text: "開始錄製", tag: "recording-start", level: 1 }];
    expect(toCheckpointItems(markers)).toEqual([
      { id: "m0", offset: 0, tag: "recording-start", level: 1, label: "開始錄製", station: { name: "開始錄製" } },
    ]);
  });

  it("沒有自訂事件的檔案沒有計時點", () => {
    expect(checkpointsOf(eventsOf(fixtures.noRecordingStart))).toEqual({ items: [], hosts: [], summary: "" });
  });
});

describe("checkpointSummary／checkpointAt", () => {
  const items = checkpointsOf(eventsOf(fixtures.referenceBasic)).items;

  it("數量說明", () => {
    expect(checkpointSummary([])).toBe("");
    expect(checkpointSummary(items, 1)).toBe("7 個 · 3 頁");
  });

  it("目前位置是最後一個不超過時間的點", () => {
    expect(checkpointAt(items, -1)).toBeUndefined();
    expect(checkpointAt(items, 5)).toBeUndefined();
    expect(checkpointAt(items, 10)?.label).toBe("開始錄製");
    expect(checkpointAt(items, 50000)?.label).toBe("頁面：待簽核清單");
    expect(checkpointAt(items, 999999)?.label).toBe("頁面：申請紀錄（沒有權限）");
  });
});
