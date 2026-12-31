import type { RecordingMeta } from "@/lib/recording";
import { VideoCancelledError, VideoShareStoppedError, type VideoResult } from "./video";

/** 批量輸出影片（任務 23）：同意分享一次，一段接一段錄，每完成一段就先下載。 */

export interface VideoBatchFailure {
  meta: RecordingMeta;
  reason: string;
}

export interface VideoBatchOutcome {
  /** 已下載 */
  done: RecordingMeta[];
  /** 沒有完成，可以重試 */
  failed: VideoBatchFailure[];
  /** 使用者按了「略過這段」 */
  skipped: RecordingMeta[];
  /** 使用者按了「全部取消」 */
  cancelled: boolean;
}

/**
 * 依序輸出每一段。一段失敗或略過都接著做下一段；分享被停止時，剩下的全部算沒完成。
 * `exportOne` 被略過或取消時要 reject `VideoCancelledError`，再由 `isCancelled` 分辨是哪一種。
 */
export async function runVideoBatch(init: {
  items: readonly RecordingMeta[];
  exportOne: (meta: RecordingMeta, index: number) => Promise<VideoResult>;
  save: (meta: RecordingMeta, result: VideoResult) => void;
  isCancelled: () => boolean;
}): Promise<VideoBatchOutcome> {
  const { items, exportOne, save, isCancelled } = init;
  const outcome: VideoBatchOutcome = { done: [], failed: [], skipped: [], cancelled: false };
  for (const [index, meta] of items.entries()) {
    if (isCancelled()) break;
    try {
      const result = await exportOne(meta, index);
      if (result.missingMs > 0) {
        outcome.failed.push({ meta, reason: `影片不完整，少了約 ${(result.missingMs / 1000).toFixed(1)} 秒` });
        continue;
      }
      save(meta, result);
      outcome.done.push(meta);
    } catch (error) {
      if (error instanceof VideoCancelledError) {
        if (!isCancelled()) outcome.skipped.push(meta);
        continue;
      }
      console.warn("[StepTrace] 輸出影片失敗", meta.id, error);
      if (error instanceof VideoShareStoppedError) {
        for (const rest of items.slice(index)) outcome.failed.push({ meta: rest, reason: "分頁的分享被停止" });
        break;
      }
      outcome.failed.push({ meta, reason: error instanceof Error ? error.message : String(error) });
    }
  }
  outcome.cancelled = isCancelled();
  return outcome;
}

/** 整批的進度（錄製時間，毫秒）：做完的加上目前這段播到哪 */
export function batchProgress(items: readonly RecordingMeta[], index: number, timeMs: number): { shown: number; total: number } {
  const sum = (list: readonly RecordingMeta[]) => list.reduce((ms, meta) => ms + Math.max(0, meta.durationMs), 0);
  const current = Math.min(Math.max(0, timeMs), items[index]?.durationMs ?? 0);
  return { shown: sum(items.slice(0, index)) + current, total: sum(items) };
}

/** 結束後的一句話 */
export function batchOutcomeText(outcome: VideoBatchOutcome): string {
  const parts = [outcome.done.length > 0 ? `已下載 ${outcome.done.length} 段影片` : "沒有下載影片"];
  if (outcome.skipped.length > 0) parts.push(`略過 ${outcome.skipped.length} 段`);
  if (outcome.failed.length > 0) parts.push(`${outcome.failed.length} 段沒有完成`);
  return (outcome.cancelled ? "已取消輸出，" : "") + parts.join("，");
}
