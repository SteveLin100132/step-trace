import { ArrowLeft, ChevronDown, Clapperboard, Download, Eye, EyeOff, FileDown, MonitorPlay, Pencil, Trash2 } from "lucide-react";
import { browser } from "wxt/browser";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BibTag,
  Checkpoints,
  Chip,
  ConfirmDeleteDialog,
  formatClock,
  MarkLegend,
  Notice,
  type CheckpointsView,
} from "@/components/steptrace";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { IconButton } from "@/components/ui/icon-button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SimpleTooltip } from "@/components/ui/tooltip";
import { openReplay, REPLAY_NOTICE_KEY, type ReplayNotice } from "@/lib/background/client";
import { managerTitle, RECORDINGS_ROUTE, type ManagerRoute } from "@/lib/manager";
import { formatDuration, RRWEB_VERSION, type eventWithTime, type RecordingMeta } from "@/lib/recording";
import { durationOf, fileInfoOf, formatTimeRange, isPlayable } from "@/lib/replay";
import { deleteRecordings, getPref, onPrefsChanged, readEvents, setPref } from "@/lib/storage";
import {
  downloadBlob,
  exportJson,
  VideoCancelledError,
  videoFileName,
  type VideoOptions,
  type VideoResult,
} from "@/lib/transfer";
import { checkpointAt, checkpointsOf } from "@/lib/ui/checkpoints";
import { EditRecording } from "../EditRecording";
import { useDocumentTitle, useReplayRecordingPause } from "../hooks";
import { navigate } from "../router";
import { ExportVideoDialog, maskWarning } from "./ExportVideoDialog";
import { ReplayPlayer, type ReplayPlayerHandle } from "./ReplayPlayer";
import { useReplaySource, type ReplaySource } from "./useReplaySource";

type ReplayRoute = Extract<ManagerRoute, { name: "replay" }>;

/**
 * 回放畫面（獨立小視窗的 `#/replay/<id>?t=<毫秒>`）。App 以 recordingId 當 key，換一段會重新掛載；
 * 同一段只改 `t` 時由 ReplayPlayer 自己跳到那個時間。
 *
 * 回放錄製中的那段：useReplayRecordingPause 進入時暫停、離開時繼續（關掉小視窗由 service worker 繼續）。
 */
export function ReplayScreen({ route }: { route: ReplayRoute }) {
  const recorder = useReplayRecordingPause(route.recordingId);
  const loadedSource = useReplaySource(route.recordingId, recorder);
  // 編輯後（任務 18）換成改寫後的中繼資料和事件：標題、計時點、事件提示跟著更新，播放器重新載入並停在原本的時間點
  const [edited, setEdited] = useState<{ meta: RecordingMeta; events: eventWithTime[] } | null>(null);
  const source: ReplaySource =
    edited && loadedSource.status === "ready" ? { ...loadedSource, meta: edited.meta, events: edited.events } : loadedSource;
  const ready = source.status === "ready" ? source : null;

  const name = ready ? (ready.meta?.name ?? ready.live?.name) : source.status === "missing" ? null : undefined;
  useDocumentTitle(managerTitle(route, name));

  const events = ready?.events;
  const checkpoints = useMemo(() => checkpointsOf(events ?? []), [events]);
  const playable = events ? isPlayable(events) : false;

  const [view, setView] = useMarkerView();
  const [currentId, setCurrentId] = useState<string | undefined>(undefined);
  const playerRef = useRef<ReplayPlayerHandle>(null);
  const items = checkpoints.items;
  const onTimeChange = useCallback((ms: number) => setCurrentId(checkpointAt(items, ms)?.id), [items]);
  const notice = useReplayNotice(route.recordingId);

  // 「改在網頁上播」（任務 17）：從目前時間點接著播；成功後這個視窗回到全部錄製（暫停錄製的責任交給網頁上回放）
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const playInPage = async () => {
    const player = playerRef.current;
    const t = player ? player.currentTime() : (route.t ?? 0);
    const speed = player ? player.speed() : (route.speed ?? 1);
    player?.pause();
    setSwitching(true);
    setSwitchError(null);
    try {
      const result = await openReplay({ recordingId: route.recordingId, t, speed, mode: "page" });
      if (result.mode === "page") navigate(RECORDINGS_ROUTE);
    } catch (error) {
      setSwitchError(`沒辦法改在網頁上播：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setSwitching(false);
    }
  };

  // 輸出影片（任務 22）：播放器從頭播一遍並錄下來，期間鎖住會打斷的操作
  const meta = ready?.meta;
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exported, setExported] = useState<ExportOutcome | null>(null);
  const downloadVideo = (result: VideoResult) => {
    if (!meta) return;
    const fileName = videoFileName(meta, result.mime);
    downloadBlob(result.blob, fileName);
    setExported({ kind: "done", fileName, size: result.blob.size });
  };
  const exportVideo = async (options: VideoOptions) => {
    const player = playerRef.current;
    if (!player) return;
    setExportOpen(false);
    setExported(null);
    setExporting(true);
    try {
      const result = await player.exportVideo(options);
      if (result.missingMs > 0) setExported({ kind: "incomplete", result });
      else downloadVideo(result);
    } catch (error) {
      if (error instanceof VideoCancelledError) return;
      console.warn("[StepTrace] 輸出影片失敗", error);
      setExported({ kind: "error", message: error instanceof Error ? error.message : String(error) });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-ground" data-replay-status={source.status}>
      <ReplayHeader
        source={source}
        onPlayInPage={ready && playable ? () => void playInPage() : undefined}
        switching={switching}
        busy={exporting}
        onExportVideo={
          meta && playable
            ? () => {
                playerRef.current?.pause();
                setExportOpen(true);
              }
            : undefined
        }
        onEditStart={() => playerRef.current?.pause()}
        onEdited={async (meta) => setEdited({ meta, events: await readEvents(meta.id) })}
      />
      {notice || switchError ? (
        <div className="shrink-0 px-s5 pt-s3" data-testid="replay-notice">
          <Notice tone={switchError ? "error" : "warn"}>{switchError ?? notice}</Notice>
        </div>
      ) : null}
      {exported ? (
        <div className="shrink-0 px-s5 pt-s3" data-testid="export-notice">
          {exported.kind === "done" ? (
            <Notice tone="success" action={{ label: "知道了", onClick: () => setExported(null) }}>
              影片已下載：{exported.fileName}（<span className="num">{(exported.size / 1024 / 1024).toFixed(1)} MB</span>）
            </Notice>
          ) : exported.kind === "incomplete" ? (
            <Notice
              tone="warn"
              action={{ label: "重新輸出", onClick: () => setExportOpen(true) }}
              secondaryAction={{ label: "仍要下載", onClick: () => downloadVideo(exported.result) }}
            >
              影片少了約 <span className="num">{(exported.result.missingMs / 1000).toFixed(1)}</span>{" "}
              秒，可能是輸出時電腦太忙或視窗被縮小。
            </Notice>
          ) : (
            <Notice tone="error" action={{ label: "知道了", onClick: () => setExported(null) }}>
              沒辦法輸出影片：{exported.message}
            </Notice>
          )}
        </div>
      ) : null}
      {ready?.live ? (
        <div
          role="status"
          className="flex shrink-0 items-center gap-s2 bg-live-soft px-s5 py-s2 text-12 text-live-ink"
          data-testid="live-banner"
        >
          <span className="st-live-dot" aria-hidden />
          <span>
            這段還在錄製中，播放的是到 <b className="num">{formatClock(durationOf(ready.events))}</b>{" "}
            為止錄到的內容。關掉回放後會繼續錄製。
          </span>
        </div>
      ) : null}
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(260px,340px)]">
        {ready && playable ? (
          <ReplayPlayer
            ref={playerRef}
            events={ready.events}
            startAt={route.t}
            initialSpeed={route.speed}
            marks={items}
            onTimeChange={onTimeChange}
          />
        ) : (
          <section aria-label="播放器" className="grid min-h-0 p-s5">
            <div className="grid place-items-center rounded-card bg-board p-s5 text-center">
              <EmptyStage source={source} />
            </div>
          </section>
        )}
        <aside aria-label="計時點" className="min-h-0 border-l border-line bg-ground">
          <ScrollArea className="h-full">
          <div className="pr-1.5 pb-s4 pl-s4">
          <Checkpoints
            items={items}
            view={view}
            onViewChange={setView}
            mode="playback"
            currentId={currentId}
            summary={checkpoints.summary || undefined}
            emptyText={ready ? "這段錄製沒有計時點。" : "讀取中…"}
            onSelect={playable && !exporting ? (item) => playerRef.current?.seek(item.offset) : undefined}
          />
          <p className="mt-s2 text-11 text-text-3">點一下就跳到那個時間。功能和頁面都沒變的重複頁面事件不列出。</p>
          <MarkLegend className="mt-s3" />
          </div>
          </ScrollArea>
        </aside>
      </div>
      {ready && meta ? (
        <ExportVideoDialog
          open={exportOpen}
          onOpenChange={setExportOpen}
          durationMs={meta.durationMs}
          warning={maskWarning(fileInfoOf(ready.events).maskInputs)}
          onStart={(options) => void exportVideo(options)}
        />
      ) : null}
    </div>
  );
}

/** 輸出影片的結果：完成、長度不完整（先不下載）、失敗。取消不顯示 */
type ExportOutcome =
  | { kind: "done"; fileName: string; size: number }
  | { kind: "incomplete"; result: VideoResult }
  | { kind: "error"; message: string };

function EmptyStage({ source }: { source: ReplaySource }) {
  const text =
    source.status === "loading"
      ? "讀取錄製內容中…"
      : source.status === "missing"
        ? "找不到這段錄製，可能已經被刪除。"
        : source.status === "error"
          ? `讀取錄製失敗：${source.message}`
          : "這段錄製沒有內容可以播放。";
  return (
    <div className="grid justify-items-center gap-s3">
      <p role={source.status === "error" ? "alert" : "status"} className="text-13 text-text-on-board-2">
        {text}
      </p>
      {source.status === "missing" ? (
        <Button onClick={() => navigate(RECORDINGS_ROUTE)}>
          <ArrowLeft aria-hidden />
          回到全部錄製
        </Button>
      ) : null}
    </div>
  );
}

function ReplayHeader({
  source,
  onPlayInPage,
  switching,
  busy = false,
  onExportVideo,
  onEditStart,
  onEdited,
}: {
  source: ReplaySource;
  /** 「改在網頁上播」；還不能播時不顯示 */
  onPlayInPage?: () => void;
  switching?: boolean;
  /** 輸出影片中：鎖住會離開或改變回放的按鈕（要離開先按取消） */
  busy?: boolean;
  /** 打開輸出影片的設定；不能播放時沒有 */
  onExportVideo?: () => void;
  /** 打開編輯對話框時（暫停播放） */
  onEditStart?: () => void;
  /** 編輯儲存後，傳回新的中繼資料 */
  onEdited?: (meta: RecordingMeta) => Promise<void>;
}) {
  const ready = source.status === "ready" ? source : null;
  const meta = ready?.meta;
  const live = ready?.live;
  const info = useMemo(() => (ready ? fileInfoOf(ready.events) : null), [ready]);
  const [confirming, setConfirming] = useState(false);
  const [editing, setEditing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const title =
    source.status === "loading"
      ? "讀取中…"
      : source.status === "missing"
        ? "找不到這段錄製"
        : source.status === "error"
          ? "讀取錄製失敗"
          : (meta?.name ?? live?.name ?? "");
  const project = meta?.project ?? live?.project;
  const number = meta?.number ?? live?.number;
  const range = meta ? formatTimeRange(meta.startedAt, meta.stoppedAt) : live ? formatTimeRange(live.startedAt) : "";
  const duration = meta ? meta.durationMs : ready ? durationOf(ready.events) : undefined;

  const download = async () => {
    if (!meta) return;
    setActionError(null);
    try {
      const file = await exportJson(meta);
      downloadBlob(file.blob, file.fileName);
    } catch (error) {
      setActionError(`下載失敗：${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const remove = async () => {
    if (!meta) return;
    setConfirming(false);
    try {
      await deleteRecordings([meta.id]);
      navigate(RECORDINGS_ROUTE);
    } catch (error) {
      setActionError(`刪除失敗：${error instanceof Error ? error.message : String(error)}`);
    }
  };

  return (
    <header className="flex h-16 shrink-0 items-center gap-s4 border-b border-line bg-paper px-s5">
      <Button variant="ghost" disabled={busy} onClick={() => navigate(RECORDINGS_ROUTE)}>
        <ArrowLeft aria-hidden />
        全部錄製
      </Button>
      <span className="h-7 w-px shrink-0 bg-line" aria-hidden />
      {ready ? <BibTag size="md" number={number} /> : null}
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1">
          <h1 className="truncate text-18 leading-[1.3] font-bold">{title}</h1>
          {meta ? (
            <IconButton
              label="編輯名稱與角色"
              disabled={busy}
              data-action="edit"
              onClick={() => {
                onEditStart?.();
                setEditing(true);
              }}
            >
              <Pencil aria-hidden />
            </IconButton>
          ) : null}
        </div>
        {ready ? (
          <p className="flex min-w-0 items-center gap-s3 overflow-hidden text-12 whitespace-nowrap text-text-3">
            {project ? <span className="truncate">{project}</span> : null}
            <span className="num shrink-0">
              {[live ? `${range} 開始・錄製中` : range, duration !== undefined ? formatDuration(duration) : ""]
                .filter(Boolean)
                .join(" · ")}
            </span>
            {meta?.source === "imported" ? <Chip tone="import">匯入</Chip> : null}
            {info?.maskInputs === true ? (
              <Chip>
                <EyeOff aria-hidden />
                遮罩所有輸入
              </Chip>
            ) : info?.maskInputs === false ? (
              <Chip>
                <Eye aria-hidden />
                只遮罩密碼
              </Chip>
            ) : null}
            {info?.rrwebVersion ? (
              info.versionMismatch ? (
                <SimpleTooltip content={`錄製時的 rrweb 版本和目前的 ${RRWEB_VERSION} 不同，畫面可能有差異`}>
                  <Chip tone="warn" tabIndex={0} aria-label={`rrweb ${info.rrwebVersion}，和目前的 ${RRWEB_VERSION} 不同`}>
                    rrweb {info.rrwebVersion}
                  </Chip>
                </SimpleTooltip>
              ) : (
                <Chip>rrweb {info.rrwebVersion}</Chip>
              )
            ) : null}
          </p>
        ) : null}
      </div>
      {actionError ? (
        <p role="alert" className="max-w-56 shrink truncate text-12 text-danger-ink" title={actionError}>
          {actionError}
        </p>
      ) : null}
      {onPlayInPage ? (
        <Button onClick={onPlayInPage} disabled={switching || busy}>
          <MonitorPlay aria-hidden />
          {switching ? "切換中…" : "改在網頁上播"}
        </Button>
      ) : null}
      {meta ? (
        <>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button disabled={busy}>
                <Download aria-hidden />
                下載
                <ChevronDown aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem
                icon={<FileDown aria-hidden />}
                description="可以再匯入 StepTrace"
                onSelect={() => void download()}
              >
                錄製檔（JSON）
              </DropdownMenuItem>
              <DropdownMenuItem
                icon={<Clapperboard aria-hidden />}
                description="給人看，不能再匯入"
                disabled={!onExportVideo}
                onSelect={onExportVideo}
              >
                影片（MP4）…
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <IconButton label="刪除這段錄製" tone="danger" disabled={busy} onClick={() => setConfirming(true)}>
            <Trash2 aria-hidden />
          </IconButton>
          <EditRecording
            meta={meta}
            events={ready?.events}
            open={editing}
            onOpenChange={setEditing}
            onSaved={(next) => {
              onEdited?.(next).catch((error: unknown) =>
                setActionError(`重新載入失敗：${error instanceof Error ? error.message : String(error)}`),
              );
            }}
          />
          <ConfirmDeleteDialog
            open={confirming}
            onOpenChange={setConfirming}
            title={`刪除「${meta.name}」？`}
            onConfirm={remove}
            secondary={{ label: "先下載", icon: <Download aria-hidden />, onClick: download }}
          />
        </>
      ) : null}
    </header>
  );
}

/** 說明能被看到多久（太舊的是上一次留下的，不顯示） */
const NOTICE_MAX_AGE_MS = 60_000;

/**
 * 「沒辦法在網頁上播、改用小視窗」的原因（service worker 寫在 storage.session）。
 * 是這段錄製的就顯示並刪掉；之後同一個視窗再收到（例如又切換一次）也會更新。
 */
function useReplayNotice(recordingId: string): string | null {
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const take = (value: unknown) => {
      const notice = value as ReplayNotice | undefined;
      if (!active || !notice || notice.recordingId !== recordingId) return;
      if (Date.now() - notice.at > NOTICE_MAX_AGE_MS) return;
      setMessage(notice.message);
      browser.storage.session.remove(REPLAY_NOTICE_KEY).catch(() => undefined);
    };
    browser.storage.session.get(REPLAY_NOTICE_KEY).then(
      (result) => take(result[REPLAY_NOTICE_KEY]),
      () => undefined,
    );
    const onChanged = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (area === "session" && changes[REPLAY_NOTICE_KEY]?.newValue) take(changes[REPLAY_NOTICE_KEY].newValue);
    };
    browser.storage.onChanged.addListener(onChanged);
    return () => {
      active = false;
      browser.storage.onChanged.removeListener(onChanged);
    };
  }, [recordingId]);
  return message;
}

/** 計時點的列表／路線，記在偏好裡（side panel 和回放共用同一個選擇） */
function useMarkerView(): [CheckpointsView, (view: CheckpointsView) => void] {
  const [view, setView] = useState<CheckpointsView>("list");
  useEffect(() => {
    let active = true;
    getPref("markerView").then(
      (value) => active && setView(value),
      () => {},
    );
    const off = onPrefsChanged((changed) => {
      if (changed.markerView) setView(changed.markerView);
    });
    return () => {
      active = false;
      off();
    };
  }, []);
  const change = useCallback((next: CheckpointsView) => {
    setView(next);
    setPref("markerView", next).catch((error: unknown) => console.warn("[StepTrace] 無法記住計時點顯示方式", error));
  }, []);
  return [view, change];
}
