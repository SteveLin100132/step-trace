import { describe, expect, it } from "vitest";
import { fixtures } from "./__fixtures__";
import * as reference from "./__fixtures__/reference";
import { parseRecordingFile } from "./parse";

describe("parseRecordingFile", () => {
  it("和參考實作取出的事件、名稱、rrweb 版本相同", () => {
    for (const [file, text] of Object.entries(fixtures)) {
      const ours = parseRecordingFile(text);
      const theirs = reference.parseRecordingFile(text);
      expect(ours.events, file).toEqual(theirs.events);
      expect(ours.name, file).toBe(theirs.name);
      expect(ours.rrwebVersion, file).toBe(theirs.rrwebVersion);
    }
  });

  it("取出 name、project、rrwebVersion", () => {
    expect(parseRecordingFile(fixtures.referenceBasic)).toMatchObject({
      name: "員工申請後主管核准",
      project: "請假系統",
      rrwebVersion: "2.2.2",
    });
    expect(parseRecordingFile(fixtures.referenceResumed)).toMatchObject({
      name: "重新整理與換頁",
      project: "wireframe-demo",
      rrwebVersion: "2.0.0-alpha.11",
    });
    const extension = parseRecordingFile(fixtures.extensionCrossDomain);
    expect(extension).toMatchObject({ name: "登入後到年度考核填寫自評", project: "人資系統", rrwebVersion: "2.2.2" });
    expect(extension.events).toHaveLength(26);
  });

  it("沒有 recording-start 時名稱、專案、版本都是 undefined", () => {
    const result = parseRecordingFile(fixtures.noRecordingStart);
    expect(result.events).toHaveLength(5);
    expect(result.name).toBeUndefined();
    expect(result.project).toBeUndefined();
    expect(result.rrwebVersion).toBeUndefined();
  });

  it("欄位型別不對時當成沒有", () => {
    const text = JSON.stringify([
      { type: 2, data: {}, timestamp: 1 },
      { type: 5, data: { tag: "recording-start", payload: { name: 1, project: null, rrwebVersion: true } }, timestamp: 2 },
    ]);
    expect(parseRecordingFile(text)).toMatchObject({ name: undefined, project: undefined, rrwebVersion: undefined });
  });

  it("不是 JSON", () => {
    expect(() => parseRecordingFile("{not json")).toThrow("這個檔案不是 JSON 格式。");
    expect(() => parseRecordingFile("")).toThrow("這個檔案不是 JSON 格式。");
  });

  it.each([
    ["物件", { type: 2, timestamp: 1 }],
    ["空陣列", []],
    ["元素不是物件", [1, 2]],
    ["有 null", [{ type: 2, timestamp: 1 }, null]],
    ["type 不是數字", [{ type: "2", timestamp: 1 }]],
    ["沒有 timestamp", [{ type: 2 }]],
    ["timestamp 不是數字", [{ type: 2, timestamp: "1" }]],
  ])("不是事件陣列：%s", (_label, data) => {
    expect(() => parseRecordingFile(JSON.stringify(data))).toThrow("這個檔案不是 rrweb 的錄製檔（應該是一個事件陣列）。");
  });

  it("沒有完整快照", () => {
    const text = JSON.stringify([
      { type: 4, data: {}, timestamp: 1 },
      { type: 3, data: {}, timestamp: 2 },
    ]);
    expect(() => parseRecordingFile(text)).toThrow("這個錄製檔沒有完整快照，沒辦法播放。");
  });
});
