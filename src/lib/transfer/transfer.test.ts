import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import {
  fileNameOf,
  fingerprintOf,
  IMPORTED_PROJECT,
  RRWEB_VERSION,
  summarize,
  type eventWithTime,
  type RecordingMeta,
} from "@/lib/recording";
import { fixtures, T0 } from "@/lib/recording/__fixtures__";
import * as reference from "@/lib/recording/__fixtures__/reference";
import {
  closeDb,
  onRecordingsChanged,
  readEvents,
  readMeta,
  readMetas,
  saveRecording,
  type RecordingsChange,
} from "@/lib/storage";
import { downloadBlob, exportJson, exportZip, importFiles, READ_FAILED, ZIP_BROKEN, ZIP_EMPTY } from "./index";

beforeEach(() => {
  fakeBrowser.reset();
  closeDb();
  vi.stubGlobal("indexedDB", new IDBFactory());
});

afterEach(() => {
  closeDb();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const eventsOf = (text: string) => JSON.parse(text) as eventWithTime[];

function metaOf(id: string, events: eventWithTime[], patch: Partial<RecordingMeta> = {}): RecordingMeta {
  const name = patch.name ?? `錄製 ${id}`;
  return {
    id,
    name,
    project: "請假系統",
    startedAt: new Date(events[0]!.timestamp).toISOString(),
    stoppedAt: new Date(events[events.length - 1]!.timestamp).toISOString(),
    ...summarize(events),
    fingerprint: fingerprintOf(events, name),
    ...patch,
  };
}

const jsonFile = (name: string, text: string) => new File([text], name, { type: "application/json" });
const zipFile = (name: string, files: Record<string, string>) =>
  new File(
    [zipSync(Object.fromEntries(Object.entries(files).map(([path, text]) => [path, strToU8(text)]))) as Uint8Array<ArrayBuffer>],
    name,
    { type: "application/zip" },
  );

/** 參考實作 exportZip 的寫法（每段一個 JSON，同名加序號） */
function referenceZip(name: string, recordings: Array<{ fileName: string; events: eventWithTime[] }>): File {
  const files: Record<string, Uint8Array> = {};
  for (const recording of recordings) {
    const base = recording.fileName.replace(/\.json$/, "");
    let fileName = `${base}.json`;
    for (let i = 2; files[fileName]; i++) fileName = `${base}-${i}.json`;
    files[fileName] = strToU8(JSON.stringify(recording.events));
  }
  return new File([zipSync(files, { level: 6 }) as Uint8Array<ArrayBuffer>], name);
}

/** 參考實作 importFiles 讀檔的寫法（不寫入，只回傳解析結果與指紋） */
async function referenceRead(file: Blob, fileName: string) {
  const texts: Array<{ baseName: string; text: string }> = [];
  if (/\.zip$/i.test(fileName)) {
    const unzipped = unzipSync(new Uint8Array(await file.arrayBuffer()));
    for (const [name, data] of Object.entries(unzipped)) {
      if (/\.json$/i.test(name) && !name.startsWith("__MACOSX/")) {
        texts.push({ baseName: name.split("/").pop() ?? name, text: strFromU8(data) });
      }
    }
  } else {
    texts.push({ baseName: fileName, text: await file.text() });
  }
  return texts.map(({ baseName, text }) => {
    const parsed = reference.parseRecordingFile(text);
    const name = parsed.name || baseName.replace(/\.json$/i, "");
    return { baseName, name, parsed, fingerprint: reference.fingerprintOf(parsed.events, name) };
  });
}

describe("exportJson", () => {
  it("內容是事件陣列，檔名是 <專案>-<操作情境>-<停止時間>.json", async () => {
    const events = eventsOf(fixtures.referenceBasic);
    const meta = metaOf("a", events, { name: "員工 申請" });
    await saveRecording(meta, events);

    const { blob, fileName } = await exportJson(meta);
    expect(fileName).toBe(fileNameOf(meta));
    expect(fileName).toMatch(/^請假系統-員工-申請-\d{8}-\d{4}\.json$/);
    expect(blob.type).toBe("application/json");
    expect(JSON.parse(await blob.text())).toEqual(events);
    expect(blob.size).toBe(meta.size);
  });
});

describe("exportZip", () => {
  it("每段一個 JSON，同名加 -2，zip 檔名用專案名", async () => {
    const basic = eventsOf(fixtures.referenceBasic);
    const resumed = eventsOf(fixtures.referenceResumed);
    const a = metaOf("a", basic, { name: "同名" });
    const b = metaOf("b", resumed, { name: "同名", stoppedAt: a.stoppedAt });
    await saveRecording(a, basic);
    await saveRecording(b, resumed);

    const now = new Date(2026, 10, 30, 15, 30);
    const { blob, fileName } = await exportZip([a, b], now);
    expect(fileName).toBe("請假系統-錄製-20261130-1530.zip");
    expect(blob.type).toBe("application/zip");
    const unzipped = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    const base = fileNameOf(a).replace(/\.json$/, "");
    expect(Object.keys(unzipped)).toEqual([`${base}.json`, `${base}-2.json`]);
    expect(JSON.parse(strFromU8(unzipped[`${base}.json`]!))).toEqual(basic);
    expect(JSON.parse(strFromU8(unzipped[`${base}-2.json`]!))).toEqual(resumed);
  });

  it("多個專案時 zip 檔名用「多個專案」", async () => {
    const events = eventsOf(fixtures.referenceBasic);
    const a = metaOf("a", events);
    const b = metaOf("b", events, { project: "人資系統" });
    await saveRecording(a, events);
    await saveRecording(b, events);
    const { fileName } = await exportZip([a, b], new Date(2026, 10, 30, 9, 5));
    expect(fileName).toBe("多個專案-錄製-20261130-0905.zip");
  });

  it("沒有選擇錄製時丟出錯誤", async () => {
    await expect(exportZip([])).rejects.toThrow("沒有選擇要匯出的錄製。");
  });
});

describe("downloadBlob", () => {
  it("用 <a download> 下載，稍後釋放網址", () => {
    vi.useFakeTimers();
    const link = { href: "", download: "", click: vi.fn() };
    vi.stubGlobal("document", { createElement: vi.fn(() => link) });
    vi.stubGlobal("window", globalThis);
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
    const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    downloadBlob(new Blob(["[]"]), "a.json");
    expect(link).toMatchObject({ href: "blob:test", download: "a.json" });
    expect(link.click).toHaveBeenCalledOnce();
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10_000);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:test");

    createObjectURL.mockRestore();
    revokeObjectURL.mockRestore();
  });
});

describe("importFiles", () => {
  it("加入清單：名稱、專案取 recording-start，標示匯入、沒有編號，事件完整寫入並廣播", async () => {
    const changes: RecordingsChange[] = [];
    onRecordingsChanged((change) => changes.push(change));

    const summary = await importFiles([jsonFile("basic.json", fixtures.referenceBasic)]);
    expect(summary).toEqual({ added: ["員工申請後主管核准"], duplicates: [], errors: [], versionMismatch: [] });

    const [meta] = await readMetas();
    const events = eventsOf(fixtures.referenceBasic);
    expect(meta).toMatchObject({
      name: "員工申請後主管核准",
      project: "請假系統",
      source: "imported",
      fingerprint: fingerprintOf(events, "員工申請後主管核准"),
      ...summarize(events),
    });
    expect(meta!.number).toBeUndefined();
    expect(meta!.id).toMatch(/^import-/);
    expect(await readEvents(meta!.id)).toEqual(events);
    await vi.waitFor(() => expect(changes.map((c) => c.ids)).toEqual([[meta!.id]]));
  });

  it("同一個檔案匯入兩次，第二次判斷為重複", async () => {
    await importFiles([jsonFile("basic.json", fixtures.referenceBasic)]);
    const summary = await importFiles([jsonFile("basic.json", fixtures.referenceBasic)]);
    expect(summary).toEqual({ added: [], duplicates: ["basic.json"], errors: [], versionMismatch: [] });
    expect(await readMetas()).toHaveLength(1);
  });

  it("同一次選了兩個相同內容的檔案，第二個是重複", async () => {
    const summary = await importFiles([
      jsonFile("a.json", fixtures.referenceBasic),
      jsonFile("b.json", fixtures.referenceBasic),
    ]);
    expect(summary.added).toHaveLength(1);
    expect(summary.duplicates).toEqual(["b.json"]);
  });

  it("清單裡的舊資料沒有指紋時補上，並用來判斷重複", async () => {
    const events = eventsOf(fixtures.referenceBasic);
    const old = metaOf("old", events, { name: "員工申請後主管核准", fingerprint: undefined });
    await saveRecording(old, events);

    const summary = await importFiles([jsonFile("basic.json", fixtures.referenceBasic)]);
    expect(summary.duplicates).toEqual(["basic.json"]);
    expect((await readMeta("old"))!.fingerprint).toBe(fingerprintOf(events, "員工申請後主管核准"));
  });

  it("開始時間用第一筆不是接續的 recording-start", async () => {
    await importFiles([jsonFile("resumed.json", fixtures.referenceResumed)]);
    const [meta] = await readMetas();
    const events = eventsOf(fixtures.referenceResumed);
    expect(meta!.startedAt).toBe(new Date(reference.startTimestampOf(events)).toISOString());
    expect(meta!.stoppedAt).toBe(new Date(events[events.length - 1]!.timestamp).toISOString());
  });

  it("rrweb 版本不同仍加入，列在摘要裡", async () => {
    const summary = await importFiles([jsonFile("resumed.json", fixtures.referenceResumed)]);
    expect(summary.added).toEqual(["重新整理與換頁"]);
    expect(summary.versionMismatch).toEqual([{ fileName: "resumed.json", rrwebVersion: "2.0.0-alpha.11" }]);
    expect(RRWEB_VERSION).not.toBe("2.0.0-alpha.11");
  });

  it("沒有 recording-start：名稱用檔名、專案是「匯入」、開始時間用第一個事件", async () => {
    const summary = await importFiles([jsonFile("其他工具.JSON", fixtures.noRecordingStart)]);
    expect(summary.added).toEqual(["其他工具"]);
    const [meta] = await readMetas();
    expect(meta).toMatchObject({ name: "其他工具", project: IMPORTED_PROJECT, source: "imported" });
    expect(meta!.startedAt).toBe(new Date(T0).toISOString());
  });

  it("擴充功能格式保留 project", async () => {
    await importFiles([jsonFile("ext.json", fixtures.extensionCrossDomain)]);
    expect((await readMetas())[0]).toMatchObject({ name: "登入後到年度考核填寫自評", project: "人資系統" });
  });

  it("匯入的錄製有網域與網頁送的功能（任務 19）；參考實作格式依 Meta 補上，沒有 Meta 是未知網域", async () => {
    const noMeta = JSON.stringify(eventsOf(fixtures.referenceBasic).filter((e) => e.type !== 4));
    await importFiles([
      jsonFile("basic.json", fixtures.referenceBasic),
      jsonFile("ext.json", fixtures.extensionCrossDomain),
      jsonFile("nometa.json", noMeta.replace("員工申請後主管核准", "沒有 Meta")),
    ]);
    const byName = new Map((await readMetas()).map((m) => [m.name, m]));
    expect(byName.get("員工申請後主管核准")).toMatchObject({ host: "localhost:5173", pageFeatures: ["leave", "approval"] });
    expect(byName.get("登入後到年度考核填寫自評")).toMatchObject({ host: "hr-staging.example.com", pageFeatures: [] });
    expect(byName.get("沒有 Meta")).toMatchObject({ host: "", pageFeatures: ["leave", "approval"] });
  });

  it("壞檔、空陣列、沒有完整快照、不是 JSON 都列為錯誤，不加入清單", async () => {
    const summary = await importFiles([
      jsonFile("not-json.json", "{ nope"),
      jsonFile("empty.json", "[]"),
      jsonFile("object.json", '{"type":2}'),
      jsonFile("bad-event.json", '[{"type":"2","timestamp":1}]'),
      jsonFile("no-snapshot.json", '[{"type":4,"data":{},"timestamp":1}]'),
    ]);
    expect(summary.added).toEqual([]);
    expect(summary.errors).toEqual([
      { fileName: "not-json.json", reason: "這個檔案不是 JSON 格式。" },
      { fileName: "empty.json", reason: "這個檔案不是 rrweb 的錄製檔（應該是一個事件陣列）。" },
      { fileName: "object.json", reason: "這個檔案不是 rrweb 的錄製檔（應該是一個事件陣列）。" },
      { fileName: "bad-event.json", reason: "這個檔案不是 rrweb 的錄製檔（應該是一個事件陣列）。" },
      { fileName: "no-snapshot.json", reason: "這個錄製檔沒有完整快照，沒辦法播放。" },
    ]);
    expect(await readMetas()).toEqual([]);
  });

  it("zip 解不開、zip 裡沒有 JSON 都是錯誤；檔案讀不出來也是", async () => {
    const unreadable = jsonFile("gone.json", "[]");
    vi.spyOn(unreadable, "text").mockRejectedValue(new Error("NotReadableError"));
    const summary = await importFiles([
      new File(["not a zip"], "broken.zip"),
      zipFile("empty.zip", { "readme.txt": "hi", "__MACOSX/._a.json": "x" }),
      unreadable,
    ]);
    expect(summary.errors).toEqual([
      { fileName: "broken.zip", reason: ZIP_BROKEN },
      { fileName: "empty.zip", reason: ZIP_EMPTY },
      { fileName: "gone.json", reason: READ_FAILED },
    ]);
  });

  it("zip 略過 __MACOSX/、讀子資料夾的 JSON，zip 裡的壞檔標出 zip 名 › 檔名", async () => {
    const summary = await importFiles([
      zipFile("錄製.zip", {
        "folder/basic.json": fixtures.referenceBasic,
        "__MACOSX/folder/._basic.json": "\u0000\u0005junk",
        "broken.json": "[]",
      }),
    ]);
    expect(summary.added).toEqual(["員工申請後主管核准"]);
    expect(summary.errors).toEqual([
      { fileName: "錄製.zip › broken.json", reason: "這個檔案不是 rrweb 的錄製檔（應該是一個事件陣列）。" },
    ]);
  });

  it("接受 FileList 這類 ArrayLike；沒有檔案時回傳空摘要", async () => {
    const list = { length: 1, 0: jsonFile("basic.json", fixtures.referenceBasic) };
    expect((await importFiles(list)).added).toHaveLength(1);
    expect(await importFiles([])).toEqual({ added: [], duplicates: [], errors: [], versionMismatch: [] });
  });
});

describe("和參考實作互通", () => {
  it("參考實作匯出的 JSON 與 zip 可以匯入 StepTrace，事件不變", async () => {
    const basic = eventsOf(fixtures.referenceBasic);
    const resumed = eventsOf(fixtures.referenceResumed);
    const summary = await importFiles([
      new File([JSON.stringify(basic)], "wireframe-demo-員工申請後主管核准-20261126-1530.json"),
      referenceZip("wireframe-demo-錄製-20261126-1600.zip", [
        { fileName: "wireframe-demo-重新整理與換頁-20261126-1545.json", events: resumed },
        { fileName: "wireframe-demo-其他-20261126-1545.json", events: eventsOf(fixtures.noRecordingStart) },
      ]),
    ]);
    expect(summary.errors).toEqual([]);
    expect(summary.added.sort()).toEqual(["wireframe-demo-其他-20261126-1545", "員工申請後主管核准", "重新整理與換頁"].sort());

    const metas = await readMetas();
    for (const meta of metas) {
      const events = await readEvents(meta.id);
      // 指紋和參考實作算的一樣，兩邊判斷重複的結果才會相同
      expect(meta.fingerprint).toBe(reference.fingerprintOf(events, meta.name));
    }
    const resumedMeta = metas.find((meta) => meta.name === "重新整理與換頁")!;
    expect(await readEvents(resumedMeta.id)).toEqual(resumed);
  });

  it("StepTrace 匯出的 JSON 與 zip 可以用參考實作的方式讀回，指紋相同", async () => {
    const basic = eventsOf(fixtures.referenceBasic);
    const ext = eventsOf(fixtures.extensionCrossDomain);
    const a = metaOf("a", basic, { name: "員工申請後主管核准" });
    const b = metaOf("b", ext, { name: "登入後到年度考核填寫自評", project: "人資系統" });
    await saveRecording(a, basic);
    await saveRecording(b, ext);

    const single = await exportJson(a);
    const [fromJson] = await referenceRead(single.blob, single.fileName);
    expect(fromJson!.parsed.events).toEqual(basic);
    expect(fromJson!.fingerprint).toBe(a.fingerprint);

    const zipped = await exportZip([a, b]);
    const fromZip = await referenceRead(zipped.blob, zipped.fileName);
    expect(fromZip.map((r) => r.parsed.events)).toEqual([basic, ext]);
    expect(fromZip.map((r) => r.fingerprint)).toEqual([a.fingerprint, b.fingerprint]);
  });

  it("StepTrace 匯出、再匯入 StepTrace，判斷為重複", async () => {
    await importFiles([jsonFile("basic.json", fixtures.referenceBasic)]);
    const metas = await readMetas();
    const { blob, fileName } = await exportZip(metas);
    const summary = await importFiles([new File([blob], fileName)]);
    expect(summary.duplicates).toEqual([`${fileName} › ${fileNameOf(metas[0]!)}`]);
  });
});
