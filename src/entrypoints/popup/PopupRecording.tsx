import * as React from "react";
import { ArrowRightLeft, Pause, Square } from "lucide-react";
import { browser } from "wxt/browser";
import { Bib, BibScenario, CancelRecording, ClockBoard, Notice, PauseButton } from "@/components/steptrace";
import { Button } from "@/components/ui/button";
import {
  cancelRecording,
  pauseRecordingManually,
  RecorderError,
  resumeRecordingManually,
  stopRecording,
  type RecorderState,
} from "@/lib/background/client";
import { elapsedOf } from "@/lib/recording";
import { useNow, type ActiveTab } from "@/lib/ui/hooks";

type Props = {
  state: RecorderState & { recording: NonNullable<RecorderState["recording"]> };
  tab: ActiveTab | null;
  onStopped: (result: { name: string; saved: boolean }) => void;
  /** 取消錄製完成（任務 20）：回到待命，不顯示存檔訊息 */
  onDiscarded: () => void;
};

/** 錄製中：號碼布色帶（專案、編號）、操作情境、計時板（每秒更新）、停止並存檔、取消錄製 */
export function PopupRecording({ state, tab, onStopped, onDiscarded }: Props) {
  const { recording } = state;
  const now = useNow(true);
  // 任務 21：暫停的時間不算，暫停中時間停住
  const elapsed = elapsedOf(recording, now);
  const paused = state.status === "paused";
  const manualPause = paused && !!recording.manualPause;
  const [toggling, setToggling] = React.useState(false);
  const [stopping, setStopping] = React.useState(false);
  const [error, setError] = React.useState<string>();
  const otherTab = tab !== null && tab.id !== recording.tabId;

  async function stop() {
    setStopping(true);
    setError(undefined);
    try {
      const { meta } = await stopRecording();
      onStopped({ name: recording.name, saved: meta !== null });
    } catch (e) {
      setError(e instanceof RecorderError ? e.message : String(e));
    } finally {
      setStopping(false);
    }
  }

  async function togglePause() {
    setToggling(true);
    setError(undefined);
    try {
      await (manualPause ? resumeRecordingManually() : pauseRecordingManually());
    } catch (e) {
      setError(e instanceof RecorderError ? e.message : String(e));
    } finally {
      setToggling(false);
    }
  }

  async function discard() {
    await cancelRecording();
    onDiscarded();
  }

  async function switchToRecordingTab() {
    try {
      const target = await browser.tabs.update(recording.tabId, { active: true });
      if (target?.windowId !== undefined) await browser.windows.update(target.windowId, { focused: true });
      window.close();
    } catch {
      setError("找不到正在錄製的分頁。");
    }
  }

  return (
    <>
      <Bib compact band={recording.project} number={recording.number}>
        <BibScenario name={recording.name} className="px-s4 pt-s2 pb-s3 [&>p]:mb-0" />
      </Bib>
      {otherTab ? (
        <Notice tone="warn" icon={<ArrowRightLeft aria-hidden />}>
          正在錄製另一個分頁。{" "}
          <button
            type="button"
            className="cursor-pointer border-0 bg-transparent p-0 font-medium text-inherit underline underline-offset-3"
            onClick={() => void switchToRecordingTab()}
          >
            切換過去
          </button>
        </Notice>
      ) : null}
      {paused && !manualPause ? (
        <Notice tone="warn" icon={<Pause aria-hidden />}>
          正在回放目前的錄製，錄製暫停中。
        </Notice>
      ) : null}
      <ClockBoard elapsedMs={elapsed} lastEvent={state.lastAction?.text} paused={paused} />
      <div className="flex gap-s2">
        <Button variant="primary" size="lg" className="flex-1" onClick={() => void stop()} disabled={stopping}>
          <Square aria-hidden />
          {stopping ? "存檔中…" : "停止並存檔"}
        </Button>
        <PauseButton paused={manualPause} onClick={() => void togglePause()} disabled={stopping || toggling} />
      </div>
      <CancelRecording elapsedMs={elapsed} onDiscard={discard} disabled={stopping} />
      {error ? <Notice tone="error">{error}</Notice> : null}
    </>
  );
}
