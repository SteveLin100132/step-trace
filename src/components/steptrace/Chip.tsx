import * as React from "react";
import { cn } from "@/lib/utils";

const toneClass = {
  default: "bg-ground text-text-2",
  import: "bg-navy-soft text-navy",
  warn: "bg-warning-soft text-warning-ink",
} as const;

/** 標籤：20px 高、4px 圓角、11px 字。default 冷灰底；import 海軍淺底；warn 警告淺底。 */
export function Chip({
  tone = "default",
  className,
  ...props
}: React.ComponentProps<"span"> & { tone?: keyof typeof toneClass }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1 rounded-chip px-[7px] text-11 whitespace-nowrap",
        "[&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:stroke-[1.75]",
        toneClass[tone],
        className,
      )}
      {...props}
    />
  );
}
