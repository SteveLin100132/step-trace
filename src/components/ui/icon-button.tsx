import * as React from "react";
import { cn } from "@/lib/utils";
import { SimpleTooltip } from "./tooltip";

type IconButtonProps = Omit<React.ComponentProps<"button">, "aria-label"> & {
  /** 必填：給螢幕閱讀器和提示用的名稱，例如「下載」 */
  label: string;
  /** danger：刪除類，hover 變危險淺底 */
  tone?: "default" | "danger";
  /** 是否顯示提示（預設顯示 label） */
  tooltip?: boolean;
};

// 圖示按鈕：28px、text-3 色，hover 疊 6% 墨色。對應 .impeccable/design/components.css 的 .icon-btn。
function IconButton({
  label,
  tone = "default",
  tooltip = true,
  className,
  type = "button",
  children,
  ...props
}: IconButtonProps) {
  const button = (
    <button
      data-slot="icon-button"
      type={type}
      aria-label={label}
      className={cn(
        "inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-control border-0 bg-transparent text-text-3",
        "transition-[background-color,color] duration-(--st-dur-fast) ease-st",
        "enabled:hover:bg-ink-hover enabled:hover:text-text",
        tone === "danger" && "enabled:hover:bg-danger-soft enabled:hover:text-danger-ink",
        "disabled:cursor-not-allowed disabled:opacity-50",
        "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg]:stroke-[1.75]",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
  return tooltip ? <SimpleTooltip content={label}>{button}</SimpleTooltip> : button;
}

export { IconButton };
export type { IconButtonProps };
