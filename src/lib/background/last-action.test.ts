import { describe, expect, it } from "vitest";
import { LastActionTracker, shortUrl } from "./last-action";
import { ev } from "./test-helpers";

const el = (id: number, tagName: string, attributes: Record<string, string> = {}, childNodes: unknown[] = []) => ({
  type: 2,
  id,
  tagName,
  attributes,
  childNodes,
});
const text = (id: number, textContent: string) => ({ type: 3, id, textContent });

/** 一個表單頁面的完整快照 */
const page = ev.snapshot({
  type: 0,
  id: 1,
  childNodes: [
    el(2, "html", {}, [
      el(3, "body", {}, [
        el(10, "button", { type: "submit" }, [el(11, "svg", {}, [el(12, "path")]), text(13, " 送出 申請 ")]),
        el(20, "label", { for: "email" }, [text(21, "電子郵件")]),
        el(22, "input", { id: "email", type: "email", name: "email" }),
        el(30, "label", {}, [el(31, "input", { type: "checkbox" }), text(32, "我同意條款")]),
        el(40, "input", { type: "password", name: "pwd", placeholder: "密碼" }),
        el(50, "select", { "aria-label": "假別" }),
        el(60, "a", { href: "/home" }, [el(61, "img", { alt: "回首頁" })]),
        el(70, "div", {}, [el(71, "span")]),
        el(80, "input", { type: "text", placeholder: "搜尋" }),
        el(90, "script", {}, [text(91, "var x = 1")]),
      ]),
    ]),
  ],
});

function track(maskInputs: boolean, ...events: Parameters<LastActionTracker["push"]>[0]) {
  const tracker = new LastActionTracker(maskInputs);
  tracker.push([page, ...events]);
  return tracker.lastAction?.text;
}

describe("LastActionTracker", () => {
  it("點擊：用元素文字、往上找到按鈕或連結的名稱", () => {
    expect(track(true, ev.click(13))).toBe("點擊畫面"); // 文字節點本身不在索引裡
    expect(track(true, ev.click(10))).toBe("點擊「送出 申請」按鈕");
    expect(track(true, ev.click(12))).toBe("點擊「送出 申請」按鈕"); // 按鈕裡的 svg
    expect(track(true, ev.click(61))).toBe("點擊「回首頁」圖片");
    expect(track(true, ev.click(80))).toBe("點擊「搜尋」欄位");
    expect(track(true, ev.click(71))).toBe("點擊畫面");
    expect(track(true, ev.click(999))).toBe("點擊畫面");
  });

  it("輸入：遮罩時只寫欄位，不遮罩時寫內容；密碼（rrweb 換成 *）永遠不寫", () => {
    expect(track(true, ev.input(22, "amy@example.com"))).toBe("輸入「電子郵件」");
    expect(track(false, ev.input(22, "amy@example.com"))).toBe("輸入「電子郵件」：amy@example.com");
    expect(track(false, ev.input(40, "******"))).toBe("輸入「密碼」");
    expect(track(false, ev.input(50, "特休"))).toBe("選擇「假別」：特休");
    expect(track(true, ev.input(50, "特休"))).toBe("選擇「假別」");
    expect(track(false, ev.input(31, "on", true))).toBe("勾選「我同意條款」");
    expect(track(false, ev.input(31, "off", false))).toBe("取消勾選「我同意條款」");
    expect(track(false, ev.input(999, "abc"))).toBe("輸入欄位：abc");
    expect(track(false, ev.input(22, "x".repeat(40)))).toBe(`輸入「電子郵件」：${"x".repeat(30)}…`);
  });

  it("換頁與自訂事件", () => {
    expect(track(true, ev.meta("https://hr.example.com/leave/new?x=1"))).toBe("前往 hr.example.com/leave/new");
    expect(track(true, ev.page("https://hr.example.com/leave", "請假"))).toBe("頁面：請假");
    expect(track(true, ev.action("送出申請"))).toBe("動作：送出申請");
    // 開始錄製算，接續和停止不算（保留前一筆）
    expect(track(true, ev.start("x", false))).toBe("開始錄製");
    expect(track(true, ev.action("送出"), ev.start("x", true), ev.stop("x"))).toBe("動作：送出");
    // 滑鼠移動不算
    expect(track(true, ev.action("送出"), ev.mouseMove())).toBe("動作：送出");
  });

  it("DOM 變動新增的元素也認得；新的完整快照會清掉舊索引", () => {
    const added = ev.mutationAdd(3, el(100, "button", {}, [text(101, "新增假單")]));
    expect(track(true, added, ev.click(100))).toBe("點擊「新增假單」按鈕");
    expect(track(true, ev.snapshot(), ev.click(10))).toBe("點擊畫面");
  });

  it("沒有新的說明時保留初始值", () => {
    const tracker = new LastActionTracker(true, { kind: "event", text: "動作：A", timestamp: 1 });
    expect(tracker.push([ev.mouseMove()])).toBe(false);
    expect(tracker.lastAction?.text).toBe("動作：A");
    expect(tracker.push([ev.action("B")])).toBe(true);
  });

  it("shortUrl", () => {
    expect(shortUrl("https://hr.example.com/")).toBe("hr.example.com");
    expect(shortUrl("http://localhost:5173/a/b")).toBe("localhost:5173/a/b");
    expect(shortUrl("file:///tmp/a.html")).toBe("file:///tmp/a.html");
    expect(shortUrl("not a url")).toBe("not a url");
  });
});

describe("LastActionTracker 容器", () => {
  it("點到有一大段文字的容器時不拿文字當名稱", () => {
    const long = ev.snapshot({ type: 0, id: 1, childNodes: [el(2, "div", {}, [text(3, "很長的一段說明文字".repeat(5))])] });
    const tracker = new LastActionTracker(true);
    tracker.push([long, ev.click(2)]);
    expect(tracker.lastAction?.text).toBe("點擊畫面");
  });
});
