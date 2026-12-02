import * as React from "react";
import { List, Route } from "lucide-react";
import { cn } from "@/lib/utils";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { EventMark } from "./EventMark";
import { formatClock, formatGap } from "./format";
import { stationIndexOf, toRouteStations } from "./route";
import { SectionHeader } from "./SectionHeader";
import type { CheckpointItem, CheckpointsMode, CheckpointsView } from "./types";

type CheckpointsProps = {
  /** 計時點，依時間排序。列表與路線都由這一份資料產生。 */
  items: readonly CheckpointItem[];
  /** 目前的檢視。記住選擇由呼叫端負責（例如存在 storage），元件不自己存。 */
  view: CheckpointsView;
  onViewChange: (view: CheckpointsView) => void;
  /** live：錄製中（目前位置用金橘）；playback：回放中（海軍淺底）；static：不標目前位置 */
  mode?: CheckpointsMode;
  /** 目前位置的計時點 id。live 模式沒給時用最後一點。 */
  currentId?: string;
  /** 點一下計時點；有給才會變成可點的按鈕 */
  onSelect?: (item: CheckpointItem) => void;
  title?: React.ReactNode;
  /** 標題旁的數量說明，預設「7 個 · 3 頁」 */
  summary?: React.ReactNode;
  emptyText?: React.ReactNode;
  /** 不顯示標題列（自己排標題時用） */
  hideHeader?: boolean;
  className?: string;
};

const VIEW_OPTIONS = [
  { value: "list", label: "列表", icon: <List aria-hidden /> },
  { value: "route", label: "路線", icon: <Route aria-hidden /> },
] as const;

/**
 * 計時點：列表（時間／事件點／名稱與路徑／與上一點的間隔）與路線（捷運路線圖）兩種檢視。
 * 錄製中的最新一點用金橘；回放的目前位置用海軍淺底與海軍藍粗體。目前位置同時有 aria-current 與隱藏文字。
 */
export function Checkpoints({
  items,
  view,
  onViewChange,
  mode = "static",
  currentId,
  onSelect,
  title = "計時點",
  summary,
  emptyText = "還沒有計時點。",
  hideHeader = false,
  className,
}: CheckpointsProps) {
  const stations = React.useMemo(() => toRouteStations(items), [items]);
  const current =
    mode === "static" ? undefined : (currentId ?? (mode === "live" ? items[items.length - 1]?.id : undefined));

  return (
    <div className={className} data-view={view} data-mode={mode}>
      {hideHeader ? null : (
        <SectionHeader
          title={title}
          meta={summary ?? (items.length ? `${items.length} 個 · ${stations.length} 頁` : undefined)}
          actions={
            <SegmentedControl
              aria-label="計時點顯示方式"
              options={VIEW_OPTIONS}
              value={view}
              onValueChange={onViewChange}
            />
          }
        />
      )}
      {items.length === 0 ? (
        <p className="rounded-card border border-line bg-paper px-s3 py-s4 text-center text-12 text-text-3">
          {emptyText}
        </p>
      ) : view === "list" ? (
        <CheckpointList items={items} mode={mode} currentId={current} onSelect={onSelect} />
      ) : (
        <CheckpointRoute stations={stations} mode={mode} currentId={current} onSelect={onSelect} />
      )}
    </div>
  );
}

type ViewProps = {
  mode: CheckpointsMode;
  currentId: string | undefined;
  onSelect?: (item: CheckpointItem) => void;
};

/** 可點時是 <button>，不可點時是 <div>，樣式相同 */
function Hit({
  onSelect,
  item,
  className,
  children,
}: {
  onSelect?: (item: CheckpointItem) => void;
  item: CheckpointItem;
  className?: string;
  children: React.ReactNode;
}) {
  if (!onSelect) return <div className={className}>{children}</div>;
  return (
    <button
      type="button"
      onClick={() => onSelect(item)}
      className={cn(
        "w-full cursor-pointer border-0 bg-transparent p-0 text-left text-inherit focus-visible:outline-offset-[-2px]",
        className,
      )}
    >
      {children}
    </button>
  );
}

function CurrentText({ mode }: { mode: CheckpointsMode }) {
  return <span className="sr-only">{mode === "live" ? "（最新）" : "（目前位置）"}</span>;
}

export function CheckpointList({
  items,
  mode,
  currentId,
  onSelect,
}: ViewProps & { items: readonly CheckpointItem[] }) {
  return (
    <ol className="overflow-hidden rounded-card border border-line bg-paper">
      {items.map((item, index) => {
        const isCurrent = item.id === currentId;
        const prev = items[index - 1];
        const live = isCurrent && mode === "live";
        const at = isCurrent && mode === "playback";
        return (
          <li
            key={item.id}
            data-tag={item.tag}
            aria-current={isCurrent ? "step" : undefined}
            className={cn(
              "border-t border-ground first:border-t-0",
              live && "bg-live-soft",
              at && "bg-navy-soft",
            )}
          >
            <Hit
              onSelect={onSelect}
              item={item}
              className={cn(
                "grid grid-cols-[40px_14px_minmax(0,1fr)_40px] items-center gap-0.5 px-s3 py-[7px]",
                !isCurrent && onSelect && "hover:bg-paper-sunken",
              )}
            >
              <span
                className={cn(
                  "num text-num-13 text-text-3",
                  live && "text-live-ink",
                  at && "font-bold text-navy",
                )}
              >
                {formatClock(item.offset)}
              </span>
              <EventMark level={item.level} />
              <span className="truncate text-12">
                {item.label}
                {item.detail ? <small className="ml-1 text-11 text-text-3">{item.detail}</small> : null}
                {isCurrent ? <CurrentText mode={mode} /> : null}
              </span>
              <span className="num text-right text-num-13 text-text-3">
                {prev ? formatGap(item.offset - prev.offset) : "—"}
              </span>
            </Hit>
          </li>
        );
      })}
    </ol>
  );
}

export function CheckpointRoute({
  stations,
  mode,
  currentId,
  onSelect,
}: ViewProps & { stations: ReturnType<typeof toRouteStations> }) {
  const currentStation = stationIndexOf(stations, currentId);
  return (
    <ol className="st-route rounded-card border border-line bg-paper">
      {stations.map((station, index) => {
        const isCurrent = index === currentStation;
        const state = isCurrent ? (mode === "live" ? "live" : mode === "playback" ? "at" : undefined) : undefined;
        return (
          <li
            key={station.item.id}
            data-state={state}
            aria-current={isCurrent ? "step" : undefined}
            className="st-stn relative pr-11 pb-s3"
          >
            <Hit onSelect={onSelect} item={station.item} className="relative block pt-0.5">
              <p className={cn("text-13 font-bold", state === "at" && "text-navy")}>
                {station.name}
                {isCurrent && station.item.id === currentId ? <CurrentText mode={mode} /> : null}
              </p>
              {station.path ? <p className="truncate text-11 text-text-3">{station.path}</p> : null}
              <span
                className={cn(
                  "num absolute top-0.5 -right-11 text-num-13 text-text-3",
                  state === "live" && "text-live-ink",
                )}
              >
                {formatClock(station.item.offset)}
              </span>
            </Hit>
            {station.events.length ? (
              <ul className="mt-[5px] grid gap-[3px]">
                {station.events.map((ev) => {
                  const evCurrent = ev.id === currentId;
                  return (
                    <li
                      key={ev.id}
                      data-level={ev.level}
                      data-tag={ev.tag}
                      aria-current={evCurrent ? "step" : undefined}
                      className="st-stn-ev relative"
                    >
                      <Hit
                        onSelect={onSelect}
                        item={ev}
                        className={cn(
                          "flex justify-between gap-s2 text-11 text-text-2",
                          onSelect && "hover:text-text",
                          evCurrent && mode === "playback" && "font-medium text-navy",
                          evCurrent && mode === "live" && "font-medium text-live-ink",
                        )}
                      >
                        <span className="min-w-0 truncate">
                          {ev.label}
                          {evCurrent ? <CurrentText mode={mode} /> : null}
                        </span>
                        <span className="num shrink-0 text-text-3">{formatClock(ev.offset)}</span>
                      </Hit>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
