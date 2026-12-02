import { cn } from "@/lib/utils";

/**
 * 「錄製中」：金橘點加脈動圈，一定配文字（狀態不只靠顏色）。
 * onBoard：放在墨色計時板上用金橘字；放在金橘淺底（錄製中那一列）上用金橘墨字。
 */
export function LiveIndicator({
  onBoard = false,
  label = "錄製中",
  className,
}: {
  onBoard?: boolean;
  label?: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-s2 text-12 font-medium",
        onBoard ? "text-live" : "text-live-ink",
        className,
      )}
    >
      <span className="st-live-dot" aria-hidden="true" />
      {label}
    </span>
  );
}
