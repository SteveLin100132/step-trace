/**
 * 獨立小視窗（manager.html）的 hash 路由。service worker、頁面、client 共用，不碰任何 chrome API。
 *
 * - `#/recordings`：全部錄製（任務 11）
 * - `#/recordings?host=<網域>`：全部錄製，並把網域篩選換成這個網域（任務 19：從 side panel、小選單、膠囊打開時帶入
 *   目前分頁的網域）。`host=` 空值表示打開的地方沒有網域（例如 chrome:// 頁面），網域篩選換回全部。
 *   頁面套用後會把 hash 換回 `#/recordings`，之後直接切路由不會再改篩選，再次從外面打開也一定收得到 hashchange。
 * - `#/replay/<recordingId>?t=<毫秒>&speed=<倍數>`：回放（任務 10）；`t` 省略表示從頭播放，
 *   `speed` 省略表示 1×（任務 17：從網頁上回放改用小視窗時帶過來）
 */

export type ManagerRoute =
  | {
      name: "recordings";
      /** 打開時要換成的網域篩選（見檔頭）；省略時不動篩選 */
      host?: string;
    }
  | {
      name: "replay";
      recordingId: string;
      /** 從這個時間開始播放（距離錄製開始的毫秒數）；省略時從頭 */
      t?: number;
      /** 播放速度（1、2、4）；省略時 1× */
      speed?: number;
    };

export const RECORDINGS_ROUTE: ManagerRoute = Object.freeze({ name: "recordings" });

export const APP_NAME = "StepTrace";

/** 路由 → hash 字串（含 `#`） */
export function formatRoute(route: ManagerRoute): string {
  if (route.name === "replay") {
    const t = normalizeTime(route.t);
    const speed = normalizeRouteSpeed(route.speed);
    const query = [t === undefined ? "" : `t=${t}`, speed === undefined ? "" : `speed=${speed}`].filter(Boolean).join("&");
    return `#/replay/${encodeURIComponent(route.recordingId)}${query ? `?${query}` : ""}`;
  }
  return route.host === undefined ? "#/recordings" : `#/recordings?host=${encodeURIComponent(route.host)}`;
}

/**
 * hash 字串（可以有或沒有開頭的 `#`）→ 路由。
 * 看不懂的 hash 回傳 null，呼叫端自己決定要不要改成清單（頁面會 replace 成 `#/recordings`）。
 * 空字串、`#`、`#/` 視為清單。
 */
export function parseRoute(hash: string): ManagerRoute | null {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  const [path = "", query = ""] = splitOnce(raw, "?");
  const segments = path.split("/").filter(Boolean);

  if (segments.length === 0) return RECORDINGS_ROUTE;
  if (segments[0] === "recordings" && segments.length === 1) {
    const host = new URLSearchParams(query).get("host");
    return host === null ? RECORDINGS_ROUTE : { name: "recordings", host: host.trim() };
  }
  if (segments[0] === "replay" && segments.length === 2) {
    let recordingId: string;
    try {
      recordingId = decodeURIComponent(segments[1]!);
    } catch {
      return null;
    }
    if (!recordingId) return null;
    const params = new URLSearchParams(query);
    const t = normalizeTime(Number(params.get("t") ?? Number.NaN));
    const speed = normalizeRouteSpeed(Number(params.get("speed") ?? Number.NaN));
    const route: ManagerRoute = { name: "replay", recordingId };
    if (t !== undefined) route.t = t;
    if (speed !== undefined) route.speed = speed;
    return route;
  }
  return null;
}

/** 正規化 hash（看不懂的變成清單），service worker 收到 openManager 時用 */
export function normalizeRouteHash(hash: string): string {
  return formatRoute(parseRoute(hash) ?? RECORDINGS_ROUTE);
}

export function routesEqual(a: ManagerRoute, b: ManagerRoute): boolean {
  return formatRoute(a) === formatRoute(b);
}

/**
 * 文件標題：「全部錄製｜StepTrace」、「回放：<名稱>｜StepTrace」。
 * 回放還不知道名稱（讀取中、找不到）時是「回放｜StepTrace」。
 */
export function managerTitle(route: ManagerRoute, recordingName?: string | null): string {
  if (route.name === "replay") {
    const name = recordingName?.trim();
    return name ? `回放：${name}｜${APP_NAME}` : `回放｜${APP_NAME}`;
  }
  return `全部錄製｜${APP_NAME}`;
}

function normalizeTime(t: number | undefined): number | undefined {
  if (t === undefined || !Number.isFinite(t) || t < 0) return undefined;
  return Math.floor(t);
}

/** 路由只記 2×、4×（1× 是預設，不寫進網址） */
function normalizeRouteSpeed(speed: number | undefined): number | undefined {
  return speed === 2 || speed === 4 ? speed : undefined;
}

function splitOnce(value: string, separator: string): [string, string] {
  const index = value.indexOf(separator);
  return index === -1 ? [value, ""] : [value.slice(0, index), value.slice(index + 1)];
}
