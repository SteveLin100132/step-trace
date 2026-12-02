import * as React from "react";
import { browser } from "wxt/browser";
import { Notice } from "@/components/steptrace";
import { ScrollArea } from "@/components/ui/scroll-area";
import { TooltipProvider } from "@/components/ui/tooltip";
import { isFreshIntent, SIDEPANEL_INTENT_KEY, tabHostOf } from "@/lib/ui/sidepanel";
import { useActiveTab, useRecorderState, useRecordings } from "@/lib/ui/hooks";
import { IdleForm } from "./IdleForm";
import { ImportSection, RecentRecordings, SizeWarning } from "./Library";
import { RecordingView } from "./RecordingView";
import { TabBar } from "./TabBar";

/**
 * 從工具列小選單「匯入錄製檔」打開時捲到匯入區：
 * - 網址 hash `#import`（載入時，或已開著時 hash 改變）
 * - storage.session 的 `SIDEPANEL_INTENT_KEY` 旗標（載入時讀出並清掉，已開著時收到變動）
 * 回傳一個每次要聚焦就加一的數字。
 */
function useImportFocus(): number {
  const [signal, setSignal] = React.useState(0);
  React.useEffect(() => {
    const bump = () => setSignal((n) => n + 1);
    const checkHash = () => {
      if (location.hash === "#import") {
        bump();
        history.replaceState(null, "", location.pathname + location.search);
      }
    };
    const consume = (value: unknown) => {
      if (!isFreshIntent(value, Date.now())) return;
      bump();
      void browser.storage.session.remove(SIDEPANEL_INTENT_KEY);
    };
    checkHash();
    browser.storage.session.get(SIDEPANEL_INTENT_KEY).then(
      (r) => consume(r[SIDEPANEL_INTENT_KEY]),
      () => undefined,
    );
    const onChanged = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (area === "session" && changes[SIDEPANEL_INTENT_KEY]) consume(changes[SIDEPANEL_INTENT_KEY].newValue);
    };
    window.addEventListener("hashchange", checkHash);
    browser.storage.onChanged.addListener(onChanged);
    return () => {
      window.removeEventListener("hashchange", checkHash);
      browser.storage.onChanged.removeListener(onChanged);
    };
  }, []);
  return signal;
}

export function App() {
  const tab = useActiveTab();
  const { state, error } = useRecorderState();
  const { metas, totalSize, warnSize } = useRecordings();
  const importFocus = useImportFocus();
  const [stopped, setStopped] = React.useState<{ name: string; saved: boolean } | null>(null);
  const recording = state?.recording ? { ...state, recording: state.recording } : null;

  return (
    <TooltipProvider>
      {/* 資訊列固定，只有下面的內容捲動（DESIGN.md「捲軸」） */}
      <div className="flex h-screen flex-col bg-ground">
        {/* Chrome 的 side panel 標題列已經有步跡圖示和名稱，這裡只放目前分頁的資訊列 */}
        <div className="shrink-0 px-s3 pt-1">
          <TabBar tab={tab} recording={state?.recording ?? null} />
        </div>

        <ScrollArea className="flex-auto">
        {/* 右邊少 10px：捲軸的固定空間（scrollbar-gutter）補回來，和資訊列對齊 */}
        <main className="pr-[2px] pb-s6 pl-s3">
          {error && !state ? (
            <Notice tone="error" className="mb-s2">
              {error}
            </Notice>
          ) : null}
          {state === undefined ? (
            <div className="h-60 rounded-card border border-line bg-paper" aria-busy="true" aria-label="讀取中" />
          ) : recording ? (
            <RecordingView state={recording} onStopped={setStopped} onDiscarded={() => setStopped(null)} />
          ) : (
            <>
              <IdleForm tab={tab} />
              {stopped ? (
                <Notice tone={stopped.saved ? "success" : "warn"} className="mt-s3">
                  {stopped.saved
                    ? `已存檔「${stopped.name}」。`
                    : `「${stopped.name}」沒有錄到畫面，所以沒有存檔。`}
                </Notice>
              ) : null}
            </>
          )}

          {warnSize ? (
            <div className="mt-s3 grid gap-s2">
              <SizeWarning totalSize={totalSize} />
            </div>
          ) : null}

          {metas ? <RecentRecordings metas={metas} totalSize={totalSize} host={tabHostOf(tab?.url)} /> : null}
          <ImportSection focusSignal={importFocus} />
        </main>
        </ScrollArea>
      </div>
    </TooltipProvider>
  );
}
