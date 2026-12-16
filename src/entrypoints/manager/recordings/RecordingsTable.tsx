import { ArrowDown, ArrowUp, ArrowUpDown, Download, FileDown, Laptop, Pencil, Play, Trash2 } from "lucide-react";
import { BibTag, Chip, EventStrip, LiveIndicator } from "@/components/steptrace";
import { Checkbox } from "@/components/ui/checkbox";
import { IconButton } from "@/components/ui/icon-button";
import type { ReactNode } from "react";
import { hostLabel, RRWEB_VERSION, type RecordingMeta, type RecordingPreview } from "@/lib/recording";
import { cn } from "@/lib/utils";
import type { LiveRecording } from "./hooks";
import {
  featuresOf,
  formatDateTime,
  formatLength,
  formatTimeOfDay,
  joinValues,
  type DateGroup,
  type RecordingSort,
  type SortKey,
} from "./model";

/**
 * 全部錄製的表格：表頭（sticky top 0）、錄製中的那一列、日期組頭（sticky，貼在表頭下方）與每列錄製。
 * 捲動容器是 App 外層的 div，所以 sticky 是相對它。
 * `compact`（視窗拉窄）時不顯示網域、角色欄，改成操作情境下方的小字。
 * 任務 19：原本的「功能」欄改成「網域」欄；網頁有送功能時，功能以小字顯示在操作情境名稱下方。
 * 檢視方式（2026-12-16）：`layout.mode` 是 "date" 時依日期分組；"column" 時攤平、沒有組頭，
 * 表頭（計時點以外）變成排序按鈕，時間欄帶日期。
 */

export type TableLayout =
  | { mode: "date"; groups: DateGroup<RecordingMeta>[] }
  | { mode: "column"; items: RecordingMeta[]; sort: RecordingSort; onSort: (key: SortKey) => void };

type RecordingsTableProps = {
  live: LiveRecording | null;
  layout: TableLayout;
  selected: ReadonlySet<string>;
  selectAll: boolean | "indeterminate";
  compact: boolean;
  onToggle: (id: string, checked: boolean) => void;
  onToggleAll: (checked: boolean) => void;
  onReplay: (id: string) => void;
  onDownload: (meta: RecordingMeta) => void;
  /** 編輯名稱與角色（任務 18）；錄製中的那一列沒有 */
  onEdit: (meta: RecordingMeta) => void;
  /** 刪除單一錄製（先確認）；錄製中的那一列沒有 */
  onDelete: (meta: RecordingMeta) => void;
  previewOf: (meta: RecordingMeta) => RecordingPreview | undefined;
  observePreview: (el: HTMLElement | null) => void | (() => void);
};

const th =
  "sticky top-0 z-[3] h-9 border-b border-line bg-paper-sunken px-s3 text-left text-12 font-medium whitespace-nowrap text-text-3";
const td = "h-12 border-b border-ground px-s3 align-middle";
/** 編輯、刪除：平常隱藏，滑過那列或鍵盤聚焦時顯示（隱藏時仍可用 Tab 聚焦） */
const rowActionReveal =
  "opacity-0 group-hover/row:opacity-100 group-has-[:focus-visible]/row:opacity-100 focus-visible:opacity-100";

/**
 * 欄寬（px，含左右內距）。表格用 table-layout: fixed，操作情境欄拿剩下的寬度，
 * 名稱、網域、角色太長時截斷（滑過看完整文字），表格不會比視窗寬。
 * 拉窄時拿掉網域、角色欄，計時點縮圖也縮短。
 */
const COLUMN_WIDTHS = {
  check: 44,
  strip: { wide: 164, compact: 124 },
  source: 76,
  host: 128,
  role: 96,
  time: 92,
  /** 依欄位檢視時帶日期（12/15 16:40）＋排序箭頭 */
  dateTime: 116,
  length: 100,
  actions: 140,
} as const;
const STRIP_WIDTH = { wide: 140, compact: 100 } as const;

export function RecordingsTable({
  live,
  layout,
  selected,
  selectAll,
  compact,
  onToggle,
  onToggleAll,
  onReplay,
  onDownload,
  onEdit,
  onDelete,
  previewOf,
  observePreview,
}: RecordingsTableProps) {
  const columns = compact ? 7 : 9;
  const size = compact ? "compact" : "wide";
  const w = (width: number) => ({ width });
  const empty = layout.mode === "date" ? layout.groups.length === 0 : layout.items.length === 0;
  const flat = layout.mode === "column" ? layout : null;
  /** 表頭文字；依欄位檢視時換成排序按鈕 */
  const head = (key: SortKey, label: string) =>
    flat ? <SortButton label={label} sortKey={key} sort={flat.sort} onSort={flat.onSort} /> : label;
  const ariaSort = (key: SortKey) =>
    flat ? (flat.sort.key === key ? (flat.sort.direction === "asc" ? "ascending" : "descending") : "none") : undefined;
  const rowProps = { compact, onToggle, onReplay, onDownload, onEdit, onDelete, observePreview };
  return (
    <table
      className="mt-s3 w-full min-w-[600px] table-fixed border-separate border-spacing-0 rounded-card border border-line bg-paper"
      data-compact={compact || undefined}
      data-view={layout.mode}
    >
      <thead>
        <tr>
          <th className={cn(th, "rounded-tl-card pr-0")} style={w(COLUMN_WIDTHS.check)}>
            <Checkbox
              aria-label="全選目前篩選出來的錄製"
              checked={selectAll}
              disabled={empty}
              onCheckedChange={(checked) => onToggleAll(checked === true)}
              className="align-middle"
            />
          </th>
          <th className={th} aria-sort={ariaSort("name")}>
            {head("name", "操作情境")}
          </th>
          <th className={th} style={w(COLUMN_WIDTHS.strip[size])}>
            計時點
          </th>
          <th className={th} style={w(COLUMN_WIDTHS.source)} aria-sort={ariaSort("source")}>
            {head("source", "來源")}
          </th>
          {!compact && (
            <th className={th} style={w(COLUMN_WIDTHS.host)} aria-sort={ariaSort("host")}>
              {head("host", "網域")}
            </th>
          )}
          {!compact && (
            <th className={th} style={w(COLUMN_WIDTHS.role)} aria-sort={ariaSort("role")}>
              {head("role", "角色")}
            </th>
          )}
          <th className={th} style={w(flat ? COLUMN_WIDTHS.dateTime : COLUMN_WIDTHS.time)} aria-sort={ariaSort("time")}>
            {head("time", "時間")}
          </th>
          <th className={th} style={w(COLUMN_WIDTHS.length)} aria-sort={ariaSort("length")}>
            {head("length", "長度")}
          </th>
          <th className={cn(th, "rounded-tr-card")} style={w(COLUMN_WIDTHS.actions)}>
            <span className="sr-only">動作</span>
          </th>
        </tr>
      </thead>
      <tbody className="[&>tr:last-child>td]:border-b-0">
        {live && <LiveRow live={live} compact={compact} onReplay={onReplay} />}
        {layout.mode === "date"
          ? layout.groups.map((group) => (
              <GroupRows
                key={group.key}
                group={group}
                columns={columns}
                selected={selected}
                previewOf={previewOf}
                {...rowProps}
              />
            ))
          : layout.items.map((meta) => (
              <RecordingRow
                key={meta.id}
                meta={meta}
                preview={previewOf(meta)}
                checked={selected.has(meta.id)}
                withDate
                {...rowProps}
              />
            ))}
      </tbody>
    </table>
  );
}

function GroupRows({
  group,
  columns,
  selected,
  compact,
  onToggle,
  onReplay,
  onDownload,
  onEdit,
  onDelete,
  previewOf,
  observePreview,
}: Pick<
  RecordingsTableProps,
  "selected" | "compact" | "onToggle" | "onReplay" | "onDownload" | "onEdit" | "onDelete" | "previewOf" | "observePreview"
> & { group: DateGroup<RecordingMeta>; columns: number }) {
  return (
    <>
      <tr data-group={group.key}>
        <td
          colSpan={columns}
          className="sticky top-9 z-[2] h-[34px] border-b border-line bg-ground px-s3 text-12 text-text-2"
        >
          <b className="mr-s2 font-bold text-text">{group.title}</b>
          <span className="num">{group.detail}</span>
        </td>
      </tr>
      {group.items.map((meta) => (
        <RecordingRow
          key={meta.id}
          meta={meta}
          preview={previewOf(meta)}
          checked={selected.has(meta.id)}
          compact={compact}
          onToggle={onToggle}
          onReplay={onReplay}
          onDownload={onDownload}
          onEdit={onEdit}
          onDelete={onDelete}
          observePreview={observePreview}
        />
      ))}
    </>
  );
}

/** 角色：沒有資料時灰字「未記錄」 */
function Values({ values, className }: { values: readonly string[]; className?: string }) {
  const text = joinValues(values);
  return (
    <span className={cn("block truncate", values.length === 0 && "text-text-3", className)} title={text}>
      {text}
    </span>
  );
}

/** 網域欄：未知網域灰字 */
function HostValue({ host, className }: { host: string | undefined; className?: string }) {
  const text = hostLabel(host);
  return (
    <span className={cn("block truncate", !host && "text-text-3", className)} title={text}>
      {text}
    </span>
  );
}

/** 網頁送的功能：名稱下方的小字（沒有就不顯示） */
function FeatureLine({ features }: { features: readonly string[] }) {
  if (features.length === 0) return null;
  const text = features.join("、");
  return (
    <span className="block truncate text-11 text-text-2" title={`功能：${text}`} data-slot="features">
      <span className="text-text-3">功能 </span>
      {text}
    </span>
  );
}

/** 拉窄時放在名稱下方的小字：網域 · 角色 */
function CompactMeta({ host, roles }: { host: string | undefined; roles: readonly string[] }) {
  return (
    <span className="block truncate text-11 text-text-3" title={`網域：${hostLabel(host)}；角色：${joinValues(roles)}`}>
      <span className={cn(host && "text-text-2")}>{hostLabel(host)}</span>
      {" · "}
      <span className={cn(roles.length > 0 && "text-text-2")}>{joinValues(roles)}</span>
    </span>
  );
}

function NameCell({
  number,
  name,
  chips,
  compact,
  host,
  features,
  roles,
  className = td,
}: {
  number: number | null | undefined;
  name: string;
  chips?: ReactNode;
  compact: boolean;
  host: string | undefined;
  features: readonly string[];
  roles: readonly string[];
  className?: string;
}) {
  return (
    <td className={className}>
      <span className="flex min-w-0 items-center gap-s2">
        <BibTag number={number} />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-s2">
            <b className="min-w-[4em] truncate font-medium" title={name}>
              {name}
            </b>
            {chips}
          </span>
          <FeatureLine features={features} />
          {compact && <CompactMeta host={host} roles={roles} />}
        </span>
      </span>
    </td>
  );
}

function RecordingRow({
  meta,
  preview,
  checked,
  compact,
  onToggle,
  onReplay,
  onDownload,
  onEdit,
  onDelete,
  observePreview,
  withDate = false,
}: {
  meta: RecordingMeta;
  preview: RecordingPreview | undefined;
  checked: boolean;
  /** 依欄位檢視：沒有日期組頭，時間欄帶日期 */
  withDate?: boolean;
} & Pick<RecordingsTableProps, "compact" | "onToggle" | "onReplay" | "onDownload" | "onEdit" | "onDelete" | "observePreview">) {
  const imported = meta.source === "imported";
  const otherVersion = preview?.rrwebVersion && preview.rrwebVersion !== RRWEB_VERSION ? preview.rrwebVersion : null;
  return (
    <tr
      data-recording-id={meta.id}
      data-state={checked ? "selected" : undefined}
      className="group/row [&>td]:transition-[background-color] [&>td]:duration-(--st-dur-fast) hover:[&>td]:bg-row-hover data-[state=selected]:[&>td]:bg-navy-soft"
    >
      <td className={cn(td, "pr-0")}>
        <Checkbox
          aria-label={`選取「${meta.name}」`}
          checked={checked}
          onCheckedChange={(value) => onToggle(meta.id, value === true)}
          className="align-middle"
        />
      </td>
      <NameCell
        number={meta.number}
        name={meta.name}
        compact={compact}
        host={meta.host}
        features={featuresOf(meta)}
        roles={meta.roles}
        chips={
          <>
            {imported && <Chip tone="import">匯入</Chip>}
            {otherVersion && (
              <Chip
                tone="warn"
                className="min-w-0 shrink"
                title={`錄製時的 rrweb 版本和目前（${RRWEB_VERSION}）不同，回放可能有差異`}
              >
                <span className="truncate">rrweb {otherVersion}</span>
              </Chip>
            )}
          </>
        }
      />
      <td className={td} ref={observePreview} data-preview-id={meta.id}>
        <EventStrip marks={preview?.marks ?? []} duration={meta.durationMs} width={STRIP_WIDTH[compact ? "compact" : "wide"]} />
      </td>
      <td className={cn(td, "whitespace-nowrap")}>
        <span className="inline-flex items-center gap-1.5 text-12 text-text-2">
          {imported ? (
            <FileDown className="size-3.5" strokeWidth={1.75} aria-hidden />
          ) : (
            <Laptop className="size-3.5" strokeWidth={1.75} aria-hidden />
          )}
          {imported ? "匯入" : "本機"}
        </span>
      </td>
      {!compact && (
        <td className={td}>
          <HostValue host={meta.host} />
        </td>
      )}
      {!compact && (
        <td className={td}>
          <Values values={meta.roles} />
        </td>
      )}
      <td className={cn(td, "num whitespace-nowrap")}>
        {withDate ? formatDateTime(meta.startedAt) : formatTimeOfDay(meta.startedAt)}
      </td>
      <td className={cn(td, "num text-[15px] font-bold whitespace-nowrap")}>{formatLength(meta.durationMs)}</td>
      <td className={cn(td, "text-right whitespace-nowrap")}>
        {/* 編輯：滑過那列或鍵盤聚焦時顯示（隱藏時仍可用 Tab 聚焦） */}
        <IconButton
          label="編輯"
          data-action="edit"
          className={rowActionReveal}
          onClick={() => onEdit(meta)}
        >
          <Pencil aria-hidden />
        </IconButton>
        <IconButton label="回放" onClick={() => onReplay(meta.id)}>
          <Play aria-hidden />
        </IconButton>
        <IconButton label="下載" onClick={() => onDownload(meta)}>
          <Download aria-hidden />
        </IconButton>
        {/* 刪除：和編輯一樣，滑過那列或鍵盤聚焦時顯示；先確認才刪 */}
        <IconButton
          label={`刪除「${meta.name}」`}
          tone="danger"
          data-action="delete"
          className={rowActionReveal}
          onClick={() => onDelete(meta)}
        >
          <Trash2 aria-hidden />
        </IconButton>
      </td>
    </tr>
  );
}

/** 錄製中的那一列：金橘淺底，不能勾選、不能下載，只能回放目前錄到的內容 */
function LiveRow({
  live,
  compact,
  onReplay,
}: { live: LiveRecording } & Pick<RecordingsTableProps, "compact" | "onReplay">) {
  const liveTd = cn(td, "bg-live-soft");
  return (
    <tr data-live-recording={live.id}>
      <td className={cn(liveTd, "pr-0")}>
        <span className="sr-only">錄製中，不能勾選</span>
      </td>
      <NameCell
        number={live.number}
        name={live.name}
        compact={compact}
        host={live.host}
        features={live.pageFeatures}
        roles={live.roles}
        className={liveTd}
      />
      <td className={liveTd}>
        <EventStrip
          marks={live.marks}
          duration={live.elapsedMs}
          width={STRIP_WIDTH[compact ? "compact" : "wide"]}
          live
        />
      </td>
      <td className={cn(liveTd, "whitespace-nowrap")}>
        <LiveIndicator label={live.paused ? "暫停中" : "錄製中"} className="font-normal" />
      </td>
      {!compact && (
        <td className={liveTd}>
          <HostValue host={live.host} />
        </td>
      )}
      {!compact && (
        <td className={liveTd}>
          <Values values={live.roles} />
        </td>
      )}
      <td className={cn(liveTd, "num whitespace-nowrap")}>
        {formatDateTime(live.startedAt)}
      </td>
      <td className={cn(liveTd, "num text-[15px] font-bold whitespace-nowrap")}>{formatLength(live.elapsedMs)}</td>
      <td className={cn(liveTd, "text-right whitespace-nowrap")}>
        <IconButton label="回放目前錄到的內容" onClick={() => onReplay(live.id)}>
          <Play aria-hidden />
        </IconButton>
      </td>
    </tr>
  );
}

/**
 * 依欄位檢視的表頭：整個欄名是按鈕。目前排序的欄海軍藍字＋↑／↓，其他欄滑過或聚焦時才出現淡淡的 ↕。
 * 排序狀態另外由 th 的 aria-sort 告訴螢幕閱讀器。
 */
function SortButton({
  label,
  sortKey,
  sort,
  onSort,
}: {
  label: string;
  sortKey: SortKey;
  sort: RecordingSort;
  onSort: (key: SortKey) => void;
}) {
  const active = sort.key === sortKey;
  const Icon = active ? (sort.direction === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <button
      type="button"
      onClick={() => onSort(sortKey)}
      data-sort-key={sortKey}
      className={cn(
        "group/sort -mx-1 inline-flex max-w-full cursor-pointer items-center gap-1 rounded-chip border-0 bg-transparent px-1 py-0.5 font-medium",
        "transition-[background-color,color] duration-(--st-dur-fast) ease-st hover:bg-row-hover hover:text-text",
        active ? "text-navy" : "text-text-3",
      )}
    >
      <span className="truncate">{label}</span>
      <Icon
        aria-hidden
        strokeWidth={1.75}
        className={cn(
          "size-3.5 shrink-0 transition-opacity duration-(--st-dur-fast)",
          !active && "opacity-0 group-hover/sort:opacity-60 group-focus-visible/sort:opacity-60",
        )}
      />
    </button>
  );
}
