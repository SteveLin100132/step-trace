import { cn } from "@/lib/utils";
import type { CheckpointLevel } from "./types";

const levelClass: Record<CheckpointLevel, string> = {
  1: "mark-1 bg-mark-1",
  2: "mark-2 bg-mark-2",
  3: "mark-3 bg-mark-3",
};

/** 事件點：10／7／5px 三階，大小與顏色固定，side panel、回放、管理頁共用。純裝飾，預設對螢幕閱讀器隱藏。 */
export function EventMark({ level, className }: { level: CheckpointLevel; className?: string }) {
  return (
    <i
      aria-hidden="true"
      data-level={level}
      className={cn("block shrink-0 justify-self-center rounded-full", levelClass[level], className)}
    />
  );
}

/** 事件點圖例：換頁／角色、情境／動作、重設 */
export function MarkLegend({ className }: { className?: string }) {
  return (
    <div className={cn("flex flex-wrap gap-s3 text-11 text-text-3", className)}>
      <span className="inline-flex items-center gap-1.5">
        <EventMark level={1} />
        換頁
      </span>
      <span className="inline-flex items-center gap-1.5">
        <EventMark level={2} />
        角色、情境
      </span>
      <span className="inline-flex items-center gap-1.5">
        <EventMark level={3} />
        動作、重設
      </span>
    </div>
  );
}
