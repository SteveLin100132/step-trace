import * as React from "react";
import { cn } from "@/lib/utils";

/** 區塊標題：13px 粗體，旁邊 11px 的數量說明（Barlow），右側放動作。上距 20px、下距 8px。 */
export function SectionHeader({
  title,
  meta,
  actions,
  as: Heading = "h2",
  className,
}: {
  title: React.ReactNode;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  as?: "h2" | "h3";
  className?: string;
}) {
  return (
    <div className={cn("mt-s5 mb-s2 flex items-center justify-between gap-s2", className)}>
      <Heading className="text-13 font-bold">
        {title}
        {meta ? <span className="num ml-1.5 text-11 font-normal text-text-3">{meta}</span> : null}
      </Heading>
      {actions}
    </div>
  );
}
