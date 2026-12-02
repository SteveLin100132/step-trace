import { describe, expect, it } from "vitest";
import { formatTotalLength, formatTotalSize, MIN_SCALE, summarizeRecordings, type SummaryItem } from "./summary";

const MB = 1024 * 1024;
/** 當地時間（測試不受時區影響） */
const local = (month: number, day: number, hour: number, minute = 0) =>
  new Date(2026, month - 1, day, hour, minute).toISOString();
const item = (startedAt: string, extra: Partial<SummaryItem> = {}): SummaryItem => ({
  startedAt,
  durationMs: 60_000,
  size: MB,
  ...extra,
});

describe("摘要計時板：統計", () => {
  const now = new Date(2026, 11, 1, 9, 30); // 12/1 09:30（當地）

  it("段數、本機與匯入、總長度與容量", () => {
    const s = summarizeRecordings(
      [item(local(12, 1, 8)), item(local(11, 30, 10), { source: "imported", durationMs: 30_000, size: 2 * MB })],
      now,
    );
    expect(s).toMatchObject({ count: 2, local: 1, imported: 1, totalMs: 90_000, totalSize: 3 * MB, todayCount: 1 });
  });

  it("最近 14 天由舊到新，最後一天是今天；跨月也連續", () => {
    const { days } = summarizeRecordings([], now);
    expect(days).toHaveLength(14);
    expect(days[0]!.label).toBe("11/18");
    expect(days.at(-1)).toMatchObject({ label: "12/01", isToday: true });
    expect(days.filter((d) => d.isToday)).toHaveLength(1);
    expect(days.map((d) => d.label).slice(11)).toEqual(["11/29", "11/30", "12/01"]);
  });

  it("依當地時間切日：今天 00:00 前一分鐘算昨天；14 天以前的不進長條，但算進總數", () => {
    const s = summarizeRecordings(
      [
        item(local(12, 1, 0, 0)),
        item(local(11, 30, 23, 59)),
        item(local(11, 30, 12)),
        item(local(11, 17, 23, 59)), // 第 15 天前
        item(local(11, 18, 0, 0)),
      ],
      now,
    );
    const count = (label: string) => s.days.find((d) => d.label === label)?.count;
    expect(count("12/01")).toBe(1);
    expect(count("11/30")).toBe(2);
    expect(count("11/18")).toBe(1);
    expect(s.days.reduce((sum, d) => sum + d.count, 0)).toBe(4);
    expect(s.count).toBe(5);
  });

  it("長條刻度：最多的一天，至少 3 段", () => {
    expect(summarizeRecordings([item(local(12, 1, 8))], now).scale).toBe(MIN_SCALE);
    const many = Array.from({ length: 7 }, (_, i) => item(local(11, 29, 8 + i)));
    expect(summarizeRecordings(many, now).scale).toBe(7);
  });

  it("沒有錄製時都是 0", () => {
    expect(summarizeRecordings([], now)).toMatchObject({ count: 0, local: 0, imported: 0, totalMs: 0, totalSize: 0, todayCount: 0, scale: 3 });
  });
});

describe("摘要計時板：單位", () => {
  it("總長度依長短換秒、分、小時", () => {
    expect(formatTotalLength(0)).toEqual({ value: "0", unit: "秒" });
    expect(formatTotalLength(45_400)).toEqual({ value: "45", unit: "秒" });
    expect(formatTotalLength(60_000)).toEqual({ value: "1", unit: "分" });
    expect(formatTotalLength(59 * 60_000 + 59_000)).toEqual({ value: "59", unit: "分" });
    expect(formatTotalLength(3_600_000)).toEqual({ value: "1", unit: "小時" });
    expect(formatTotalLength(5_400_000)).toEqual({ value: "1.5", unit: "小時" });
    expect(formatTotalLength(37 * 3_600_000 + 20 * 60_000)).toEqual({ value: "37.3", unit: "小時" });
  });

  it("容量用 MB、一位小數", () => {
    expect(formatTotalSize(0)).toEqual({ value: "0.0", unit: "MB" });
    expect(formatTotalSize(186.4 * MB)).toEqual({ value: "186.4", unit: "MB" });
  });
});
