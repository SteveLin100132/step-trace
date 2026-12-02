import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { SIZE_WARNING_STEP, type CurrentRecording, type eventWithTime, type RecordingMeta } from "@/lib/recording";
import {
  appendEvents,
  clearCurrentRecording,
  closeDb,
  countEvents,
  DEFAULT_PREFS,
  deleteRecordings,
  dismissSizeWarning,
  getCurrentRecording,
  getPref,
  getPrefs,
  getProjectForHost,
  onCurrentRecordingChanged,
  onPrefsChanged,
  onRecordingsChanged,
  readEvents,
  readMeta,
  readMetas,
  readSizeStatus,
  rememberProjectForHost,
  saveProjectForHost,
  forgetProjectForHost,
  projectOf,
  rememberRoleForHost,
  getRolesForHost,
  forgetRoleForHost,
  MAX_ROLES_PER_HOST,
  saveMeta,
  saveRecording,
  setCurrentRecording,
  setPref,
  shouldWarnSize,
  sizeLevelOf,
  syncSizeWarnedLevel,
  takeRecordingNumber,
  totalSize,
  updateCurrentRecording,
  type RecordingsChange,
} from "./index";

const MB = 1024 * 1024;

function event(timestamp: number, type = 3): eventWithTime {
  return { type, timestamp, data: { source: 2, type: 2, id: timestamp, x: 0, y: 0 } } as unknown as eventWithTime;
}

function meta(id: string, startedAt: string, size = 1000, extra: Partial<RecordingMeta> = {}): RecordingMeta {
  return {
    id,
    name: `情境 ${id}`,
    project: "hr.example.com",
    startedAt,
    stoppedAt: startedAt,
    durationMs: 1000,
    features: [],
    roles: [],
    size,
    ...extra,
  };
}

function current(extra: Partial<CurrentRecording> = {}): CurrentRecording {
  return {
    id: "rec-current",
    name: "申請請假",
    project: "人資系統",
    startedAt: "2026-11-30T01:00:00.000Z",
    tabId: 42,
    maskInputs: true,
    number: 43,
    paused: false,
    ...extra,
  };
}

/** storage.onChanged 在 fake browser 裡是非同步觸發的，等它跑完 */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  fakeBrowser.reset();
  closeDb();
  // 每個測試一個全新的 IndexedDB
  vi.stubGlobal("indexedDB", new IDBFactory());
});

afterEach(() => {
  closeDb();
});

describe("IndexedDB：事件", () => {
  it("依寫入順序讀回事件，不同錄製互不影響", async () => {
    await appendEvents("a", [event(1), event(2)]);
    await appendEvents("b", [event(10)]);
    await appendEvents("a", [event(3)]);

    expect((await readEvents("a")).map((e) => e.timestamp)).toEqual([1, 2, 3]);
    expect((await readEvents("b")).map((e) => e.timestamp)).toEqual([10]);
    expect(await readEvents("none")).toEqual([]);
    expect(await countEvents("a")).toBe(3);
  });

  it("空陣列不寫入", async () => {
    await appendEvents("a", []);
    expect(await countEvents("a")).toBe(0);
  });

  it("事件內容原樣保存", async () => {
    const full = { type: 2, timestamp: 5, data: { node: { id: 1, childNodes: [] }, initialOffset: { top: 0, left: 0 } } };
    await appendEvents("a", [full as unknown as eventWithTime]);
    expect(await readEvents("a")).toEqual([full]);
  });
});

describe("IndexedDB：中繼資料", () => {
  it("readMetas 依開始時間由新到舊", async () => {
    await saveMeta(meta("old", "2026-11-28T00:00:00.000Z"));
    await saveMeta(meta("new", "2026-11-30T00:00:00.000Z"));
    await saveMeta(meta("mid", "2026-11-29T00:00:00.000Z"));
    expect((await readMetas()).map((m) => m.id)).toEqual(["new", "mid", "old"]);
  });

  it("saveMeta 同一個 id 會覆蓋；保留 project、number、source 欄位", async () => {
    await saveMeta(meta("a", "2026-11-30T00:00:00.000Z", 1000, { number: 7 }));
    await saveMeta(meta("a", "2026-11-30T00:00:00.000Z", 2000, { number: 7, name: "改名" }));
    const metas = await readMetas();
    expect(metas).toHaveLength(1);
    expect(metas[0]).toMatchObject({ name: "改名", size: 2000, number: 7, project: "hr.example.com" });
    expect(await readMeta("a")).toMatchObject({ name: "改名" });
    expect(await readMeta("none")).toBeUndefined();
  });

  it("saveRecording 一次寫入中繼資料和事件", async () => {
    await saveRecording(meta("imp", "2026-11-30T00:00:00.000Z", 500, { source: "imported" }), [event(1), event(2)]);
    expect(await readMeta("imp")).toMatchObject({ source: "imported" });
    expect((await readEvents("imp")).map((e) => e.timestamp)).toEqual([1, 2]);
  });
});

describe("刪除", () => {
  it("依錄製刪除中繼資料和事件，其他錄製不受影響", async () => {
    await saveRecording(meta("a", "2026-11-30T00:00:00.000Z"), [event(1), event(2)]);
    await saveRecording(meta("b", "2026-11-29T00:00:00.000Z"), [event(3)]);
    await saveRecording(meta("c", "2026-11-28T00:00:00.000Z"), [event(4)]);

    expect(await deleteRecordings(["a", "c"])).toEqual(["a", "c"]);
    expect((await readMetas()).map((m) => m.id)).toEqual(["b"]);
    expect(await readEvents("a")).toEqual([]);
    expect(await readEvents("c")).toEqual([]);
    expect((await readEvents("b")).map((e) => e.timestamp)).toEqual([3]);
  });

  it("只有事件、沒有中繼資料的 id 也會清掉事件", async () => {
    await appendEvents("orphan", [event(1)]);
    await deleteRecordings(["orphan"]);
    expect(await countEvents("orphan")).toBe(0);
  });

  it("不會刪掉錄製中的那段", async () => {
    await setCurrentRecording(current({ id: "rec" }));
    await appendEvents("rec", [event(1)]);
    await saveMeta(meta("done", "2026-11-30T00:00:00.000Z"));

    expect(await deleteRecordings(["rec", "done"])).toEqual(["done"]);
    expect(await countEvents("rec")).toBe(1);
    expect(await deleteRecordings(["rec"])).toEqual([]);
  });
});

describe("總容量與容量提醒", () => {
  it("totalSize 是中繼資料 size 的總和", async () => {
    expect(await totalSize()).toBe(0);
    await saveMeta(meta("a", "2026-11-30T00:00:00.000Z", 1500));
    await saveMeta(meta("b", "2026-11-29T00:00:00.000Z", 2500));
    expect(await totalSize()).toBe(4000);
  });

  it("級距：每 100 MB 一級", () => {
    expect(SIZE_WARNING_STEP).toBe(100 * MB);
    expect(sizeLevelOf(0)).toBe(0);
    expect(sizeLevelOf(100 * MB - 1)).toBe(0);
    expect(sizeLevelOf(100 * MB)).toBe(1);
    expect(sizeLevelOf(250 * MB)).toBe(2);
    expect(shouldWarnSize(99 * MB, 0)).toBe(false);
    expect(shouldWarnSize(101 * MB, 0)).toBe(true);
    expect(shouldWarnSize(150 * MB, 1)).toBe(false);
    expect(shouldWarnSize(201 * MB, 1)).toBe(true);
  });

  it("超過級距提醒一次；按知道了之後不再提醒，再超過一級才提醒", async () => {
    await saveMeta(meta("a", "2026-11-30T00:00:00.000Z", 60 * MB));
    expect(await readSizeStatus()).toEqual({ totalSize: 60 * MB, warn: false });

    await saveMeta(meta("b", "2026-11-29T00:00:00.000Z", 60 * MB));
    expect((await readSizeStatus()).warn).toBe(true);

    await dismissSizeWarning(await totalSize());
    expect(await getPref("sizeWarnedLevel")).toBe(1);
    expect((await readSizeStatus()).warn).toBe(false);

    await saveMeta(meta("c", "2026-11-28T00:00:00.000Z", 90 * MB));
    expect((await readSizeStatus()).warn).toBe(true);
  });

  it("刪除後級距降回去，下次超過再提醒", async () => {
    await saveMeta(meta("a", "2026-11-30T00:00:00.000Z", 60 * MB));
    await saveMeta(meta("b", "2026-11-29T00:00:00.000Z", 60 * MB));
    await dismissSizeWarning(await totalSize());

    await deleteRecordings(["b"]);
    expect(await getPref("sizeWarnedLevel")).toBe(0);
    expect((await readSizeStatus()).warn).toBe(false);

    await saveMeta(meta("c", "2026-11-28T00:00:00.000Z", 60 * MB));
    expect((await readSizeStatus()).warn).toBe(true);
  });

  it("syncSizeWarnedLevel 不會把級距往上調", async () => {
    await setPref("sizeWarnedLevel", 1);
    expect(await syncSizeWarnedLevel(350 * MB)).toBe(1);
    expect(await syncSizeWarnedLevel(50 * MB)).toBe(0);
  });
});

describe("錄製中的狀態（storage.session）", () => {
  it("寫入、部分更新、清除", async () => {
    expect(await getCurrentRecording()).toBeNull();
    await setCurrentRecording(current());
    expect(await getCurrentRecording()).toEqual(current());

    expect(await updateCurrentRecording({ paused: true })).toEqual(current({ paused: true }));
    expect(await getCurrentRecording()).toEqual(current({ paused: true }));

    await clearCurrentRecording();
    expect(await getCurrentRecording()).toBeNull();
    expect(await updateCurrentRecording({ paused: false })).toBeNull();
  });

  it("存在 storage.session，不在 storage.local", async () => {
    await setCurrentRecording(current());
    expect(Object.keys(await fakeBrowser.storage.local.get(null))).toEqual([]);
    expect(Object.keys(await fakeBrowser.storage.session.get(null))).toHaveLength(1);
  });

  it("service worker 重啟後（模組重新載入、記憶體清空）可以讀回", async () => {
    await setCurrentRecording(current());
    await appendEvents("rec-current", [event(1), event(2)]);
    closeDb();

    vi.resetModules();
    const fresh = await import("./index");
    expect(await fresh.getCurrentRecording()).toEqual(current());
    expect((await fresh.readEvents("rec-current")).map((e) => e.timestamp)).toEqual([1, 2]);
    fresh.closeDb();
  });

  it("onCurrentRecordingChanged：開始、暫停、停止都會通知", async () => {
    const seen: Array<CurrentRecording | null> = [];
    const off = onCurrentRecordingChanged((value) => seen.push(value));

    await setCurrentRecording(current());
    await updateCurrentRecording({ paused: true });
    await clearCurrentRecording();
    await flush();
    off();
    await setCurrentRecording(current());
    await flush();

    expect(seen).toEqual([current(), current({ paused: true }), null]);
  });
});

describe("偏好（storage.local）", () => {
  it("沒存過時用預設值", async () => {
    expect(await getPrefs()).toEqual(DEFAULT_PREFS);
    expect(DEFAULT_PREFS).toMatchObject({ maskInputs: true, markerView: "list", sizeWarnedLevel: 0, nextNumber: 1 });
  });

  it("寫入後讀回，各偏好互不影響", async () => {
    await setPref("maskInputs", false);
    await setPref("markerView", "route");
    expect(await getPrefs()).toEqual({ ...DEFAULT_PREFS, maskInputs: false, markerView: "route" });
    expect(Object.keys(await fakeBrowser.storage.session.get(null))).toEqual([]);
  });

  it("各網域記住上次的專案名稱", async () => {
    expect(await getProjectForHost("hr.example.com")).toBeUndefined();
    await rememberProjectForHost("hr.example.com", "  人資系統 ");
    await rememberProjectForHost("localhost:5173", "本機");
    await rememberProjectForHost("blank.example.com", "   ");
    expect(await getProjectForHost("hr.example.com")).toBe("人資系統");
    expect(await getProjectForHost("localhost:5173")).toBe("本機");
    expect(await getProjectForHost("blank.example.com")).toBeUndefined();

    await rememberProjectForHost("hr.example.com", "HR");
    expect(await getPref("projectByHost")).toEqual({ "hr.example.com": "HR", "localhost:5173": "本機" });
  });

  it("各網域記住角色：最近用的在前、不重複、空白不記", async () => {
    expect(DEFAULT_PREFS.rolesByHost).toEqual({});
    expect(await getRolesForHost("hr.example.com")).toEqual([]);
    await rememberRoleForHost("hr.example.com", " 員工 ");
    await rememberRoleForHost("hr.example.com", "主管");
    await rememberRoleForHost("hr.example.com", "   ");
    await rememberRoleForHost("localhost:5173", "人資");
    expect(await getRolesForHost("hr.example.com")).toEqual(["主管", "員工"]);
    // 再用一次就移到最前面
    await rememberRoleForHost("hr.example.com", "員工");
    expect(await getRolesForHost("hr.example.com")).toEqual(["員工", "主管"]);
    expect(await getRolesForHost("localhost:5173")).toEqual(["人資"]);
    expect(await getRolesForHost("")).toEqual([]);
  });

  it("每個網域最多記住 20 個角色，超過時移除最久沒用的", async () => {
    expect(MAX_ROLES_PER_HOST).toBe(20);
    for (let i = 1; i <= 22; i += 1) await rememberRoleForHost("hr.example.com", `角色${i}`);
    const roles = await getRolesForHost("hr.example.com");
    expect(roles).toHaveLength(20);
    expect(roles[0]).toBe("角色22");
    expect(roles).not.toContain("角色1");
    expect(roles).not.toContain("角色2");
    expect(roles.at(-1)).toBe("角色3");
  });

  it("刪除記住的角色，只影響那個網域；刪光後移除網域", async () => {
    await rememberRoleForHost("hr.example.com", "員工");
    await rememberRoleForHost("hr.example.com", "主管");
    await rememberRoleForHost("crm.example.com", "業務");
    await forgetRoleForHost("hr.example.com", "員工");
    await forgetRoleForHost("hr.example.com", "不存在");
    expect(await getRolesForHost("hr.example.com")).toEqual(["主管"]);
    await forgetRoleForHost("hr.example.com", "主管");
    expect(await getPref("rolesByHost")).toEqual({ "crm.example.com": ["業務"] });
  });

  it("單獨設定專案名稱：不用開始錄製就存到這個網域，去掉空白", async () => {
    expect(await saveProjectForHost("hr.example.com", "  人資系統 ")).toEqual({ ok: true, project: "人資系統", reset: false });
    expect(await getProjectForHost("hr.example.com")).toBe("人資系統");
    expect(projectOf(await getPref("projectByHost"), "hr.example.com")).toBe("人資系統");
    expect(projectOf(await getPref("projectByHost"), "crm.example.com")).toBe("crm.example.com");
    expect(await saveProjectForHost("", "x")).toEqual({ ok: false, reason: "no-host" });
  });

  it("清空或填網域後儲存＝恢復成網域（移除這個網域的記錄，別的網域不動）", async () => {
    await saveProjectForHost("hr.example.com", "人資系統");
    await saveProjectForHost("crm.example.com", "CRM");
    expect(await saveProjectForHost("hr.example.com", "   ")).toEqual({ ok: true, project: "hr.example.com", reset: true });
    expect(await getPref("projectByHost")).toEqual({ "crm.example.com": "CRM" });
    await saveProjectForHost("crm.example.com", "crm.example.com");
    expect(await getPref("projectByHost")).toEqual({});
    await forgetProjectForHost("none.example.com");
    expect(await getPref("projectByHost")).toEqual({});
  });

  it("錄製中不能改專案名稱（不寫入）；開始錄製時的 rememberProjectForHost 照常", async () => {
    await saveProjectForHost("hr.example.com", "人資系統");
    await setCurrentRecording(current());
    expect(await saveProjectForHost("hr.example.com", "別的名稱")).toEqual({ ok: false, reason: "recording" });
    expect(await saveProjectForHost("hr.example.com", "")).toEqual({ ok: false, reason: "recording" });
    expect(await getProjectForHost("hr.example.com")).toBe("人資系統");
    await rememberProjectForHost("hr.example.com", "開始時的名稱");
    expect(await getProjectForHost("hr.example.com")).toBe("開始時的名稱");
  });

  it("儲存後其他頁面（side panel／小選單）收到同一份偏好的變動", async () => {
    const seen: Array<Partial<typeof DEFAULT_PREFS>> = [];
    const off = onPrefsChanged((changed) => seen.push(changed));
    await saveProjectForHost("hr.example.com", "人資系統");
    await saveProjectForHost("hr.example.com", "");
    await flush();
    off();
    expect(seen).toEqual([{ projectByHost: { "hr.example.com": "人資系統" } }, { projectByHost: {} }]);
  });

  it("錄製編號依序遞增", async () => {
    expect(await takeRecordingNumber()).toBe(1);
    expect(await takeRecordingNumber()).toBe(2);
    await setPref("nextNumber", 43);
    expect(await takeRecordingNumber()).toBe(43);
    expect(await getPref("nextNumber")).toBe(44);
  });

  it("onPrefsChanged 只送變動的偏好", async () => {
    const seen: Array<Partial<typeof DEFAULT_PREFS>> = [];
    const off = onPrefsChanged((changed) => seen.push(changed));
    await setPref("markerView", "route");
    await setCurrentRecording(current()); // session 的變動不算
    await flush();
    off();
    expect(seen).toEqual([{ markerView: "route" }]);
  });
});

describe("頁面之間的同步", () => {
  it("side panel 刪除一段錄製，已開啟的管理頁收到通知並讀到新清單", async () => {
    await saveMeta(meta("a", "2026-11-30T00:00:00.000Z"));
    await saveMeta(meta("b", "2026-11-29T00:00:00.000Z"));
    await flush();

    // 管理頁：訂閱變動，收到就重新讀清單
    let shown = (await readMetas()).map((m) => m.id);
    const changes: RecordingsChange[] = [];
    const refreshed = new Promise<void>((resolve) => {
      const off = onRecordingsChanged(async (change) => {
        changes.push(change);
        shown = (await readMetas()).map((m) => m.id);
        off();
        resolve();
      });
    });
    expect(shown).toEqual(["a", "b"]);

    // side panel：刪除
    await deleteRecordings(["a"]);
    await refreshed;

    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ kind: "deleted", ids: ["a"] });
    expect(shown).toEqual(["b"]);
  });

  it("存檔和匯入都會通知；連續兩次相同的變動也各通知一次", async () => {
    const seen: RecordingsChange[] = [];
    const off = onRecordingsChanged((change) => seen.push(change));
    await saveMeta(meta("a", "2026-11-30T00:00:00.000Z"));
    await saveMeta(meta("a", "2026-11-30T00:00:00.000Z"));
    await saveRecording(meta("b", "2026-11-29T00:00:00.000Z"), [event(1)]);
    await flush();
    off();
    expect(seen.map((c) => [c.kind, c.ids])).toEqual([
      ["saved", ["a"]],
      ["saved", ["a"]],
      ["saved", ["b"]],
    ]);
  });

  it("appendEvents 不廣播（錄製中每秒寫一次，清單不需要更新）", async () => {
    const listener = vi.fn();
    const off = onRecordingsChanged(listener);
    await appendEvents("rec", [event(1)]);
    await flush();
    off();
    expect(listener).not.toHaveBeenCalled();
  });

  it("沒有要刪的 id 時不廣播", async () => {
    const listener = vi.fn();
    const off = onRecordingsChanged(listener);
    expect(await deleteRecordings([])).toEqual([]);
    await flush();
    off();
    expect(listener).not.toHaveBeenCalled();
  });
});
