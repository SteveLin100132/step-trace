import type { CheckpointItem, RouteStation } from "./types";

/**
 * 把同一份計時點分成路線上的車站：有 station 的點開一站，其他點掛在前一站下面。
 * 第一個點不是車站時（理論上不會發生，開始錄製一定帶頁面），用它當起點站。
 */
export function toRouteStations(items: readonly CheckpointItem[]): RouteStation[] {
  const stations: RouteStation[] = [];
  for (const item of items) {
    const last = stations[stations.length - 1];
    if (item.station || !last) {
      stations.push({
        item,
        name: item.station?.name ?? item.label,
        path: item.station?.path,
        events: [],
      });
    } else {
      last.events.push(item);
    }
  }
  return stations;
}

/** 找出某個計時點屬於哪一站（目前位置標在車站上用） */
export function stationIndexOf(stations: readonly RouteStation[], itemId: string | undefined): number {
  if (itemId === undefined) return -1;
  return stations.findIndex((s) => s.item.id === itemId || s.events.some((e) => e.id === itemId));
}
