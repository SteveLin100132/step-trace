import type { CheckpointLevel, StripMark } from "./types";

export interface PlacedMark {
  /** 0–100 的百分比位置 */
  left: number;
  level: CheckpointLevel;
  /** 這個點代表幾個原始事件（合併後 > 1） */
  count: number;
}

/**
 * 事件軌的排版：把點依時間放到 width 寬的軌道上，和前一個保留的點距離小於 minGap 像素時合併。
 * 合併時保留比較重要的階級（數字小的），位置維持在先出現的那一點，讓軌道左右兩端的時間不會偏移。
 */
export function layoutStrip(
  marks: readonly StripMark[],
  duration: number,
  width: number,
  minGap = 8,
): PlacedMark[] {
  if (marks.length === 0 || width <= 0) return [];
  const sorted = [...marks].sort((a, b) => a.offset - b.offset);
  const span = duration > 0 ? duration : Math.max(1, sorted[sorted.length - 1]!.offset);
  const placed: (PlacedMark & { x: number })[] = [];
  for (const mark of sorted) {
    const ratio = Math.min(1, Math.max(0, mark.offset / span));
    const x = ratio * width;
    const prev = placed[placed.length - 1];
    if (prev && x - prev.x < minGap) {
      prev.count += 1;
      if (mark.level < prev.level) prev.level = mark.level;
      continue;
    }
    placed.push({ x, left: ratio * 100, level: mark.level, count: 1 });
  }
  return placed.map(({ left, level, count }) => ({ left, level, count }));
}
