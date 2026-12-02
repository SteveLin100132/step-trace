import * as React from "react";
import { CircleDot } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { START_HINT_NOT_READY, START_HINT_READY } from "./role-model";

/** 名稱沒填時按鈕的「停用」外觀（aria-disabled，仍可聚焦）；編輯錄製的「儲存」也用 */
export const NOT_READY_BUTTON_CLASS =
  "cursor-not-allowed! border-line-strong! bg-line! text-text-3! hover:border-line-strong! hover:bg-line! active:bg-line!";

type StartButtonProps = {
  /** 操作情境名稱有填（去掉空白後不是空的） */
  ready: boolean;
  /** 正在開始（顯示「準備錄製…」） */
  busy?: boolean;
  /** 其他原因不能錄（例如分頁不能錄製）：真的停用 */
  disabled?: boolean;
  /** 精簡版（工具列小選單）：按鈕 32px 高 */
  compact?: boolean;
  className?: string;
};

/**
 * 開始錄製按鈕（type=submit）＋下方說明。
 * 名稱沒填時用 aria-disabled（灰色、仍可聚焦），點擊或 Enter 照樣送出表單，
 * 由表單決定不開始並把焦點移回名稱欄位；說明文字用 aria-live 跟著輸入即時改變。
 */
export function StartButton({ ready, busy, disabled, compact, className }: StartButtonProps) {
  const hintId = React.useId();
  return (
    <div className={cn("grid", compact ? "gap-1" : "gap-1.5", className)}>
      <Button
        variant="primary"
        size={compact ? "default" : "lg"}
        type="submit"
        disabled={disabled}
        aria-disabled={!ready || undefined}
        aria-busy={busy || undefined}
        aria-describedby={hintId}
        className={cn(!ready && NOT_READY_BUTTON_CLASS)}
      >
        <CircleDot aria-hidden />
        {busy ? "準備錄製…" : "開始錄製"}
      </Button>
      <p id={hintId} aria-live="polite" className="m-0 text-center text-11 text-text-3">
        {ready ? START_HINT_READY : START_HINT_NOT_READY}
      </p>
    </div>
  );
}
