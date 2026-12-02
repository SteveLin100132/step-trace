import { startReplayOverlay } from "@/lib/content/replay-overlay";

/**
 * 網頁上回放的覆蓋層（任務 17）。不是 manifest 裡的 content script：
 * 只有使用者選「網頁上」回放時，service worker 才用 `scripting.executeScript` 注入目前分頁的頂層 frame
 * （ISOLATED world，和錄製用的 content script 同一個 world）。所以沒在回放的網頁完全不會載入 rrweb 的 replayer。
 * 流程說明在 `src/lib/content/replay-overlay.ts` 與 `src/lib/background/replay-page.ts`。
 */
export default defineUnlistedScript(() => {
  startReplayOverlay();
});
