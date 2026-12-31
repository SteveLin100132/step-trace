import { describe, expect, it } from "vitest";
import { fileNameOf, type eventWithTime, type RecordingMeta } from "@/lib/recording";
import {
  canvasSizeFor,
  containRect,
  missingMs,
  pickVideoMime,
  sameShape,
  videoEstimateMs,
  videoFileName,
  videoStartMs,
} from "./video";

const meta: RecordingMeta = {
  id: "a",
  name: "送出請假單",
  project: "請假系統",
  startedAt: new Date(2026, 11, 24, 8, 30).toISOString(),
  stoppedAt: new Date(2026, 11, 24, 8, 37).toISOString(),
  durationMs: 60_000,
  features: [],
  roles: [],
  size: 1,
};

describe("輸出影片", () => {
  it("優先用 MP4，不支援時用 WebM，都不支援回傳 null", () => {
    expect(pickVideoMime(() => true)).toBe("video/mp4;codecs=avc1.640033");
    expect(pickVideoMime((type) => type.startsWith("video/webm"))).toBe("video/webm;codecs=vp9");
    expect(pickVideoMime(() => false)).toBeNull();
  });

  it("檔名和 JSON 相同，只換副檔名", () => {
    const base = fileNameOf(meta).replace(/\.json$/, "");
    expect(videoFileName(meta, "video/mp4;codecs=avc1.640033")).toBe(`${base}.mp4`);
    expect(videoFileName(meta, "video/webm")).toBe(`${base}.webm`);
  });

  it("畫布等比放進畫質上限，寬高是偶數", () => {
    const max = { width: 1920, height: 1080 };
    expect(canvasSizeFor({ width: 828, height: 518 }, max)).toEqual({ width: 1726, height: 1080 });
    expect(canvasSizeFor({ width: 507, height: 594 }, max)).toEqual({ width: 922, height: 1080 });
  });

  it("分得出框移動前的舊畫面；形狀不同時等比置中", () => {
    const target = { width: 507, height: 594 };
    expect(sameShape({ width: 922, height: 1080 }, target)).toBe(true);
    expect(sameShape({ width: 1656, height: 1034 }, target)).toBe(false);
    expect(sameShape({ width: 0, height: 0 }, target)).toBe(false);
    expect(containRect({ width: 100, height: 100 }, { width: 200, height: 100 })).toEqual({ x: 50, y: 0, width: 100, height: 100 });
  });

  it("從第一個完整快照之後開始", () => {
    const event = (type: number, timestamp: number) => ({ type, timestamp, data: {} }) as eventWithTime;
    expect(videoStartMs([event(4, 1000), event(5, 1005), event(2, 1030), event(3, 1100), event(2, 5000)])).toBe(31);
    expect(videoStartMs([event(4, 1000)])).toBe(0);
    expect(videoStartMs([])).toBe(0);
  });

  it("預估時間依影片速度", () => {
    expect(videoEstimateMs(60_000, 1)).toBe(60_000);
    expect(videoEstimateMs(60_000, 2)).toBe(30_000);
  });

  it("少太多才算不完整；靜止結尾的小誤差不算", () => {
    expect(missingMs(13_880, 13_626)).toBe(0);
    expect(missingMs(11_622, 9_966)).toBe(1_656);
    expect(missingMs(180_000, 177_000)).toBe(0);
    expect(missingMs(180_000, 170_000)).toBe(10_000);
    expect(missingMs(10_000, 10_100)).toBe(0);
  });
});
