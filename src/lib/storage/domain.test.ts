import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { parseRecordingFile, type eventWithTime, type RecordingMeta } from "@/lib/recording";
import { fixtures } from "@/lib/recording/__fixtures__";
import * as db from "./db";
import { closeDb, readMeta, readMetas, saveRecording } from "./index";

function meta(id: string, startedAt: string, extra: Partial<RecordingMeta> = {}): RecordingMeta {
  return {
    id,
    name: `情境 ${id}`,
    project: "hr.example.com",
    startedAt,
    stoppedAt: startedAt,
    durationMs: 1000,
    features: [],
    roles: [],
    size: 1000,
    ...extra,
  };
}

const eventsOf = (text: string): eventWithTime[] => parseRecordingFile(text).events;

beforeEach(() => {
  fakeBrowser.reset();
  closeDb();
  vi.stubGlobal("indexedDB", new IDBFactory());
});

afterEach(() => {
  closeDb();
  vi.restoreAllMocks();
});

describe("補寫 host 與 pageFeatures（任務 19）", () => {
  it("舊錄製讀清單時從事件補上並回寫；之後不再讀事件", async () => {
    await saveRecording(meta("old-ext", "2026-11-30T02:00:00.000Z"), eventsOf(fixtures.extensionCrossDomain));
    await saveRecording(meta("old-ref", "2026-11-30T01:00:00.000Z"), eventsOf(fixtures.referenceBasic));

    const first = await readMetas();
    expect(first.map((m) => [m.id, m.host, m.pageFeatures])).toEqual([
      ["old-ext", "hr-staging.example.com", []],
      ["old-ref", "localhost:5173", ["leave", "approval"]],
    ]);
    // 回寫進 IndexedDB，其他欄位不變
    expect(await readMeta("old-ext")).toMatchObject({ name: "情境 old-ext", host: "hr-staging.example.com", pageFeatures: [] });

    const spy = vi.spyOn(db, "readEvents");
    const second = await readMetas();
    expect(second.map((m) => m.host)).toEqual(["hr-staging.example.com", "localhost:5173"]);
    expect(spy).not.toHaveBeenCalled();
  });

  it("推不出網域時寫空字串（未知網域），也不會重算", async () => {
    const events = [
      { type: 2, data: {}, timestamp: 1 },
      { type: 5, data: { tag: "page", payload: { feature: "leave" } }, timestamp: 2 },
    ] as unknown as eventWithTime[];
    await saveRecording(meta("nohref", "2026-11-30T01:00:00.000Z"), events);
    expect((await readMetas())[0]).toMatchObject({ host: "", pageFeatures: ["leave"] });
    expect(await readMeta("nohref")).toMatchObject({ host: "", pageFeatures: ["leave"] });
  });

  it("已經有欄位的原樣回傳（不讀事件）", async () => {
    await saveRecording(
      meta("new", "2026-11-30T01:00:00.000Z", { host: "a.com", pageFeatures: ["x"] }),
      eventsOf(fixtures.referenceBasic),
    );
    const spy = vi.spyOn(db, "readEvents");
    expect((await readMetas())[0]).toMatchObject({ host: "a.com", pageFeatures: ["x"] });
    expect(spy).not.toHaveBeenCalled();
  });
});
