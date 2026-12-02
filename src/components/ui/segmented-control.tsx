import * as React from "react";
import { cn } from "@/lib/utils";

type SegmentedOption<T extends string> = {
  value: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  /** 只有圖示時給螢幕閱讀器的名稱 */
  ariaLabel?: string;
};

type SegmentedControlProps<T extends string> = {
  options: readonly SegmentedOption<T>[];
  value: T;
  onValueChange: (value: T) => void;
  /** 整組的名稱，例如「計時點顯示方式」 */
  "aria-label": string;
  /** 數字選項（1×、2×）用 Barlow */
  numeric?: boolean;
  className?: string;
};

// 分段切換：line 色底槽、2px 內距，每格 24px 高、11px 字；選中那格白底、海軍藍字、500 字重。
// 用 aria-pressed 的按鈕群組（和畫面稿一致），左右方向鍵可以在選項間移動並切換。
function SegmentedControl<T extends string>({
  options,
  value,
  onValueChange,
  numeric,
  className,
  ...aria
}: SegmentedControlProps<T>) {
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(event: React.KeyboardEvent, index: number) {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + options.length) % options.length;
    const option = options[next];
    if (!option) return;
    onValueChange(option.value);
    refs.current[next]?.focus();
  }

  return (
    <span
      role="group"
      aria-label={aria["aria-label"]}
      data-slot="segmented-control"
      className={cn("inline-flex shrink-0 rounded-control bg-line p-0.5", className)}
    >
      {options.map((option, index) => {
        const pressed = option.value === value;
        return (
          <button
            key={option.value}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            aria-pressed={pressed}
            aria-label={option.ariaLabel}
            onClick={() => onValueChange(option.value)}
            onKeyDown={(e) => onKeyDown(e, index)}
            className={cn(
              "inline-flex h-6 min-w-0 cursor-pointer items-center justify-center gap-1 rounded-chip border-0 bg-transparent px-s2 text-11 text-text-2",
              "transition-[background-color,color] duration-(--st-dur-fast) ease-st hover:text-text",
              "aria-pressed:bg-paper aria-pressed:font-medium aria-pressed:text-navy aria-pressed:shadow-seg",
              "[&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:stroke-[1.75]",
              numeric && "num min-w-[38px] text-12",
            )}
          >
            {option.icon}
            {option.label}
          </button>
        );
      })}
    </span>
  );
}

export { SegmentedControl };
export type { SegmentedControlProps, SegmentedOption };
