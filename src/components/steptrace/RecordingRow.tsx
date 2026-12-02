import * as React from "react";
import { Download, Play, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { IconButton } from "@/components/ui/icon-button";
import { Chip } from "./Chip";

type RecordingRowProps = {
  name: string;
  /** 匯入的錄製加「匯入」標籤 */
  imported?: boolean;
  /** 額外的警告標籤，例如「版本不同」 */
  warning?: string;
  /** 已格式化的時間，例如「今天 16:40」 */
  timeLabel: string;
  /** 已格式化的長度，例如「2 分 31 秒」 */
  durationLabel: string;
  /** 小字最後加上網域（藍色），side panel「全部」頁籤用（任務 19） */
  host?: string;
  onReplay?: () => void;
  onDownload?: () => void;
  /** 只回呼，不自己確認；確認對話框由呼叫端開（可用 ConfirmDeleteDialog） */
  onDelete?: () => void;
  className?: string;
} & Omit<React.ComponentProps<"li">, "children">;

/** 最近的錄製一列：名稱（可加匯入、警告標籤）、時間 · 長度，右側回放、下載、刪除。放在 <RecordingList> 裡。 */
export function RecordingRow({
  name,
  imported,
  warning,
  timeLabel,
  durationLabel,
  host,
  onReplay,
  onDownload,
  onDelete,
  className,
  ...props
}: RecordingRowProps) {
  return (
    <li
      className={cn(
        "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-s2 border-t border-ground py-s2 pr-s2 pl-s3 first:border-t-0",
        className,
      )}
      {...props}
    >
      <p className="flex min-w-0 items-center gap-1.5 font-medium">
        <span className="truncate">{name}</span>
        {imported ? <Chip tone="import">匯入</Chip> : null}
        {warning ? <Chip tone="warn">{warning}</Chip> : null}
      </p>
      <div className="row-span-2 flex">
        {onReplay ? (
          <IconButton label={`回放「${name}」`} onClick={onReplay}>
            <Play aria-hidden />
          </IconButton>
        ) : null}
        {onDownload ? (
          <IconButton label={`下載「${name}」`} onClick={onDownload}>
            <Download aria-hidden />
          </IconButton>
        ) : null}
        {onDelete ? (
          <IconButton label={`刪除「${name}」`} tone="danger" onClick={onDelete}>
            <Trash2 aria-hidden />
          </IconButton>
        ) : null}
      </div>
      <p className="num min-w-0 truncate text-11 text-text-3">
        {timeLabel} · {durationLabel}
        {host ? (
          <>
            {" · "}
            <span className="text-navy" data-slot="row-host">
              {host}
            </span>
          </>
        ) : null}
      </p>
    </li>
  );
}

/** 清單卡：白紙、1px 邊框、8px 圓角，列與列之間用冷灰細線分隔 */
export function RecordingList({ className, ...props }: React.ComponentProps<"ul">) {
  return <ul className={cn("rounded-card border border-line bg-paper", className)} {...props} />;
}
