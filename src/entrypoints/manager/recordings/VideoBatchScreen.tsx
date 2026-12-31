import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Clapperboard } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatDuration, type RecordingMeta } from "@/lib/recording";
import { fileInfoOf, percentOf } from "@/lib/replay";
import { readEvents } from "@/lib/storage";
import { batchProgress, type VideoOptions } from "@/lib/transfer";
import { ExportVideoDialog } from "../replay/ExportVideoDialog";
import { ReplayPlayer } from "../replay/ReplayPlayer";
import type { VideoBatch, VideoBatchRun } from "./useVideoBatch";

/**
 * 批量輸出時蓋滿整個視窗的畫面（任務 23）：上面是正在錄的回放，下面是整批的進度。
 * 清單留在底下不動，結束後勾選、篩選、捲動位置都還在。
 */
export function VideoBatchScreen({ batch }: { batch: VideoBatch }) {
  const { run, setPlayer, skip, cancelAll } = batch;
  return run
    ? createPortal(<Screen run={run} setPlayer={setPlayer} onSkip={skip} onCancel={cancelAll} />, document.body)
    : null;
}

function Screen({
  run,
  setPlayer,
  onSkip,
  onCancel,
}: {
  run: VideoBatchRun;
  setPlayer: VideoBatch["setPlayer"];
  onSkip: () => void;
  onCancel: () => void;
}) {
  const { items, index, events, options } = run;
  const meta = items[index]!;
  const [position, setPosition] = useState({ index, time: 0 });
  const time = position.index === index ? position.time : 0;
  const { shown, total } = batchProgress(items, index, time);
  const screen = useRef<HTMLDivElement>(null);

  // 底下的清單不能操作；結束後焦點回到原本的地方
  useEffect(() => {
    const root = document.getElementById("root");
    const before = document.activeElement;
    root?.setAttribute("inert", "");
    screen.current?.focus();
    return () => {
      root?.removeAttribute("inert");
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);

  return (
    <div
      ref={screen}
      role="dialog"
      aria-modal="true"
      aria-label="輸出影片"
      tabIndex={-1}
      data-testid="video-batch"
      className="fixed inset-0 z-40 grid grid-rows-[minmax(0,1fr)_auto] bg-ground outline-none"
    >
      {events ? (
        <ReplayPlayer
          key={`${index}-${meta.id}`}
          ref={setPlayer}
          events={events}
          marks={[]}
          autoPlay={false}
          hideControls
          onTimeChange={(ms) => setPosition({ index, time: ms })}
          onReady={run.onReady}
          onLoadError={run.onLoadError}
        />
      ) : (
        <div className="grid min-h-0 p-s5">
          <p className="grid place-items-center rounded-card bg-board text-13 text-text-on-board-2">讀取錄製內容中…</p>
        </div>
      )}
      <div className="px-s5 pb-s5">
        <div className="grid gap-s2 rounded-card border border-line bg-paper px-s4 py-s3 text-13" data-testid="batch-bar">
          <div className="flex items-center gap-s3">
            <Clapperboard className="size-4 shrink-0 text-navy" strokeWidth={1.75} aria-hidden />
            <p role="status" className="min-w-0 flex-1 truncate font-medium">
              <span className="num">
                第 {index + 1}／{items.length} 段
              </span>{" "}
              · {meta.name}
            </p>
            <span className="num shrink-0 text-12 text-text-3">
              全部剩約 {formatDuration((total - shown) / options.speed)}
            </span>
            {items.length > 1 ? <Button onClick={onSkip}>略過這段</Button> : null}
            <Button onClick={onCancel}>{items.length > 1 ? "全部取消" : "取消"}</Button>
          </div>
          <div
            role="progressbar"
            aria-label="全部進度"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(percentOf(shown, total))}
            className="h-1 overflow-hidden rounded-[2px] bg-line"
          >
            <span className="block h-full bg-navy" style={{ width: `${percentOf(shown, total)}%` }} />
          </div>
          <p className="text-12 text-text-3">每完成一段就會下載。請不要縮小或關閉視窗。</p>
        </div>
      </div>
    </div>
  );
}

/** 勾選後輸出影片的設定；打開時檢查哪幾段沒有遮罩輸入 */
export function VideoBatchDialog({
  items,
  onClose,
  onStart,
}: {
  /** null＝關閉 */
  items: readonly RecordingMeta[] | null;
  onClose: () => void;
  onStart: (items: readonly RecordingMeta[], options: VideoOptions) => void;
}) {
  const [checked, setChecked] = useState<{ items: readonly RecordingMeta[]; unmasked: string[] } | null>(null);
  useEffect(() => {
    if (!items) return;
    let active = true;
    const check = async () => {
      const unmasked: string[] = [];
      // 一段一段讀，不要同時把很多段放進記憶體
      for (const meta of items) {
        if (!active) return;
        // 讀不到就當成沒有遮罩，寧可多提醒
        const masked = await readEvents(meta.id).then(
          (events) => fileInfoOf(events).maskInputs === true,
          () => false,
        );
        if (!masked) unmasked.push(meta.name);
      }
      if (active) setChecked({ items, unmasked });
    };
    void check();
    return () => {
      active = false;
    };
  }, [items]);

  const unmasked = checked?.items === items ? checked.unmasked : null;
  return (
    <ExportVideoDialog
      open={items !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      count={items?.length}
      durationMs={items?.reduce((ms, meta) => ms + meta.durationMs, 0) ?? 0}
      warning={
        !items ? null : unmasked === null ? (
          "正在檢查有沒有遮罩輸入…"
        ) : unmasked.length > 0 ? (
          <>
            有 <span className="num">{unmasked.length}</span> 段沒有遮罩所有輸入，或看不出有沒有遮罩，影片可能會直接看到輸入的內容：
            {unmasked.slice(0, 3).join("、")}
            {unmasked.length > 3 ? " 等" : ""}
          </>
        ) : null
      }
      onStart={(options) => items && onStart(items, options)}
    />
  );
}
