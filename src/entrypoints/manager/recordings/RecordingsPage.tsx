import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowUpDown, CalendarDays, Clapperboard, Download, FileUp, Globe, HardDrive, Package, Search, SquareCheck, Trash2, X } from "lucide-react";
import { ConfirmDeleteDialog, Notice, ReplayModeToggle, summarizeRecordings, SummaryBoard } from "@/components/steptrace";
import { Button, TextLink } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { openReplay } from "@/lib/background/client";
import { RECORDINGS_ROUTE } from "@/lib/manager";
import { NOT_RECORDED, SIZE_WARNING_STEP, type RecordingMeta } from "@/lib/recording";
import { deleteRecordings, dismissSizeWarning } from "@/lib/storage";
import { batchOutcomeText, downloadBlob, exportJson, exportZip, importFiles, type VideoOptions } from "@/lib/transfer";
import { useReplayMode } from "@/lib/ui/hooks";
import { cn } from "@/lib/utils";
import { EditRecording } from "../EditRecording";
import { useSessionState } from "../hooks";
import { navigate } from "../router";
import { useLiveRecording, useMediaQuery, usePageFileDrop, usePreviews, useRecordings, useToday } from "./hooks";
import {
  ALL,
  DEFAULT_SORT,
  DEFAULT_SORT_DIRECTION,
  deleteConfirmText,
  EMPTY_FILTERS,
  filterOptions,
  filterRecordings,
  focusAfterDelete,
  groupByDate,
  hostFilterLabel,
  hostOptions,
  importSummaryView,
  isFiltering,
  keepVisible,
  matchesFilters,
  matchesHost,
  nextSort,
  normalizeFilters,
  resultCountText,
  selectAllState,
  sizeThresholdText,
  sortRecordings,
  type Filters,
  type HostOption,
  type ImportSummaryView,
  type RecordingSort,
  type SourceFilter,
  type ViewMode,
  UNKNOWN_HOST,
} from "./model";
import { RecordingsTable, type TableLayout } from "./RecordingsTable";
import { useVideoBatch } from "./useVideoBatch";
import { VideoBatchDialog, VideoBatchScreen } from "./VideoBatchScreen";

/** 視窗比這個窄時，網域、角色收進操作情境下方的小字（小視窗預設 1100px，拉窄到約 800px） */
const COMPACT_QUERY = "(max-width: 960px)";
/** 檢視方式：依日期分組，或攤平後依欄位排序（2026-12-16） */
const VIEW_OPTIONS = [
  { value: "date", label: "依日期", icon: <CalendarDays aria-hidden /> },
  { value: "column", label: "依欄位", icon: <ArrowUpDown aria-hidden /> },
] as const;

/** 全部成功時「已加入 N 段」顯示多久 */
const IMPORT_SUCCESS_MS = 4000;

/**
 * 全部錄製（獨立小視窗的 `#/recordings`）。
 *
 * App 讓這個元件一直掛著（回放時只是藏起來），所以勾選留在元件 state；
 * 篩選條件另外存在視窗的 sessionStorage（useSessionState），重新整理也還在。捲動位置由 App 記。
 * `active` 為 false（在回放畫面）時不接受拖進來的檔案。
 *
 * `incomingHost`（任務 19）：路由 `#/recordings?host=<網域>` 帶來的網域（從 side panel、小選單、膠囊打開時）。
 * 收到就把網域篩選換成它（空字串＝打開的地方沒有網域，換回全部），搜尋文字與其他篩選不變，再把 hash 換回 `#/recordings`。
 */
export function RecordingsPage({ active = true, incomingHost }: { active?: boolean; incomingHost?: string }) {
  const { metas, loaded, sizeWarn, loadError } = useRecordings();
  const live = useLiveRecording();
  const { previewOf, observe } = usePreviews(metas);
  const compact = useMediaQuery(COMPACT_QUERY);

  const [storedFilters, setFilters] = useSessionState<Filters>("recordings-filters", EMPTY_FILTERS);
  const filters = useMemo(() => normalizeFilters(storedFilters), [storedFilters]);
  // 檢視方式與排序也存在 sessionStorage：重新整理還在，關掉視窗再打開回到「依日期」
  const [storedView, setView] = useSessionState<ViewMode>("recordings-view", "date");
  const view: ViewMode = storedView === "column" ? "column" : "date";
  const [storedSort, setSort] = useSessionState<RecordingSort>("recordings-sort", DEFAULT_SORT);
  const sort = storedSort && storedSort.key in DEFAULT_SORT_DIRECTION ? storedSort : DEFAULT_SORT;
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [pendingDelete, setPendingDelete] = useState<RecordingMeta[] | null>(null);
  /** 剛按下刪除：要刪的 id 與刪完後要聚焦的列（null＝搜尋框） */
  const focusAfter = useRef<{ removed: ReadonlySet<string>; target: string | null } | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<RecordingMeta | null>(null);
  const [busy, setBusy] = useState<null | "import" | "export">(null);
  const [importResult, setImportResult] = useState<ImportSummaryView | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const successTimer = useRef<number | undefined>(undefined);
  const fileInput = useRef<HTMLInputElement>(null);

  // ─── 篩選與分組 ───
  const filtered = useMemo(() => filterRecordings(metas, filters), [metas, filters]);
  const visibleIds = useMemo(() => filtered.map((m) => m.id), [filtered]);
  const layout = useMemo<TableLayout>(
    () =>
      view === "date"
        ? { mode: "date", groups: groupByDate(filtered) }
        : { mode: "column", items: sortRecordings(filtered, sort), sort, onSort: (key) => setSort(nextSort(sort, key)) },
    [view, filtered, sort, setSort],
  );
  /** 畫面上由上到下的列（刪除後找下一列用） */
  const rowIds = useMemo(
    () => (layout.mode === "date" ? layout.groups.flatMap((g) => g.items) : layout.items).map((m) => m.id),
    [layout],
  );
  // 切到「依欄位」時從時間新到舊開始，順序和日期分組一樣，畫面不會跳
  const changeView = (next: ViewMode) => {
    if (next === "column" && view !== "column") setSort(DEFAULT_SORT);
    setView(next);
  };
  const showLive = live !== null && matchesFilters(live, filters);
  /** 錄製中的那段也算（篩選選項、段數用） */
  const everything = useMemo(() => (live ? [...metas, live] : metas), [metas, live]);
  const hosts = useMemo(() => hostOptions(everything, filters.host), [everything, filters.host]);
  // 功能、角色的選項跟著網域篩選（一般網站的錄製沒有網頁送的功能，就不顯示功能篩選）
  const options = useMemo(
    () => filterOptions(everything.filter((item) => matchesHost(item, filters.host)), filters),
    [everything, filters],
  );
  // 只算看得到的勾選：篩選改變或錄製被刪掉時，看不到的勾選不算
  const selectedVisible = useMemo(() => filtered.filter((m) => selected.has(m.id)), [filtered, selected]);
  const selectedSet = useMemo(() => new Set(selectedVisible.map((m) => m.id)), [selectedVisible]);
  const filtering = isFiltering(filters);

  const updateFilters = (patch: Partial<Filters>) => {
    const next = { ...filters, ...patch };
    setFilters(next);
    setSelected((prev) => keepVisible(prev, filterRecordings(metas, next).map((m) => m.id)));
  };
  const clearFilters = () => updateFilters(EMPTY_FILTERS);
  const clearHost = () => updateFilters({ host: ALL });

  // 從外面打開時帶入的網域（見元件說明）。用函式更新，不會蓋掉同時間改的其他篩選
  useEffect(() => {
    if (incomingHost === undefined) return;
    const host = incomingHost || ALL;
    setFilters((prev) => ({ ...normalizeFilters(prev), host }));
    navigate(RECORDINGS_ROUTE, { replace: true });
  }, [incomingHost, setFilters]);

  const toggle = (id: string, checked: boolean) =>
    setSelected((prev) => {
      const next = keepVisible(prev, visibleIds);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  const toggleAll = (checked: boolean) => setSelected(checked ? new Set(visibleIds) : new Set());

  // ─── 動作 ───
  const fail = (what: string, error: unknown) => {
    console.warn(`[StepTrace] ${what}`, error);
    setActionError(`${what}：${error instanceof Error ? error.message : String(error)}`);
  };

  // 回放模式（任務 17）：小視窗就在這個視窗裡切到回放；網頁上就蓋在主瀏覽器視窗的目前分頁，並把那個視窗帶到前面
  const [replayMode, setReplayMode] = useReplayMode();
  const replay = (id: string) => {
    if (replayMode === "window") {
      navigate({ name: "replay", recordingId: id });
      return;
    }
    openReplay({ recordingId: id }).catch((error: unknown) => fail("沒辦法打開回放", error));
  };

  const download = async (meta: RecordingMeta) => {
    try {
      const { blob, fileName } = await exportJson(meta);
      downloadBlob(blob, fileName);
    } catch (error) {
      fail("沒辦法下載", error);
    }
  };

  const exportMany = async (list: readonly RecordingMeta[]) => {
    if (list.length === 0) return;
    setBusy("export");
    try {
      const { blob, fileName } = list.length === 1 ? await exportJson(list[0]!) : await exportZip(list);
      downloadBlob(blob, fileName);
    } catch (error) {
      fail("沒辦法匯出", error);
    } finally {
      setBusy(null);
    }
  };

  // 勾選後輸出影片（任務 23）
  const videoBatch = useVideoBatch();
  const [pendingVideos, setPendingVideos] = useState<readonly RecordingMeta[] | null>(null);
  const startVideos = (list: readonly RecordingMeta[], options: VideoOptions) => {
    setPendingVideos(null);
    setActionError(null);
    videoBatch.start(list, options).catch((error: unknown) => fail("沒辦法輸出影片", error));
  };
  const videoOutcome = videoBatch.outcome;
  /** 沒完成的那幾段（之後被刪掉的不算） */
  const videoRetry = videoOutcome
    ? videoOutcome.result.failed.map((f) => f.meta).filter((meta) => metas.some((m) => m.id === meta.id))
    : [];

  const confirmDelete = async () => {
    const targets = pendingDelete ?? [];
    const targetIds = new Set(targets.map((m) => m.id));
    // 刪除後焦點移到下一列（沒有就上一列，再沒有就搜尋框）；等清單重新讀進來、被刪的列消失後才移（見下方 effect）
    focusAfter.current = { removed: targetIds, target: focusAfterDelete(rowIds, targetIds) };
    setPendingDelete(null);
    try {
      const removed = new Set(await deleteRecordings([...targetIds]));
      // 被刪的列如果也被勾選了，勾選一起拿掉
      setSelected((prev) => new Set([...prev].filter((id) => !removed.has(id))));
    } catch (error) {
      focusAfter.current = null;
      fail("沒辦法刪除", error);
    }
  };

  useEffect(() => {
    const pending = focusAfter.current;
    if (!pending || metas.some((m) => pending.removed.has(m.id))) return;
    focusAfter.current = null;
    const row = pending.target
      ? document.querySelector<HTMLElement>(`tr[data-recording-id="${CSS.escape(pending.target)}"] [data-action="delete"]`)
      : null;
    (row ?? searchInput.current)?.focus();
  }, [metas]);

  const runImport = useCallback(async (files: File[]) => {
    if (files.length === 0) return;
    window.clearTimeout(successTimer.current);
    setBusy("import");
    setImportResult(null);
    try {
      const view = importSummaryView(await importFiles(files));
      setImportResult(view);
      if (view.tone === "success") {
        successTimer.current = window.setTimeout(() => setImportResult(null), IMPORT_SUCCESS_MS);
      }
    } finally {
      setBusy(null);
    }
  }, []);

  const dragging = usePageFileDrop((files) => void runImport(files), active && !videoBatch.run);

  const totalSize = metas.reduce((sum, m) => sum + m.size, 0);
  const today = useToday();
  const summary = useMemo(() => summarizeRecordings(metas, new Date(today)), [metas, today]);
  const deleteText = pendingDelete ? deleteConfirmText(pendingDelete.map((m) => m.name)) : null;
  const nothingAtAll = loaded && metas.length === 0 && !live;
  const noMatch = loaded && !nothingAtAll && filtered.length === 0 && !showLive;

  return (
    <main className="mx-auto max-w-[1240px] px-s6 pt-s6 pb-s8" aria-busy={!loaded || undefined}>
      <header className="flex flex-wrap items-end gap-s4">
        <div className="min-w-0 flex-1">
          <h1 className="text-22 leading-[1.3] font-bold">全部錄製</h1>
        </div>
        {/* 回放方式與右側按鈕放同一列、垂直置中，整列和標題區底部對齊 */}
        <div className="flex flex-wrap items-center gap-s4">
          <div className="flex items-center gap-s2 text-12 text-text-3">
            <span>回放方式</span>
            <ReplayModeToggle value={replayMode} onValueChange={setReplayMode} />
          </div>
          <Button size="lg" onClick={() => fileInput.current?.click()} disabled={busy === "import"}>
            <FileUp aria-hidden />
            {busy === "import" ? "匯入中…" : "匯入錄製檔"}
          </Button>
          <Button size="lg" onClick={() => void exportMany(metas)} disabled={metas.length === 0 || busy === "export"}>
            <Package aria-hidden />
            全部匯出
          </Button>
        </div>
        <input
          ref={fileInput}
          type="file"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          accept=".json,.zip,application/json,application/zip"
          multiple
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            void runImport(files);
          }}
        />
      </header>

      {/* 摘要計時板：本機清單（含匯入、不含錄製中那段），不受篩選影響 */}
      {loaded && <SummaryBoard summary={summary} className="mt-s4" />}

      <div className="mt-s4 grid gap-s2 empty:hidden">
        {loadError && <Notice tone="error">沒辦法讀取錄製清單：{loadError}</Notice>}
        {sizeWarn && (
          <Notice
            tone="warn"
            icon={<HardDrive aria-hidden />}
            action={{ label: "知道了", onClick: () => void dismissSizeWarning(totalSize) }}
          >
            錄製總容量超過 <b className="num">{sizeThresholdText(totalSize, SIZE_WARNING_STEP)}</b>
            。建議先匯出，再刪除不需要的錄製。
          </Notice>
        )}
        {importResult && (
          <Notice
            tone={importResult.tone}
            details={importResult.details.length ? importResult.details : undefined}
            action={importResult.tone === "success" ? undefined : { label: "關閉", onClick: () => setImportResult(null) }}
          >
            {importResult.text}
          </Notice>
        )}
        {videoOutcome && (
          <Notice
            tone={videoOutcome.result.failed.length > 0 || videoOutcome.result.done.length === 0 ? "warn" : "success"}
            details={
              videoOutcome.result.failed.length > 0
                ? videoOutcome.result.failed.map((f) => `${f.meta.name}：${f.reason}`)
                : undefined
            }
            defaultExpanded
            action={
              videoRetry.length > 0
                ? { label: `重試這 ${videoRetry.length} 段`, onClick: () => startVideos(videoRetry, videoOutcome.options) }
                : { label: "知道了", onClick: videoBatch.clearOutcome }
            }
            secondaryAction={videoRetry.length > 0 ? { label: "知道了", onClick: videoBatch.clearOutcome } : undefined}
          >
            {batchOutcomeText(videoOutcome.result)}
          </Notice>
        )}
        {actionError && (
          <Notice tone="error" action={{ label: "知道了", onClick: () => setActionError(null) }}>
            {actionError}
          </Notice>
        )}
      </div>

      <div className="mt-s5 flex flex-wrap items-center gap-s2" role="search">
        <label className="relative w-[280px] max-w-full">
          <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-text-3" strokeWidth={1.75} aria-hidden />
          <Input
            value={filters.query}
            onChange={(e) => updateFilters({ query: e.target.value })}
            placeholder="搜尋操作情境"
            aria-label="搜尋操作情境"
            ref={searchInput}
            className="pl-[34px]"
          />
        </label>
        <HostFilter value={filters.host} options={hosts} onChange={(host) => updateFilters({ host })} onClear={clearHost} />
        {options.showFeature && (
          <FilterSelect
            label="功能"
            value={filters.feature}
            values={options.features}
            onChange={(feature) => updateFilters({ feature })}
          />
        )}
        <FilterSelect label="角色" value={filters.role} values={options.roles} onChange={(role) => updateFilters({ role })} />
        <FilterSelect
          label="來源"
          value={filters.source}
          values={["local", "imported"]}
          display={(v) => (v === "local" ? "本機" : "匯入")}
          onChange={(source) => updateFilters({ source: source as SourceFilter })}
        />
        {filtering && (
          <TextLink asChild className="ml-s2">
            <button type="button" onClick={clearFilters}>
              清除篩選
            </button>
          </TextLink>
        )}
        {/* 檢視方式：篩選列最右邊（2026-12-16 確認） */}
        <span className="ml-auto flex items-center gap-s2 text-12 text-text-3">
          <span>檢視</span>
          <SegmentedControl aria-label="檢視方式" options={VIEW_OPTIONS} value={view} onValueChange={changeView} />
        </span>
      </div>

      {/* 篩選中：顯示幾段（含錄製中的那段）；網域篩選中多一個「看全部網域」 */}
      {loaded && filtering && !nothingAtAll && (
        <p className="mt-s3 flex flex-wrap items-center gap-x-s2 text-12 text-text-3" data-slot="result-count">
          <span className="num" role="status">
            {resultCountText(filtered.length + (showLive ? 1 : 0), everything.length)}
          </span>
          {filters.host !== ALL && (
            <>
              <span aria-hidden>·</span>
              <TextLink asChild className="text-12">
                <button type="button" onClick={clearHost}>
                  看全部網域
                </button>
              </TextLink>
            </>
          )}
        </p>
      )}

      {selectedVisible.length > 0 && (
        <div
          role="region"
          aria-label="已選取的錄製"
          className="mt-s4 flex flex-wrap items-center gap-s3 rounded-card border border-navy-line bg-navy-soft py-s2 pr-s2 pl-s4 font-medium text-navy"
        >
          <SquareCheck className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
          <span className="min-w-0 flex-1">
            已選 <span className="num">{selectedVisible.length}</span> 段
            {filtering ? "（只選目前篩選出來的錄製）" : ""}
          </span>
          <Button onClick={() => void exportMany(selectedVisible)} disabled={busy === "export"}>
            <Package aria-hidden />
            匯出所選（zip）
          </Button>
          <Button onClick={() => setPendingVideos(selectedVisible)}>
            <Clapperboard aria-hidden />
            輸出影片…
          </Button>
          <Button variant="danger" onClick={() => setPendingDelete(selectedVisible)}>
            <Trash2 aria-hidden />
            刪除所選
          </Button>
        </div>
      )}

      {nothingAtAll ? (
        <EmptyState
          title="還沒有錄製"
          body="在要錄的網頁點工具列的 StepTrace 圖示，輸入操作情境名稱後按「開始錄製」。也可以匯入別人給你的錄製檔（JSON 或 zip），或直接把檔案拖進這個視窗。"
          action={
            <Button onClick={() => fileInput.current?.click()}>
              <FileUp aria-hidden />
              匯入錄製檔
            </Button>
          }
        />
      ) : noMatch ? (
        <EmptyState
          title="沒有符合條件的錄製"
          body="換個關鍵字，或清除篩選條件再看一次。"
          action={<Button onClick={clearFilters}>清除篩選</Button>}
        />
      ) : (
        <RecordingsTable
          live={showLive ? live : null}
          layout={layout}
          selected={selectedSet}
          selectAll={selectAllState(visibleIds, selectedSet)}
          compact={compact}
          onToggle={toggle}
          onToggleAll={toggleAll}
          onReplay={replay}
          onDownload={(meta) => void download(meta)}
          onEdit={setEditing}
          onDelete={(meta) => setPendingDelete([meta])}
          previewOf={previewOf}
          observePreview={observe}
        />
      )}

      {editing ? (
        <EditRecording
          meta={metas.find((m) => m.id === editing.id) ?? editing}
          open
          onOpenChange={(open) => !open && setEditing(null)}
        />
      ) : null}
      <ConfirmDeleteDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
        title={deleteText?.title ?? ""}
        description={
          <>
            {deleteText?.names}會被刪除，<b className="font-bold text-text">刪除後無法復原</b>。如果之後還需要，請
            {deleteText?.secondaryLabel}。
          </>
        }
        confirmLabel={deleteText?.confirmLabel}
        onConfirm={() => void confirmDelete()}
        // 刪除後焦點由上面的 effect 移到下一列，不要回到已經不在的刪除按鈕
        onCloseAutoFocus={(event) => {
          if (focusAfter.current) event.preventDefault();
        }}
        secondary={{
          label: deleteText?.secondaryLabel ?? "先匯出",
          icon: pendingDelete?.length === 1 ? <Download aria-hidden /> : <Package aria-hidden />,
          onClick: () => void exportMany(pendingDelete ?? []),
        }}
      />

      {dragging && <DropOverlay />}
      <VideoBatchDialog items={pendingVideos} onClose={() => setPendingVideos(null)} onStart={startVideos} />
      <VideoBatchScreen batch={videoBatch} />
    </main>
  );
}

/** 篩選下拉：觸發鈕顯示「功能：全部」「功能：leave」 */
function FilterSelect({
  label,
  value,
  values,
  display = (v) => v,
  onChange,
}: {
  label: string;
  value: string;
  values: readonly string[];
  display?: (value: string) => string;
  onChange: (value: string) => void;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={`依${label}篩選`} className="max-w-[260px]">
        <SelectValue>
          <span className="truncate">
            {label}：{value === ALL ? "全部" : display(value)}
          </span>
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>全部</SelectItem>
        {values.map((v) => (
          <SelectItem key={v} value={v} className={v === NOT_RECORDED ? "text-text-3" : undefined}>
            {display(v)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** 網域選單的一列：名稱靠左、段數靠右（ItemText 撐滿，留位置給右側的勾） */
const HOST_ITEM = "min-w-[240px] [&>span:first-child]:min-w-0 [&>span:first-child]:flex-1";

/**
 * 網域篩選（任務 19）：選單列出所有網域與段數；選了網域時觸發鈕以海軍藍強調，右邊接一個 ✕ 清除。
 */
function HostFilter({
  value,
  options,
  onChange,
  onClear,
}: {
  value: string;
  options: readonly HostOption[];
  onChange: (value: string) => void;
  onClear: () => void;
}) {
  const active = value !== ALL;
  const label = active ? hostFilterLabel(value) : "全部";
  return (
    <span className="inline-flex max-w-[300px] min-w-0" data-slot="host-filter" data-active={active || undefined}>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger
          aria-label={`依網域篩選，目前${active ? `：${label}` : "全部網域"}`}
          className={cn(
            "min-w-0",
            active &&
              "rounded-r-none border-r-0 border-navy bg-navy-soft font-medium text-navy hover:border-navy [&>svg]:text-navy",
          )}
        >
          <SelectValue>
            <span className="flex min-w-0 items-center gap-1.5">
              <Globe className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
              <span className="truncate">網域：{label}</span>
            </span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL} textValue="全部" className={HOST_ITEM}>
            <span className="flex w-full items-center justify-between gap-s4">
              全部網域
              <span className="num text-12 text-text-3">{options.reduce((sum, o) => sum + o.count, 0)}</span>
            </span>
          </SelectItem>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value} textValue={option.label} className={HOST_ITEM}>
              <span className="flex w-full min-w-0 items-center justify-between gap-s4">
                <span className={cn("truncate", option.value === UNKNOWN_HOST && "text-text-3")}>
                  {option.label}
                </span>
                <span className="num text-12 text-text-3">{option.count}</span>
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {active && (
        <button
          type="button"
          aria-label={`清除網域篩選（${label}）`}
          title="清除網域篩選"
          onClick={onClear}
          className="inline-flex h-control-lg w-8 shrink-0 cursor-pointer items-center justify-center rounded-r-control border border-l-0 border-navy bg-navy-soft text-navy transition-colors duration-(--st-dur-fast) hover:bg-navy hover:text-white focus-visible:shadow-[0_0_0_3px_var(--st-focus-glow)] focus-visible:outline-none"
        >
          <X className="size-3.5" strokeWidth={2} aria-hidden />
        </button>
      )}
    </span>
  );
}

function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="mt-s3 rounded-card border border-line bg-paper px-s4 py-s8 text-center text-text-2" role="status">
      <b className="mb-1 block text-15 font-bold text-text">{title}</b>
      <p className="mx-auto max-w-[440px] text-pretty">{body}</p>
      {action && <div className="mt-s4 flex justify-center">{action}</div>}
    </div>
  );
}

/** 拖著檔案進到視窗時蓋在整個畫面上 */
function DropOverlay() {
  return (
    <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-scrim/40 p-s6">
      <div className="flex w-full max-w-[480px] items-center gap-s3 rounded-card border-2 border-dashed border-navy bg-navy-soft p-s5 text-navy">
        <FileUp className="size-6 shrink-0" strokeWidth={1.75} aria-hidden />
        <span>
          <b className="block text-15 font-bold">放開就匯入</b>
          <small className="text-12 text-text-2">JSON 或 zip 錄製檔，一次可以放多個。</small>
        </span>
      </div>
    </div>
  );
}
