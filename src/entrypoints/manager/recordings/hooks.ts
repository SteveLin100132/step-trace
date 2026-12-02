import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { watchRecorderState, type RecorderState } from "@/lib/background/client";
import { domainInfoOf, elapsedOf, summarize, type RecordingMeta, type RecordingPreview } from "@/lib/recording";
import { ensurePreview, onRecordingsChanged, previewOf, readMetas, readSizeStatus } from "@/lib/storage";

/** 錄製清單與容量提醒；任何頁面存檔、匯入、刪除後自動重新讀 */
export function useRecordings() {
  const [metas, setMetas] = useState<RecordingMeta[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [sizeWarn, setSizeWarn] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let seq = 0;
    const load = () => {
      const current = ++seq;
      Promise.all([readMetas(), readSizeStatus()]).then(
        ([list, status]) => {
          // 只用最新一次的結果，避免連續變動時舊的回應蓋掉新的
          if (!active || current !== seq) return;
          setMetas(list);
          setSizeWarn(status.warn);
          setLoadError(null);
          setLoaded(true);
        },
        (error: unknown) => {
          console.warn("[StepTrace] 無法讀取錄製清單", error);
          if (!active) return;
          setLoadError(error instanceof Error ? error.message : String(error));
          setLoaded(true);
        },
      );
    };
    load();
    const off = onRecordingsChanged(load);
    return () => {
      active = false;
      off();
    };
  }, []);

  return { metas, loaded, sizeWarn, loadError };
}

/** 錄製中的那一段（列在最上面）：篩選需要的欄位、計時點、已錄時間（每秒更新） */
export interface LiveRecording {
  id: string;
  name: string;
  number: number;
  startedAt: string;
  paused: boolean;
  /** 起始網域（從目前錄到的事件推得，任務 19）；推不出來時是空字串 */
  host: string;
  /** 網頁送的功能（不含以網域代替的預設值） */
  pageFeatures: string[];
  roles: string[];
  marks: RecordingPreview["marks"];
  elapsedMs: number;
}

export function useLiveRecording(): LiveRecording | null {
  const [state, setState] = useState<RecorderState | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => watchRecorderState(setState), []);

  const recording = state?.recording ?? null;
  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  const timeline = state?.timeline;
  const derived = useMemo(() => {
    if (!timeline) return null;
    const { roles } = summarize(timeline);
    return { ...domainInfoOf(timeline), roles, marks: previewOf(timeline).marks };
  }, [timeline]);

  if (!recording || !derived) return null;
  return {
    id: recording.id,
    name: recording.name,
    number: recording.number,
    startedAt: recording.startedAt,
    paused: state?.status === "paused",
    ...derived,
    // 任務 21：暫停的時間不算，暫停中停住
    elapsedMs: elapsedOf(recording, now),
  };
}

/**
 * 每列的縮圖資料。中繼資料有 `preview` 快取就直接用；沒有的，等那一列捲進畫面（`observe`）才讀事件算，
 * 一次算一段，算完回寫快取（`ensurePreview`）。
 */
export function usePreviews(metas: readonly RecordingMeta[]) {
  const [computed, setComputed] = useState<ReadonlyMap<string, RecordingPreview>>(new Map());
  const byId = useRef(new Map<string, RecordingMeta>());
  const requested = useRef(new Set<string>());
  const queue = useRef<RecordingMeta[]>([]);
  const running = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    byId.current = new Map(metas.map((m) => [m.id, m]));
  }, [metas]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const pump = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      for (let meta = queue.current.shift(); meta; meta = queue.current.shift()) {
        try {
          const preview = await ensurePreview(meta);
          const id = meta.id;
          if (mounted.current) setComputed((prev) => new Map(prev).set(id, preview));
        } catch (error) {
          console.warn("[StepTrace] 無法讀取計時點", meta.id, error);
        }
      }
    } finally {
      running.current = false;
    }
  }, []);

  const request = useCallback(
    (id: string) => {
      const meta = byId.current.get(id);
      if (!meta || meta.preview || requested.current.has(id)) return;
      requested.current.add(id);
      queue.current.push(meta);
      void pump();
    },
    [pump],
  );

  // 一個 IntersectionObserver 看所有列；捲進畫面（含上下 200px）才排進佇列。第一次用到時才建立
  const observer = useRef<IntersectionObserver | null>(null);
  useEffect(() => () => observer.current?.disconnect(), []);

  /** 放在需要縮圖的元素上（元素要有 data-preview-id） */
  const observe = useCallback(
    (el: HTMLElement | null) => {
      if (!el) return;
      if (typeof IntersectionObserver === "undefined") {
        if (el.dataset.previewId) request(el.dataset.previewId);
        return;
      }
      observer.current ??= new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const id = (entry.target as HTMLElement).dataset.previewId;
            if (entry.isIntersecting && id) request(id);
          }
        },
        { rootMargin: "200px 0px" },
      );
      const current = observer.current;
      current.observe(el);
      return () => current.unobserve(el);
    },
    [request],
  );

  const previewOfMeta = useCallback(
    (meta: RecordingMeta): RecordingPreview | undefined => meta.preview ?? computed.get(meta.id),
    [computed],
  );

  return { previewOf: previewOfMeta, observe };
}

/** CSS media query 是否符合（視窗拉窄時把功能、角色收進操作情境下方） */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}

/**
 * 把檔案拖進整個頁面：拖著檔案進來時 `dragging` 為 true，放開時呼叫 onFiles。
 * `enabled` 為 false（例如在回放畫面）時不處理。
 */
export function usePageFileDrop(onFiles: (files: File[]) => void, enabled: boolean): boolean {
  const [dragging, setDragging] = useState(false);
  const onFilesRef = useRef(onFiles);
  useEffect(() => {
    onFilesRef.current = onFiles;
  }, [onFiles]);

  useEffect(() => {
    if (!enabled) return;
    let depth = 0;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth += 1;
      setDragging(true);
    };
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    };
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length) onFilesRef.current(files);
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
      setDragging(false);
    };
  }, [enabled]);

  return dragging;
}

/**
 * 今天的開始時間（當地時間 00:00 的毫秒數）；過了午夜會自己換，摘要計時板的「今天」才不會停在昨天。
 */
export function useToday(): number {
  const startOfToday = () => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  };
  const [today, setToday] = useState(startOfToday);
  useEffect(() => {
    const timer = window.setInterval(() => setToday(startOfToday()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return today;
}
