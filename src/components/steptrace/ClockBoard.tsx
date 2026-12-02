import { Pause } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatClock, formatSpoken } from "./format";
import { LiveIndicator } from "./LiveIndicator";

type ClockBoardProps = {
  /** 已錄的毫秒數 */
  elapsedMs: number;
  /** 最後一筆事件的文字，例如「點擊「送出申請」」；會加上「最後一筆：」前綴 */
  lastEvent?: string;
  /** 任務 21：已暫停（灰色 #c3cbd8、暫停圖示＋「已暫停」，時間停住由呼叫端算） */
  paused?: boolean;
  className?: string;
};

/**
 * 計時板：墨色板，左邊「錄製中」與最後一筆事件，右邊 44px 金橘 Barlow 大時間。
 * 只在錄製中出現（金橘只代表正在錄）；已暫停時狀態與時間改成灰色。role="timer" 不會每秒朗讀，名稱帶有已錄時間。
 */
export function ClockBoard({ elapsedMs, lastEvent, paused = false, className }: ClockBoardProps) {
  return (
    <div
      role="timer"
      data-paused={paused || undefined}
      aria-label={`${paused ? "已暫停" : "錄製中"}，已錄 ${formatSpoken(elapsedMs)}`}
      className={cn(
        "flex items-center justify-between gap-s3 rounded-card bg-board px-s4 py-s3 text-text-on-board",
        className,
      )}
    >
      <div className="min-w-0">
        {paused ? (
          <span className="inline-flex items-center gap-s2 text-12 font-medium text-paused">
            <Pause className="size-3.5 fill-current stroke-[1.75]" aria-hidden />
            已暫停
          </span>
        ) : (
          <LiveIndicator onBoard />
        )}
        {lastEvent ? (
          <p className="mt-1 max-w-[170px] truncate text-11 text-text-on-board-2">最後一筆：{lastEvent}</p>
        ) : null}
      </div>
      <span
        className={cn("num text-num-44 leading-none font-bold", paused ? "text-paused" : "text-live")}
        aria-hidden="true"
      >
        {formatClock(elapsedMs)}
      </span>
    </div>
  );
}
