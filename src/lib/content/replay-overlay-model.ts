import type { CheckpointItem } from "@/components/steptrace/types";
import { keySeekTarget, SPEED_OPTIONS, stepSpeed, type ReplaySpeed } from "@/lib/replay/player";

/**
 * 網頁上回放覆蓋層（任務 17）不碰 DOM 的邏輯：縮放置中、鍵盤、焦點限制、計時點清單。
 * 專案沒有 jsdom，DOM 接線在 replay-overlay.ts，這裡的規則都有單元測試。
 */

export interface Size {
  width: number;
  height: number;
}

export interface StageFit {
  scale: number;
  left: number;
  top: number;
}

/**
 * 錄到的畫面放進目前的視窗：一樣大或比較小時 1:1（置中、周圍留邊），比較大時等比縮小並置中。
 * 不會放大。
 */
export function fitStage(viewport: Size, recorded: Size): StageFit {
  if (!(recorded.width > 0) || !(recorded.height > 0) || !(viewport.width > 0) || !(viewport.height > 0)) {
    return { scale: 1, left: 0, top: 0 };
  }
  const scale = Math.min(1, viewport.width / recorded.width, viewport.height / recorded.height);
  return {
    scale,
    left: Math.round((viewport.width - recorded.width * scale) / 2),
    top: Math.round((viewport.height - recorded.height * scale) / 2),
  };
}

/** 焦點限制在控制列（和打開的計時點清單）裡：Tab 往後、Shift+Tab 往前，頭尾循環 */
export function nextFocusIndex(count: number, current: number, backwards: boolean): number {
  if (count <= 0) return -1;
  if (current < 0 || current >= count) return backwards ? count - 1 : 0;
  return (current + (backwards ? -1 : 1) + count) % count;
}

/** 焦點目前在哪一類元素上 */
export type FocusRole = "track" | "checkpoint" | "speed" | "other";

export type OverlayKeyAction =
  | { kind: "exit" }
  | { kind: "close-checkpoints" }
  | { kind: "toggle" }
  | { kind: "seek"; ms: number }
  | { kind: "move-checkpoint"; index: number }
  /** 換播放速度；`focus` 為 true 時焦點跟著移到那一格（在速度群組裡用方向鍵） */
  | { kind: "speed"; speed: ReplaySpeed; focus: boolean }
  /** 收起／展開控制列（H） */
  | { kind: "toggle-bar" }
  | { kind: "none" };

export interface OverlayKeyContext {
  key: string;
  focus: FocusRole;
  checkpointsOpen: boolean;
  /** 目前播放位置與長度（進度條鍵盤操作） */
  time: number;
  total: number;
  /** 焦點在計時點清單時：第幾個、共幾個 */
  checkpointIndex?: number;
  checkpointCount?: number;
  /** 目前的播放速度 */
  speed?: ReplaySpeed;
}

/**
 * 覆蓋層的按鍵（Tab 另外處理）：
 * - Esc：計時點清單開著就先關清單，否則離開回放。
 * - 進度條：左右鍵 ±5 秒、Home／End（和回放頁相同）。
 * - 計時點清單：上下鍵移動、Home／End 到頭尾（Enter／空白鍵是按鈕自己的點擊）。
 * - 速度群組（一個 Tab 停留點）：左右鍵在 1×／2×／4× 之間切換（頭尾循環，和小視窗的分段切換相同）。
 * - 任何地方：H 收起／展開控制列；`>` 加快一格、`<` 放慢一格（到頭不動）；k 播放／暫停（空白鍵和 Enter 交給按鈕本身）。
 */
export function overlayKeyAction(ctx: OverlayKeyContext): OverlayKeyAction {
  if (ctx.key === "Escape" || ctx.key === "Esc") {
    return ctx.checkpointsOpen ? { kind: "close-checkpoints" } : { kind: "exit" };
  }
  // H 收起／展開控制列（覆蓋層裡沒有文字輸入框，不會和打字衝突）
  if (ctx.key === "h" || ctx.key === "H") return { kind: "toggle-bar" };
  const speed = ctx.speed ?? 1;
  if (ctx.focus === "speed" && (ctx.key === "ArrowLeft" || ctx.key === "ArrowRight")) {
    const index = SPEED_OPTIONS.indexOf(speed);
    const step = ctx.key === "ArrowRight" ? 1 : -1;
    return { kind: "speed", speed: SPEED_OPTIONS[(index + step + SPEED_OPTIONS.length) % SPEED_OPTIONS.length]!, focus: true };
  }
  if (ctx.key === ">" || ctx.key === "<") {
    const next = stepSpeed(speed, ctx.key === ">" ? 1 : -1);
    return next === speed ? { kind: "none" } : { kind: "speed", speed: next, focus: ctx.focus === "speed" };
  }
  if (ctx.focus === "track") {
    const ms = keySeekTarget(ctx.key, ctx.time, ctx.total);
    return ms === null ? { kind: "none" } : { kind: "seek", ms };
  }
  if (ctx.focus === "checkpoint" && ctx.checkpointCount) {
    const count = ctx.checkpointCount;
    const index = ctx.checkpointIndex ?? 0;
    switch (ctx.key) {
      case "ArrowDown":
        return { kind: "move-checkpoint", index: (index + 1) % count };
      case "ArrowUp":
        return { kind: "move-checkpoint", index: (index - 1 + count) % count };
      case "Home":
        return { kind: "move-checkpoint", index: 0 };
      case "End":
        return { kind: "move-checkpoint", index: count - 1 };
    }
  }
  if (ctx.key === "k" || ctx.key === "K") return { kind: "toggle" };
  return { kind: "none" };
}

/** 播放位置所在的計時點（最後一個 offset ≤ ms 的）；在第一點之前回傳 -1 */
export function checkpointIndexAt(items: readonly Pick<CheckpointItem, "offset">[], ms: number): number {
  let found = -1;
  for (let i = 0; i < items.length; i++) {
    if (items[i]!.offset <= ms) found = i;
    else break;
  }
  return found;
}

/** 時間顯示用的播放位置：不超過長度、不小於 0 */
export function clampTime(ms: number, total: number): number {
  if (!Number.isFinite(ms)) return 0;
  return Math.min(Math.max(0, total), Math.max(0, ms));
}

// ─── 控制列收起與固定（2026-12-01 追加） ───────────────────────────────

/** 滑鼠離開控制列（或開始播放）多久後自動收起 */
export const AUTO_COLLAPSE_MS = 2000;

export interface CollapseInputs {
  playing: boolean;
  /** 使用者按了「固定」 */
  pinned: boolean;
  /** 滑鼠在控制列（或計時點清單）上 */
  hovering: boolean;
  /** 正在拖動進度條 */
  dragging: boolean;
  checkpointsOpen: boolean;
  /** 正在用鍵盤操作控制列（焦點在控制列裡，而且最近一次操作是鍵盤） */
  keyboardInBar: boolean;
}

/** 可不可以自動收起：只在播放中，而且沒有固定、沒有在用控制列 */
export function canAutoCollapse(i: CollapseInputs): boolean {
  return i.playing && !i.pinned && !i.hovering && !i.dragging && !i.checkpointsOpen && !i.keyboardInBar;
}

export interface CollapseTimers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const realCollapseTimers: CollapseTimers = {
  setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/**
 * 控制列的收起狀態。條件一直滿足 2 秒才自動收起；條件中途不滿足就重新計時。
 * 「收起」按鈕和 H 不管條件都會收（固定時也是）；展開後照條件重新計時（固定時不會再自動收）。
 */
export class BarCollapse {
  collapsed = false;
  private inputs: CollapseInputs = {
    playing: false,
    pinned: false,
    hovering: false,
    dragging: false,
    checkpointsOpen: false,
    keyboardInBar: false,
  };
  private timer: unknown = null;

  constructor(
    private readonly onChange: (collapsed: boolean, reason: "auto" | "manual") => void,
    private readonly timers: CollapseTimers = realCollapseTimers,
  ) {}

  update(patch: Partial<CollapseInputs>): void {
    this.inputs = { ...this.inputs, ...patch };
    this.schedule();
  }

  get state(): Readonly<CollapseInputs> {
    return this.inputs;
  }

  collapse(): void {
    this.set(true, "manual");
  }

  expand(): void {
    this.set(false, "manual");
  }

  toggle(): void {
    this.set(!this.collapsed, "manual");
  }

  dispose(): void {
    this.clear();
  }

  private set(collapsed: boolean, reason: "auto" | "manual"): void {
    this.clear();
    if (collapsed !== this.collapsed) {
      this.collapsed = collapsed;
      this.onChange(collapsed, reason);
    }
    this.schedule();
  }

  private schedule(): void {
    this.clear();
    if (this.collapsed || !canAutoCollapse(this.inputs)) return;
    this.timer = this.timers.setTimeout(() => {
      this.timer = null;
      if (!this.collapsed && canAutoCollapse(this.inputs)) this.set(true, "auto");
    }, AUTO_COLLAPSE_MS);
  }

  private clear(): void {
    if (this.timer !== null) this.timers.clearTimeout(this.timer);
    this.timer = null;
  }
}
