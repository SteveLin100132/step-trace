import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import { cn } from "@/lib/utils";

// 步跡按鈕：6px 圓角、32px（lg 36px）、字重 500。外觀依 .impeccable/design/components.css 的 .btn。
// 金橘不用在任何按鈕上（DESIGN.md「機場指標」規則）。
const buttonVariants = cva(
  [
    "inline-flex shrink-0 cursor-pointer items-center justify-center gap-s2 whitespace-nowrap",
    "rounded-control border font-medium text-13 no-underline",
    "transition-[background-color,border-color,color] duration-(--st-dur-fast) ease-st",
    "disabled:cursor-not-allowed disabled:opacity-50",
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg]:stroke-[1.75]",
  ],
  {
    variants: {
      variant: {
        // 一般：白底、line-strong 邊框；hover 換下沉紙底
        default:
          "border-line-strong bg-paper text-text enabled:hover:border-line-hover enabled:hover:bg-paper-sunken",
        // 主要：海軍藍實心
        primary:
          "border-navy bg-navy text-white enabled:hover:border-navy-hover enabled:hover:bg-navy-hover enabled:active:border-navy-press enabled:active:bg-navy-press",
        // 危險：只用在確認刪除
        danger:
          "border-danger bg-danger text-white enabled:hover:border-danger-hover enabled:hover:bg-danger-hover",
        // ghost：透明底，hover 疊 6% 墨色
        ghost: "border-transparent bg-transparent text-text-2 enabled:hover:bg-ink-hover",
      },
      size: {
        default: "h-control px-s3",
        lg: "h-control-lg px-s4",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

type ButtonProps = React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    /** 把樣式套到子元素（例如 <a>）上 */
    asChild?: boolean;
  };

function Button({ className, variant, size, asChild = false, type, ...props }: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      data-slot="button"
      type={asChild ? undefined : (type ?? "button")}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

/** 文字連結：連結藍、500 字重，hover 才出現底線。可以是 <a> 或 <button>。 */
function TextLink({
  className,
  asChild = false,
  ...props
}: React.ComponentProps<"a"> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "a";
  return (
    <Comp
      data-slot="text-link"
      className={cn(
        "inline-flex cursor-pointer items-center gap-s1 border-0 bg-transparent p-0 font-medium text-link no-underline underline-offset-3 hover:underline",
        "[&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:stroke-[1.75]",
        className,
      )}
      {...props}
    />
  );
}

export { Button, TextLink, buttonVariants };
export type { ButtonProps };
