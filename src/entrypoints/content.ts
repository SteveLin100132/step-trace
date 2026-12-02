import { setupChildFrame, setupPageBridge, setupTopFrame } from "@/lib/content";
import { setupCapsule } from "@/lib/content/capsule";

/**
 * 錄製用的 content script（任務 05），流程說明在 `src/lib/content/controller.ts`。
 *
 * - world 用 ISOLATED（見 docs/tasks/README.md 的實作決定）：rrweb 錄的是共用的 DOM，不受網頁 CSP 和全域變數影響。
 * - 所有 frame 都注入：跨網域 iframe 由子 frame 的 rrweb 錄，事件交給頂層 frame 送出。
 * - run_at 用 document_end：DOM 已經解析完，可以馬上產生完整快照；
 *   document_idle 最晚要等到 load，載入慢的頁面開頭的操作會錄不到。
 * - 平常只監聽：沒在錄製時不啟動 rrweb，也不送任何資料。
 */
export default defineContentScript({
  matches: ["<all_urls>"],
  allFrames: true,
  world: "ISOLATED",
  runAt: "document_end",
  main(ctx) {
    if (window.top !== window) {
      setupChildFrame(ctx);
      return;
    }
    const recorder = setupTopFrame(ctx);
    // 接點：
    // - 任務 06（網頁橋接）：見 src/lib/content/bridge.ts 與 docs/bridge.md。
    setupPageBridge(ctx, recorder);
    // - 任務 07（浮動膠囊）：見 src/lib/content/capsule.ts。
    setupCapsule(ctx, recorder);
  },
});
