import { Pause, Play } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { formatClock, formatSpoken, type CheckpointItem } from "@/components/steptrace";
import { Checkbox } from "@/components/ui/checkbox";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { keySeekTarget, percentOf, SPEED_OPTIONS, type ReplaySpeed } from "@/lib/replay";
import { cn } from "@/lib/utils";

const SPEED_ITEMS = SPEED_OPTIONS.map((value) => ({ value: String(value) as `${ReplaySpeed}`, label: `${value}×` }));

/** 進度條色點的大小（和 EventMark 的三階相同） */
const DOT_CLASS = { 1: "size-2.5 bg-mark-1", 2: "size-[7px] bg-mark-2", 3: "size-[5px] bg-mark-3" } as const;

type ControlBarProps = {
  playing: boolean;
  time: number;
  total: number;
  speed: ReplaySpeed;
  skipInactive: boolean;
  /** 進度條上的色點（和右側計時點同一份） */
  marks: readonly CheckpointItem[];
  disabled?: boolean;
  onToggle: () => void;
  onSeek: (ms: number) => void;
  onSpeedChange: (speed: ReplaySpeed) => void;
  onSkipInactiveChange: (skip: boolean) => void;
};

/**
 * 回放控制列（取代 rrweb-player 內建的控制列）：播放／暫停、墨色時間、進度條、速度、略過閒置。
 * 拖動進度條時只移動把手，放開才跳轉：rrweb 每次跳轉都要重建畫面，邊拖邊跳會很慢，也會重播一堆事件。
 */
export function ControlBar({
  playing,
  time,
  total,
  speed,
  skipInactive,
  marks,
  disabled,
  onToggle,
  onSeek,
  onSpeedChange,
  onSkipInactiveChange,
}: ControlBarProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragTime, setDragTime] = useState<number | null>(null);
  const shown = Math.min(total, dragTime ?? time);
  const percent = percentOf(shown, total);

  const timeAt = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return 0;
    return (Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) * total);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.focus();
    setDragTime(timeAt(event.clientX));
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (dragTime !== null) setDragTime(timeAt(event.clientX));
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (dragTime === null) return;
    const target = timeAt(event.clientX);
    setDragTime(null);
    onSeek(target);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const target = keySeekTarget(event.key, time, total);
    if (target === null) return;
    event.preventDefault();
    onSeek(target);
  };

  return (
    <div className="flex items-center gap-s3 rounded-card border border-line bg-paper px-s3 py-s2">
      <button
        type="button"
        onClick={onToggle}
        disabled={disabled}
        aria-label={playing ? "暫停" : "播放"}
        className={cn(
          "inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-navy text-white",
          "transition-colors duration-(--st-dur-fast) ease-st enabled:hover:bg-navy-hover enabled:active:bg-navy-press",
          "disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-4 [&_svg]:stroke-[1.75]",
        )}
      >
        {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
      </button>
      <span className="num shrink-0 rounded-control bg-board px-2.5 py-[5px] text-num-20 font-bold whitespace-nowrap text-text-on-board">
        {formatClock(shown)} <span className="font-normal text-text-on-board-2">/ {formatClock(total)}</span>
      </span>
      <div
        ref={trackRef}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label="播放進度"
        aria-valuemin={0}
        aria-valuemax={Math.round(total / 1000)}
        aria-valuenow={Math.round(shown / 1000)}
        aria-valuetext={formatSpoken(shown)}
        aria-disabled={disabled || undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => setDragTime(null)}
        onKeyDown={onKeyDown}
        className="relative h-7 min-w-24 flex-1 cursor-pointer touch-none rounded-control outline-offset-2"
        data-dragging={dragTime !== null || undefined}
      >
        <span className="absolute inset-x-0 top-[13px] h-1 rounded-[2px] bg-line" />
        <span className="absolute top-[13px] left-0 h-1 rounded-[2px] bg-navy" style={{ width: `${percent}%` }} />
        {marks.map((mark) => (
          <i
            key={mark.id}
            aria-hidden
            data-level={mark.level}
            title={`${formatClock(mark.offset)} ${mark.label}`}
            className={cn(
              "pointer-events-none absolute top-[15px] box-content -translate-1/2 rounded-full border-2 border-paper",
              DOT_CLASS[mark.level],
            )}
            style={{ left: `${percentOf(mark.offset, total)}%` }}
          />
        ))}
        <span
          className="pointer-events-none absolute top-2 -ml-[7px] size-3.5 rounded-full border-3 border-navy bg-paper shadow-knob"
          style={{ left: `${percent}%` }}
        />
      </div>
      <SegmentedControl
        aria-label="播放速度"
        numeric
        options={SPEED_ITEMS}
        value={String(speed) as `${ReplaySpeed}`}
        onValueChange={(value) => onSpeedChange(Number(value) as ReplaySpeed)}
      />
      <label className="inline-flex shrink-0 cursor-pointer items-center gap-s2 text-12 text-text-2">
        <Checkbox
          checked={skipInactive}
          disabled={disabled}
          onCheckedChange={(checked) => onSkipInactiveChange(checked === true)}
        />
        略過閒置
      </label>
    </div>
  );
}
