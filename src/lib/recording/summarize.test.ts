import { describe, expect, it } from "vitest";
import { T0, fixtures } from "./__fixtures__";
import * as reference from "./__fixtures__/reference";
import { parseRecordingFile } from "./parse";
import { customDataOf, fingerprintOf, jsonSizeOf, startTimestampOf, summarize } from "./summarize";
import type { eventWithTime } from "./types";

const custom = (t: number, tag: string, payload: Record<string, unknown> = {}) =>
  ({ type: 5, data: { tag, payload }, timestamp: T0 + t }) as eventWithTime;
const snapshot = (t: number) => ({ type: 2, data: {}, timestamp: T0 + t }) as unknown as eventWithTime;

describe("summarize", () => {
  it("和參考實作的結果相同", () => {
    for (const [file, text] of Object.entries(fixtures)) {
      const { events } = parseRecordingFile(text);
      expect(summarize(events), file).toEqual(reference.summarize(events));
    }
  });

  it("取出功能、角色、長度與大小", () => {
    const { events } = parseRecordingFile(fixtures.referenceBasic);
    expect(summarize(events)).toEqual({
      features: ["leave", "approval"],
      roles: ["員工", "主管"],
      durationMs: 151000,
      size: new TextEncoder().encode(fixtures.referenceBasic).length,
    });
  });

  it("擴充功能自動寫入的 page：功能是網域，角色是「未記錄」", () => {
    const { events } = parseRecordingFile(fixtures.extensionCrossDomain);
    const result = summarize(events);
    expect(result.features).toEqual(["hr-staging.example.com", "sso.example.com"]);
    expect(result.roles).toEqual(["未記錄"]);
    expect(result.durationMs).toBe(347000);
  });

  it("沒有自訂事件就是空陣列；只有一個事件時長度是 0", () => {
    const { events } = parseRecordingFile(fixtures.noRecordingStart);
    expect(summarize(events)).toMatchObject({ features: [], roles: [], durationMs: 4500 });
    expect(summarize([snapshot(0)]).durationMs).toBe(0);
    expect(summarize([])).toEqual({ features: [], roles: [], durationMs: 0, size: 2 });
  });

  it("recording-start 的 feature 不算功能", () => {
    expect(summarize([custom(0, "recording-start", { feature: "x" }), custom(1, "page", { feature: "y" })]).features).toEqual([
      "y",
    ]);
  });
});

describe("jsonSizeOf", () => {
  it("是 UTF-8 的位元組數，中文一個字 3 位元組", () => {
    expect(jsonSizeOf([])).toBe(2);
    expect(jsonSizeOf([custom(0, "action", { label: "送出" })])).toBe(new Blob([JSON.stringify([custom(0, "action", { label: "送出" })])]).size);
  });
});

describe("startTimestampOf／fingerprintOf", () => {
  it("和參考實作的結果相同", () => {
    for (const [file, text] of Object.entries(fixtures)) {
      const { events } = parseRecordingFile(text);
      expect(startTimestampOf(events), file).toBe(reference.startTimestampOf(events));
      expect(fingerprintOf(events, "名稱"), file).toBe(reference.fingerprintOf(events, "名稱"));
    }
  });

  it("用第一個不是接續的 recording-start", () => {
    const { events } = parseRecordingFile(fixtures.referenceResumed);
    expect(startTimestampOf(events)).toBe(T0 + 10);
    expect(fingerprintOf(events, "重新整理與換頁")).toBe(`${T0 + 10}|重新整理與換頁`);
    expect(startTimestampOf([custom(0, "recording-start", { resumed: true }), custom(5, "recording-start", { resumed: false })])).toBe(
      T0 + 5,
    );
  });

  it("沒有 recording-start 就用第一個事件", () => {
    const { events } = parseRecordingFile(fixtures.noRecordingStart);
    expect(fingerprintOf(events, "a.json")).toBe(`${T0}|a.json`);
    expect(startTimestampOf([custom(3, "recording-start", { resumed: true })])).toBe(T0 + 3);
  });

  it("沒有事件", () => {
    expect(startTimestampOf([])).toBeUndefined();
    expect(fingerprintOf([], "x")).toBe("empty|x");
  });
});

describe("customDataOf", () => {
  it("只回傳有字串 tag 的自訂事件", () => {
    expect(customDataOf(custom(0, "reset"))).toEqual({ tag: "reset", payload: {} });
    expect(customDataOf({ type: 5, data: { tag: "reset" }, timestamp: 0 } as eventWithTime)).toEqual({ tag: "reset", payload: undefined });
    expect(customDataOf({ type: 5, data: {}, timestamp: 0 } as eventWithTime)).toBeNull();
    expect(customDataOf(snapshot(0))).toBeNull();
  });
});
