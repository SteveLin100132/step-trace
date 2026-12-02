import { describe, expect, it } from "vitest";
import {
  defaultManagerBounds,
  fitBoundsToArea,
  formatRoute,
  isUsableBounds,
  managerTitle,
  normalizeRouteHash,
  parseRoute,
} from "./index";

describe("路由", () => {
  it("清單與回放互相轉換", () => {
    expect(formatRoute({ name: "recordings" })).toBe("#/recordings");
    expect(formatRoute({ name: "replay", recordingId: "rec-1" })).toBe("#/replay/rec-1");
    expect(formatRoute({ name: "replay", recordingId: "rec-1", t: 83000.7 })).toBe("#/replay/rec-1?t=83000");
    expect(parseRoute("#/replay/rec-1?t=83000")).toEqual({ name: "replay", recordingId: "rec-1", t: 83000 });
    expect(parseRoute("#/replay/rec-1")).toEqual({ name: "replay", recordingId: "rec-1" });
    expect(parseRoute("/recordings")).toEqual({ name: "recordings" });
  });

  it("id 裡的特殊字元會編碼", () => {
    const route = { name: "replay" as const, recordingId: "a b/c?d#e" };
    expect(parseRoute(formatRoute(route))).toEqual(route);
  });

  it("空的 hash 是清單；看不懂的回傳 null", () => {
    expect(parseRoute("")).toEqual({ name: "recordings" });
    expect(parseRoute("#")).toEqual({ name: "recordings" });
    expect(parseRoute("#/")).toEqual({ name: "recordings" });
    expect(parseRoute("#/replay")).toBeNull();
    expect(parseRoute("#/replay/a/b")).toBeNull();
    expect(parseRoute("#/settings")).toBeNull();
    expect(parseRoute("#/replay/%E0%A4%A")).toBeNull();
  });

  it("t 不是正常的毫秒數時忽略", () => {
    expect(parseRoute("#/replay/x?t=abc")).toEqual({ name: "replay", recordingId: "x" });
    expect(parseRoute("#/replay/x?t=-5")).toEqual({ name: "replay", recordingId: "x" });
    expect(parseRoute("#/replay/x?t=0")).toEqual({ name: "replay", recordingId: "x", t: 0 });
    expect(normalizeRouteHash("#/replay/x?t=abc")).toBe("#/replay/x");
    expect(normalizeRouteHash("#/whatever")).toBe("#/recordings");
  });

  it("文件標題", () => {
    expect(managerTitle({ name: "recordings" })).toBe("全部錄製｜StepTrace");
    expect(managerTitle({ name: "replay", recordingId: "x" }, "請假申請")).toBe("回放：請假申請｜StepTrace");
    expect(managerTitle({ name: "replay", recordingId: "x" }, null)).toBe("回放｜StepTrace");
  });
});

describe("路由帶網域（任務 19）", () => {
  it("清單可以帶 host，含 port 與空值", () => {
    expect(formatRoute({ name: "recordings", host: "127.0.0.1:4321" })).toBe("#/recordings?host=127.0.0.1%3A4321");
    expect(parseRoute("#/recordings?host=127.0.0.1%3A4321")).toEqual({ name: "recordings", host: "127.0.0.1:4321" });
    expect(parseRoute("#/recordings?host=")).toEqual({ name: "recordings", host: "" });
    expect(parseRoute("#/recordings")).toEqual({ name: "recordings" });
    expect(formatRoute({ name: "recordings" })).toBe("#/recordings");
    expect(normalizeRouteHash("#/recordings?host=a.com")).toBe("#/recordings?host=a.com");
  });
});

describe("視窗位置大小", () => {
  const area = { left: 0, top: 25, width: 1440, height: 875 };

  it("預設 1100×720，置中、放不下時縮小", () => {
    expect(defaultManagerBounds()).toEqual({ width: 1100, height: 720 });
    expect(defaultManagerBounds(area)).toEqual({ width: 1100, height: 720, left: 170, top: 103 });
    expect(defaultManagerBounds({ left: 1440, top: 0, width: 800, height: 600 })).toEqual({
      width: 800,
      height: 600,
      left: 1440,
      top: 0,
    });
  });

  it("記錄的大小太小或不是數字時不能用", () => {
    expect(isUsableBounds({ left: 0, top: 0, width: 900, height: 600 })).toBe(true);
    expect(isUsableBounds({ left: -1200, top: 0, width: 900, height: 600 })).toBe(true);
    expect(isUsableBounds({ left: 0, top: 0, width: 300, height: 600 })).toBe(false);
    expect(isUsableBounds({ left: 0, top: 0, width: 900 })).toBe(false);
    expect(isUsableBounds(null)).toBe(false);
  });

  it("在螢幕內（含少量誤差）不動；超出螢幕退回預設置中", () => {
    expect(fitBoundsToArea({ left: 100, top: 100, width: 1100, height: 720 }, area)).toBeNull();
    expect(fitBoundsToArea({ left: -8, top: 17, width: 1456, height: 891 }, area)).toBeNull();
    // 上次放在左邊的外接螢幕
    expect(fitBoundsToArea({ left: -1500, top: 100, width: 1100, height: 720 }, area)).toEqual({
      left: 170,
      top: 103,
      width: 1100,
      height: 720,
    });
    // 比螢幕大
    expect(fitBoundsToArea({ left: 0, top: 25, width: 1600, height: 900 }, area)).not.toBeNull();
    // 超出下方
    expect(fitBoundsToArea({ left: 100, top: 500, width: 1100, height: 720 }, area)).not.toBeNull();
  });
});
