import * as React from "react";
import { cn } from "@/lib/utils";
import { formatBibNumber } from "./format";

type BibProps = {
  /** 色帶左邊的文字：專案名稱，或待命時的「新的一段」 */
  band: React.ReactNode;
  /** 編號；null／undefined 時不顯示（例如沒有編號的匯入錄製） */
  number?: number | null;
  /** 號碼布本體：表單或 <BibScenario> */
  children?: React.ReactNode;
  /** 精簡版（工具列小選單）：色帶較矮、編號 24px */
  compact?: boolean;
  /** 色帶左邊那一格的 class（例如小選單編輯專案名稱時要撐滿、不截斷） */
  bandClassName?: string;
  className?: string;
} & Omit<React.ComponentProps<"section">, "children">;

/**
 * 號碼布：白紙卡、海軍藍色帶寫專案與 Barlow 大編號，色帶下緣 2px 白色半透明虛線撕線。
 * 平放的紙，只有邊框沒有陰影。
 */
export function Bib({ band, number, children, compact, bandClassName, className, ...props }: BibProps) {
  return (
    <section
      className={cn("st-bib relative overflow-hidden rounded-card border border-line bg-paper", className)}
      {...props}
    >
      <div
        className={cn(
          "st-bib-band relative flex items-end justify-between gap-s3 border-b-2 border-dashed border-b-white/35 bg-navy text-12 tracking-[0.04em] text-white",
          compact ? "px-s5 pt-1.5 pb-1" : "px-s6 pt-s2 pb-1.5",
        )}
      >
        <span className={cn("min-w-0 truncate", bandClassName)}>{band}</span>
        {number != null ? (
          <span className={cn("num shrink-0 leading-none font-bold tracking-[0.02em]", compact ? "text-[24px]" : "text-[30px]")}>
            <small className="mr-1 text-11 font-normal tracking-[0.08em] opacity-80">NO.</small>
            {formatBibNumber(number)}
          </span>
        ) : null}
      </div>
      {children}
    </section>
  );
}

/** 號碼布本體：操作情境名稱（20px 粗體）與一排標籤。label 是上方的「操作情境」小標，可省略。 */
export function BibScenario({
  name,
  label,
  chips,
  className,
}: {
  name: React.ReactNode;
  label?: React.ReactNode;
  chips?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("relative px-s6 pt-s3 pb-s5", className)}>
      {label ? <p className="text-11 text-text-3">{label}</p> : null}
      <p className="mt-0.5 mb-s2 text-20 leading-[1.35] font-bold text-balance">{name}</p>
      {chips ? <div className="flex flex-wrap gap-1.5">{chips}</div> : null}
    </div>
  );
}

/**
 * 號碼布編號的縮小版：
 * - md：回放頁頂列的標籤（36px 高、26px 數字）
 * - sm：管理頁表格（22px 高、14px 數字）
 * number 為 null 時顯示灰底「—」（沒有編號，例如舊版匯入檔）。
 */
export function BibTag({
  number,
  size = "sm",
  className,
}: {
  number: number | null | undefined;
  size?: "sm" | "md";
  className?: string;
}) {
  if (size === "md") {
    return (
      <span
        className={cn(
          "inline-flex h-9 shrink-0 items-baseline gap-1 rounded-control bg-navy px-2.5 pt-1.5 text-white",
          className,
        )}
      >
        <small className="text-11 tracking-[0.08em] opacity-80">NO.</small>
        <b className="num text-[26px] leading-none font-bold">{number != null ? formatBibNumber(number) : "—"}</b>
      </span>
    );
  }
  const none = number == null;
  return (
    <span
      aria-label={none ? "沒有編號" : `編號 ${formatBibNumber(number)}`}
      className={cn(
        "num inline-flex h-[22px] min-w-11 shrink-0 items-center justify-center rounded-chip px-1.5 text-[14px] tracking-[0.04em]",
        none ? "bg-ground font-normal text-text-3" : "bg-navy font-bold text-white",
        className,
      )}
    >
      {none ? "—" : formatBibNumber(number)}
    </span>
  );
}
