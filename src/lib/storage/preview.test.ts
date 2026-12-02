import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { parseRecordingFile, type RecordingMeta } from "@/lib/recording";
import { fixtures, T0 } from "@/lib/recording/__fixtures__";
import { closeDb, ensurePreview, onRecordingsChanged, previewOf, readMeta, saveMeta, saveRecording, savePreview } from "./index";

function meta(id: string, extra: Partial<RecordingMeta> = {}): RecordingMeta {
  return {
    id,
    name: `情境 ${id}`,
    project: "hr.example.com",
    startedAt: new Date(T0).toISOString(),
    stoppedAt: new Date(T0).toISOString(),
    durationMs: 1000,
    features: ["leave"],
    roles: [],
    size: 100,
    ...extra,
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  fakeBrowser.reset();
  closeDb();
  vi.stubGlobal("indexedDB", new IDBFactory());
});

afterEach(() => {
  closeDb();
});

describe("列表縮圖資料（計時點、rrweb 版本）", () => {
  it("從事件算出計時點與 rrweb 版本", () => {
    const { events } = parseRecordingFile(fixtures.referenceResumed);
    const preview = previewOf(events);
    expect(preview.rrwebVersion).toBe("2.0.0-alpha.11");
    expect(preview.marks.length).toBeGreaterThan(0);
    expect(preview.marks[0]).toEqual({ offset: expect.any(Number), level: 1 });
    expect(preview.marks.every((m) => m.offset >= 0 && [1, 2, 3].includes(m.level))).toBe(true);
  });

  it("沒有 recording-start 的錄製檔：沒有版本、沒有計時點", () => {
    const { events } = parseRecordingFile(fixtures.noRecordingStart);
    expect(previewOf(events)).toEqual({ marks: [] });
  });

  it("第一次讀事件算出並回寫，只改 preview 欄位、不廣播；之後直接用快取", async () => {
    const { events } = parseRecordingFile(fixtures.extensionCrossDomain);
    const original = meta("a", { fingerprint: "fp", number: 7 });
    await saveRecording(original, events);
    await flush();
    const listener = vi.fn();
    const off = onRecordingsChanged(listener);

    const preview = await ensurePreview(original);
    await flush();
    expect(listener).not.toHaveBeenCalled();
    off();

    const stored = await readMeta("a");
    expect(stored).toEqual({ ...original, preview });
    // 有快取時不讀事件（就算事件被清掉也一樣）
    expect(await ensurePreview(stored!)).toBe(stored!.preview);
  });

  it("中繼資料已經被刪掉時不會寫回一筆殘缺的資料", async () => {
    await savePreview("gone", { marks: [] });
    expect(await readMeta("gone")).toBeUndefined();
  });

  it("回寫用最新的中繼資料，不會蓋掉其他頁面剛改的欄位", async () => {
    await saveMeta(meta("b"));
    await saveMeta(meta("b", { fingerprint: "new" }));
    await savePreview("b", { marks: [{ offset: 0, level: 1 }] });
    expect(await readMeta("b")).toMatchObject({ fingerprint: "new", preview: { marks: [{ offset: 0, level: 1 }] } });
  });
});
