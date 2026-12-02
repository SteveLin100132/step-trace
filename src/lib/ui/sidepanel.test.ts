import { describe, expect, it } from "vitest";
import { formatRecordedAt, hostLabelOf, importNoticeOf, isFreshIntent, recordabilityOf } from "./sidepanel";

describe("recordabilityOf", () => {
  it("http(s) 可以錄", () => {
    expect(recordabilityOf("https://hr-staging.example.com/leave")).toEqual({ ok: true, host: "hr-staging.example.com" });
    expect(recordabilityOf("http://localhost:5173/")).toEqual({ ok: true, host: "localhost:5173" });
    expect(recordabilityOf("https://chrome.google.com/search")).toMatchObject({ ok: true });
  });

  it("內部頁面、商店、本機檔案不能錄，並說明原因", () => {
    expect(recordabilityOf("chrome://extensions/")).toMatchObject({ ok: false, reason: expect.stringContaining("chrome://") });
    expect(recordabilityOf("chrome-extension://abc/manager.html")).toMatchObject({ ok: false });
    expect(recordabilityOf("about:blank")).toMatchObject({ ok: false });
    expect(recordabilityOf("https://chromewebstore.google.com/detail/x")).toMatchObject({
      ok: false,
      reason: expect.stringContaining("商店"),
    });
    expect(recordabilityOf("https://chrome.google.com/webstore/detail/x")).toMatchObject({ ok: false });
    expect(recordabilityOf("file:///Users/a/b.html")).toMatchObject({ ok: false, reason: expect.stringContaining("file://") });
    expect(recordabilityOf(undefined)).toMatchObject({ ok: false });
  });

  it("標題列的網域", () => {
    expect(hostLabelOf("https://sso.example.com/login")).toBe("sso.example.com");
    expect(hostLabelOf("chrome://extensions/")).toBe("chrome://extensions");
    expect(hostLabelOf(undefined)).toBe("");
  });
});

describe("formatRecordedAt", () => {
  const now = new Date(2026, 11, 1, 18, 0);
  it("今天、昨天、今年、更早", () => {
    expect(formatRecordedAt(new Date(2026, 11, 1, 16, 40).toISOString(), now)).toBe("今天 16:40");
    expect(formatRecordedAt(new Date(2026, 10, 30, 9, 5).toISOString(), now)).toBe("昨天 09:05");
    expect(formatRecordedAt(new Date(2026, 10, 29, 16, 40).toISOString(), now)).toBe("11/29 16:40");
    expect(formatRecordedAt(new Date(2025, 10, 29, 16, 40).toISOString(), now)).toBe("2025/11/29");
    expect(formatRecordedAt("nope", now)).toBe("");
  });
});

describe("importNoticeOf", () => {
  it("全部成功：短暫的成功提示", () => {
    const n = importNoticeOf({ added: ["a", "b"], duplicates: [], errors: [], versionMismatch: [] });
    expect(n).toMatchObject({ tone: "success", transient: true, details: [] });
    expect(n.parts).toEqual([{ before: "已加入 ", count: 2, after: " 段。" }]);
  });

  it("有錯誤與版本不同：一行摘要加細節", () => {
    const n = importNoticeOf({
      added: ["a", "b", "c"],
      duplicates: [],
      errors: [{ fileName: "notes.json", reason: "這個檔案不是 rrweb 的錄製檔。" }],
      versionMismatch: [{ fileName: "舊版錄製.json", rrwebVersion: "2.1.0" }],
    });
    expect(n.tone).toBe("warn");
    expect(n.parts.map((p) => `${p.before}${p.count}${p.after}`).join("")).toBe("已加入 3 段，1 個錯誤，1 段版本不同。");
    expect(n.details).toEqual([
      "錯誤：notes.json：這個檔案不是 rrweb 的錄製檔。",
      "版本不同：舊版錄製.json 使用 rrweb 2.1.0，仍已加入。",
    ]);
  });

  it("一段都沒加入而且有錯誤時是錯誤提示", () => {
    const n = importNoticeOf({ added: [], duplicates: [], errors: [{ fileName: "x", reason: "y" }], versionMismatch: [] });
    expect(n.tone).toBe("error");
  });
});

describe("isFreshIntent", () => {
  it("只接受 30 秒內的 import 旗標", () => {
    expect(isFreshIntent({ focus: "import", at: 1000 }, 2000)).toBe(true);
    expect(isFreshIntent({ focus: "import", at: 1000 }, 60_000)).toBe(false);
    expect(isFreshIntent({ focus: "other", at: 1000 }, 1000)).toBe(false);
    expect(isFreshIntent(null, 1000)).toBe(false);
  });
});

describe("shortUnavailableReasonOf", () => {
  it("資訊列的短原因", async () => {
    const { shortUnavailableReasonOf } = await import("./sidepanel");
    expect(shortUnavailableReasonOf("https://hr.example.com/")).toBeNull();
    expect(shortUnavailableReasonOf("chrome://extensions/")).toBe("chrome:// 頁面不能錄製");
    expect(shortUnavailableReasonOf("https://chromewebstore.google.com/x")).toBe("線上應用程式商店不能錄製");
    expect(shortUnavailableReasonOf("file:///a.html")).toBe("本機檔案不能錄製");
    expect(shortUnavailableReasonOf(undefined)).toBe("找不到目前分頁");
  });
});
