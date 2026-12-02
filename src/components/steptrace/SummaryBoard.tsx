import type { ReactNode } from "react";
import { SimpleTooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { formatTotalLength, formatTotalSize, type RecordingSummary } from "./summary";

type SummaryBoardProps = {
  summary: RecordingSummary;
  className?: string;
};

/**
 * 摘要計時板（全部錄製頁）：海軍藍底、白字，下緣號碼布同款 2px 白色半透明虛線撕線。
 * 左側三格（錄製、總長度、容量），右側最近 14 天每天一根長條。不用金橘（金橘只代表正在錄）。
 * 只吃 props；統計用 summarizeRecordings 算好再傳進來。
 */
export function SummaryBoard({ summary, className }: SummaryBoardProps) {
  const length = formatTotalLength(summary.totalMs);
  const size = formatTotalSize(summary.totalSize);
  const first = summary.days[0];
  return (
    <section
      aria-label="錄製摘要"
      className={cn(
        "relative flex flex-wrap items-stretch gap-x-s6 gap-y-s4 overflow-hidden rounded-card bg-navy px-s5 pt-s4 pb-s3 text-white",
        className,
      )}
    >
      {/* 下緣撕線：同號碼布色帶的 2px 白色半透明虛線；畫在內層、由圓角裁切，不是圓角卡片上的邊框 */}
      <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 border-b-2 border-dashed border-white/35" />
      <dl className="flex shrink-0 items-stretch">
        <Stat label="錄製" value={String(summary.count)} unit="段" note={`本機 ${summary.local} · 匯入 ${summary.imported}`} />
        <Stat label="總長度" value={length.value} unit={length.unit} />
        <Stat label="容量" value={size.value} unit={size.unit} last />
      </dl>

      <div className="flex min-w-[260px] flex-1 flex-col" role="group" aria-label={`最近 ${summary.days.length} 天`}>
        <div className="flex items-baseline justify-between text-11 text-white/70">
          <span>最近 {summary.days.length} 天</span>
          <span>
            今天 <b className="num text-13 font-bold text-white">{summary.todayCount}</b> 段
          </span>
        </div>
        <div className="mt-1.5 flex h-10 items-end gap-0.5">
          {summary.days.map((day) => {
            const text = `${day.label} · ${day.count} 段`;
            const height = day.count ? Math.max(4, (day.count / summary.scale) * 40) : 2;
            return (
              <SimpleTooltip key={day.key} content={day.isToday ? `今天 ${text}` : text}>
                <span
                  tabIndex={0}
                  role="img"
                  aria-label={day.isToday ? `今天 ${text}` : text}
                  data-count={day.count}
                  data-today={day.isToday || undefined}
                  className="flex h-full flex-1 cursor-default items-end justify-center rounded-[2px] outline-offset-2 focus-visible:outline-2 focus-visible:outline-white"
                >
                  <span
                    aria-hidden
                    className={cn(
                      "block w-full max-w-[14px] rounded-[2px]",
                      day.isToday ? "bg-white" : day.count ? "bg-navy-line" : "bg-white/20",
                    )}
                    style={{ height }}
                  />
                </span>
              </SimpleTooltip>
            );
          })}
        </div>
        <div className="num mt-1 flex justify-between text-11 text-white/70">
          <span>{first?.label}</span>
          <span>今天</span>
        </div>
      </div>
    </section>
  );
}

function Stat({
  label,
  value,
  unit,
  note,
  last = false,
}: {
  label: string;
  value: string;
  unit: string;
  note?: ReactNode;
  last?: boolean;
}) {
  return (
    <div className={cn("flex min-w-[96px] flex-col pr-s5", !last && "mr-s5 border-r border-white/20")}>
      <dt className="text-11 text-white/70">{label}</dt>
      <dd className="mt-0.5 flex items-baseline gap-1">
        <span className="num text-[30px] leading-none font-bold">{value}</span>
        <span className="text-12 text-white/80">{unit}</span>
      </dd>
      {note ? <dd className="num mt-1 text-11 whitespace-nowrap text-white/70">{note}</dd> : null}
    </div>
  );
}
