import { describe, expect, it } from "vitest";
import { T0, fixtures } from "./__fixtures__";
import {
  domainInfoOf,
  hostLabel,
  isHostFeature,
  needsDomainInfo,
  pageFeaturesOf,
  recordingHostOf,
  UNKNOWN_HOST_LABEL,
} from "./domain";
import { parseRecordingFile } from "./parse";
import { summarize } from "./summarize";
import type { eventWithTime } from "./types";

const metaEvent = (t: number, href: string) => ({ type: 4, data: { href, width: 1280, height: 800 }, timestamp: T0 + t }) as eventWithTime;
const custom = (t: number, tag: string, payload: Record<string, unknown> = {}) =>
  ({ type: 5, data: { tag, payload }, timestamp: T0 + t }) as eventWithTime;
const snapshot = (t: number) => ({ type: 2, data: {}, timestamp: T0 + t }) as unknown as eventWithTime;

describe("錄製的網域", () => {
  it("第一筆 Meta 的 href（含 port）；中途跳到其他網域仍是起始網域", () => {
    expect(recordingHostOf(parseRecordingFile(fixtures.extensionCrossDomain).events)).toBe("hr-staging.example.com");
    expect(recordingHostOf(parseRecordingFile(fixtures.referenceBasic).events)).toBe("localhost:5173");
    expect(recordingHostOf([metaEvent(0, "http://127.0.0.1:4321/a"), metaEvent(10, "https://b.com/")])).toBe("127.0.0.1:4321");
  });

  it("沒有 Meta 時用第一筆 page 的 url", () => {
    expect(recordingHostOf([snapshot(0), custom(1, "page", { url: "https://hr.example.com/x", feature: "hr.example.com" })])).toBe(
      "hr.example.com",
    );
  });

  it("參考實作的 page 沒有 url、也沒有 Meta 時是未知網域（空字串）", () => {
    const events = [snapshot(0), custom(1, "recording-start", { name: "x" }), custom(2, "page", { feature: "leave", role: "員工" })];
    expect(recordingHostOf(events)).toBe("");
    expect(recordingHostOf([])).toBe("");
    expect(recordingHostOf([metaEvent(0, "not a url")])).toBe("");
  });

  it("顯示文字：空字串是「未知網域」", () => {
    expect(hostLabel("")).toBe(UNKNOWN_HOST_LABEL);
    expect(hostLabel(undefined)).toBe("未知網域");
    expect(hostLabel("a.com:8080")).toBe("a.com:8080");
  });
});

describe("網頁送的功能", () => {
  it("以網域代替的預設值不算功能（一般網站的錄製沒有功能）", () => {
    const { events } = parseRecordingFile(fixtures.extensionCrossDomain);
    expect(summarize(events).features).toEqual(["hr-staging.example.com", "sso.example.com"]);
    expect(pageFeaturesOf(events)).toEqual([]);
  });

  it("wireframe 送的功能照算（參考實作的錄製檔沒有 url，用 Meta 的網域判斷）", () => {
    expect(pageFeaturesOf(parseRecordingFile(fixtures.referenceBasic).events)).toEqual(["leave", "approval"]);
    expect(pageFeaturesOf(parseRecordingFile(fixtures.referenceResumed).events)).toEqual(
      summarize(parseRecordingFile(fixtures.referenceResumed).events).features,
    );
  });

  it("同一段裡混著網頁送的功能與網域預設值：只留網頁送的", () => {
    const events = [
      metaEvent(0, "http://localhost:4321/"),
      custom(1, "recording-start", { name: "x", feature: "ignored" }),
      custom(2, "page", { url: "http://localhost:4321/", feature: "localhost:4321", role: "未記錄" }),
      custom(3, "page", { feature: "leave", role: "員工", page: "請假" }),
      metaEvent(4, "https://sso.example.com/login"),
      // 換到別的網域：自動 page 的 feature 是新網域
      custom(5, "page", { url: "https://sso.example.com/login", feature: "sso.example.com" }),
      // 沒有 url 的事件用前面最近的網域判斷
      custom(6, "page", { feature: "sso.example.com" }),
      custom(7, "page", { feature: "review" }),
      custom(8, "page", { feature: "leave" }),
    ];
    expect(pageFeaturesOf(events)).toEqual(["leave", "review"]);
  });

  it("功能剛好和別的網域同名時仍算功能（只比對那一頁的網域）", () => {
    const events = [metaEvent(0, "https://a.com/"), custom(1, "page", { feature: "b.com" })];
    expect(pageFeaturesOf(events)).toEqual(["b.com"]);
    expect(isHostFeature("a.com", "a.com")).toBe(true);
    expect(isHostFeature("a.com", "")).toBe(false);
  });

  it("domainInfoOf 與 needsDomainInfo", () => {
    expect(domainInfoOf(parseRecordingFile(fixtures.referenceBasic).events)).toEqual({
      host: "localhost:5173",
      pageFeatures: ["leave", "approval"],
    });
    expect(needsDomainInfo({})).toBe(true);
    expect(needsDomainInfo({ host: "a.com" })).toBe(true);
    expect(needsDomainInfo({ host: "", pageFeatures: [] })).toBe(false);
  });
});
