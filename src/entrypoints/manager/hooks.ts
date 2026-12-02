import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { browser } from "wxt/browser";
import { pauseRecordingForReplay, resumeRecordingAfterReplay, type RecorderState } from "@/lib/background/client";
import { fitBoundsToArea, isUsableBounds } from "@/lib/manager";

/** 設定文件標題（`enabled` 為 false 時不動，讓其他畫面設定） */
export function useDocumentTitle(title: string, enabled = true): void {
  useEffect(() => {
    if (enabled) document.title = title;
  }, [title, enabled]);
}

const SESSION_PREFIX = "steptrace:manager:";

function readSession<T>(key: string, fallback: T): T {
  try {
    const raw = sessionStorage.getItem(SESSION_PREFIX + key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

/**
 * 像 useState，但值存在這個視窗的 sessionStorage：重新整理小視窗後還在，關掉小視窗就清掉。
 * 給清單的篩選條件用（任務 11）。值要能 JSON 序列化。
 */
export function useSessionState<T>(key: string, initial: T): [T, (value: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => readSession(key, initial));
  useEffect(() => {
    try {
      sessionStorage.setItem(SESSION_PREFIX + key, JSON.stringify(value));
    } catch {
      // sessionStorage 不能用時只留在記憶體
    }
  }, [key, value]);
  return [value, setValue];
}

/**
 * 記住捲動容器的位置：`active` 從 false 變回 true 時（從回放回到清單）捲回原本的位置。
 * 容器被 `hidden` 藏起來時瀏覽器不一定保留 scrollTop，所以自己記。
 */
export function useScrollMemory(ref: RefObject<HTMLElement | null>, active: boolean): void {
  const saved = useRef(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = () => {
      if (active) saved.current = el.scrollTop;
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [ref, active]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (active && el) el.scrollTop = saved.current;
  }, [ref, active]);
}

/**
 * 小視窗打開後檢查自己有沒有超出所在的螢幕（上次放在已拔掉的外接螢幕、解析度變小），
 * 超出時改回預設 1100×720 置中。只處理 popup 視窗（用一般分頁開 manager.html 時不動）。
 * 改完會觸發 windows.onBoundsChanged，service worker 會記住新的位置。
 */
export function useFitWindowToScreen(): void {
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const win = await browser.windows.getCurrent();
        if (cancelled || win.type !== "popup" || win.state !== "normal" || win.id === undefined) return;
        const bounds = { left: win.left, top: win.top, width: win.width, height: win.height };
        if (!isUsableBounds(bounds)) return;
        const s = window.screen as Screen & { availLeft?: number; availTop?: number };
        const fitted = fitBoundsToArea(bounds, {
          left: s.availLeft ?? 0,
          top: s.availTop ?? 0,
          width: s.availWidth,
          height: s.availHeight,
        });
        if (fitted && !cancelled) await browser.windows.update(win.id, fitted);
      } catch (error) {
        console.warn("[StepTrace] 無法檢查視窗位置", error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
}

/**
 * 回放錄製中的那一段：進入回放畫面時暫停錄製，離開（回到清單、換到別段）時繼續。
 * 直接關掉小視窗時由 service worker 繼續（windows.onRemoved）。
 *
 * 回傳 pause 之後的錄製狀態（還沒回應時為 null）：
 * `state.recording?.id === recordingId` 表示正在回放錄製中的那段，這時事件都已寫進 IndexedDB，可以直接 readEvents。
 * 任務 10 如果要改成「按播放才暫停」，換掉這個 hook 即可，service worker 的介面不用動。
 */
export function useReplayRecordingPause(recordingId: string): RecorderState | null {
  const [state, setState] = useState<RecorderState | null>(null);
  const warn = useCallback((error: unknown) => console.warn("[StepTrace] 回放時無法暫停／繼續錄製", error), []);

  useEffect(() => {
    let active = true;
    pauseRecordingForReplay(recordingId).then((next) => {
      if (active) setState(next);
    }, warn);
    return () => {
      active = false;
      resumeRecordingAfterReplay().catch(warn);
    };
  }, [recordingId, warn]);

  return state;
}
