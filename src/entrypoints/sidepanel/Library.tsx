import * as React from "react";
import { ArrowRight, HardDrive, Package } from "lucide-react";
import {
  ConfirmDeleteDialog,
  DropZone,
  Notice,
  RecordingList,
  RecordingRow,
  ReplayModeToggle,
  SectionHeader,
} from "@/components/steptrace";
import { TextLink } from "@/components/ui/button";
import { openManager, openReplay } from "@/lib/background/client";
import { formatDuration, formatSize, hostLabel, SIZE_WARNING_STEP, type RecordingMeta } from "@/lib/recording";
import { deleteRecordings, dismissSizeWarning, setPref, type RecentScope } from "@/lib/storage";
import { downloadBlob, exportJson, exportZip, importFiles } from "@/lib/transfer";
import { usePref, useReplayMode } from "@/lib/ui/hooks";
import {
  formatRecordedAt,
  importNoticeOf,
  nextTabOnKey,
  normalizeRecentScope,
  recentViewOf,
  type ImportNotice,
} from "@/lib/ui/sidepanel";
import { cn } from "@/lib/utils";

const RECENT_COUNT = 3;
const linkButton = "cursor-pointer border-0 bg-transparent p-0";

function reportError(set: (msg: string) => void, prefix: string) {
  return (e: unknown) => set(`${prefix}：${e instanceof Error ? e.message : String(e)}`);
}

/** 容量提醒 */
export function SizeWarning({ totalSize }: { totalSize: number }) {
  const limit = Math.max(1, Math.floor(totalSize / SIZE_WARNING_STEP)) * SIZE_WARNING_STEP;
  return (
    <Notice
      tone="warn"
      icon={<HardDrive aria-hidden />}
      action={{ label: "知道了", onClick: () => void dismissSizeWarning(totalSize) }}
    >
      錄製總容量超過 <b className="num">{formatSize(limit).replace(".0 ", " ")}</b>。建議先匯出，再刪除不需要的錄製。
    </Notice>
  );
}

/**
 * 「最近的錄製」頁籤（任務 19）：這個網域或全部，記在偏好 `recentScope`（各個 side panel 同步）。
 * 按下去先顯示新的值；storage 的值變了就以 storage 為準（同 useReplayMode）。
 */
function useRecentScope(): [RecentScope, (scope: RecentScope) => void] {
  const stored = usePref("recentScope");
  const [optimistic, setOptimistic] = React.useState<{ value: RecentScope; base: unknown } | null>(null);
  const scope = optimistic && optimistic.base === stored ? optimistic.value : normalizeRecentScope(stored);
  const change = React.useCallback(
    (next: RecentScope) => {
      setOptimistic({ value: next, base: stored });
      setPref("recentScope", next).catch((error: unknown) => console.warn("[StepTrace] 無法記住頁籤", error));
    },
    [stored],
  );
  return [scope, change];
}

const SCOPES: readonly RecentScope[] = ["host", "all"];
const SCOPE_LABEL: Record<RecentScope, string> = { host: "這個網域", all: "全部" };

/** 「這個網域 N | 全部 N」頁籤：role=tablist，左右鍵（以及 Home、End）切換並聚焦 */
function ScopeTabs({
  scope,
  counts,
  onChange,
  panelId,
  tabIdOf,
}: {
  scope: RecentScope;
  counts: Record<RecentScope, number>;
  onChange: (scope: RecentScope) => void;
  panelId: string;
  tabIdOf: (scope: RecentScope) => string;
}) {
  const refs = React.useRef<Partial<Record<RecentScope, HTMLButtonElement | null>>>({});
  return (
    <div role="tablist" aria-label="最近的錄製範圍" className="mb-s2 flex gap-s4 border-b border-line" data-slot="scope-tabs">
      {SCOPES.map((value) => {
        const selected = value === scope;
        return (
          <button
            key={value}
            ref={(el) => {
              refs.current[value] = el;
            }}
            type="button"
            role="tab"
            id={tabIdOf(value)}
            aria-selected={selected}
            aria-controls={panelId}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(value)}
            onKeyDown={(event) => {
              const next = nextTabOnKey(SCOPES, value, event.key);
              if (!next) return;
              event.preventDefault();
              onChange(next);
              refs.current[next]?.focus();
            }}
            className={cn(
              "-mb-px inline-flex h-8 cursor-pointer items-center gap-1 border-0 border-b-2 border-solid border-transparent bg-transparent px-0.5 text-12 transition-colors duration-(--st-dur-fast)",
              "focus-visible:rounded-chip focus-visible:shadow-[0_0_0_3px_var(--st-focus-glow)] focus-visible:outline-none",
              selected ? "border-navy font-bold text-navy" : "text-text-2 hover:text-text",
            )}
          >
            {SCOPE_LABEL[value]}
            <span className={cn("num text-11", selected ? "text-navy" : "text-text-3")}>{counts[value]}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * 最近的錄製（最新 3 段）、管理全部、全部匯出。
 * `host` 是目前分頁的網域（任務 19）：「這個網域」頁籤只列這個網域的錄製，分頁換網域時跟著換。
 */
export function RecentRecordings({ metas, totalSize, host }: { metas: RecordingMeta[]; totalSize: number; host: string }) {
  const [pendingDelete, setPendingDelete] = React.useState<RecordingMeta | null>(null);
  const [error, setError] = React.useState<string>();
  const [exporting, setExporting] = React.useState(false);
  const [replayMode, setReplayMode] = useReplayMode();
  const [scope, setScope] = useRecentScope();
  const view = recentViewOf(metas, host, scope, RECENT_COUNT);
  const recent = view.items;
  const now = new Date();
  const baseId = React.useId();
  const panelId = `${baseId}-panel`;
  const tabIdOf = (value: RecentScope) => `${baseId}-tab-${value}`;

  async function download(meta: RecordingMeta) {
    setError(undefined);
    const { blob, fileName } = await exportJson(meta);
    downloadBlob(blob, fileName);
  }

  async function exportAll() {
    if (!metas.length) return;
    setError(undefined);
    setExporting(true);
    try {
      const { blob, fileName } = await exportZip(metas);
      downloadBlob(blob, fileName);
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <SectionHeader
        title="最近的錄製"
        meta={metas.length ? formatSize(totalSize) : undefined}
        actions={<ReplayModeToggle value={replayMode} onValueChange={setReplayMode} />}
      />
      <ScopeTabs
        scope={scope}
        counts={{ host: view.hostCount, all: view.allCount }}
        onChange={setScope}
        panelId={panelId}
        tabIdOf={tabIdOf}
      />
      <div role="tabpanel" id={panelId} aria-labelledby={tabIdOf(scope)}>
      {recent.length ? (
        <RecordingList>
          {recent.map((meta) => (
            <RecordingRow
              key={meta.id}
              name={meta.name}
              imported={meta.source === "imported"}
              timeLabel={formatRecordedAt(meta.startedAt, now)}
              durationLabel={formatDuration(meta.durationMs)}
              host={scope === "all" ? hostLabel(meta.host) : undefined}
              onReplay={() =>
                void openReplay({ recordingId: meta.id }).catch(reportError(setError, "無法打開回放"))
              }
              onDownload={() => void download(meta).catch(reportError(setError, "無法下載"))}
              onDelete={() => setPendingDelete(meta)}
            />
          ))}
        </RecordingList>
      ) : metas.length && scope === "host" ? (
        <HostEmpty
          host={host}
          otherCount={view.otherCount}
          onShowAll={() => {
            setScope("all");
            document.getElementById(tabIdOf("all"))?.focus();
          }}
        />
      ) : (
        <p className="rounded-card border border-line bg-paper px-s3 py-s4 text-center text-12 text-text-3">
          還沒有存好的錄製。
        </p>
      )}
      </div>
      {error ? (
        <Notice tone="error" className="mt-s2">
          {error}
        </Notice>
      ) : null}
      {metas.length ? (
        <div className="mt-s3 flex justify-between text-12">
          <TextLink asChild>
            <button type="button" className={linkButton} onClick={() =>
                void openManager({ name: "recordings", host }).catch(reportError(setError, "無法打開管理視窗"))
              }
            >
              管理全部錄製（{metas.length}）
              <ArrowRight aria-hidden />
            </button>
          </TextLink>
          <TextLink asChild>
            <button
              type="button"
              className={linkButton}
              disabled={exporting}
              onClick={() => void exportAll().catch(reportError(setError, "無法匯出"))}
            >
              <Package aria-hidden />
              {exporting ? "匯出中…" : "全部匯出"}
            </button>
          </TextLink>
        </div>
      ) : null}

      <ConfirmDeleteDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        title={pendingDelete ? `刪除「${pendingDelete.name}」？` : ""}
        onConfirm={() => {
          const target = pendingDelete;
          setPendingDelete(null);
          if (target) void deleteRecordings([target.id]).catch(reportError(setError, "無法刪除"));
        }}
      />
    </>
  );
}

/** 這個網域沒有錄製時的空狀態：說明其他網域共有幾段，「看全部錄製」切到「全部」頁籤 */
function HostEmpty({ host, otherCount, onShowAll }: { host: string; otherCount: number; onShowAll: () => void }) {
  return (
    <div className="rounded-card border border-line bg-paper px-s3 py-s4 text-center" data-slot="host-empty">
      <b className="block text-13 font-bold text-text">{host ? "這個網域還沒有錄製" : "目前分頁沒有網域"}</b>
      <p className="mt-1 text-12 text-pretty text-text-3">
        {host ? (
          <>
            在 <span className="text-text-2">{host}</span> 錄的會列在這裡。
          </>
        ) : (
          "切到要錄製的網頁，就會列出那個網域的錄製。"
        )}
        其他網域共有 <b className="num font-medium text-text-2">{otherCount}</b> 段。
      </p>
      <TextLink asChild className="mt-s2 text-12">
        <button type="button" className={linkButton} onClick={onShowAll}>
          看全部錄製
          <ArrowRight aria-hidden />
        </button>
      </TextLink>
    </div>
  );
}

const SUCCESS_MS = 4000;

/** 匯入區與匯入結果。`focusSignal` 每次變動時捲到這裡並聚焦檔案選擇 */
export function ImportSection({ focusSignal }: { focusSignal: number }) {
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState<(ImportNotice & { key: number }) | null>(null);
  const sectionRef = React.useRef<HTMLElement>(null);

  React.useEffect(() => {
    if (!focusSignal) return;
    const section = sectionRef.current;
    section?.scrollIntoView({ block: "start", behavior: "smooth" });
    section?.querySelector<HTMLInputElement>("input[type=file]")?.focus({ preventScroll: true });
  }, [focusSignal]);

  React.useEffect(() => {
    if (!notice?.transient) return;
    const timer = setTimeout(() => setNotice((n) => (n?.key === notice.key ? null : n)), SUCCESS_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  async function onFiles(files: File[]) {
    setBusy(true);
    setNotice(null);
    try {
      const summary = await importFiles(files);
      setNotice({ ...importNoticeOf(summary), key: Date.now() });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section ref={sectionRef} id="import" aria-labelledby="import-title" className="scroll-mt-s3">
      <SectionHeader title={<span id="import-title">匯入</span>} />
      <DropZone onFiles={(files) => void onFiles(files)} disabled={busy} title={busy ? "匯入中…" : undefined} />
      {notice ? (
        <div className="mt-s3 grid gap-s2">
          <Notice key={notice.key} tone={notice.tone} details={notice.details.length ? notice.details : undefined} defaultExpanded>
            {notice.parts.map((p, i) => (
              <React.Fragment key={i}>
                {p.before}
                <b className="num">{p.count}</b>
                {p.after}
              </React.Fragment>
            ))}
          </Notice>
        </div>
      ) : null}
    </section>
  );
}
