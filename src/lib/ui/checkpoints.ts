import type { CheckpointItem } from "@/components/steptrace";
import { toMarkers, type eventWithTime, type Marker } from "@/lib/recording";

/**
 * 把任務 02 的 `toMarkers` 輸出轉成 `Checkpoints` 元件吃的 `CheckpointItem[]`。
 * 列表和路線兩種檢視都由同一份 items 產生（路線由元件的 `toRouteStations` 算），所以這裡只用 `toMarkers`。
 *
 * 轉換規則（對齊畫面稿 side-panel.html／replay.html）：
 * - 「開始錄製」後面緊接著的換頁併進開始錄製這一點：列表顯示「開始錄製 / 頁名」，路線的第一站是那一頁。
 * - 換頁前的「重新載入後繼續錄製」（擴充功能每次換頁都會先寫一筆）不列；同一頁重新整理的才列。
 * - 換頁是路線的車站；只經過一個網域時路徑只寫路徑，跨網域時寫「網域＋路徑」。
 *   列表小字：和起始網域相同時寫路徑，不同時寫網域。
 * - id 是 `m<在 toMarkers 裡的位置>`。錄製中 timeline 只會往後加，所以同一點的 id 不會變（目前位置的高亮不會跳）。
 */

const PAGE_PREFIX = "頁面：";
const START_TEXT = "開始錄製";
const RESUMED_TEXT = "重新載入後繼續錄製";

export interface CheckpointData {
  items: CheckpointItem[];
  /** 經過的網域，依第一次出現的順序 */
  hosts: string[];
  /** 標題旁的數量說明，例如「7 個 · 3 頁」「9 個 · 4 頁 · 2 個網域」 */
  summary: string;
}

/** 從 rrweb 事件（或錄製中的 `state.timeline`）直接算出計時點 */
export function checkpointsOf(events: eventWithTime[]): CheckpointData {
  return checkpointDataOf(toMarkers(events));
}

/** 已經有 `toMarkers` 的結果時用這個 */
export function checkpointDataOf(markers: readonly Marker[]): CheckpointData {
  const items = toCheckpointItems(markers);
  const hosts = hostsOf(markers);
  return { items, hosts, summary: checkpointSummary(items, hosts.length) };
}

export function hostsOf(markers: readonly Marker[]): string[] {
  const hosts: string[] = [];
  for (const m of markers) if (m.host && !hosts.includes(m.host)) hosts.push(m.host);
  return hosts;
}

/** 頁名：「頁面：待簽核清單」→「待簽核清單」 */
function pageNameOf(marker: Marker): string {
  return marker.text.startsWith(PAGE_PREFIX) ? marker.text.slice(PAGE_PREFIX.length) : marker.text;
}

export function toCheckpointItems(markers: readonly Marker[]): CheckpointItem[] {
  const hosts = hostsOf(markers);
  const multiHost = hosts.length > 1;
  const firstHost = hosts[0];
  const stationPath = (m: Marker) => (m.path === undefined ? undefined : multiHost ? `${m.host ?? ""}${m.path}` : m.path);
  const listDetail = (m: Marker) => (m.host && m.host !== firstHost ? m.host : m.path);

  const items: CheckpointItem[] = [];
  for (let index = 0; index < markers.length; index++) {
    const marker = markers[index]!;
    const next = markers[index + 1];
    const base = { id: `m${index}`, offset: marker.offset, tag: marker.tag, level: marker.level, label: marker.text };

    if (marker.tag === "recording-start" && marker.text === START_TEXT) {
      if (next?.tag === "page") {
        // 開始錄製的那一頁：併成一點，用開始錄製的時間
        const name = pageNameOf(next);
        items.push({ ...base, detail: name, station: { name, path: stationPath(next) } });
        index++;
      } else {
        items.push({ ...base, station: { name: START_TEXT } });
      }
      continue;
    }
    // 換頁前的接續（toMarkers 已經去掉同一頁的 page，後面接 page 就一定是換到別頁）
    if (marker.text === RESUMED_TEXT && next?.tag === "page") continue;

    if (marker.tag === "page") {
      items.push({
        ...base,
        detail: listDetail(marker),
        station: { name: pageNameOf(marker), path: stationPath(marker) },
      });
      continue;
    }
    items.push(base);
  }
  return items;
}

/** 「7 個 · 3 頁」，經過兩個以上網域時加「 · 2 個網域」；沒有計時點時是空字串 */
export function checkpointSummary(items: readonly CheckpointItem[], hostCount = 0): string {
  if (items.length === 0) return "";
  const pages = items.filter((item) => item.station).length;
  const parts = [`${items.length} 個`, `${pages} 頁`];
  if (hostCount > 1) parts.push(`${hostCount} 個網域`);
  return parts.join(" · ");
}

/** 回放用：時間 `offset`（毫秒）時的目前位置，也就是最後一個 offset ≤ 它的計時點；還沒到第一點時 undefined */
export function checkpointAt(items: readonly CheckpointItem[], offset: number): CheckpointItem | undefined {
  let found: CheckpointItem | undefined;
  for (const item of items) {
    if (item.offset > offset) break;
    found = item;
  }
  return found;
}
