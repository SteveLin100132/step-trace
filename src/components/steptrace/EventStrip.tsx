import * as React from "react";
import { cn } from "@/lib/utils";
import { EventMark } from "./EventMark";
import { layoutStrip } from "./strip";
import type { StripMark } from "./types";

type EventStripProps = {
  marks: readonly StripMark[];
  /** 錄製總長（毫秒）；0 時用最後一點的時間 */
  duration: number;
  /** 還在錄：軌道尾端 15% 換成金橘 */
  live?: boolean;
  /** 軌道寬度（px），預設 140 */
  width?: number;
  /** 兩點之間的最小距離（px），太近就合併成一點，保留比較重要的階級 */
  minGap?: number;
  className?: string;
};

/** 管理頁每列的縮小事件軌：2px 灰軌上的事件點。點太近時合併，合併的點在提示文字裡註明數量。 */
export function EventStrip({ marks, duration, live = false, width = 140, minGap = 8, className }: EventStripProps) {
  const placed = React.useMemo(() => layoutStrip(marks, duration, width, minGap), [marks, duration, width, minGap]);
  return (
    <span
      role="img"
      aria-label={`${marks.length} 個計時點${live ? "，還在錄製" : ""}`}
      data-live={live}
      className={cn("st-strip relative block h-3.5", className)}
      style={{ width }}
    >
      {placed.map((m, i) => (
        <span
          key={i}
          className="absolute top-[7px] -translate-x-1/2 -translate-y-1/2"
          style={{ left: `${m.left}%` }}
          title={m.count > 1 ? `${m.count} 個計時點` : undefined}
          data-count={m.count}
        >
          <EventMark level={m.level} />
        </span>
      ))}
    </span>
  );
}
