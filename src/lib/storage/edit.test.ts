import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import {
  customDataOf,
  editRecordingEvents,
  fingerprintOf,
  type CurrentRecording,
  type eventWithTime,
  type RecordingMeta,
} from "@/lib/recording";
import {
  closeDb,
  getRolesForHost,
  onRecordingsChanged,
  readEvents,
  readMeta,
  rewriteRecording,
  saveRecording,
  setCurrentRecording,
  updateRecording,
  type RecordingsChange,
} from "./index";

const T = 1796000000000;
const ev = (type: number, offset: number, data: unknown) => ({ type, timestamp: T + offset, data }) as eventWithTime;

function events(): eventWithTime[] {
  return [
    ev(4, 0, { href: "https://hr.example.com/", width: 1280, height: 800 }),
    ev(2, 1, { node: { id: 1, type: 0, childNodes: [] }, initialOffset: { top: 0, left: 0 } }),
    ev(5, 2, { tag: "recording-start", payload: { name: "請假", project: "人資", resumed: false, rrwebVersion: "2.2.2", role: "員工" } }),
    ev(5, 3, { tag: "page", payload: { url: "https://hr.example.com/", title: "首頁", page: "首頁", feature: "hr.example.com", role: "員工" } }),
    ev(5, 4, { tag: "role", payload: { from: "員工", to: "主管" } }),
    ev(3, 5, { source: 2, type: 2, id: 1, x: 0, y: 0 }),
    ev(5, 6, { tag: "recording-stop", payload: { name: "請假" } }),
  ];
}

function metaOf(list: eventWithTime[], extra: Partial<RecordingMeta> = {}): RecordingMeta {
  return {
    id: "rec-1",
    name: "請假",
    project: "人資",
    startedAt: new Date(T).toISOString(),
    stoppedAt: new Date(T + 6).toISOString(),
    durationMs: 6,
    features: ["hr.example.com"],
    roles: ["員工", "主管"],
    size: 1,
    fingerprint: fingerprintOf(list, "請假"),
    number: 7,
    preview: { marks: [{ offset: 2, level: 1 }] },
    ...extra,
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(async () => {
  fakeBrowser.reset();
  closeDb();
  vi.stubGlobal("indexedDB", new IDBFactory());
  const list = events();
  await saveRecording(metaOf(list), list);
  await flush();
});

afterEach(() => closeDb());

describe("updateRecording", () => {
  it("同時改事件與中繼資料、重算指紋／角色／大小，保留其他欄位，並廣播 saved", async () => {
    const changes: RecordingsChange[] = [];
    const off = onRecordingsChanged((change) => changes.push(change));
    const next = await updateRecording("rec-1", { name: " 請假（改） ", role: "人資" });
    await flush();
    off();

    const stored = await readEvents("rec-1");
    expect(stored.map((e) => e.timestamp)).toEqual(events().map((e) => e.timestamp));
    const custom = stored.map(customDataOf).filter(Boolean);
    expect(custom[0]!.payload).toMatchObject({ name: "請假（改）", role: "人資" });
    expect(custom[1]!.payload!.role).toBe("人資");
    expect(custom[2]!.payload).toEqual({ from: "員工", to: "主管" });
    expect(custom[3]!.payload).toEqual({ name: "請假（改）" });

    const meta = await readMeta("rec-1");
    expect(meta).toEqual(next);
    expect(meta).toMatchObject({
      name: "請假（改）",
      // summarize 只取 payload.role（role 事件的 to 不算，任務 02 的既有規則）
      roles: ["人資"],
      fingerprint: `${T + 2}|請假（改）`,
      number: 7,
      project: "人資",
      durationMs: 6,
      preview: { marks: [{ offset: 2, level: 1 }] },
    });
    expect(meta!.size).toBe(new TextEncoder().encode(JSON.stringify(stored)).length);
    expect(changes.map((c) => [c.kind, c.ids])).toEqual([["saved", ["rec-1"]]]);
    // 新角色記到起始網域
    expect(await getRolesForHost("hr.example.com")).toEqual(["人資"]);
  });

  it("清空角色：移除 recording-start.role、自動 page 變「未記錄」，不記住角色", async () => {
    await updateRecording("rec-1", { name: "請假", role: "" });
    const custom = (await readEvents("rec-1")).map(customDataOf).filter(Boolean);
    expect(custom[0]!.payload).not.toHaveProperty("role");
    expect(custom[1]!.payload!.role).toBe("未記錄");
    expect((await readMeta("rec-1"))!.roles).toEqual(["未記錄"]);
    expect(await getRolesForHost("hr.example.com")).toEqual([]);
  });

  it("錄製中的那段拒絕，資料不變", async () => {
    await setCurrentRecording({ id: "rec-1", name: "請假" } as CurrentRecording);
    await expect(updateRecording("rec-1", { name: "改", role: "x" })).rejects.toThrow(/錄製中/);
    expect((await readMeta("rec-1"))!.name).toBe("請假");
  });

  it("名稱空白拒絕；找不到的錄製拒絕", async () => {
    await expect(updateRecording("rec-1", { name: "   " })).rejects.toThrow();
    await expect(updateRecording("nope", { name: "x" })).rejects.toThrow(/找不到/);
  });
});

describe("rewriteRecording：失敗時不留半套", () => {
  it("改寫函式拋錯：事件和中繼資料都不變", async () => {
    const before = { events: await readEvents("rec-1"), meta: await readMeta("rec-1") };
    await expect(
      rewriteRecording("rec-1", { name: "改" }, () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await readEvents("rec-1")).toEqual(before.events);
    expect(await readMeta("rec-1")).toEqual(before.meta);
  });

  it("寫到一半失敗（後面的事件不能存）：前面已寫的事件也一起取消", async () => {
    const before = { events: await readEvents("rec-1"), meta: await readMeta("rec-1") };
    await expect(
      rewriteRecording("rec-1", { name: "改" }, (list, edit) => {
        const result = editRecordingEvents(list, edit);
        // 最後一個事件放進不能存進 IndexedDB 的值（function）
        const last = result.events.length - 1;
        result.events[last] = { ...result.events[last]!, data: { bad: () => 1 } } as unknown as eventWithTime;
        return result;
      }),
    ).rejects.toThrow();
    expect(await readEvents("rec-1")).toEqual(before.events);
    expect(await readMeta("rec-1")).toEqual(before.meta);
  });
});
