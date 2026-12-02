// 步跡元件吃的資料型別。只描述「畫面需要什麼」，不依賴 rrweb 或 src/lib/recording。
// 任務 02 的 toMarkers／toRoute 完成後，由主 session 寫轉換或讓它們直接輸出這些型別。

/** 計時點重要性：1＝換頁、開始錄製（10px 海軍藍）；2＝角色、情境（7px 海軍中調）；3＝動作、重設（5px 灰） */
export type CheckpointLevel = 1 | 2 | 3;

/** 一個計時點（列表的一列）。列表與路線兩種模式都由同一份 CheckpointItem[] 產生。 */
export interface CheckpointItem {
  /** 穩定的 key，也用來標示目前位置（例如事件的 timestamp 字串） */
  id: string;
  /** 距離錄製開始的毫秒數；點擊時回傳給呼叫端用來跳轉 */
  offset: number;
  /** 自訂事件的 tag：recording-start、page、role、scenario、action、reset… 元件只拿來放在 data-tag 上 */
  tag: string;
  level: CheckpointLevel;
  /** 列表的主文字，例如「頁面：待簽核清單」「動作：核准申請」「開始錄製」 */
  label: string;
  /** 列表的小字補充，例如路徑「/approvals」或開始錄製時的頁名 */
  detail?: string;
  /**
   * 有值就代表「這一點是路線上的一個車站」（換頁、開始錄製）。
   * name 是車站名（頁面標題），path 是車站下的小字（路徑或網域＋路徑）。
   * 其他沒有 station 的點，路線模式會掛在前一個車站下面。
   */
  station?: { name: string; path?: string };
}

/** 路線模式的一站（由 toRouteStations 從 CheckpointItem[] 算出） */
export interface RouteStation {
  /** 這一站本身的計時點；第一個點不是車站時，會用它當一個沒有路徑的起點站 */
  item: CheckpointItem;
  name: string;
  path?: string;
  /** 掛在這一站和下一站之間的事件 */
  events: CheckpointItem[];
}

export type CheckpointsView = "list" | "route";

/**
 * 目前位置的意義：
 * - live：錄製中，最新一點用金橘（列表淺底、車站金橘框加光圈）
 * - playback：回放中，目前位置用海軍淺底與海軍藍粗體
 */
export type CheckpointsMode = "live" | "playback" | "static";

/** 事件軌（管理頁每列的縮小時間條）上的一個點 */
export interface StripMark {
  offset: number;
  level: CheckpointLevel;
}
