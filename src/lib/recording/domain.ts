import { customDataOf } from "./summarize";
import { startHostOf } from "./edit";
import type { eventWithTime } from "./types";

/**
 * 依網域顯示錄製（任務 19）用的純函式。
 *
 * - 錄製的網域：開始錄製時的網域（含 port），中途跳到其他網域仍算起始網域。
 *   從錄製檔第一個頁面網址推得（第一筆 Meta 的 `href`，沒有就第一筆 `page.url`）；都沒有時是空字串＝未知網域。
 * - 網頁送的功能：錄製檔裡 `feature` 的值，扣掉擴充功能以網域代替的預設值（`feature` 等於那一頁的網域）。
 *   錄製檔格式不變，自動寫入的 page 仍以網域當 `feature`（和參考實作相容）；只是清單與篩選不把它當功能。
 */

/** 未知網域的顯示文字 */
export const UNKNOWN_HOST_LABEL = "未知網域";

/** 網域的顯示文字：空字串是「未知網域」 */
export function hostLabel(host: string | undefined): string {
  return host ? host : UNKNOWN_HOST_LABEL;
}

function urlHostOf(url: unknown): string {
  if (typeof url !== "string") return "";
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

/** 錄製的網域（見檔頭說明）；推不出來時是空字串 */
export function recordingHostOf(events: readonly eventWithTime[]): string {
  return startHostOf(events);
}

/** `feature` 是不是以網域代替的預設值（等於那一頁的網域） */
export function isHostFeature(feature: string, pageHost: string): boolean {
  return !!pageHost && feature === pageHost;
}

/**
 * 網頁真正送來的功能（依第一次出現的順序）。
 * 每個帶 `feature` 的自訂事件（recording-start 除外，和 summarize 相同）都判斷它所在頁面的網域：
 * 事件自己有 `url` 就用它的網域，否則用前面最近一個 Meta／page 網址的網域。等於那個網域的不算。
 */
export function pageFeaturesOf(events: readonly eventWithTime[]): string[] {
  const features = new Set<string>();
  let currentHost = "";
  for (const event of events) {
    if (event.type === 4) {
      const host = urlHostOf((event.data as { href?: unknown } | undefined)?.href);
      if (host) currentHost = host;
      continue;
    }
    const data = customDataOf(event);
    if (!data) continue;
    const payload = data.payload;
    const ownHost = urlHostOf(payload?.url);
    if (ownHost) currentHost = ownHost;
    const feature = payload?.feature;
    if (data.tag === "recording-start" || typeof feature !== "string" || !feature) continue;
    if (isHostFeature(feature, ownHost || currentHost)) continue;
    features.add(feature);
  }
  return [...features];
}

/** 中繼資料的 `host`、`pageFeatures` 兩個欄位（存檔、匯入、補寫都用這個） */
export function domainInfoOf(events: readonly eventWithTime[]): { host: string; pageFeatures: string[] } {
  return { host: recordingHostOf(events), pageFeatures: pageFeaturesOf(events) };
}

/** 中繼資料缺 `host` 或 `pageFeatures`（任務 19 之前存的錄製），要讀事件補上 */
export function needsDomainInfo(meta: { host?: string; pageFeatures?: string[] }): boolean {
  return typeof meta.host !== "string" || !Array.isArray(meta.pageFeatures);
}
