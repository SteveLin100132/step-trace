import * as React from "react";
import { Eye, EyeOff, Pause, Play, Square } from "lucide-react";
import { Bib, BibScenario, CancelRecording, Checkpoints, PauseButton, Chip, ClockBoard, Notice, type CheckpointItem } from "@/components/steptrace";
import { Button } from "@/components/ui/button";
import {
  cancelRecording,
  openReplay,
  pauseRecordingManually,
  RecorderError,
  resumeRecordingManually,
  stopRecording,
  type RecorderState,
} from "@/lib/background/client";
import { elapsedOf } from "@/lib/recording";
import { setPref } from "@/lib/storage";
import { checkpointsOf } from "@/lib/ui/checkpoints";
import { useNow, usePref } from "@/lib/ui/hooks";

type Props = {
  state: RecorderState & { recording: NonNullable<RecorderState["recording"]> };
  onStopped: (result: { name: string; saved: boolean }) => void;
  /** 取消錄製完成（任務 20）：回到待命，不顯示存檔訊息 */
  onDiscarded: () => void;
};

/** 錄製中：號碼布、計時板、停止並存檔、回放目前、取消錄製、計時點 */
export function RecordingView({ state, onStopped, onDiscarded }: Props) {
  const { recording } = state;
  const now = useNow(true);
  // 任務 21：暫停的時間不算，暫停中時間停住
  const elapsed = elapsedOf(recording, now);
  const paused = state.status === "paused";
  const manualPause = paused && !!recording.manualPause;
  const [toggling, setToggling] = React.useState(false);
  const view = usePref("markerView") ?? "list";
  const { items, summary } = React.useMemo(() => checkpointsOf(state.timeline), [state.timeline]);
  const [stopping, setStopping] = React.useState(false);
  const [error, setError] = React.useState<string>();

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

  function replay(t?: number) {
    setError(undefined);
    openReplay({ recordingId: recording.id, t }).catch((e: unknown) =>
      setError(`無法打開回放：${e instanceof Error ? e.message : String(e)}`),
    );
  }

  return (
    <>
      <Bib band={recording.project} number={recording.number}>
        <BibScenario
          name={recording.name}
          chips={
            <>
              {recording.maskInputs ? (
                <Chip>
                  <EyeOff aria-hidden />
                  遮罩所有輸入
                </Chip>
              ) : (
                <Chip>
                  <Eye aria-hidden />
                  不遮罩輸入（密碼除外）
                </Chip>
              )}
              <Chip>只錄這個分頁</Chip>
            </>
          }
        />
      </Bib>

      {paused && !manualPause ? (
        <Notice tone="warn" icon={<Pause aria-hidden />} className="mt-s2">
          正在回放目前的錄製，錄製暫停中。關掉回放就會繼續錄。
        </Notice>
      ) : null}

      <ClockBoard className="mt-s2" elapsedMs={elapsed} lastEvent={state.lastAction?.text} paused={paused} />
      <div className="mt-s2 flex gap-s2">
        <Button variant="primary" size="lg" className="flex-1" onClick={() => void stop()} disabled={stopping}>
          <Square aria-hidden />
          {stopping ? "存檔中…" : "停止並存檔"}
        </Button>
        <PauseButton paused={manualPause} onClick={() => void togglePause()} disabled={stopping || toggling} />
      </div>
      <Button size="lg" className="mt-s2 w-full" onClick={() => replay()}>
        <Play aria-hidden />
        回放目前
      </Button>
      <CancelRecording className="mt-s2" elapsedMs={elapsed} onDiscard={discard} disabled={stopping} />
      {error ? (
        <Notice tone="error" className="mt-s2">
          {error}
        </Notice>
      ) : null}

      <Checkpoints
        items={items}
        view={view}
        onViewChange={(next) => void setPref("markerView", next)}
        mode="live"
        summary={summary || undefined}
        emptyText="開始操作網頁後，換頁、角色、情境、動作會出現在這裡。"
        onSelect={(item: CheckpointItem) => replay(item.offset)}
      />
      {items.length ? <p className="mt-s3 text-11 text-text-3">點計時點會開啟回放，並跳到那個時間。</p> : null}
    </>
  );
}
