import * as React from "react";
import { cn } from "@/lib/utils";

// 輸入框：36px、6px 圓角、line-strong 邊框、白底、游標海軍藍。
// 聚焦：邊框換聚焦藍加 3px 光暈；aria-invalid 時邊框換危險紅。
function Input({ className, type = "text", ...props }: React.ComponentProps<"input">) {
  return (
    <input
      data-slot="input"
      type={type}
      className={cn(
        "h-control-lg w-full min-w-0 rounded-control border border-line-strong bg-paper px-s3 text-13 text-text caret-navy",
        "placeholder:text-placeholder",
        "focus-visible:border-focus focus-visible:shadow-[0_0_0_3px_var(--st-focus-glow)] focus-visible:outline-none",
        "aria-invalid:border-danger aria-invalid:focus-visible:shadow-[0_0_0_3px_var(--st-danger-soft)]",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

type FieldProps = {
  /** 欄位標籤，12px／500 */
  label: React.ReactNode;
  /** 說明，11px／text-3 */
  hint?: React.ReactNode;
  /** 錯誤訊息，11px 危險墨字。有值時請在輸入框加 aria-invalid 與 aria-describedby={errorId} */
  error?: React.ReactNode;
  errorId?: string;
  hintId?: string;
  className?: string;
  children: React.ReactNode;
};

/** 欄位：標籤、輸入框、說明或錯誤。整個包在 <label> 裡，點標籤會聚焦輸入框。 */
function Field({ label, hint, error, errorId, hintId, className, children }: FieldProps) {
  return (
    <label data-slot="field" className={cn("grid gap-1.5", className)}>
      <span className="text-12 font-medium text-text-2">{label}</span>
      {children}
      {error ? (
        <span id={errorId} className="text-11 text-danger-ink">
          {error}
        </span>
      ) : hint ? (
        <small id={hintId} className="text-11 text-text-3">
          {hint}
        </small>
      ) : null}
    </label>
  );
}

export { Field, Input };
