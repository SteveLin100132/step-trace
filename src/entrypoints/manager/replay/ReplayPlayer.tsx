import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import type RRWebPlayer from "rrweb-player";
import { EventMark, formatClock, type CheckpointItem } from "@/components/steptrace";
import { compressPauses, type eventWithTime } from "@/lib/recording";
import {
  frameBoxIn,
  MARKER_TAG_COLORS,
  playerSizeOf,
  pushToast,
  normalizeSpeed,
  REPLAY_STYLE_RULES,
  SPEED_OPTIONS,
  TOAST_DURATION_MS,
  toastOf,
  type Box,
  type ReplaySpeed,
  type ReplayToast,
} from "@/lib/replay";
import {
  openVideoSession,
  VideoCancelledError,
  videoStartMs,
  type VideoOptions,
  type VideoResult,
  type VideoSession,
} from "@/lib/transfer";
import { ControlBar } from "./ControlBar";
import { ExportBar } from "./ExportBar";
import "./replay.css";

/** rrweb-player 是 Svelte 元件：執行期有 $set／$destroy，型別定義沒有列出來 */
type PlayerInstance = RRWebPlayer & {
  $set: (props: Record<string, unknown>) => void;
  $destroy: () => void;
};

export type ReplayPlayerHandle = {
  /** 跳到某個時間（毫秒）；`play` 省略時維持目前的播放／暫停 */
  seek: (ms: number, play?: boolean) => void;
  /** 目前的播放位置（毫秒）；「改在網頁上播」從這裡接著播 */
  currentTime: () => number;
  /** 目前的播放速度；「改在網頁上播」時帶過去 */
  speed: () => ReplaySpeed;
  /** 暫停（改在網頁上播時） */
  pause: () => void;
  /**
   * 從頭播一遍並錄成影片（任務 22）。要在使用者的點擊裡直接呼叫。
   * 取消時 reject `VideoCancelledError`；結束後（不管成功失敗）回到原本的時間、速度與略過閒置。
   * 給了 `session`（批量輸出，任務 23）就用它，不再詢問分享，結束後也不關掉。
   */
  exportVideo: (options: VideoOptions, session?: VideoSession) => Promise<VideoResult>;
  /** 取消正在輸出的影片；沒有在輸出時不做事 */
  cancelExport: () => void;
};

type ReplayPlayerProps = {
  events: eventWithTime[];
  /** 一開始（以及之後改變時）跳到的時間；路由的 `?t=` */
  startAt?: number;
  /** 一開始（以及之後改變時）的播放速度；路由的 `?speed=`（從網頁上回放切過來時帶著） */
  initialSpeed?: number;
  /** 進度條色點 */
  marks: readonly CheckpointItem[];
  /** 播放位置改變時（每一格畫面都會呼叫，呼叫端只在需要時更新 state） */
  onTimeChange?: (ms: number) => void;
  /** 載入後直接播放（預設）；批量輸出自己控制播放 */
  autoPlay?: boolean;
  /** 不顯示控制列與輸出進度（批量輸出有自己的進度列） */
  hideControls?: boolean;
  /** 播放器準備好可以播放時 */
  onReady?: () => void;
  /** 播放器載入失敗時 */
  onLoadError?: (error: Error) => void;
  ref?: Ref<ReplayPlayerHandle>;
};

/** 舞台內距：錄到的畫面和墨色舞台邊緣之間留一點空間 */
const STAGE_PADDING = 16;
/** 提示和錄到的畫面邊緣的距離 */
const TOAST_INSET = 12;
/** 播完後多錄一點，最後一格才會完整 */
const EXPORT_TAIL_MS = 300;

const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

type LoadState = { status: "loading" } | { status: "ready" } | { status: "error"; message: string };

/**
 * rrweb-player 播放器。內建控制列藏起來（showController: false），改用步跡的 ControlBar，
 * 播放、暫停、跳轉、速度、略過閒置都透過 rrweb-player 的 API（它的控制器即使隱藏也照常運作）。
 *
 * - 依舞台大小等比縮放（width／height 給舞台大小，播放器自己算縮放）；舞台大小改變時重算。
 * - 點擊漣漪的樣式在 replay.css（游標畫在 iframe 外面，insertStyleRules 管不到）。
 * - 事件提示：播到角色、情境、動作、重設時，在錄到的畫面右上角顯示 3 秒，最多 3 則；跳轉時重播的舊事件不提示。
 */
export function ReplayPlayer({
  events,
  startAt,
  initialSpeed,
  marks,
  onTimeChange,
  autoPlay = true,
  hideControls = false,
  onReady,
  onLoadError,
  ref,
}: ReplayPlayerProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<PlayerInstance | null>(null);
  const startAtRef = useRef(startAt);
  const onTimeRef = useRef(onTimeChange);
  const clearToastsRef = useRef<() => void>(() => {});
  const timeRef = useRef(startAt ?? 0);
  /** 建立播放器後要不要直接播放：第一次直接播；事件換了（編輯錄製後）重新載入時停在原本的時間點 */
  const autoPlayRef = useRef(autoPlay);
  const onReadyRef = useRef(onReady);
  const onLoadErrorRef = useRef(onLoadError);

  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  const [time, setTime] = useState(startAt ?? 0);
  const [total, setTotal] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<ReplaySpeed>(() => normalizeSpeed(initialSpeed));
  const speedRef = useRef(speed);
  const [skipInactive, setSkipInactive] = useState(true);
  const [toasts, setToasts] = useState<ReplayToast[]>([]);
  const [frame, setFrame] = useState<Box | null>(null);
  /** 輸出影片中；速度是影片的速度（只用來算剩多久） */
  const [exporting, setExporting] = useState<{ speed: number } | null>(null);
  const showToastsRef = useRef(true);
  const cancelExportRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    onTimeRef.current = onTimeChange;
    onReadyRef.current = onReady;
    onLoadErrorRef.current = onLoadError;
  }, [onTimeChange, onReady, onLoadError]);

  // 建立播放器（events 換了就重建）
  useEffect(() => {
    const stage = stageRef.current;
    const mount = mountRef.current;
    const first = events[0];
    if (!stage || !mount || !first) return;

    let cancelled = false;
    let observer: ResizeObserver | undefined;
    let frameRequest = 0;
    let toastId = 0;
    const timers = new Set<number>();

    const showToast = (toast: Omit<ReplayToast, "id">) => {
      const id = ++toastId;
      setToasts((prev) => pushToast(prev, { ...toast, id }));
      const timer = window.setTimeout(() => {
        timers.delete(timer);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, TOAST_DURATION_MS);
      timers.add(timer);
    };
    clearToastsRef.current = () => setToasts([]);

    // 播放器只在回放時用到，延遲載入（清單畫面不用下載 rrweb）
    Promise.all([import("rrweb-player"), import("rrweb-player/dist/style.css")])
      .then(([{ default: Player }]) => {
        if (cancelled) return;
        const player = new Player({
          target: mount,
          props: {
            // 任務 21：跳過暫停區間；計時點、事件提示、跳轉都用同一個時間軸（toMarkers 也會平移）
            events: compressPauses(events),
            ...playerSizeOf(stage.clientWidth, stage.clientHeight, STAGE_PADDING),
            autoPlay: false,
            showController: false,
            skipInactive: true,
            speedOption: [...SPEED_OPTIONS],
            speed: speedRef.current,
            tags: MARKER_TAG_COLORS,
            insertStyleRules: REPLAY_STYLE_RULES,
          },
        }) as PlayerInstance;
        playerRef.current = player;
        const replayer = player.getReplayer();

        const measureFrame = () => {
          cancelAnimationFrame(frameRequest);
          frameRequest = requestAnimationFrame(() => {
            const iframe = replayer.iframe;
            if (!iframe || !stage.isConnected) return;
            setFrame(frameBoxIn(stage.getBoundingClientRect(), iframe.getBoundingClientRect()));
          });
        };

        player.addEventListener("ui-update-current-time", (detail) => {
          const ms = (detail as { payload: number }).payload;
          timeRef.current = ms;
          setTime(ms);
          onTimeRef.current?.(ms);
        });
        player.addEventListener("ui-update-player-state", (detail) => {
          setPlaying((detail as { payload: string }).payload === "playing");
        });
        player.addEventListener("event-cast", (event) => {
          const toast = toastOf(event as eventWithTime, first.timestamp, replayer.getCurrentTime());
          if (toast && showToastsRef.current) showToast(toast);
        });
        // 錄到的畫面換了大小（換頁、視窗縮放）時，播放器會重算縮放，提示的位置也跟著重算
        replayer.on("resize", measureFrame);
        replayer.on("fullsnapshot-rebuilded", measureFrame);

        observer = new ResizeObserver(() => {
          player.$set(playerSizeOf(stage.clientWidth, stage.clientHeight, STAGE_PADDING));
          player.triggerResize();
          measureFrame();
        });
        observer.observe(stage);

        setTotal(player.getMetaData().totalTime);
        setLoad({ status: "ready" });
        measureFrame();
        // 直接開始播放；從計時點進來時從那個時間開始
        player.goto(startAtRef.current ?? 0, autoPlayRef.current);
        onReadyRef.current?.();
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error("[StepTrace] 播放器載入失敗", error);
        setLoad({ status: "error", message: error instanceof Error ? error.message : String(error) });
        onLoadErrorRef.current?.(error instanceof Error ? error : new Error(String(error)));
      });

    return () => {
      cancelled = true;
      cancelExportRef.current?.();
      // 播放器已經建好、事件換了時，新的播放器從目前的時間點開始、不自動播放
      if (playerRef.current) {
        startAtRef.current = timeRef.current;
        autoPlayRef.current = false;
      }
      observer?.disconnect();
      cancelAnimationFrame(frameRequest);
      timers.forEach((timer) => window.clearTimeout(timer));
      setToasts([]);
      try {
        playerRef.current?.$destroy();
      } catch (error) {
        console.warn("[StepTrace] 關閉播放器時出錯", error);
      }
      playerRef.current = null;
      mount.replaceChildren();
    };
  }, [events]);

  const seek = (ms: number, play?: boolean) => {
    const player = playerRef.current;
    if (!player) {
      startAtRef.current = ms;
      return;
    }
    // 跳轉時清掉舊位置的提示；跳轉點附近的事件會重新提示
    clearToastsRef.current();
    timeRef.current = ms;
    setTime(ms);
    onTimeRef.current?.(ms);
    player.goto(ms, play);
  };

  const exportVideo = async (options: VideoOptions, shared?: VideoSession): Promise<VideoResult> => {
    const player = playerRef.current;
    const element = mountRef.current?.querySelector(".replayer-wrapper");
    if (!player || !element) throw new Error("播放器還沒準備好");
    if (cancelExportRef.current) throw new Error("正在輸出影片");
    let cancel: () => void = () => {};
    const cancelled = new Promise<never>((_, reject) => {
      cancel = () => reject(new VideoCancelledError());
    });
    cancelled.catch(() => undefined);
    cancelExportRef.current = cancel;

    const before = { time: timeRef.current, speed: speedRef.current };
    const skipChanged = options.skipInactive !== skipInactive;
    let session: VideoSession | null = null;
    let started = false;
    try {
      if (playing) player.toggle();
      // 分享視窗要由點擊觸發，前面不能有 await
      session = shared ?? (await openVideoSession(options.quality));
      const interrupted = Promise.race([cancelled, session.failed]);
      interrupted.catch(() => undefined);

      started = true;
      setExporting({ speed: options.speed });
      showToastsRef.current = options.toasts;
      if (skipChanged) player.toggleSkipInactive();
      player.setSpeed(options.speed);
      // 先回到開頭再等畫面穩定，影片才不會閃到原本的畫面
      const startMs = videoStartMs(events);
      seek(startMs, false);
      const clip = await Promise.race([session.prepare(element), interrupted]);

      const finished = new Promise<void>((resolve) => {
        const replayer = player.getReplayer();
        const onFinish = () => {
          replayer.off("finish", onFinish);
          resolve();
        };
        replayer.on("finish", onFinish);
      });
      clip.start();
      player.goto(startMs, true);
      await Promise.race([finished, interrupted]);
      await Promise.race([wait(EXPORT_TAIL_MS), interrupted]);
      return await Promise.race([clip.finish(), interrupted]);
    } finally {
      session?.discard();
      if (!shared) session?.close();
      cancelExportRef.current = null;
      showToastsRef.current = true;
      setExporting(null);
      // 播放器還在（沒有離開回放畫面）才還原
      if (started && playerRef.current === player) {
        if (skipChanged) player.toggleSkipInactive();
        player.setSpeed(before.speed);
        seek(before.time, false);
      }
    }
  };

  useImperativeHandle(ref, () => ({
    exportVideo,
    cancelExport: () => cancelExportRef.current?.(),
    seek,
    currentTime: () => timeRef.current,
    speed: () => speedRef.current,
    pause: () => {
      const player = playerRef.current;
      if (player && playing) player.toggle();
    },
  }));

  // 路由的 t 改變（例如又從 side panel 點了別的計時點）：跳到那個時間並播放
  const lastStartAt = useRef(startAt);
  useEffect(() => {
    if (startAt === lastStartAt.current) return;
    lastStartAt.current = startAt;
    if (startAt !== undefined) seek(startAt, true);
  }, [startAt]);

  // 路由的 speed 改變（例如又從網頁上回放切過來）：換成那個速度
  const lastSpeed = useRef(initialSpeed);
  useEffect(() => {
    if (initialSpeed === lastSpeed.current) return;
    lastSpeed.current = initialSpeed;
    const next = normalizeSpeed(initialSpeed);
    speedRef.current = next;
    setSpeed(next);
    playerRef.current?.setSpeed(next);
  }, [initialSpeed]);

  const ready = load.status === "ready";

  return (
    <section aria-label="播放器" className="grid min-h-0 grid-rows-[minmax(0,1fr)_auto] gap-s3 p-s5">
      <div ref={stageRef} className="st-replay relative min-h-0 overflow-hidden rounded-card bg-board">
        <div ref={mountRef} className="absolute inset-0 grid place-items-center" />
        {load.status === "loading" ? <StageMessage>正在載入播放器…</StageMessage> : null}
        {load.status === "error" ? (
          <StageMessage tone="error">
            播放器載入失敗，請重新開啟小視窗再試一次。
            <small className="mt-1 block text-11 opacity-80">{load.message}</small>
          </StageMessage>
        ) : null}
        <div
          aria-live="polite"
          className="pointer-events-none absolute z-10 grid -translate-x-full justify-items-end gap-s2"
          style={
            frame
              ? {
                  top: frame.top + TOAST_INSET,
                  left: frame.left + frame.width - TOAST_INSET,
                  maxWidth: Math.max(120, Math.min(300, frame.width - TOAST_INSET * 2)),
                }
              : { top: TOAST_INSET + STAGE_PADDING, left: `calc(100% - ${TOAST_INSET + STAGE_PADDING}px)`, maxWidth: 300 }
          }
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              data-testid="replay-toast"
              className="st-toast flex max-w-full items-center gap-s2 rounded-control bg-paper px-s3 py-s2 text-13 text-text shadow-pop"
            >
              <EventMark level={toast.level} />
              <span className="min-w-0 truncate">{toast.text}</span>
              <span className="num shrink-0 text-12 text-text-3">{formatClock(toast.offset)}</span>
            </div>
          ))}
        </div>
      </div>
      {hideControls ? null : exporting ? (
        <ExportBar time={time} total={total} speed={exporting.speed} onCancel={() => cancelExportRef.current?.()} />
      ) : (
        <ControlBar
          playing={playing}
          time={time}
          total={total}
          speed={speed}
          skipInactive={skipInactive}
          marks={marks}
          disabled={!ready}
          onToggle={() => playerRef.current?.toggle()}
          onSeek={(ms) => seek(ms)}
          onSpeedChange={(next) => {
            speedRef.current = next;
            setSpeed(next);
            playerRef.current?.setSpeed(next);
          }}
          onSkipInactiveChange={(next) => {
            if (next === skipInactive) return;
            setSkipInactive(next);
            playerRef.current?.toggleSkipInactive();
          }}
        />
      )}
    </section>
  );
}

function StageMessage({ tone, children }: { tone?: "error"; children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 grid place-items-center p-s5">
      <p
        role={tone === "error" ? "alert" : "status"}
        className={tone === "error" ? "max-w-md text-center text-13 text-danger-soft" : "text-13 text-text-on-board-2"}
      >
        {children}
      </p>
    </div>
  );
}
