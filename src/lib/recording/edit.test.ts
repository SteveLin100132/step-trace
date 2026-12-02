import { describe, expect, it } from "vitest";
import { fixtures } from "./__fixtures__";
import {
  editRecordingEvents,
  recordingRoleSources,
  startHostOf,
  startRoleOf,
} from "./edit";
import { parseRecordingFile } from "./parse";
import { customDataOf, fingerprintOf, jsonSizeOf, summarize } from "./summarize";
import type { eventWithTime } from "./types";

const T = 1796000000000;
let clock = T;

function meta(href: string): eventWithTime {
  return { type: 4, timestamp: clock++, data: { href, width: 1280, height: 800 } } as eventWithTime;
}
function snapshot(): eventWithTime {
  return { type: 2, timestamp: clock++, data: { node: { id: 1, type: 0, childNodes: [] }, initialOffset: { top: 0, left: 0 } } } as unknown as eventWithTime;
}
function custom(tag: string, payload: Record<string, unknown>): eventWithTime {
  return { type: 5, timestamp: clock++, data: { tag, payload } } as eventWithTime;
}
function start(extra: Record<string, unknown> = {}, resumed = false) {
  return custom("recording-start", { name: "請假", project: "人資", resumed, rrwebVersion: "2.2.2", maskInputs: true, ...extra });
}
/** 擴充功能自動寫入的 page */
function autoPage(url: string, role: string, feature = new URL(url).host, title = "頁") {
  return custom("page", { url, title, page: title, feature, role });
}
/** 網頁透過橋接送、補上 url／title 的 page */
function bridgePage(url: string, payload: Record<string, unknown>, title = "頁") {
  return custom("page", { ...payload, url, title });
}

const tags = (events: eventWithTime[], tag: string) =>
  events.map(customDataOf).filter((d) => d?.tag === tag).map((d) => d!.payload!);

/** 一段典型的錄製：開始時角色「員工」，hr 網域網頁之後送了「主管」，跨到 sso 網域，再回來（接續錄製） */
function sample(): eventWithTime[] {
  clock = T;
  return [
    meta("https://hr.example.com/"),
    snapshot(),
    start({ role: "員工" }),
    autoPage("https://hr.example.com/", "員工"),
    custom("action", { label: "點申請" }),
    meta("https://sso.example.com/login"),
    snapshot(),
    start({ role: "員工" }, true),
    autoPage("https://sso.example.com/login", "員工"),
    meta("https://hr.example.com/leave"),
    snapshot(),
    start({ role: "員工" }, true),
    autoPage("https://hr.example.com/leave", "員工"),
    custom("role", { from: "員工", to: "主管" }),
    autoPage("https://hr.example.com/approve", "主管"),
    custom("recording-stop", { name: "請假" }),
  ];
}

describe("editRecordingEvents", () => {
  it("改名稱：所有 recording-start／recording-stop 的 name，指紋用新名稱、開始時間不變", () => {
    const events = sample();
    const result = editRecordingEvents(events, { name: "  請假（改）  ", role: "員工" });
    expect(result.name).toBe("請假（改）");
    expect(tags(result.events, "recording-start").map((p) => p.name)).toEqual(["請假（改）", "請假（改）", "請假（改）"]);
    expect(tags(result.events, "recording-stop").map((p) => p.name)).toEqual(["請假（改）"]);
    expect(result.fingerprint).toBe(`${T + 2}|請假（改）`);
    expect(result.fingerprint).toBe(fingerprintOf(result.events, "請假（改）"));
    expect(result.fingerprint).not.toBe(fingerprintOf(events, "請假"));
    // 角色沒變：page 不動
    expect(tags(result.events, "page").map((p) => p.role)).toEqual(["員工", "員工", "員工", "主管"]);
  });

  it("改角色：recording-start.role 與以開始時角色為預設的自動 page 改成新值，網頁送的角色不變", () => {
    const events = sample();
    const result = editRecordingEvents(events, { name: "請假", role: "人資" });
    expect(tags(result.events, "recording-start").map((p) => p.role)).toEqual(["人資", "人資", "人資"]);
    // 網頁送 role 之後同網域的自動 page 沿用網頁的值「主管」，不改
    expect(tags(result.events, "page").map((p) => p.role)).toEqual(["人資", "人資", "人資", "主管"]);
    expect(tags(result.events, "role")).toEqual([{ from: "員工", to: "主管" }]);
    expect(result.roles).toEqual(["人資", "主管"]);
    expect(result.roles).toEqual(summarize(result.events).roles);
  });

  it("清空角色：移除 recording-start.role，自動 page 恢復「未記錄」", () => {
    const result = editRecordingEvents(sample(), { name: "請假", role: "  " });
    expect(result.role).toBeUndefined();
    for (const payload of tags(result.events, "recording-start")) expect(payload).not.toHaveProperty("role");
    expect(tags(result.events, "page").map((p) => p.role)).toEqual(["未記錄", "未記錄", "未記錄", "主管"]);
  });

  it("舊錄製（開始時沒填角色）：加上角色時 recording-start 多一個 role，「未記錄」的自動 page 改成新角色", () => {
    clock = T;
    const events = [
      meta("https://hr.example.com/"),
      snapshot(),
      start(),
      autoPage("https://hr.example.com/", "未記錄"),
      custom("recording-stop", { name: "請假" }),
    ];
    const result = editRecordingEvents(events, { name: "請假", role: "員工" });
    expect(tags(result.events, "recording-start")[0]).toMatchObject({ role: "員工" });
    expect(tags(result.events, "page")[0]!.role).toBe("員工");
  });

  it("網頁送的 page（帶 denied、其他欄位、feature 不是網域）不改；之後同網域的自動 page 也不改", () => {
    clock = T;
    const events = [
      meta("https://hr.example.com/"),
      snapshot(),
      start({ role: "員工" }),
      bridgePage("https://hr.example.com/", { role: "員工", feature: "leave", page: "請假" }),
      bridgePage("https://hr.example.com/x", { role: "員工", feature: "hr.example.com", page: "x", denied: true }),
      autoPage("https://hr.example.com/next", "員工", "leave"),
      meta("https://other.example.com/"),
      snapshot(),
      start({ role: "員工" }, true),
      autoPage("https://other.example.com/", "員工"),
    ];
    const result = editRecordingEvents(events, { name: "請假", role: "主管" });
    expect(tags(result.events, "page").map((p) => p.role)).toEqual(["員工", "員工", "員工", "主管"]);
  });

  it("網頁送的 role 剛好等於開始時角色：之後同網域的自動 page 是網頁的值，不改", () => {
    clock = T;
    const events = [
      meta("https://hr.example.com/"),
      snapshot(),
      start({ role: "員工" }),
      autoPage("https://hr.example.com/", "員工"),
      custom("role", { from: "訪客", to: "員工" }),
      autoPage("https://hr.example.com/b", "員工"),
    ];
    const result = editRecordingEvents(events, { name: "請假", role: "主管" });
    expect(tags(result.events, "page").map((p) => p.role)).toEqual(["主管", "員工"]);
  });

  it("事件的時間、順序、其他欄位不變；沒改到的事件沿用原物件；原陣列不被修改", () => {
    const events = sample();
    const before = JSON.stringify(events);
    const result = editRecordingEvents(events, { name: "新", role: "人資" });
    expect(JSON.stringify(events)).toBe(before);
    expect(result.events.map((e) => [e.type, e.timestamp])).toEqual(events.map((e) => [e.type, e.timestamp]));
    expect(result.events[4]).toBe(events[4]); // action
    expect(result.events[1]).toBe(events[1]); // 完整快照
    const page = customDataOf(result.events[3]!)!.payload!;
    expect(Object.keys(page)).toEqual(["url", "title", "page", "feature", "role"]);
    expect(result.size).toBe(jsonSizeOf(result.events));
    expect(result.changed).toBe(3 + 1 + 3);
  });

  it("名稱空白時拋錯", () => {
    expect(() => editRecordingEvents(sample(), { name: "  " })).toThrow();
  });

  it("參考實作的錄製檔：網頁送的 page 都不改，recording-start 加上角色", () => {
    const { events } = parseRecordingFile(fixtures.referenceBasic);
    const result = editRecordingEvents(events, { name: "改名", role: "稽核" });
    expect(tags(result.events, "page")).toEqual(tags(events, "page"));
    expect(tags(result.events, "recording-start").every((p) => p.role === "稽核" && p.name === "改名")).toBe(true);
  });

  it("沒有自訂事件的 rrweb 檔：事件不變，指紋用新名稱", () => {
    const { events } = parseRecordingFile(fixtures.noRecordingStart);
    const result = editRecordingEvents(events, { name: "改名", role: "員工" });
    expect(result.events).toEqual(events);
    expect(result.changed).toBe(0);
    expect(result.fingerprint).toBe(fingerprintOf(events, "改名"));
  });

  it("擴充功能跨網域錄製檔（接續錄製多段 recording-start）", () => {
    const { events } = parseRecordingFile(fixtures.extensionCrossDomain);
    const result = editRecordingEvents(events, { name: "改名", role: "員工" });
    expect(tags(result.events, "recording-start")).toHaveLength(5);
    expect(tags(result.events, "recording-start").every((p) => p.role === "員工")).toBe(true);
    // 前兩頁沒有網頁送的角色，跟著改；hr 網域送了 role 之後的頁面不改
    expect(tags(result.events, "page").map((p) => p.role)).toEqual(["員工", "員工", "員工", "未記錄", "未記錄"]);
  });
});

describe("區分規則：每個條件（主 session 2026-12-01 決定只用推論、不改錄製檔格式）", () => {
  /** 改成「主管」後各 page 的 role */
  const rolesAfter = (events: eventWithTime[], role = "主管") =>
    tags(editRecordingEvents(events, { name: "請假", role }).events, "page").map((p) => p.role);
  const head = (startRole?: string) => {
    clock = T;
    return [meta("https://hr.example.com/"), snapshot(), start(startRole ? { role: startRole } : {})];
  };

  it("全部條件符合：算自動 page，跟著改", () => {
    expect(rolesAfter([...head("員工"), autoPage("https://hr.example.com/", "員工")])).toEqual(["主管"]);
  });

  it("條件 1：欄位多一個（例如 denied、id）就不算", () => {
    const events = [
      ...head("員工"),
      custom("page", { url: "https://hr.example.com/", title: "頁", page: "頁", feature: "hr.example.com", role: "員工", id: "p1" }),
    ];
    expect(rolesAfter(events)).toEqual(["員工"]);
  });

  it("條件 1：沒有 url（參考實作的 page）就不算", () => {
    const events = [...head("員工"), custom("page", { page: "頁", feature: "hr.example.com", role: "員工" })];
    expect(rolesAfter(events)).toEqual(["員工"]);
  });

  it("條件 2：網域之前有網頁送的 role 事件，之後同網域的 page 不算", () => {
    const events = [...head("員工"), custom("role", { from: "x", to: "員工" }), autoPage("https://hr.example.com/a", "員工")];
    expect(rolesAfter(events)).toEqual(["員工"]);
  });

  it("條件 2：網域之前有網頁送的 page（帶 role），之後同網域的 page 不算", () => {
    const events = [
      ...head("員工"),
      bridgePage("https://hr.example.com/", { role: "員工", feature: "leave", page: "請假" }),
      autoPage("https://hr.example.com/a", "員工"),
    ];
    expect(rolesAfter(events)).toEqual(["員工", "員工"]);
  });

  it("條件 3：feature 不等於網域（也不是網頁送過的 feature）就不算", () => {
    expect(rolesAfter([...head("員工"), autoPage("https://hr.example.com/", "員工", "leave")])).toEqual(["員工"]);
  });

  it("條件 3：網頁只送過 feature（role 是空字串）時，自動 page 的 feature 是網頁的值，仍算自動", () => {
    const events = [
      ...head("員工"),
      bridgePage("https://hr.example.com/", { role: "", feature: "leave", page: "請假" }),
      autoPage("https://hr.example.com/a", "員工", "leave"),
    ];
    expect(rolesAfter(events)).toEqual(["", "主管"]);
  });

  it("條件 4：role 不等於這一段的開始時角色就不算", () => {
    expect(rolesAfter([...head("員工"), autoPage("https://hr.example.com/", "訪客")])).toEqual(["訪客"]);
  });

  it("條件 4：開始時沒有角色時，預設值是「未記錄」", () => {
    const events = [...head(), autoPage("https://hr.example.com/", "未記錄"), autoPage("https://hr.example.com/b", "員工")];
    expect(rolesAfter(events)).toEqual(["主管", "員工"]);
  });

  it("換網域後重新判斷：別的網域送過的角色不影響新網域", () => {
    const events = [
      ...head("員工"),
      custom("role", { from: "x", to: "主管" }),
      meta("https://sso.example.com/"),
      snapshot(),
      start({ role: "員工" }, true),
      autoPage("https://sso.example.com/", "員工"),
      meta("https://hr.example.com/back"),
      snapshot(),
      start({ role: "員工" }, true),
      autoPage("https://hr.example.com/back", "主管"),
    ];
    expect(rolesAfter(events, "人資")).toEqual(["人資", "主管"]);
  });

  it("接續錄製多段 recording-start：每一段都用自己的 role 當預設值判斷", () => {
    const events = [
      ...head("員工"),
      autoPage("https://hr.example.com/", "員工"),
      meta("https://hr.example.com/2"),
      snapshot(),
      start({ role: "員工" }, true),
      autoPage("https://hr.example.com/2", "員工"),
    ];
    const result = editRecordingEvents(events, { name: "請假", role: "主管" });
    expect(tags(result.events, "recording-start").map((p) => p.role)).toEqual(["主管", "主管"]);
    expect(tags(result.events, "page").map((p) => p.role)).toEqual(["主管", "主管"]);
  });

  it("已知行為（分不出來）：網頁在某網域第一次送的 page 剛好 feature＝網域、role＝開始時角色、沒有其他欄位，會被當成自動 page 一起改", () => {
    // 網頁送的 page 被補上 url、title 後，和自動寫入的 page 欄位與值完全相同，錄製檔裡沒有任何資訊可以分辨。
    // 主 session 2026-12-01 決定接受：值本來就和開始時角色相同，跟著一起變影響很小。
    const events = [
      ...head("員工"),
      bridgePage("https://hr.example.com/", { feature: "hr.example.com", role: "員工", page: "頁" }),
    ];
    expect(rolesAfter(events)).toEqual(["主管"]);
    expect(recordingRoleSources(events)).toEqual([{ role: "員工", fromStart: true, fromPage: false }]);
  });
});

describe("recordingRoleSources／startRoleOf／startHostOf", () => {
  it("標示開始時填的（會改）與網頁送的（不會改）", () => {
    expect(recordingRoleSources(sample())).toEqual([
      { role: "員工", fromStart: true, fromPage: false },
      { role: "主管", fromStart: false, fromPage: true },
    ]);
  });

  it("同一個角色兩種來源都有", () => {
    clock = T;
    const events = [
      meta("https://hr.example.com/"),
      start({ role: "員工" }),
      autoPage("https://hr.example.com/", "員工"),
      bridgePage("https://hr.example.com/a", { role: "員工", feature: "leave", page: "a" }),
    ];
    expect(recordingRoleSources(events)).toEqual([{ role: "員工", fromStart: true, fromPage: true }]);
  });

  it("開始時角色與起始網域", () => {
    expect(startRoleOf(sample())).toBe("員工");
    expect(startHostOf(sample())).toBe("hr.example.com");
    expect(startRoleOf([])).toBeUndefined();
    expect(startHostOf([])).toBe("");
  });
});
