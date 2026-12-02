import { describe, expect, it } from "vitest";
import type { eventWithTime } from "@/lib/recording";
import { chunkEvents, EventAssembler, isOverlayMessage, type ReplayPageToOverlay } from "./page-transfer";

const ev = (i: number, pad = 0) =>
  ({ type: 3, data: { source: 1, text: "x".repeat(pad) }, timestamp: 1000 + i }) as unknown as eventWithTime;

/** 模擬 runtime 訊息的 JSON 序列化 */
const wire = <T>(message: T): T => JSON.parse(JSON.stringify(message)) as T;

describe("網頁上回放的事件分段傳送", () => {
  it("依 JSON 長度切批，順序不變；一批至少一個事件", () => {
    const events = Array.from({ length: 10 }, (_, i) => ev(i, 100));
    const size = JSON.stringify(events[0]).length;
    const messages = [...chunkEvents(events, { chunkChars: size * 3, partChars: 10_000 })];
    expect(messages.every((m) => m.type === "events")).toBe(true);
    expect(messages.map((m) => (m.type === "events" ? m.events.length : 0))).toEqual([3, 3, 3, 1]);
    const assembler = new EventAssembler();
    for (const m of messages) assembler.add(wire(m));
    expect(assembler.finish()).toEqual(events);
  });

  it("單一事件超過上限時拆成字串片段，收齊後還原", () => {
    const big = ev(5, 5000);
    const events = [ev(1), ev(2), big, ev(9)];
    const messages = [...chunkEvents(events, { chunkChars: 1_000_000, partChars: 1000 })];
    const kinds = messages.map((m) => m.type);
    expect(kinds[0]).toBe("events");
    expect(kinds.filter((k) => k === "event-part").length).toBeGreaterThan(4);
    expect(kinds[kinds.length - 1]).toBe("events");
    const parts = messages.filter((m): m is Extract<ReplayPageToOverlay, { type: "event-part" }> => m.type === "event-part");
    expect(parts.every((p) => p.text.length <= 1000)).toBe(true);
    expect(parts.map((p) => p.last)).toEqual([...Array(parts.length - 1).fill(false), true]);
    const assembler = new EventAssembler();
    for (const m of messages) assembler.add(wire(m));
    expect(assembler.finish()).toEqual(events);
  });

  it("沒有事件時不送任何批次", () => {
    expect([...chunkEvents([])]).toEqual([]);
  });

  it("片段沒收齊就結束或接到下一批時報錯", () => {
    const a = new EventAssembler();
    a.add({ type: "event-part", text: '{"type":', last: false });
    expect(() => a.finish()).toThrow();
    const b = new EventAssembler();
    b.add({ type: "event-part", text: '{"type":', last: false });
    expect(() => b.add({ type: "events", events: [ev(1)] })).toThrow();
  });

  it("只認得覆蓋層的訊息", () => {
    expect(isOverlayMessage({ type: "hello", attached: null })).toBe(true);
    expect(isOverlayMessage({ type: "switch-to-window", t: 1 })).toBe(true);
    expect(isOverlayMessage({ type: "events" })).toBe(false);
    expect(isOverlayMessage(null)).toBe(false);
  });
});
