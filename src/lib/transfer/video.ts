import { fileNameOf, type eventWithTime, type RecordingMeta } from "@/lib/recording";

/**
 * 輸出影片（任務 22、23）：回放一遍，同時用 getDisplayMedia 擷取這個分頁，裁成回放畫面那一塊，交給 MediaRecorder 編碼。
 * 不需要額外權限，但每次都要使用者在 Chrome 的視窗同意分享；錄製多長就要播多久。
 *
 * 兩個實測出來的限制決定了做法：
 * - 換一段錄製後再呼叫一次 cropTo 會卡住，所以只裁一次，裁在一個透明的框上，之後移動框去對齊回放畫面；
 *   這樣同意一次就能連續錄很多段。
 * - 擷取的畫面尺寸會自己改變（剛裁切、電腦忙時），錄影途中一變 MP4 就會有壞格，
 *   所以先畫到固定尺寸的畫布上，錄的是畫布。
 */

export type VideoQuality = "standard" | "high";

export interface VideoOptions {
  quality: VideoQuality;
  speed: 1 | 2;
  skipInactive: boolean;
  /** 事件提示（角色、情境、動作）要不要錄進影片 */
  toasts: boolean;
}

export const DEFAULT_VIDEO_OPTIONS: VideoOptions = { quality: "standard", speed: 1, skipInactive: true, toasts: true };

const QUALITY = {
  standard: { width: 1920, height: 1080, bitrate: 5_000_000 },
  high: { width: 3840, height: 2160, bitrate: 12_000_000 },
} as const satisfies Record<VideoQuality, { width: number; height: number; bitrate: number }>;

const FRAME_RATE = 30;

/** 依序挑瀏覽器支援的格式：H.264 的 MP4 最通用，較舊的 Chrome 只有 WebM */
const MIME_TYPES = ["video/mp4;codecs=avc1.640033", "video/mp4", "video/webm;codecs=vp9", "video/webm"] as const;

export function pickVideoMime(isSupported: (type: string) => boolean): string | null {
  return MIME_TYPES.find((type) => isSupported(type)) ?? null;
}

/** 和 JSON 錄製檔同名，只換副檔名 */
export function videoFileName(meta: RecordingMeta, mime: string): string {
  return fileNameOf(meta).replace(/\.json$/, mime.startsWith("video/mp4") ? ".mp4" : ".webm");
}

/**
 * 影片從哪裡開始（毫秒）：剛過第一個完整快照。
 * 跳到 0 時還沒播到快照，畫面會停在輸出前的樣子，影片開頭就會閃一下那個畫面。
 */
export function videoStartMs(events: readonly eventWithTime[]): number {
  const first = events[0];
  const snapshot = events.find((event) => event.type === 2);
  return first && snapshot ? snapshot.timestamp - first.timestamp + 1 : 0;
}

/** 輸出最多要等多久；略過閒置時會更快 */
export function videoEstimateMs(totalMs: number, speed: number): number {
  return Math.max(0, totalMs) / speed;
}

/**
 * 影片比實際播放的時間短多少（毫秒）；在容許範圍內回傳 0。
 * 畫面靜止時最後一格會早一點結束，實測約 0.3 秒，所以留 0.7 秒或 2% 的空間。
 */
export function missingMs(playedMs: number, videoMs: number): number {
  const missing = playedMs - videoMs;
  return missing > Math.max(700, playedMs * 0.02) ? missing : 0;
}

/** 使用者取消（在輸出途中按取消，或在 Chrome 的視窗按取消）：不當成錯誤顯示 */
export class VideoCancelledError extends Error {
  constructor() {
    super("已取消輸出影片");
    this.name = "VideoCancelledError";
  }
}

export interface VideoResult {
  blob: Blob;
  mime: string;
  /** 少了幾毫秒；0＝完整 */
  missingMs: number;
}

/** 分享已經停止，後面的影片也沒辦法繼續錄 */
export class VideoShareStoppedError extends Error {
  constructor() {
    super("分頁的分享被停止，影片沒有輸出完");
    this.name = "VideoShareStoppedError";
  }
}

export interface VideoClip {
  /** 開始錄 */
  start: () => void;
  /** 停止並取得影片（分享還在，可以接著錄下一段） */
  finish: () => Promise<VideoResult>;
}

/** 一次分享；可以連續錄很多段，一次錄一段 */
export interface VideoSession {
  /** 對準 `element`，等擷取的畫面穩定後才 resolve。還在錄的上一段會被放棄 */
  prepare: (element: Element) => Promise<VideoClip>;
  /** 放棄正在錄的那一段，分享繼續 */
  discard: () => void;
  /** 停止分享；重複呼叫沒關係 */
  close: () => void;
  /** 擷取途中失敗（使用者按了 Chrome 的「停止共用」）時 reject，正常時不會 resolve */
  failed: Promise<never>;
}

/** 等比放進 `max` 的畫布尺寸；H.264 要求寬高是偶數 */
export function canvasSizeFor(source: Size, max: Size): Size {
  const scale = Math.min(max.width / source.width, max.height / source.height);
  const even = (value: number) => Math.max(2, Math.round((value * scale) / 2) * 2);
  return { width: even(source.width), height: even(source.height) };
}

/** 擷取到的畫面是不是目前這個框的（移動框之後，前幾格還是舊的形狀） */
export function sameShape(frame: Size, target: Size): boolean {
  if (!frame.width || !frame.height || !target.width || !target.height) return false;
  return Math.abs((frame.width / frame.height) / (target.width / target.height) - 1) < 0.015;
}

/** 等比置中的位置，四周留白（錄到一半網頁換了大小時） */
export function containRect(source: Size, box: Size): Size & { x: number; y: number } {
  const scale = Math.min(box.width / source.width, box.height / source.height);
  const width = source.width * scale;
  const height = source.height * scale;
  return { x: (box.width - width) / 2, y: (box.height - height) / 2, width, height };
}

interface Size {
  width: number;
  height: number;
}

/** TypeScript 的 DOM 型別還沒有 Region Capture、preferCurrentTab 與 MediaStreamTrackProcessor */
type CropTargetStatic = { fromElement: (element: Element) => Promise<unknown> };
type CroppableTrack = MediaStreamTrack & { cropTo: (target: unknown) => Promise<void> };
type CurrentTabOptions = DisplayMediaStreamOptions & { preferCurrentTab: boolean };
type TrackProcessorConstructor = new (init: { track: MediaStreamTrack }) => { readable: ReadableStream<VideoFrame> };

const FRAME_MS = 1000 / FRAME_RATE;
/** 畫面形狀對了之後，再等多久沒有變才算穩定 */
const STABLE_MS = 600;
const PREPARE_TIMEOUT_MS = 8000;
/** 畫面靜止時分頁不會送新的畫面；每隔這麼久讓框變一點點（肉眼看不出來），逼它送 */
const NUDGE_MS = 200;
/** 這麼久沒有新畫面就重新接上擷取 */
const REATTACH_MS = 800;
/** 超過這麼久沒有新畫面就算停格（有 NUDGE 時正常不會發生） */
const STALL_MS = 1000;
/** 形狀不對的畫面最多忍多久；錄到一半網頁換大小時，過了就照新的形狀畫 */
const MISMATCH_GRACE_MS = 500;

/** 請使用者同意分享這個分頁。要在使用者的點擊裡直接呼叫，中間不能先等別的事。 */
export async function openVideoSession(quality: VideoQuality): Promise<VideoSession> {
  const globals = globalThis as {
    CropTarget?: CropTargetStatic;
    MediaStreamTrackProcessor?: TrackProcessorConstructor;
  };
  const { CropTarget: cropTarget, MediaStreamTrackProcessor: TrackProcessor } = globals;
  const mime = pickVideoMime((type) => MediaRecorder.isTypeSupported(type));
  if (!cropTarget || !TrackProcessor || !mime) throw new Error("這個版本的 Chrome 不支援輸出影片，請更新 Chrome");

  const max = QUALITY[quality];
  const options: CurrentTabOptions = {
    video: { frameRate: FRAME_RATE, width: { ideal: max.width }, height: { ideal: max.height } },
    audio: false,
    preferCurrentTab: true,
  };
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia(options);
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotAllowedError") throw new VideoCancelledError();
    throw error;
  }
  const track = stream.getVideoTracks()[0] as CroppableTrack;

  // 裁切框：透明、點得穿；先蓋滿整個視窗，prepare 時才對齊回放畫面
  const frame = document.createElement("div");
  frame.setAttribute("aria-hidden", "true");
  frame.dataset.slot = "video-crop-frame";
  Object.assign(frame.style, { position: "fixed", inset: "0", pointerEvents: "none", zIndex: "2147483647" });
  document.body.append(frame);

  let closed = false;
  let lastFrameAt = 0;
  let detach: () => void = () => {};
  let watchdog = 0;
  const close = () => {
    if (closed) return;
    closed = true;
    active?.abandon();
    active = null;
    window.clearInterval(nudge);
    window.clearInterval(watchdog);
    detach();
    stream.getTracks().forEach((t) => t.stop());
    frame.remove();
  };
  let nudged = false;
  const nudge = window.setInterval(() => {
    nudged = !nudged;
    frame.style.backgroundColor = nudged ? "rgba(0, 0, 0, 0.004)" : "transparent";
  }, NUDGE_MS);
  let active: ActiveClip | null = null;

  let fail: (error: Error) => void = () => {};
  const failed = new Promise<never>((_, reject) => {
    fail = reject;
  });
  // 沒有人在等的時候不要變成 unhandled rejection
  failed.catch(() => undefined);
  track.addEventListener("ended", () => fail(new VideoShareStoppedError()));

  try {
    await track.cropTo(await cropTarget.fromElement(frame));
  } catch {
    // 選了別的分頁、視窗或整個螢幕時不能裁切
    close();
    throw new Error("請在 Chrome 的視窗選擇 StepTrace 這個分頁");
  }

  // 一直讀到分享結束；沒有在錄的時候直接丟掉
  const read = async (reader: ReadableStreamDefaultReader<VideoFrame>) => {
    for (;;) {
      const { value, done } = await reader.read();
      if (done || !value) return;
      try {
        lastFrameAt = performance.now();
        active?.onFrame(value);
      } finally {
        value.close();
      }
    }
  };
  const attach = (source: MediaStreamTrack) => {
    lastFrameAt = performance.now();
    const reader = new TrackProcessor({ track: source }).readable.getReader();
    read(reader).catch((error: unknown) => {
      if (!closed) fail(error instanceof Error ? error : new Error("讀不到分頁的畫面"));
    });
    detach = () => {
      reader.cancel().catch(() => undefined);
      // 複製出來的軌沒停掉，Chrome 會以為還在分享，下一次就不能再分享
      if (source !== track) source.stop();
    };
  };
  attach(track);
  // 實測偶爾同意分享後 Chrome 一格都不送；複製一條軌重新接上就會恢復
  watchdog = window.setInterval(() => {
    if (performance.now() - lastFrameAt < REATTACH_MS) return;
    console.warn("[StepTrace] 沒有收到分頁的畫面，重新接上");
    detach();
    attach(track.clone());
  }, NUDGE_MS);

  return {
    failed,
    close,
    discard: () => {
      active?.abandon();
      active = null;
    },
    prepare: async (element) => {
      active?.abandon();
      const clip = createClip({ element, frame, max, mime, bitrate: max.bitrate });
      active = clip;
      await clip.ready;
      return clip;
    },
  };
}

interface ActiveClip extends VideoClip {
  ready: Promise<void>;
  onFrame: (source: VideoFrame) => void;
  abandon: () => void;
}

function createClip(init: {
  element: Element;
  frame: HTMLElement;
  max: Size;
  mime: string;
  bitrate: number;
}): ActiveClip {
  const { element, frame, max, mime, bitrate } = init;
  let target: Size = { width: 0, height: 0 };
  /** 框跟著回放畫面走（視窗縮放、分享提示列出現、錄到的網頁換大小） */
  const align = () => {
    const box = element.getBoundingClientRect();
    if (!box.width || !box.height) return;
    target = { width: box.width, height: box.height };
    Object.assign(frame.style, {
      inset: "auto",
      left: `${box.left}px`,
      top: `${box.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
    });
  };
  align();

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { alpha: false });
  const output = canvas.captureStream(0);
  const outputTrack = output.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack;
  const chunks: Blob[] = [];
  let recorder: MediaRecorder | null = null;
  let encodeError: Error | null = null;
  let startedAt = 0;
  let lastFrameAt = 0;
  let lastPushAt = 0;
  let stalledMs = 0;
  let mismatchSince = 0;
  let stableKey = "";
  let stableSince = 0;
  let isReady = false;
  /** 準備期間收到的畫面尺寸，逾時時印出來查原因 */
  const seen: Record<string, number> = {};
  let resolveReady: () => void = () => {};
  let rejectReady: (error: Error) => void = () => {};
  const ready = new Promise<void>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  ready.catch(() => undefined);

  const push = () => {
    lastPushAt = performance.now();
    if (recorder) outputTrack.requestFrame();
  };

  const onFrame = (source: VideoFrame) => {
    const now = performance.now();
    const size = { width: source.displayWidth, height: source.displayHeight };
    if (recorder && now - lastFrameAt > STALL_MS) stalledMs += now - lastFrameAt;
    lastFrameAt = now;

    const fits = sameShape(size, target);
    if (!isReady) {
      const label = `${size.width}x${size.height}`;
      seen[label] = (seen[label] ?? 0) + 1;
      const key = fits ? `${size.width}x${size.height}` : "";
      if (key !== stableKey) {
        stableKey = key;
        stableSince = now;
      }
      if (!fits) return;
      if (now - stableSince >= STABLE_MS) {
        Object.assign(canvas, canvasSizeFor(target, max));
        isReady = true;
        resolveReady();
      }
    } else if (!fits) {
      // 框剛移動時會先收到舊的畫面，跳過；一直不對才照新的形狀畫
      mismatchSince ||= now;
      if (now - mismatchSince < MISMATCH_GRACE_MS) return;
    } else {
      mismatchSince = 0;
    }
    if (!isReady || !context) return;
    const box = containRect(size, canvas);
    if (!fits) context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, box.x, box.y, box.width, box.height);
    push();
  };

  // 沒有新畫面時重送上一格，影片長度才會和播放時間一致
  const timer = window.setInterval(() => {
    align();
    if (recorder && performance.now() - lastPushAt > FRAME_MS * 3) push();
  }, FRAME_MS);
  const timeout = window.setTimeout(() => {
    console.warn("[StepTrace] 擷取的畫面不穩定", { seen, target, hidden: document.hidden });
    rejectReady(new Error("擷取的畫面一直不穩定，請不要縮小視窗，再試一次"));
  }, PREPARE_TIMEOUT_MS);
  ready.then(
    () => window.clearTimeout(timeout),
    () => undefined,
  );
  const cleanup = () => {
    window.clearInterval(timer);
    window.clearTimeout(timeout);
    output.getTracks().forEach((t) => t.stop());
  };

  return {
    ready,
    onFrame,
    abandon: () => {
      if (recorder && recorder.state !== "inactive") {
        recorder.ondataavailable = null;
        recorder.stop();
      }
      rejectReady(new VideoCancelledError());
      cleanup();
    },
    start: () => {
      recorder = new MediaRecorder(output, { mimeType: mime, videoBitsPerSecond: bitrate });
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onerror = () => {
        encodeError = new Error("影片編碼失敗");
      };
      recorder.start(1000);
      startedAt = performance.now();
      lastFrameAt = startedAt;
      push();
    },
    finish: async () => {
      const current = recorder;
      if (!current) throw new Error("還沒開始錄影片");
      push();
      const now = performance.now();
      const playedMs = now - startedAt;
      if (now - lastFrameAt > STALL_MS) stalledMs += now - lastFrameAt;
      if (current.state !== "inactive") {
        await new Promise<void>((resolve) => {
          current.addEventListener("stop", () => resolve(), { once: true });
          current.stop();
        });
      }
      cleanup();
      if (encodeError) throw encodeError;
      const blob = new Blob(chunks, { type: mime.split(";")[0] });
      if (blob.size === 0) throw new Error("沒有錄到畫面");
      const videoMs = await videoDurationMs(blob);
      // 停格的時間影片裡有長度但沒有內容，也算少了
      return { blob, mime, missingMs: missingMs(playedMs, (videoMs ?? playedMs) - stalledMs) };
    },
  };
}

/** 影片長度；讀不出來（有些 WebM 沒有寫長度）回傳 null */
async function videoDurationMs(blob: Blob): Promise<number | null> {
  const url = URL.createObjectURL(blob);
  try {
    const video = document.createElement("video");
    video.preload = "metadata";
    const loaded = new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error("影片沒辦法讀取"));
    });
    video.src = url;
    await loaded;
    return Number.isFinite(video.duration) ? video.duration * 1000 : null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
