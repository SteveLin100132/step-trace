import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { CheckboxField } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { formatDuration } from "@/lib/recording";
import { DEFAULT_VIDEO_OPTIONS, videoEstimateMs, type VideoOptions } from "@/lib/transfer";

const QUALITY_ITEMS = [
  { value: "standard", label: "標準 1080p" },
  { value: "high", label: "高畫質" },
] as const;
const SPEED_ITEMS = [
  { value: "1", label: "1×" },
  { value: "2", label: "2×" },
] as const;

/** 遮罩提醒（單段）；遮罩所有輸入時不用提醒。undefined＝錄製檔沒有寫 */
export function maskWarning(maskInputs: boolean | undefined): string | null {
  if (maskInputs === true) return null;
  return maskInputs === false
    ? "這段錄製只遮罩密碼，影片會直接看到其他輸入的內容。"
    : "看不出這段錄製有沒有遮罩輸入，影片可能會直接看到輸入的內容。";
}

/** 輸出影片的設定（任務 22 單段、任務 23 批量）。每次打開都從預設值開始。 */
export function ExportVideoDialog({ open, onOpenChange, ...form }: { open: boolean; onOpenChange: (open: boolean) => void } & FormProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <ExportVideoForm {...form} onCancel={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

type FormProps = {
  /** 幾段；大於 1 時說明會一段一段錄 */
  count?: number;
  /** 全部加起來的錄製時間 */
  durationMs: number;
  /** 遮罩提醒；沒有就不顯示 */
  warning?: ReactNode;
  /** 直接在點擊裡呼叫（Chrome 要求分享視窗由使用者的點擊觸發） */
  onStart: (options: VideoOptions) => void;
};

function ExportVideoForm({ count = 1, durationMs, warning, onStart, onCancel }: FormProps & { onCancel: () => void }) {
  const [options, setOptions] = useState<VideoOptions>(DEFAULT_VIDEO_OPTIONS);
  const patch = (next: Partial<VideoOptions>) => setOptions((prev) => ({ ...prev, ...next }));
  return (
    <>
      <DialogTitle>{count > 1 ? `輸出 ${count} 段影片` : "輸出影片"}</DialogTitle>
      <DialogDescription>
        {count > 1 ? "會一段一段播放並錄下來，每段下載成一個檔案。" : "把這段回放錄成影片給人看。"}
        影片不能再匯入 StepTrace，錄製檔請另外下載。
      </DialogDescription>
      <div className="mt-s4 grid gap-s3 text-13">
        <div className="flex items-center justify-between gap-s3">
          <span>畫質</span>
          <SegmentedControl
            aria-label="畫質"
            options={QUALITY_ITEMS}
            value={options.quality}
            onValueChange={(quality) => patch({ quality })}
          />
        </div>
        <div className="flex items-center justify-between gap-s3">
          <span>影片速度</span>
          <SegmentedControl
            aria-label="影片速度"
            numeric
            options={SPEED_ITEMS}
            value={options.speed === 2 ? "2" : "1"}
            onValueChange={(value) => patch({ speed: value === "2" ? 2 : 1 })}
          />
        </div>
        <CheckboxField
          label="略過閒置"
          checked={options.skipInactive}
          onCheckedChange={(checked) => patch({ skipInactive: checked === true })}
        />
        <CheckboxField
          label="顯示事件提示"
          checked={options.toasts}
          onCheckedChange={(checked) => patch({ toasts: checked === true })}
        />
      </div>
      <div className="mt-s4 grid gap-1 rounded-control bg-paper-sunken px-s3 py-s2 text-12 text-text-2">
        <p>
          最多約需 <b className="num">{formatDuration(videoEstimateMs(durationMs, options.speed))}</b>
          ，期間這個視窗不能做別的事，也請不要縮小或關閉。
        </p>
        <p>接著 Chrome 會詢問要不要分享，請選擇 StepTrace 這個分頁。{count > 1 ? "只需要同意一次。" : null}</p>
      </div>
      {warning ? (
        <div className="mt-s2 rounded-control bg-warning-soft px-s3 py-s2 text-12 text-warning-ink">{warning}</div>
      ) : null}
      <DialogFooter>
        <Button onClick={onCancel}>取消</Button>
        <Button variant="primary" onClick={() => onStart(options)}>
          開始輸出
        </Button>
      </DialogFooter>
    </>
  );
}
