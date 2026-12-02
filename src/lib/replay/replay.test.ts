import { describe, expect, it } from "vitest";
import { fixtures, T0 } from "@/lib/recording/__fixtures__";
import { RRWEB_VERSION, type eventWithTime } from "@/lib/recording";
import {
  durationOf,
  fileInfoOf,
  formatTimeRange,
  frameBoxIn,
  isPlayable,
  keySeekTarget,
  MARKER_TAG_COLORS,
  percentOf,
  playerSizeOf,
  pushToast,
  TOAST_LIMIT,
  TOAST_MAX_LAG_MS,
  toastOf,
  type ReplayToast,
} from ".";

const custom = (tag: string, payload: Record<string, unknown>, at: number) =>
  ({ type: 5, data: { tag, payload }, timestamp: T0 + at }) as unknown as eventWithTime;

const parse = (raw: string) => JSON.parse(raw) as eventWithTime[];

describe("事件提示", () => {
  it("只提示角色、情境、動作、重設，文字和事件清單相同", () => {
    expect(toastOf(custom("action", { label: "核准申請" }, 90_000), T0, 90_000)).toEqual({
      text: "動作：核准申請",
      level: 3,
      offset: 90_000,
    });
    expect(toastOf(custom("role", { from: "員工", to: "主管" }, 1000), T0, 1000)?.text).toBe("切換角色：員工 → 主管");
    expect(toastOf(custom("scenario", { label: "餘額不足" }, 1000), T0, 1000)?.level).toBe(2);
    expect(toastOf(custom("reset", {}, 1000), T0, 1000)?.text).toBe("重設資料");
    expect(toastOf(custom("page", { page: "首頁" }, 1000), T0, 1000)).toBeNull();
    expect(toastOf(custom("recording-start", { name: "x", resumed: false }, 0), T0, 0)).toBeNull();
    expect(toastOf({ type: 3, data: {}, timestamp: T0 } as unknown as eventWithTime, T0, 0)).toBeNull();
  });

  it("比目前播放位置早超過 1 秒的不提示（拖動進度條時重播的舊事件）", () => {
    const event = custom("action", { label: "送出" }, 10_000);
    expect(toastOf(event, T0, 10_000 + TOAST_MAX_LAG_MS)).not.toBeNull();
    expect(toastOf(event, T0, 10_000 + TOAST_MAX_LAG_MS + 1)).toBeNull();
    // 跳到 60 秒：之前的事件一口氣重播，全部不提示
    const replayed = [1000, 5000, 30_000, 59_500].map((at) => custom("action", { label: `a${at}` }, at));
    expect(replayed.map((e) => toastOf(e, T0, 60_000)).filter(Boolean)).toHaveLength(1);
  });

  it("最多同時 3 則，新的擠掉最舊的", () => {
    let list: ReplayToast[] = [];
    for (let id = 1; id <= 5; id++) list = pushToast(list, { id, text: `t${id}`, level: 3, offset: id });
    expect(list.map((t) => t.id)).toEqual([3, 4, 5]);
    expect(list).toHaveLength(TOAST_LIMIT);
  });
});

describe("播放器設定", () => {
  it("tags 依計時點階級上色", () => {
    expect(MARKER_TAG_COLORS.page).toBe("var(--st-mark-1-color)");
    expect(MARKER_TAG_COLORS["recording-start"]).toBe("var(--st-mark-1-color)");
    expect(MARKER_TAG_COLORS.role).toBe("var(--st-mark-2-color)");
    expect(MARKER_TAG_COLORS.scenario).toBe("var(--st-mark-2-color)");
    expect(MARKER_TAG_COLORS.action).toBe("var(--st-mark-3-color)");
    expect(MARKER_TAG_COLORS.reset).toBe("var(--st-mark-3-color)");
  });

  it("要有完整快照而且至少兩個事件才能播", () => {
    expect(isPlayable(parse(fixtures.referenceBasic))).toBe(true);
    expect(isPlayable(parse(fixtures.noRecordingStart))).toBe(true);
    expect(isPlayable([])).toBe(false);
    expect(isPlayable([custom("action", { label: "x" }, 0), custom("reset", {}, 10)])).toBe(false);
  });

  it("長度是最後一個事件減第一個", () => {
    expect(durationOf([])).toBe(0);
    expect(durationOf([custom("reset", {}, 0), custom("reset", {}, 2500)])).toBe(2500);
  });

  it("錄製檔資訊：遮罩與 rrweb 版本，用第一筆不是接續的 recording-start", () => {
    expect(fileInfoOf(parse(fixtures.extensionCrossDomain))).toMatchObject({ versionMismatch: false });
    expect(fileInfoOf(parse(fixtures.extensionCrossDomain)).maskInputs).toBeTypeOf("boolean");
    const resumed = fileInfoOf(parse(fixtures.referenceResumed));
    expect(resumed).toEqual({ maskInputs: undefined, rrwebVersion: "2.0.0-alpha.11", versionMismatch: true });
    expect(fileInfoOf(parse(fixtures.noRecordingStart))).toEqual({ versionMismatch: false });
    const events = [
      custom("recording-start", { resumed: true, rrwebVersion: "1.0.0", maskInputs: false }, 0),
      custom("recording-start", { resumed: false, rrwebVersion: RRWEB_VERSION, maskInputs: true }, 10),
    ];
    expect(fileInfoOf(events)).toEqual({ maskInputs: true, rrwebVersion: RRWEB_VERSION, versionMismatch: false });
  });

  it("提示的位置：錄到的畫面在舞台裡的框，超出舞台的部分切掉", () => {
    const stage = { left: 100, top: 50, width: 800, height: 500 };
    expect(frameBoxIn(stage, { left: 150, top: 80, width: 700, height: 420 })).toEqual({
      left: 50,
      top: 30,
      width: 700,
      height: 420,
    });
    expect(frameBoxIn(stage, { left: 0, top: 0, width: 2000, height: 2000 })).toEqual({
      left: 0,
      top: 0,
      width: 800,
      height: 500,
    });
  });

  it("播放器大小扣掉內距，不小於 1", () => {
    expect(playerSizeOf(800.6, 500.2, 16)).toEqual({ width: 768, height: 468 });
    expect(playerSizeOf(0, 0, 16)).toEqual({ width: 1, height: 1 });
  });

  it("進度與鍵盤跳轉", () => {
    expect(percentOf(30_000, 120_000)).toBe(25);
    expect(percentOf(200, 100)).toBe(100);
    expect(percentOf(10, 0)).toBe(0);
    expect(keySeekTarget("ArrowRight", 10_000, 60_000)).toBe(15_000);
    expect(keySeekTarget("ArrowLeft", 3000, 60_000)).toBe(0);
    expect(keySeekTarget("End", 3000, 60_000)).toBe(60_000);
    expect(keySeekTarget("Home", 3000, 60_000)).toBe(0);
    expect(keySeekTarget("a", 3000, 60_000)).toBeNull();
  });
});

describe("頁首時間範圍", () => {
  it("同一天只寫一次日期，跨日兩邊都寫", () => {
    const start = new Date(2026, 10, 30, 16, 40).toISOString();
    expect(formatTimeRange(start, new Date(2026, 10, 30, 16, 42).toISOString())).toBe("11/30 16:40 – 16:42");
    expect(formatTimeRange(start, new Date(2026, 11, 1, 0, 5).toISOString())).toBe("11/30 16:40 – 12/1 00:05");
    expect(formatTimeRange(start)).toBe("11/30 16:40");
    expect(formatTimeRange("bad")).toBe("");
  });
});
