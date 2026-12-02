import { describe, expect, it } from "vitest";
import * as reference from "./__fixtures__/reference";
import { formatClock, formatDuration, formatGap, formatOffset, formatSize } from "./format";

describe("formatSize", () => {
  it("B、KB、MB", () => {
    expect(formatSize(0)).toBe("0 B");
    expect(formatSize(1023)).toBe("1023 B");
    expect(formatSize(1024)).toBe("1.0 KB");
    expect(formatSize(1536)).toBe("1.5 KB");
    expect(formatSize(1024 * 1024)).toBe("1.0 MB");
    expect(formatSize(12.34 * 1024 * 1024)).toBe("12.3 MB");
    expect(formatSize(2048 * 1024 * 1024)).toBe("2048.0 MB");
  });
});

describe("formatDuration", () => {
  it("秒、分秒，四捨五入到秒", () => {
    expect(formatDuration(0)).toBe("0 秒");
    expect(formatDuration(-500)).toBe("0 秒");
    expect(formatDuration(1499)).toBe("1 秒");
    expect(formatDuration(59_400)).toBe("59 秒");
    expect(formatDuration(59_500)).toBe("1 分 0 秒");
    expect(formatDuration(133_000)).toBe("2 分 13 秒");
    expect(formatDuration(3_725_000)).toBe("62 分 5 秒");
  });
});

describe("formatOffset", () => {
  it("和參考實作相同：m:ss，捨去到秒", () => {
    for (const ms of [0, 999, 1000, 59_999, 60_000, 754_321, 3_725_000]) {
      expect(formatOffset(ms)).toBe(reference.formatOffset(ms));
    }
    expect(formatOffset(5_999)).toBe("0:05");
    expect(formatOffset(754_321)).toBe("12:34");
  });

  it("負數當成 0", () => {
    expect(formatOffset(-1)).toBe("0:00");
  });
});

describe("formatClock", () => {
  it("mm:ss，超過一小時 h:mm:ss", () => {
    expect(formatClock(0)).toBe("00:00");
    expect(formatClock(21_900)).toBe("00:21");
    expect(formatClock(347_000)).toBe("05:47");
    expect(formatClock(3_599_999)).toBe("59:59");
    expect(formatClock(3_723_000)).toBe("1:02:03");
    expect(formatClock(-5)).toBe("00:00");
  });
});

describe("formatGap", () => {
  it("+m:ss", () => {
    expect(formatGap(21_000)).toBe("+0:21");
    expect(formatGap(155_000)).toBe("+2:35");
  });
});
