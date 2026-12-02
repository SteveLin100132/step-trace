import { describe, expect, it } from "vitest";
import { activeDurationOf, compressPauses, elapsedOf, pauseGapsOf, shiftOf } from "./pauses";
import { PAUSE_RESUMED_TEXT, toMarkers } from "./markers";
import { summarize } from "./summarize";
import type { eventWithTime } from "./types";

/** 任務 21：暫停區間（recording-stop → 下一個 recording-start）不算長度、回放與計時點跳過 */

const T = 1_700_000_000_000;
const custom = (t: number, tag: string, payload: Record<string, unknown> = {}) =>
  ({ type: 5, timestamp: T + t, data: { tag, payload } }) as eventWithTime;
const full = (t: number) => ({ type: 2, timestamp: T + t, data: { node: {}, initialOffset: { top: 0, left: 0 } } }) as eventWithTime;
const inc = (t: number) => ({ type: 3, timestamp: T + t, data: { source: 2 } }) as eventWithTime;

const start = (t: number, resumed = false) => custom(t, "recording-start", { name: "請假", resumed });
const stop = (t: number) => custom(t, "recording-stop", { name: "請假" });
const page = (t: number, url: string) => custom(t, "page", { url, page: url, title: url, feature: "hr", role: "未記錄" });
const action = (t: number, label: string) => custom(t, "action", { label });

/** 錄 10 秒 → 暫停 60 秒 → 再錄 5 秒 → 停止 */
const paused = [
  start(0),
  full(1),
  page(2, "https://hr.example.com/a"),
  inc(5_000),
  stop(10_000),
  start(70_000, true),
  full(70_001),
  page(70_002, "https://hr.example.com/a"),
  action(72_000, "送出"),
  stop(75_000),
];

describe("暫停區間", () => {
  it("recording-stop 到下一個 recording-start 才是暫停；最後的停止、換頁接續都不算", () => {
    expect(pauseGapsOf(paused)).toEqual([{ from: T + 10_000, to: T + 70_000 }]);
    // 換頁接續：只有 recording-start
    expect(pauseGapsOf([start(0), full(1), inc(10), start(20, true), full(21), stop(30)])).toEqual([]);
    // 舊的錄製（回放自動暫停沒有寫 recording-stop）不受影響
    expect(pauseGapsOf([start(0), full(1), inc(10), start(9_000, true), full(9_001), stop(9_500)])).toEqual([]);
  });

  it("長度扣掉暫停：10 秒 + 5 秒；summarize 的 durationMs 一致", () => {
    expect(activeDurationOf(paused)).toBe(15_000);
    expect(summarize(paused).durationMs).toBe(15_000);
    expect(activeDurationOf([start(0), full(1), stop(3_000)])).toBe(3_000);
  });

  it("回放用的時間軸：暫停之後的事件往前平移，原陣列不變；再平移一次結果相同", () => {
    const compressed = compressPauses(paused);
    expect(compressed.map((e) => e.timestamp - T)).toEqual([0, 1, 2, 5_000, 10_000, 10_000, 10_001, 10_002, 12_000, 15_000]);
    expect(paused[5]!.timestamp).toBe(T + 70_000);
    expect(compressPauses(compressed).map((e) => e.timestamp)).toEqual(compressed.map((e) => e.timestamp));
    const noPause = [start(0), full(1)];
    expect(compressPauses(noPause)).toBe(noPause);
    expect(shiftOf(pauseGapsOf(paused), T + 40_000)).toBe(30_000);
  });

  it("計時點用平移後的時間；暫停後的接續寫成「暫停後繼續錄製」", () => {
    const markers = toMarkers(paused);
    expect(markers.map((m) => [m.text, m.offset])).toEqual([
      ["開始錄製", 0],
      ["頁面：https://hr.example.com/a", 2],
      [PAUSE_RESUMED_TEXT, 10_000],
      ["動作：送出", 12_000],
    ]);
    // 換頁接續仍是「重新載入後繼續錄製」
    expect(toMarkers([start(0), full(1), start(20, true)]).map((m) => m.text)).toContain("重新載入後繼續錄製");
  });

  it("錄製中的已錄時間扣掉暫停，暫停中停住", () => {
    const startedAt = new Date(T).toISOString();
    expect(elapsedOf({ startedAt, paused: false }, T + 5_000)).toBe(5_000);
    expect(elapsedOf({ startedAt, paused: true, pausedAt: T + 10_000 }, T + 70_000)).toBe(10_000);
    expect(elapsedOf({ startedAt, paused: false, pausedMs: 60_000 }, T + 75_000)).toBe(15_000);
  });
});
