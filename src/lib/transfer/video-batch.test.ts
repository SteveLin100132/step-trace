import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RecordingMeta } from "@/lib/recording";
import { VideoCancelledError, VideoShareStoppedError, type VideoResult } from "./video";
import { batchOutcomeText, batchProgress, runVideoBatch } from "./video-batch";

const meta = (id: string, durationMs = 1000) => ({ id, name: id, durationMs }) as RecordingMeta;
const ok: VideoResult = { blob: new Blob(["x"]), mime: "video/mp4", missingMs: 0 };
const items = [meta("a"), meta("b"), meta("c")];
const ids = (list: readonly RecordingMeta[]) => list.map((m) => m.id);

describe("批量輸出影片", () => {
  beforeEach(() => void vi.spyOn(console, "warn").mockImplementation(() => {}));
  afterEach(() => vi.restoreAllMocks());

  it("依序輸出，每完成一段就存", async () => {
    const log: string[] = [];
    const outcome = await runVideoBatch({
      items,
      exportOne: async (m) => (log.push(`錄 ${m.id}`), ok),
      save: (m) => log.push(`存 ${m.id}`),
      isCancelled: () => false,
    });
    expect(log).toEqual(["錄 a", "存 a", "錄 b", "存 b", "錄 c", "存 c"]);
    expect(batchOutcomeText(outcome)).toBe("已下載 3 段影片");
  });

  it("失敗、不完整、略過都接著做下一段，不完整的不下載", async () => {
    const save = vi.fn();
    const outcome = await runVideoBatch({
      items: [...items, meta("d")],
      exportOne: async (m) => {
        if (m.id === "a") throw new Error("壞了");
        if (m.id === "b") return { ...ok, missingMs: 1600 };
        if (m.id === "c") throw new VideoCancelledError();
        return ok;
      },
      save,
      isCancelled: () => false,
    });
    expect(outcome.failed.map((f) => [f.meta.id, f.reason])).toEqual([
      ["a", "壞了"],
      ["b", "影片不完整，少了約 1.6 秒"],
    ]);
    expect(ids(outcome.skipped)).toEqual(["c"]);
    expect(save).toHaveBeenCalledTimes(1);
    expect(batchOutcomeText(outcome)).toBe("已下載 1 段影片，略過 1 段，2 段沒有完成");
  });

  it("全部取消後不再往下做，正在錄的那段不算略過", async () => {
    let cancelled = false;
    const exportOne = vi.fn(async (m: RecordingMeta) => {
      if (m.id !== "b") return ok;
      cancelled = true;
      throw new VideoCancelledError();
    });
    const outcome = await runVideoBatch({ items, exportOne, save: () => {}, isCancelled: () => cancelled });
    expect(exportOne).toHaveBeenCalledTimes(2);
    expect(outcome).toMatchObject({ skipped: [], failed: [], cancelled: true });
    expect(batchOutcomeText(outcome)).toBe("已取消輸出，已下載 1 段影片");
  });

  it("分享被停止時，剩下的都算沒完成", async () => {
    const exportOne = vi.fn(async (m: RecordingMeta) => {
      if (m.id === "b") throw new VideoShareStoppedError();
      return ok;
    });
    const outcome = await runVideoBatch({ items, exportOne, save: () => {}, isCancelled: () => false });
    expect(exportOne).toHaveBeenCalledTimes(2);
    expect(outcome.failed.map((f) => f.meta.id)).toEqual(["b", "c"]);
  });

  it("整批進度", () => {
    const list = [meta("a", 1000), meta("b", 3000)];
    expect(batchProgress(list, 1, 500)).toEqual({ shown: 1500, total: 4000 });
    expect(batchProgress(list, 1, 9000)).toEqual({ shown: 4000, total: 4000 });
  });
});
