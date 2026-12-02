import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type PauseButtonProps = {
  /** 手動暫停中：顯示「繼續」（淺藍底、海軍藍框） */
  paused: boolean;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
};

/**
 * 任務 21：「停止並存檔」右邊的小次要按鈕「暫停／繼續」（side panel 與工具列小選單共用）。
 * 平常是一般次要按鈕「暫停」；手動暫停後變成「繼續」，淺藍底（#e6eef8）海軍藍框。
 */
export function PauseButton({ paused, onClick, disabled = false, className }: PauseButtonProps) {
  return (
    <Button
      size="lg"
      className={cn(
        "w-16 shrink-0 px-0",
        paused && "border-navy bg-resume-soft text-navy enabled:hover:border-navy-hover enabled:hover:bg-navy-soft",
        className,
      )}
      onClick={onClick}
      disabled={disabled}
      aria-label={paused ? "繼續錄製" : "暫停錄製"}
    >
      {paused ? "繼續" : "暫停"}
    </Button>
  );
}
