import * as React from "react";
import { CircleAlert, CircleCheck, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

const tones = {
  warn: { box: "bg-warning-soft text-warning-ink", Icon: TriangleAlert },
  success: { box: "bg-success-soft text-success-ink", Icon: CircleCheck },
  error: { box: "bg-danger-soft text-danger-ink", Icon: CircleAlert },
} as const;

type NoticeProps = {
  tone: keyof typeof tones;
  /** 換掉預設圖示，例如容量提醒用 HardDrive */
  icon?: React.ReactNode;
  children: React.ReactNode;
  /** 可展開的細節，一行一筆 */
  details?: React.ReactNode[];
  /** 細節預設展開 */
  defaultExpanded?: boolean;
  /** 文字後面的動作，例如「知道了」 */
  action?: { label: string; onClick: () => void };
  /** 第二個動作，例如「仍要下載」 */
  secondaryAction?: { label: string; onClick: () => void };
  className?: string;
};

/**
 * 提示列：6px 圓角、12px 字，警告／成功／錯誤三色淺底配墨字，一定有圖示和文字（不只靠顏色）。
 * error 用 role="alert"，其他用 role="status"。
 */
export function Notice({ tone, icon, children, details, defaultExpanded = false, action, secondaryAction, className }: NoticeProps) {
  const [expanded, setExpanded] = React.useState(defaultExpanded);
  const detailsId = React.useId();
  const { box, Icon } = tones[tone];
  const linkClass =
    "cursor-pointer border-0 bg-transparent p-0 font-medium text-inherit underline underline-offset-3";
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-s2 rounded-control px-s3 py-s2 text-12 [&_b]:font-bold",
        "[&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:stroke-[1.75]",
        box,
        className,
      )}
    >
      {icon ?? <Icon aria-hidden />}
      <span className="min-w-0">
        {children}
        {details?.length ? (
          <>
            {" "}
            <button
              type="button"
              className={linkClass}
              aria-expanded={expanded}
              aria-controls={detailsId}
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? "收起" : "看細節"}
            </button>
          </>
        ) : null}
        {action ? (
          <>
            {" "}
            <button type="button" className={linkClass} onClick={action.onClick}>
              {action.label}
            </button>
          </>
        ) : null}
        {secondaryAction ? (
          <>
            {" "}
            <button type="button" className={cn(linkClass, "ml-s2")} onClick={secondaryAction.onClick}>
              {secondaryAction.label}
            </button>
          </>
        ) : null}
        {details?.length ? (
          <span id={detailsId} hidden={!expanded} className="mt-1.5 grid gap-0.5 text-11">
            {details.map((d, i) => (
              <span key={i} className="block">
                {d}
              </span>
            ))}
          </span>
        ) : null}
      </span>
    </div>
  );
}
