import { describe, expect, it } from "vitest";
import {
  DEFAULT_CAPSULE_PREFS,
  DISCARD_CONFIRM_MS,
  DISCARDED_NOTICE_MS,
  elapsedSince,
  nearestCorner,
  normalizeCapsulePrefs,
  savedView,
  viewOf,
} from "./capsule-model";
import type { ContentRecorderState } from "./controller";

const session = { id: "rec-1", name: "請假流程", project: "HR", maskInputs: true };
const state = (status: ContentRecorderState["status"]): ContentRecorderState => ({
  status,
  session: status === "idle" ? null : session,
});

describe("浮動膠囊：狀態 → 畫面", () => {
  it("待命時隱藏", () => {
    expect(viewOf(state("idle"), null)).toEqual({ kind: "hidden" });
  });

  it("錄製中預設展開；收合只對同一段錄製有效", () => {
    expect(viewOf(state("recording"), null)).toEqual({ kind: "recording", collapsed: false, stopping: false, paused: false });
    expect(viewOf(state("recording"), "rec-1")).toEqual({ kind: "recording", collapsed: true, stopping: false, paused: false });
    expect(viewOf(state("recording"), "rec-old")).toEqual({ kind: "recording", collapsed: false, stopping: false, paused: false });
  });

  it("按下停止、等存檔時停止鈕停用", () => {
    expect(viewOf(state("stopping"), null)).toEqual({ kind: "recording", collapsed: false, stopping: true, paused: false });
  });

  it("確認捨棄（任務 20）：只在展開、錄製中；收合、存檔中、暫停、待命都回到原本的畫面", () => {
    const confirming = { busy: false };
    expect(viewOf(state("recording"), null, confirming)).toEqual({ kind: "confirm-discard", busy: false, paused: false });
    expect(viewOf(state("recording"), null, { busy: true })).toEqual({ kind: "confirm-discard", busy: true, paused: false });
    expect(viewOf(state("recording"), "rec-1", confirming)).toEqual({ kind: "recording", collapsed: true, stopping: false, paused: false });
    expect(viewOf(state("stopping"), null, confirming)).toEqual({ kind: "recording", collapsed: false, stopping: true, paused: false });
    expect(viewOf(state("paused"), null, confirming)).toEqual({ kind: "paused" });
    expect(viewOf(state("idle"), null, confirming)).toEqual({ kind: "hidden" });
  });

  it("5 秒沒有動作自動返回、已捨棄提示 3 秒", () => {
    expect(DISCARD_CONFIRM_MS).toBe(5000);
    expect(DISCARDED_NOTICE_MS).toBe(3000);
  });

  it("手動暫停（任務 21）：和錄製中同樣的版面、paused 為 true；收合時是小圓點；可以確認捨棄", () => {
    expect(viewOf(state("paused"), null, null, true)).toEqual({ kind: "recording", collapsed: false, stopping: false, paused: true });
    expect(viewOf(state("paused"), "rec-1", null, true)).toEqual({ kind: "recording", collapsed: true, stopping: false, paused: true });
    expect(viewOf(state("paused"), null, { busy: false }, true)).toEqual({ kind: "confirm-discard", busy: false, paused: true });
    // 回放造成的暫停：維持「回放中，暫停錄製」，不能確認捨棄
    expect(viewOf(state("paused"), null, { busy: false }, false)).toEqual({ kind: "paused" });
  });

  it("回放中暫停", () => {
    expect(viewOf(state("paused"), "rec-1")).toEqual({ kind: "paused" });
  });

  it("已存檔帶長度；沒錄到畫面時 saved 為 false", () => {
    expect(savedView({ recordingId: "rec-1", name: "x", saved: true }, 347000)).toEqual({
      kind: "saved",
      saved: true,
      durationMs: 347000,
    });
    expect(savedView({ recordingId: "rec-1", name: "x", saved: false }, null)).toMatchObject({ saved: false });
  });
});

describe("浮動膠囊：拖放與偏好", () => {
  it("依膠囊中心落在哪一半決定角落", () => {
    expect(nearestCorner(900, 700, 1000, 800)).toBe("br");
    expect(nearestCorner(100, 700, 1000, 800)).toBe("bl");
    expect(nearestCorner(900, 100, 1000, 800)).toBe("tr");
    expect(nearestCorner(100, 100, 1000, 800)).toBe("tl");
  });

  it("讀回的偏好不對時用預設值", () => {
    expect(normalizeCapsulePrefs(undefined)).toEqual(DEFAULT_CAPSULE_PREFS);
    expect(normalizeCapsulePrefs({ corner: "middle", collapsedFor: 3 })).toEqual(DEFAULT_CAPSULE_PREFS);
    expect(normalizeCapsulePrefs({ corner: "tl", collapsedFor: "rec-1" })).toEqual({ corner: "tl", collapsedFor: "rec-1" });
  });
});

describe("浮動膠囊：已錄時間", () => {
  it("現在 − 開始時間；沒有或格式錯誤時為 null", () => {
    const start = "2026-11-30T10:00:00.000Z";
    const rec = { startedAt: start, paused: false };
    expect(elapsedSince(rec, Date.parse(start) + 347_400)).toBe(347_400);
    expect(elapsedSince(rec, Date.parse(start) - 10)).toBe(0);
    expect(elapsedSince(null, 0)).toBeNull();
    expect(elapsedSince({ startedAt: "not a date", paused: false }, 0)).toBeNull();
    // 任務 21：暫停的時間不算；暫停中時間停住
    const t0 = Date.parse(start);
    expect(elapsedSince({ startedAt: start, paused: false, pausedMs: 60_000 }, t0 + 180_000)).toBe(120_000);
    expect(elapsedSince({ startedAt: start, paused: true, pausedMs: 60_000, pausedAt: t0 + 150_000 }, t0 + 180_000)).toBe(90_000);
    expect(elapsedSince({ startedAt: start, paused: true, pausedMs: 60_000, pausedAt: t0 + 150_000 }, t0 + 999_000)).toBe(90_000);
  });
});
