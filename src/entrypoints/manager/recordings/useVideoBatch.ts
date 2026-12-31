import { useCallback, useRef, useState } from "react";
import type { eventWithTime, RecordingMeta } from "@/lib/recording";
import { isPlayable } from "@/lib/replay";
import { readEvents } from "@/lib/storage";
import {
  downloadBlob,
  openVideoSession,
  runVideoBatch,
  VideoCancelledError,
  videoFileName,
  type VideoBatchOutcome,
  type VideoOptions,
  type VideoResult,
  type VideoSession,
} from "@/lib/transfer";
import type { ReplayPlayerHandle } from "../replay/ReplayPlayer";

/** 正在輸出的那一段 */
export interface VideoBatchRun {
  items: readonly RecordingMeta[];
  index: number;
  options: VideoOptions;
  /** 讀取中是 null */
  events: eventWithTime[] | null;
  onReady: () => void;
  onLoadError: (error: Error) => void;
}

export interface VideoBatch {
  run: VideoBatchRun | null;
  /** 上一批的結果；開始新的一批時清掉 */
  outcome: { result: VideoBatchOutcome; options: VideoOptions } | null;
  clearOutcome: () => void;
  /** 給 ReplayPlayer 的 ref */
  setPlayer: (player: ReplayPlayerHandle | null) => void;
  /** 要在使用者的點擊裡直接呼叫（Chrome 要詢問分享）；不能分享時 reject，使用者拒絕分享時不做事 */
  start: (items: readonly RecordingMeta[], options: VideoOptions) => Promise<void>;
  skip: () => void;
  cancelAll: () => void;
}

const noop = () => {};

/** 批量輸出影片（任務 23）：同意分享一次，一段一段放進播放器錄下來並下載。 */
export function useVideoBatch(): VideoBatch {
  const [run, setRun] = useState<VideoBatchRun | null>(null);
  const [outcome, setOutcome] = useState<VideoBatch["outcome"]>(null);
  const playerRef = useRef<ReplayPlayerHandle | null>(null);
  const setPlayer = useCallback((player: ReplayPlayerHandle | null) => {
    playerRef.current = player;
  }, []);
  const running = useRef(false);
  const cancelled = useRef(false);
  const interrupt = useRef<() => void>(noop);

  const exportOne = async (
    session: VideoSession,
    items: readonly RecordingMeta[],
    index: number,
    options: VideoOptions,
  ): Promise<VideoResult> => {
    const meta = items[index]!;
    const stopped = new Promise<never>((_, reject) => {
      interrupt.current = () => {
        reject(new VideoCancelledError());
        playerRef.current?.cancelExport();
      };
    });
    const interrupted = Promise.race([stopped, session.failed]);
    interrupted.catch(noop);

    const step = { items, index, options, onReady: noop, onLoadError: noop };
    setRun({ ...step, events: null });
    const events = await Promise.race([readEvents(meta.id), interrupted]);
    if (!isPlayable(events)) throw new Error("這段錄製沒有內容可以播放");
    const ready = new Promise<void>((resolve, reject) => {
      setRun({ ...step, events, onReady: resolve, onLoadError: reject });
    });
    await Promise.race([ready, interrupted]);
    const player = playerRef.current;
    if (!player) throw new Error("播放器還沒準備好");
    // 之後的略過、取消、停止分享由播放器處理，等它收拾完才換下一段
    return await player.exportVideo(options, session);
  };

  const start = async (items: readonly RecordingMeta[], options: VideoOptions) => {
    if (running.current || items.length === 0) return;
    running.current = true;
    cancelled.current = false;
    let session: VideoSession | null = null;
    try {
      session = await openVideoSession(options.quality);
      const opened = session;
      setOutcome(null);
      const result = await runVideoBatch({
        items,
        exportOne: (_, index) => exportOne(opened, items, index, options),
        save: (meta, video) => downloadBlob(video.blob, videoFileName(meta, video.mime)),
        isCancelled: () => cancelled.current,
      });
      setOutcome({ result, options });
    } catch (error) {
      if (!(error instanceof VideoCancelledError)) throw error;
    } finally {
      session?.close();
      interrupt.current = noop;
      running.current = false;
      setRun(null);
    }
  };

  return {
    run,
    outcome,
    clearOutcome: () => setOutcome(null),
    setPlayer,
    start,
    skip: () => interrupt.current(),
    cancelAll: () => {
      cancelled.current = true;
      interrupt.current();
    },
  };
}
