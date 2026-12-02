import { useEffect, useState } from "react";
import type { RecorderState } from "@/lib/background/client";
import type { CurrentRecording, eventWithTime, RecordingMeta } from "@/lib/recording";
import { getCurrentRecording, readEvents, readMeta } from "@/lib/storage";

export type ReplaySource =
  | { status: "loading" }
  | { status: "missing" }
  | { status: "error"; message: string }
  | {
      status: "ready";
      events: eventWithTime[];
      /** 已存進清單的錄製；錄製中的那段沒有 */
      meta?: RecordingMeta;
      /** 錄製中的那段（回放時已暫停） */
      live?: CurrentRecording;
    };

/** 暫停錄製一直沒有回應（例如 service worker 出錯）時，最多等這麼久就改看 storage 的錄製狀態 */
const PAUSE_WAIT_MS = 5000;

/** undefined＝還不知道，null＝不是 */
type Maybe<T> = T | null | undefined;

/**
 * 讀回放要用的資料。
 *
 * - 清單裡有這段：直接讀中繼資料和事件。
 * - 清單裡沒有：可能是錄製中的那段。等 `useReplayRecordingPause` 暫停完（回傳的狀態），
 *   `state.recording.id` 相同時事件已全部寫進 IndexedDB，再讀事件。暫停一直沒回應時，改看 storage 的錄製狀態。
 * - 兩邊都不是：找不到（可能已被刪除）。
 */
export function useReplaySource(recordingId: string, recorder: RecorderState | null): ReplaySource {
  const [meta, setMeta] = useState<Maybe<RecordingMeta>>(undefined);
  const [fallbackLive, setFallbackLive] = useState<Maybe<CurrentRecording>>(undefined);
  const [loaded, setLoaded] = useState<Extract<ReplaySource, { status: "ready" }> | null>(null);
  const [error, setError] = useState<string | null>(null);

  // 1. 清單裡有沒有這段；暫停一直沒回應時改看 storage
  useEffect(() => {
    let active = true;
    readMeta(recordingId).then(
      (found) => active && setMeta(found ?? null),
      (reason: unknown) => active && setError(messageOf(reason)),
    );
    const timer = window.setTimeout(() => {
      getCurrentRecording().then(
        (current) => active && setFallbackLive(current?.id === recordingId ? current : null),
        () => active && setFallbackLive(null),
      );
    }, PAUSE_WAIT_MS);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [recordingId]);

  // 2. 是不是錄製中的那段
  const recorderLive: Maybe<CurrentRecording> =
    recorder === null ? undefined : recorder.recording?.id === recordingId ? recorder.recording : null;
  const live: Maybe<CurrentRecording> = recorderLive !== undefined ? recorderLive : fallbackLive;
  const liveKey = live ? live.id : live;

  // 3. 知道是哪一種之後讀事件（只讀一次：之後錄製狀態再變也不重讀）
  const target = meta ? "meta" : meta === null && live ? "live" : null;
  useEffect(() => {
    if (!target || loaded) return;
    let active = true;
    readEvents(recordingId).then(
      (events) =>
        active && setLoaded({ status: "ready", events, ...(target === "meta" ? { meta: meta! } : { live: live! }) }),
      (reason: unknown) => active && setError(messageOf(reason)),
    );
    return () => {
      active = false;
    };
    // live／meta 物件會隨錄製狀態換新，只看種類與 id
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recordingId, target, liveKey, loaded]);

  if (error) return { status: "error", message: error };
  if (loaded) return loaded;
  if (meta === null && live === null) return { status: "missing" };
  return { status: "loading" };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
