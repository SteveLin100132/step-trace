import { describe, expect, it } from "vitest";
import { fileNameOf, toFileNamePart, toFileNameTime, uniqueFileNames, zipFileName } from "./filename";

/** 用本地時間建出 ISO 字串，測試不受時區影響 */
const local = (y: number, mo: number, d: number, h: number, mi: number, s = 0) => new Date(y, mo - 1, d, h, mi, s).toISOString();

describe("toFileNamePart", () => {
  it("不能用的字元和空白換成 -，連續的合併成一個，中文保留", () => {
    expect(toFileNamePart('員工 申請/請假:主管*核准?"<>|')).toBe("員工-申請-請假-主管-核准-");
    expect(toFileNamePart("a\\b\tc\n d")).toBe("a-b-c-d");
    expect(toFileNamePart("  前後空白  ")).toBe("前後空白");
    expect(toFileNamePart("localhost:3000")).toBe("localhost-3000");
  });

  it("空白的話用「未命名」", () => {
    expect(toFileNamePart("")).toBe("未命名");
    expect(toFileNamePart("   ")).toBe("未命名");
  });
});

describe("toFileNameTime", () => {
  it("本地時間 yyyyMMdd-HHmm", () => {
    expect(toFileNameTime(local(2026, 11, 26, 15, 30, 59))).toBe("20261126-1530");
    expect(toFileNameTime(local(2026, 1, 2, 3, 4))).toBe("20260102-0304");
    expect(toFileNameTime(new Date(2026, 0, 2, 3, 4))).toBe("20260102-0304");
  });
});

describe("fileNameOf", () => {
  it("<專案>-<操作情境>-<停止時間>.json", () => {
    expect(fileNameOf({ project: "人資系統", name: "員工申請後主管核准", stoppedAt: local(2026, 11, 26, 15, 30) })).toBe(
      "人資系統-員工申請後主管核准-20261126-1530.json",
    );
  });

  it("專案和名稱都會換掉不能用的字元", () => {
    expect(fileNameOf({ project: "hr.example.com:8080", name: "登入 / 登出", stoppedAt: local(2026, 3, 9, 8, 5) })).toBe(
      "hr.example.com-8080-登入-登出-20260309-0805.json",
    );
  });
});

describe("zipFileName", () => {
  const now = local(2026, 11, 30, 9, 7);

  it("只有一個專案時用那個專案", () => {
    expect(zipFileName([{ project: "人資系統" }, { project: "人資系統" }], now)).toBe("人資系統-錄製-20261130-0907.zip");
  });

  it("多個專案時用「多個專案」", () => {
    expect(zipFileName([{ project: "人資系統" }, { project: "匯入" }], now)).toBe("多個專案-錄製-20261130-0907.zip");
  });

  it("專案名稱的不能用的字元換成 -", () => {
    expect(zipFileName([{ project: "localhost:5173" }], new Date(2026, 10, 30, 9, 7))).toBe("localhost-5173-錄製-20261130-0907.zip");
  });

  it("沒有錄製時是「未命名」", () => {
    expect(zipFileName([], now)).toBe("未命名-錄製-20261130-0907.zip");
  });
});

describe("uniqueFileNames", () => {
  it("同名的加上 -2、-3", () => {
    expect(uniqueFileNames(["a.json", "b.json", "a.json", "a.json"])).toEqual(["a.json", "b.json", "a-2.json", "a-3.json"]);
  });

  it("加了序號後撞到既有的名稱也會繼續往下加", () => {
    expect(uniqueFileNames(["a-2.json", "a.json", "a.json"])).toEqual(["a-2.json", "a.json", "a-3.json"]);
  });

  it("沒有副檔名", () => {
    expect(uniqueFileNames(["a", "a"])).toEqual(["a", "a-2"]);
  });
});
