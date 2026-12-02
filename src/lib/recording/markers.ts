import { MARK_LEVELS, NOT_RECORDED } from "./constants";
import { compressPauses } from "./pauses";
import { customDataOf } from "./summarize";
import type { CustomEventData, MarkLevel, RecordingEventTag, eventWithTime } from "./types";

/** 列表模式的一個計時點 */
export interface Marker {
  /** 和第一個事件的時間差（毫秒），回放時用來跳轉 */
  offset: number;
  /** describeEvent 的文字 */
  text: string;
  tag: RecordingEventTag;
  level: MarkLevel;
  /** 只有 page：網址與從網址拆出來的網域、路徑（舊格式的 page 沒有） */
  url?: string;
  host?: string;
  path?: string;
}

/** 路線模式的車站：一次換頁 */
export interface RouteStation extends Marker {
  tag: "page";
  /** 車站名稱：page，沒有就用 title、路徑 */
  title: string;
  feature?: string;
  role?: string;
  denied: boolean;
  /** 在這一站發生的其他事件（角色、情境、動作、重設、重新載入） */
  events: Marker[];
}

export interface Route {
  /** 第一個車站之前的事件（例如沒有 page 事件的錄製檔） */
  before: Marker[];
  stations: RouteStation[];
  /** 車站經過的網域，依第一次出現的順序 */
  hosts: string[];
}

const RESUMED_TEXT = "重新載入後繼續錄製";
const START_TEXT = "開始錄製";
/** 任務 21：暫停（recording-stop）之後的接續 recording-start */
export const PAUSE_RESUMED_TEXT = "暫停後繼續錄製";

const stringOf = (value: unknown) => (typeof value === "string" ? value : undefined);

function splitUrl(url: string | undefined): { host?: string; path?: string } {
  if (!url) return {};
  try {
    const parsed = new URL(url);
    return { host: parsed.host || undefined, path: `${parsed.pathname}${parsed.search}` };
  } catch {
    return {};
  }
}

/** page 事件顯示的名稱：page，沒有就用 title、網址路徑 */
function pageLabelOf(payload: Record<string, unknown>): string {
  return (
    stringOf(payload.page) || stringOf(payload.title) || splitUrl(stringOf(payload.url)).path || stringOf(payload.url) || NOT_RECORDED
  );
}

/**
 * 自訂事件的文字，事件清單和播放時的提示共用同一套名稱；回傳 null 表示不列出。
 * 用畫面稿的寫法（和參考實作的文字不同，只影響介面，錄製檔格式不變）：
 * page 不附角色（路徑由介面另外用小字顯示），非接續的 recording-start 是「開始錄製」。
 */
export function describeEvent({ tag, payload = {} }: CustomEventData): string | null {
  switch (tag) {
    case "page":
      return `頁面：${pageLabelOf(payload)}${payload.denied ? "（沒有權限）" : ""}`;
    case "role":
      return `切換角色：${payload.from} → ${payload.to}`;
    case "scenario":
      return `情境：${payload.label}`;
    case "action":
      return `動作：${payload.label}`;
    case "reset":
      return "重設資料";
    case "recording-start":
      return payload.resumed ? RESUMED_TEXT : START_TEXT;
    default:
      return null;
  }
}

/** 頁面是否和上一個 page 相同：功能、頁面（和擴充功能的網址）都沒變 */
function placeOf(payload: Record<string, unknown>): string {
  return JSON.stringify([payload.feature, payload.page, payload.url]);
}

interface Item {
  marker: Marker;
  data: CustomEventData;
  /** page 且功能、頁面都和上一個 page 相同 */
  samePlace: boolean;
}

/** 依序取出可以列出的自訂事件，標出重複的 page */
function itemsOf(raw: eventWithTime[]): Item[] {
  // 任務 21：時間用扣掉暫停區間的時間軸，和回放一致
  const events = compressPauses(raw);
  const first = events[0];
  if (!first) return [];
  let lastPlace: string | undefined;
  let started = false;
  let afterStop = false;
  const items: Item[] = [];
  for (const event of events) {
    const data = customDataOf(event);
    if (!data || !Object.hasOwn(MARK_LEVELS, data.tag)) continue;
    if (data.tag === "recording-stop") afterStop = true;
    let text = describeEvent(data);
    if (data.tag === "recording-start") {
      if (afterStop && data.payload?.resumed) text = PAUSE_RESUMED_TEXT;
      afterStop = false;
    }
    if (!text) continue;
    // 「開始錄製」只列第一筆
    if (text === START_TEXT) {
      if (started) continue;
      started = true;
    }
    const tag = data.tag as RecordingEventTag;
    const payload = data.payload ?? {};
    let samePlace = false;
    const marker: Marker = { offset: event.timestamp - first.timestamp, text, tag, level: MARK_LEVELS[tag] };
    if (tag === "page") {
      // 重新載入、切換角色、接續錄製時會再記一次目前的位置，功能和頁面都沒變就不列
      const place = placeOf(payload);
      samePlace = place === lastPlace;
      lastPlace = place;
      const url = stringOf(payload.url);
      if (url) Object.assign(marker, { url, ...splitUrl(url) });
    }
    items.push({ marker, data, samePlace });
  }
  return items;
}

/** 列表模式：把自訂事件轉成看得懂的文字，依時間排列 */
export function toMarkers(events: eventWithTime[]): Marker[] {
  const markers: Marker[] = [];
  for (const { marker, samePlace } of itemsOf(events)) {
    if (samePlace) continue;
    // 連續的「重新載入後繼續錄製」只留第一筆
    if (marker.text === RESUMED_TEXT && markers[markers.length - 1]?.text === RESUMED_TEXT) continue;
    markers.push(marker);
  }
  return markers;
}

/**
 * 路線模式：換頁是車站，其他事件掛在所屬車站下。
 * 換頁時會先寫一筆接續的 recording-start 再寫 page，這筆「重新載入」屬於換頁本身，不掛在上一站；
 * 同一頁重新整理（後面接著相同的 page）才掛在這一站下。重複的 page 不另外成站。
 */
export function toRoute(events: eventWithTime[]): Route {
  const route: Route = { before: [], stations: [], hosts: [] };
  const items = itemsOf(events);
  const current = () => route.stations[route.stations.length - 1]?.events ?? route.before;
  const append = (marker: Marker) => {
    const list = current();
    if (marker.text === RESUMED_TEXT && list[list.length - 1]?.text === RESUMED_TEXT) return;
    list.push(marker);
  };
  items.forEach(({ marker, data, samePlace }, index) => {
    // 「開始錄製」只在列表顯示，路線從第一站開始
    if (marker.text === START_TEXT) return;
    if (marker.tag === "page") {
      if (samePlace) return;
      const payload = data.payload ?? {};
      route.stations.push({
        ...marker,
        tag: "page",
        title: pageLabelOf(payload),
        feature: stringOf(payload.feature),
        role: stringOf(payload.role),
        denied: Boolean(payload.denied),
        events: [],
      });
      if (marker.host && !route.hosts.includes(marker.host)) route.hosts.push(marker.host);
      return;
    }
    if (marker.text === RESUMED_TEXT) {
      // 連續幾筆接續後才換頁（例如換頁中途又重新整理）也都算換頁的
      const next = items.slice(index + 1).find((item) => item.marker.text !== RESUMED_TEXT);
      if (next?.marker.tag === "page" && !next.samePlace) return;
    }
    append(marker);
  });
  return route;
}
