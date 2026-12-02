/**
 * 「這個分頁正在網頁上回放」的旗標（任務 17），給浮動膠囊（content script）知道要暫時隱藏。
 *
 * 回放覆蓋層由 service worker 用 scripting.executeScript 注入，和 content script 在同一個 ISOLATED world，
 * 共用 globalThis，但各自打包、模組不共用。所以旗標和訂閱者放在 globalThis 上一個固定的 key。
 * 網頁（MAIN world）看不到 ISOLATED world 的 globalThis；也不用 DOM 事件或屬性，網頁看不到、rrweb 也不會錄到。
 */

const KEY = "__steptraceReplayPresence";

interface Presence {
  active: boolean;
  listeners: Set<(active: boolean) => void>;
}

function presence(): Presence {
  const scope = globalThis as unknown as Record<string, Presence | undefined>;
  return (scope[KEY] ??= { active: false, listeners: new Set() });
}

export function isReplayOverlayActive(): boolean {
  return presence().active;
}

/** 覆蓋層顯示／關閉時呼叫 */
export function setReplayOverlayActive(active: boolean): void {
  const state = presence();
  if (state.active === active) return;
  state.active = active;
  for (const listener of state.listeners) {
    try {
      listener(active);
    } catch (error) {
      console.warn("[StepTrace] 回放狀態通知失敗", error);
    }
  }
}

/** 訂閱（不會先送一次目前的值，用 isReplayOverlayActive 讀）；回傳取消訂閱 */
export function onReplayOverlayChange(listener: (active: boolean) => void): () => void {
  const state = presence();
  state.listeners.add(listener);
  return () => state.listeners.delete(listener);
}
