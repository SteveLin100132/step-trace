import { describe, expect, it } from "vitest";
import { formatBibNumber, formatClock, formatGap, formatSpoken } from "./format";
import { stationIndexOf, toRouteStations } from "./route";
import { layoutStrip } from "./strip";
import type { CheckpointItem } from "./types";

const items: CheckpointItem[] = [
  { id: "a", offset: 0, tag: "recording-start", level: 1, label: "開始錄製", detail: "請假申請", station: { name: "請假申請", path: "/leave/new" } },
  { id: "b", offset: 21_000, tag: "role", level: 2, label: "切換角色：員工 → 主管" },
  { id: "c", offset: 48_000, tag: "page", level: 1, label: "頁面：待簽核清單", detail: "/approvals", station: { name: "待簽核清單", path: "/approvals" } },
  { id: "d", offset: 90_000, tag: "action", level: 3, label: "動作：核准申請" },
  { id: "e", offset: 129_000, tag: "page", level: 1, label: "頁面：申請紀錄", station: { name: "申請紀錄", path: "/leave/history" } },
];

describe("format", () => {
  it("formatClock", () => {
    expect(formatClock(0)).toBe("00:00");
    expect(formatClock(133_400)).toBe("02:13");
    expect(formatClock(3_733_000)).toBe("1:02:13");
  });
  it("formatGap", () => {
    expect(formatGap(21_000)).toBe("+0:21");
    expect(formatGap(155_000)).toBe("+2:35");
  });
  it("formatSpoken", () => {
    expect(formatSpoken(133_000)).toBe("2 分 13 秒");
    expect(formatSpoken(0)).toBe("0 秒");
    expect(formatSpoken(120_000)).toBe("2 分");
  });
  it("formatBibNumber", () => {
    expect(formatBibNumber(43)).toBe("0043");
    expect(formatBibNumber(12345)).toBe("12345");
  });
});

describe("toRouteStations", () => {
  it("有 station 的點開一站，其他點掛在前一站下面", () => {
    const stations = toRouteStations(items);
    expect(stations.map((s) => s.name)).toEqual(["請假申請", "待簽核清單", "申請紀錄"]);
    expect(stations[0]!.events.map((e) => e.id)).toEqual(["b"]);
    expect(stations[1]!.events.map((e) => e.id)).toEqual(["d"]);
    expect(stations[2]!.events).toEqual([]);
  });
  it("第一點不是車站時用它當起點站", () => {
    const stations = toRouteStations(items.slice(1));
    expect(stations[0]!.name).toBe("切換角色：員工 → 主管");
    expect(stations[0]!.path).toBeUndefined();
  });
  it("stationIndexOf 找出事件所屬的車站", () => {
    const stations = toRouteStations(items);
    expect(stationIndexOf(stations, "d")).toBe(1);
    expect(stationIndexOf(stations, "e")).toBe(2);
    expect(stationIndexOf(stations, undefined)).toBe(-1);
  });
});

describe("layoutStrip", () => {
  it("依時間比例放置", () => {
    const placed = layoutStrip([{ offset: 0, level: 1 }, { offset: 50, level: 2 }, { offset: 100, level: 3 }], 100, 140);
    expect(placed.map((p) => p.left)).toEqual([0, 50, 100]);
  });
  it("太近的點合併，保留比較重要的階級與先出現的位置", () => {
    const placed = layoutStrip(
      [{ offset: 0, level: 3 }, { offset: 2, level: 1 }, { offset: 4, level: 2 }, { offset: 60, level: 3 }],
      100,
      140,
      8,
    );
    expect(placed).toEqual([
      { left: 0, level: 1, count: 3 },
      { left: 60, level: 3, count: 1 },
    ]);
  });
  it("沒有點或沒有寬度時回傳空陣列；duration 0 時用最後一點", () => {
    expect(layoutStrip([], 100, 140)).toEqual([]);
    expect(layoutStrip([{ offset: 10, level: 1 }], 100, 0)).toEqual([]);
    expect(layoutStrip([{ offset: 0, level: 1 }, { offset: 40, level: 1 }], 0, 140).at(-1)!.left).toBe(100);
  });
});
