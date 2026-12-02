import * as React from "react";
import { Globe } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { Notice } from "@/components/steptrace";
import { ScrollArea } from "@/components/ui/scroll-area";
import { formatSize } from "@/lib/recording";
import { useActiveTab, useRecorderState, useRecordings } from "@/lib/ui/hooks";
import { formatRecordedAt, hostLabelOf, isOfHost, recordabilityOf, tabHostOf } from "@/lib/ui/sidepanel";
import { IdleMenu, RecordingMenu } from "./Menu";
import { PopupIdle } from "./PopupIdle";
import { PopupRecording } from "./PopupRecording";

/** e2e：popup.html?tabId=<id> 固定看那個分頁（真的小選單不會帶） */
function pinnedTabIdOf(search: string): number | undefined {
  const raw = new URLSearchParams(search).get("tabId");
  const id = raw === null ? NaN : Number(raw);
  return Number.isInteger(id) ? id : undefined;
}

export function App() {
  const tab = useActiveTab(React.useMemo(() => pinnedTabIdOf(location.search), []));
  const { state, error } = useRecorderState();
  const { metas, totalSize } = useRecordings();
  const [stopped, setStopped] = React.useState<{ name: string; saved: boolean } | null>(null);
  const host = hostLabelOf(tab?.url);
  const recordability = recordabilityOf(tab?.url);
  const recording = state?.recording ? { ...state, recording: state.recording } : null;
  // 任務 19：底部與「管理全部錄製」依目前分頁的網域
  const tabHost = tabHostOf(tab?.url);
  const hostMetas = metas?.filter((meta) => isOfHost(meta, tabHost));
  const latest = hostMetas?.[0];

  return (
    // Chrome 的 popup 最高 600px：標題列與底部固定，只有中間捲動（DESIGN.md「捲軸」）
    <div className="flex max-h-[600px] w-[300px] flex-col bg-ground" data-slot="popup-root">
      <header className="flex h-10 shrink-0 items-center justify-between gap-s3 border-b border-line px-s3">
        <h1 className="flex shrink-0 items-center gap-s2 text-13 font-bold">
          <BrandMark className="size-4" />
          StepTrace
        </h1>
        {host ? (
          <span className="inline-flex min-w-0 items-center gap-1 text-11 text-text-3" title={tab?.url}>
            <Globe className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
            <span className="truncate">{host}</span>
          </span>
        ) : null}
      </header>

      <ScrollArea className="flex-auto">
      {/* 右邊少 10px：捲軸的固定空間（scrollbar-gutter）補回來，和標題列對齊 */}
      <main className="grid grid-cols-1 gap-s2 py-s3 pr-[2px] pl-s3">
        {error && !state ? <Notice tone="error">{error}</Notice> : null}
        {state === undefined || tab === undefined ? (
          <div className="h-40 rounded-card border border-line bg-paper" aria-busy="true" aria-label="讀取中" />
        ) : recording ? (
          <>
            <PopupRecording state={recording} tab={tab} onStopped={setStopped} onDiscarded={() => setStopped(null)} />
            <RecordingMenu tab={tab} host={tabHost} recordingId={recording.recording.id} />
          </>
        ) : (
          <>
            {recordability.ok && tab ? (
              <PopupIdle tab={tab} host={recordability.host} />
            ) : (
              <Notice tone="warn">{recordability.ok ? "找不到目前分頁。" : recordability.reason}</Notice>
            )}
            {stopped ? (
              <Notice tone={stopped.saved ? "success" : "warn"}>
                {stopped.saved ? `已存檔「${stopped.name}」。` : `「${stopped.name}」沒有錄到畫面，所以沒有存檔。`}
              </Notice>
            ) : null}
            <IdleMenu
              tab={tab}
              host={tabHost}
              counts={metas && hostMetas ? { host: hostMetas.length, all: metas.length } : undefined}
            />
          </>
        )}
      </main>
      </ScrollArea>

      {!recording && metas ? (
        <footer className="flex shrink-0 items-center justify-between gap-s3 border-t border-line px-s3 py-s2 text-11 text-text-3">
          {latest ? (
            <span className="flex min-w-0 items-baseline gap-1" title={latest.name} data-slot="host-latest">
              <span className="shrink-0">這個網域最近：</span>
              <span className="min-w-0 truncate text-text-2">{latest.name}</span>
              <span className="shrink-0">· {formatRecordedAt(latest.startedAt)}</span>
            </span>
          ) : (
            <span data-slot="host-latest">{tabHost ? "這個網域還沒有錄製" : "目前分頁沒有網域"}</span>
          )}
          <span className="num shrink-0">總容量 {formatSize(totalSize)}</span>
        </footer>
      ) : null}
    </div>
  );
}
