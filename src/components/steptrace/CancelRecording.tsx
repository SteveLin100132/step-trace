import * as React from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatClock } from "./format";

type CancelRecordingProps = {
  /** 已錄時間（毫秒）；確認區的時間跟著更新 */
  elapsedMs: number;
  /** 按下「捨棄錄製」：呼叫背景取消錄製。失敗時拋錯（訊息會顯示在確認區） */
  onDiscard: () => Promise<void>;
  /** 停止存檔中等情況下停用 */
  disabled?: boolean;
  className?: string;
};

/**
 * 取消錄製（任務 20，side panel 與工具列小選單共用）：
 * 主要按鈕下方的低調文字按鈕「取消錄製（不存檔）」，按下後原地出現紅色確認區
 * 「捨棄這段錄製？已錄 <時間> 的內容不會存檔，也無法復原。」［捨棄錄製］［繼續錄製］。
 * 確認時錄製不中斷、時間照跑；「繼續錄製」等於沒發生。焦點預設在「繼續錄製」，Esc 也等於繼續錄製。
 */
export function CancelRecording({ elapsedMs, onDiscard, disabled = false, className }: CancelRecordingProps) {
  const [confirming, setConfirming] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string>();
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const keepRef = React.useRef<HTMLButtonElement>(null);
  const restoreFocus = React.useRef(false);
  const titleId = React.useId();
  const descId = React.useId();

  React.useEffect(() => {
    if (confirming) keepRef.current?.focus();
    else if (restoreFocus.current) {
      restoreFocus.current = false;
      triggerRef.current?.focus();
    }
  }, [confirming]);

  function keepRecording() {
    restoreFocus.current = true;
    setError(undefined);
    setConfirming(false);
  }

  async function discard() {
    setBusy(true);
    setError(undefined);
    try {
      await onDiscard();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  if (!confirming) {
    return (
      <div className={cn("flex justify-center", className)}>
        <button
          ref={triggerRef}
          type="button"
          disabled={disabled}
          onClick={() => setConfirming(true)}
          className={cn(
            "cursor-pointer rounded-control border-0 bg-transparent px-s2 py-1 text-12 text-text-3",
            "underline-offset-3 enabled:hover:text-danger-ink enabled:hover:underline",
            "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus",
            "disabled:cursor-not-allowed disabled:opacity-50",
          )}
        >
          取消錄製（不存檔）
        </button>
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-labelledby={titleId}
      aria-describedby={descId}
      className={cn("rounded-control border border-danger bg-danger-soft px-s3 py-s3 text-danger-ink", className)}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !busy) {
          event.stopPropagation();
          keepRecording();
        }
      }}
    >
      <p className="text-13 leading-normal">
        <b id={titleId} className="font-bold">
          捨棄這段錄製？
        </b>
        <span id={descId}>
          已錄{" "}
          <span className="num font-bold tabular-nums">{formatClock(elapsedMs)}</span> 的內容不會存檔，也無法復原。
        </span>
      </p>
      {error ? (
        <p role="alert" className="mt-s2 text-12">
          {error}
        </p>
      ) : null}
      <div className="mt-s3 flex gap-s2">
        <Button variant="danger" className="flex-1" onClick={() => void discard()} disabled={busy}>
          {busy ? "捨棄中…" : "捨棄錄製"}
        </Button>
        <Button ref={keepRef} className="flex-1" onClick={keepRecording} disabled={busy}>
          繼續錄製
        </Button>
      </div>
    </div>
  );
}
