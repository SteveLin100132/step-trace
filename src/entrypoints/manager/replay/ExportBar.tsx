import { Clapperboard } from "lucide-react";
import { formatClock, formatSpoken } from "@/components/steptrace";
import { Button } from "@/components/ui/button";
import { formatDuration } from "@/lib/recording";
import { percentOf } from "@/lib/replay";

/**
 * 輸出影片時取代控制列（任務 22）：進度、大約還要多久、取消。
 * 影片只裁回放畫面那一塊，所以這一列不會被錄進去。用海軍藍，金橘只代表正在錄製。
 */
export function ExportBar({
  time,
  total,
  speed,
  onCancel,
}: {
  time: number;
  total: number;
  speed: number;
  onCancel: () => void;
}) {
  const shown = Math.min(time, total);
  return (
    <div
      className="flex items-center gap-s3 rounded-card border border-line bg-paper px-s3 py-s2 text-13"
      data-testid="export-bar"
    >
      <Clapperboard className="size-4 shrink-0 text-navy" strokeWidth={1.75} aria-hidden />
      <span className="grid shrink-0">
        <span role="status">輸出影片中</span>
        <span className="text-11 text-text-3">請不要縮小或關閉視窗</span>
      </span>
      <span className="num shrink-0 whitespace-nowrap">
        {formatClock(shown)} <span className="text-text-3">/ {formatClock(total)}</span>
      </span>
      <div
        role="progressbar"
        aria-label="輸出進度"
        aria-valuemin={0}
        aria-valuemax={Math.round(total / 1000)}
        aria-valuenow={Math.round(shown / 1000)}
        aria-valuetext={formatSpoken(shown)}
        className="h-1 min-w-24 flex-1 overflow-hidden rounded-[2px] bg-line"
      >
        <span className="block h-full bg-navy" style={{ width: `${percentOf(shown, total)}%` }} />
      </div>
      <span className="num shrink-0 text-12 whitespace-nowrap text-text-3">
        剩約 {formatDuration((total - shown) / speed)}
      </span>
      <Button onClick={onCancel}>取消</Button>
    </div>
  );
}
