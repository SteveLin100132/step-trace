import type { WindowBounds } from "@/lib/storage/prefs";

/**
 * 獨立小視窗的位置與大小（純函式，service worker 和頁面共用）。
 */

export type { WindowBounds };

/** 螢幕的可用範圍（扣掉 Dock、工作列），對應 `screen.availLeft/availTop/availWidth/availHeight` */
export interface ScreenArea {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** 開窗用的位置大小：沒有螢幕資訊時只給大小，位置交給 Chrome */
export type CreateBounds = Pick<WindowBounds, "width" | "height"> & Partial<Pick<WindowBounds, "left" | "top">>;

export const DEFAULT_MANAGER_WIDTH = 1100;
export const DEFAULT_MANAGER_HEIGHT = 720;
/** 比這個小的記錄視為壞掉（例如被縮到最小時記下來的），不採用 */
export const MIN_MANAGER_WIDTH = 480;
export const MIN_MANAGER_HEIGHT = 360;
/** 判斷「超出螢幕」時容許的誤差（視窗陰影、Windows 最大化時的 -8px 邊框） */
export const SCREEN_TOLERANCE = 16;

/** 預設 1100×720；有螢幕資訊時縮到放得下並置中 */
export function defaultManagerBounds(area?: ScreenArea | null): CreateBounds {
  if (!area || !isFiniteRect(area) || area.width <= 0 || area.height <= 0) {
    return { width: DEFAULT_MANAGER_WIDTH, height: DEFAULT_MANAGER_HEIGHT };
  }
  const width = Math.min(DEFAULT_MANAGER_WIDTH, Math.floor(area.width));
  const height = Math.min(DEFAULT_MANAGER_HEIGHT, Math.floor(area.height));
  return {
    width,
    height,
    left: Math.round(area.left + (area.width - width) / 2),
    top: Math.round(area.top + (area.height - height) / 2),
  };
}

/** 記錄下來的位置大小可不可以用（數字都正常、不小於最小尺寸） */
export function isUsableBounds(bounds: unknown): bounds is WindowBounds {
  if (typeof bounds !== "object" || bounds === null) return false;
  const b = bounds as Partial<WindowBounds>;
  return (
    isFiniteRect(b) && (b.width as number) >= MIN_MANAGER_WIDTH && (b.height as number) >= MIN_MANAGER_HEIGHT
  );
}

/** 視窗是否完整在螢幕的可用範圍內（容許 SCREEN_TOLERANCE 的誤差） */
export function isWithinArea(bounds: WindowBounds, area: ScreenArea): boolean {
  const t = SCREEN_TOLERANCE;
  return (
    bounds.left >= area.left - t &&
    bounds.top >= area.top - t &&
    bounds.left + bounds.width <= area.left + area.width + t &&
    bounds.top + bounds.height <= area.top + area.height + t
  );
}

/**
 * 頁面打開後檢查自己的視窗：超出所在螢幕（例如上次放在已經拔掉的外接螢幕、螢幕解析度變小）時，
 * 回傳要改成的預設位置大小；沒問題時回傳 null。
 */
export function fitBoundsToArea(bounds: WindowBounds, area: ScreenArea): WindowBounds | null {
  if (isWithinArea(bounds, area)) return null;
  const fallback = defaultManagerBounds(area);
  return {
    width: fallback.width,
    height: fallback.height,
    left: fallback.left ?? area.left,
    top: fallback.top ?? area.top,
  };
}

function isFiniteRect(b: Partial<WindowBounds>): boolean {
  return [b.left, b.top, b.width, b.height].every((v) => typeof v === "number" && Number.isFinite(v));
}
