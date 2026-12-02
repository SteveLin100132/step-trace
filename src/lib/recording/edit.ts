import { NOT_RECORDED } from "./constants";
import { customDataOf, fingerprintOf, summarize } from "./summarize";
import type { eventWithTime } from "./types";

/**
 * 編輯錄製（任務 18）：改操作情境名稱與開始錄製時的角色。
 *
 * 錄製檔裡沒有欄位標明一筆 `page` 是擴充功能自動寫的還是網頁透過橋接送的（網頁送的 page 也會被補上 url、title），
 * 所以用寫入時的規則（`pagePayloadOf`、`PageContextStore`）倒推。依事件順序追蹤「目前網址」（type 4 Meta 的 href、page 的 url）
 * 與各網域「網頁送過的 feature／role」，一筆 `page` 同時符合下面條件才算「自動寫入、以開始時角色為預設」：
 *
 * 1. payload 只有 `url`、`title`、`page`、`feature`、`role`（網頁送的常帶 `denied` 或其他欄位）；
 * 2. 這個網域還沒出現過網頁送的角色（`role` 事件的 `to`，或網頁送的 `page` 的 `role`）；
 * 3. `feature` 等於自動寫入時會用的值（網頁送過的 feature，沒有就是網域）；
 * 4. `role` 等於這一段 `recording-start.role`（沒有就是「未記錄」）。
 *
 * 不符合的 page 都當成網頁送的，不改。唯一分不出來的情況：網頁在某個網域第一次送 page，而且剛好
 * feature＝網域、role＝開始時角色、沒有其他欄位；這時會被當成自動寫入一起改（值本來就和開始時角色相同）。
 */

export interface RecordingEdit {
  /** 新的操作情境名稱（會去掉前後空白；空的不接受） */
  name: string;
  /** 新的開始錄製時角色；空字串或省略表示清空 */
  role?: string;
}

/** 錄製中出現的一個角色，以及它從哪裡來 */
export interface RecordingRoleSource {
  role: string;
  /** 開始錄製時填的（recording-start 的 role，或以它為預設自動寫入的 page）：編輯時會跟著改 */
  fromStart: boolean;
  /** 網頁透過橋接送的（role 事件、網頁送的 page）：編輯時不會改 */
  fromPage: boolean;
}

const AUTO_PAGE_KEYS = new Set(["url", "title", "page", "feature", "role"]);

const isString = (value: unknown): value is string => typeof value === "string";

function hostOf(url: unknown): string {
  if (!isString(url)) return "";
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

/** 第一個 recording-start 的角色（去掉空白後是空的視為沒有） */
export function startRoleOf(events: readonly eventWithTime[]): string | undefined {
  for (const event of events) {
    const data = customDataOf(event);
    if (data?.tag !== "recording-start") continue;
    const role = data.payload?.role;
    return isString(role) && role.trim() ? role.trim() : undefined;
  }
  return undefined;
}

/** 錄製起始網址的網域（第一個 Meta 事件的 href，沒有就看第一個帶 url 的 page）；記住角色用 */
export function startHostOf(events: readonly eventWithTime[]): string {
  for (const event of events) {
    if (event.type === 4) {
      const host = hostOf((event.data as { href?: unknown } | undefined)?.href);
      if (host) return host;
    }
    const data = customDataOf(event);
    if (data?.tag === "page") {
      const host = hostOf(data.payload?.url);
      if (host) return host;
    }
  }
  return "";
}

/** 每個自訂事件的來源分類 */
interface Classified {
  /** 自動寫入、以開始時角色為預設的 page 事件在陣列裡的位置 */
  autoPages: Set<number>;
  /** recording-start 在陣列裡的位置 */
  starts: number[];
  /** recording-stop 在陣列裡的位置 */
  stops: number[];
}

function classify(events: readonly eventWithTime[]): Classified {
  const autoPages = new Set<number>();
  const starts: number[] = [];
  const stops: number[] = [];
  const context = new Map<string, { feature?: string; role?: string }>();
  let currentHost = "";
  let segmentRole = NOT_RECORDED;

  const remember = (host: string, patch: { feature?: unknown; role?: unknown }) => {
    if (!host) return;
    const next = { ...context.get(host) };
    if (isString(patch.feature) && patch.feature) next.feature = patch.feature;
    if (isString(patch.role) && patch.role) next.role = patch.role;
    context.set(host, next);
  };

  events.forEach((event, index) => {
    if (event.type === 4) {
      const host = hostOf((event.data as { href?: unknown } | undefined)?.href);
      if (host) currentHost = host;
      return;
    }
    const data = customDataOf(event);
    if (!data) return;
    const payload = data.payload ?? {};
    switch (data.tag) {
      case "recording-start": {
        starts.push(index);
        const role = payload.role;
        segmentRole = isString(role) && role.trim() ? role.trim() : NOT_RECORDED;
        break;
      }
      case "recording-stop":
        stops.push(index);
        break;
      case "role":
        remember(currentHost, { role: payload.to });
        break;
      case "page": {
        const host = hostOf(payload.url) || currentHost;
        if (hostOf(payload.url)) currentHost = host;
        const known = context.get(host);
        const auto =
          isString(payload.url) &&
          !!host &&
          Object.keys(payload).every((key) => AUTO_PAGE_KEYS.has(key)) &&
          !known?.role &&
          payload.feature === (known?.feature || host) &&
          payload.role === segmentRole;
        if (auto) autoPages.add(index);
        else remember(host, payload);
        break;
      }
    }
  });
  return { autoPages, starts, stops };
}

/** 錄製中出現的角色（依第一次出現的順序），標示哪些會跟著編輯改、哪些是網頁送的 */
export function recordingRoleSources(events: readonly eventWithTime[]): RecordingRoleSource[] {
  const { autoPages } = classify(events);
  const result = new Map<string, RecordingRoleSource>();
  const add = (role: unknown, fromStart: boolean) => {
    if (!isString(role) || !role) return;
    const entry = result.get(role) ?? { role, fromStart: false, fromPage: false };
    if (fromStart) entry.fromStart = true;
    else entry.fromPage = true;
    result.set(role, entry);
  };
  events.forEach((event, index) => {
    const data = customDataOf(event);
    if (!data) return;
    if (data.tag === "recording-start") add(data.payload?.role, true);
    else if (data.tag === "page") add(data.payload?.role, autoPages.has(index));
    else if (data.tag === "role") add(data.payload?.to, false);
  });
  return [...result.values()];
}

export interface EditedRecording {
  events: eventWithTime[];
  name: string;
  /** 新的開始時角色；清空時是 undefined */
  role?: string;
  fingerprint: string;
  features: string[];
  roles: string[];
  size: number;
  /** 實際改到的事件數 */
  changed: number;
}

/**
 * 改寫錄製檔：所有 recording-start／recording-stop 的 name、所有 recording-start 的 role（清空時移除欄位）、
 * 自動寫入的 page 的 role（清空時是「未記錄」）。事件的時間、順序、其他欄位不變；沒改到的事件沿用原物件。
 * 回傳新的事件和重算的指紋、角色清單、大小。
 */
export function editRecordingEvents(events: readonly eventWithTime[], edit: RecordingEdit): EditedRecording {
  const name = edit.name.trim();
  if (!name) throw new Error("操作情境名稱不能空白");
  const role = edit.role?.trim() || undefined;
  const { autoPages, starts, stops } = classify(events);
  const startSet = new Set(starts);
  const stopSet = new Set(stops);
  let changed = 0;

  const next = events.map((event, index) => {
    const data = customDataOf(event);
    if (!data) return event;
    const payload: Record<string, unknown> = { ...(data.payload ?? {}) };
    if (startSet.has(index)) {
      payload.name = name;
      if (role) payload.role = role;
      else delete payload.role;
    } else if (stopSet.has(index)) {
      payload.name = name;
    } else if (autoPages.has(index)) {
      payload.role = role ?? NOT_RECORDED;
    } else {
      return event;
    }
    if (JSON.stringify(payload) === JSON.stringify(data.payload ?? {})) return event;
    changed += 1;
    const original = event.data as unknown as Record<string, unknown>;
    return { ...event, data: { ...original, payload } } as eventWithTime;
  });

  const summary = summarize(next);
  return {
    events: next,
    name,
    role,
    fingerprint: fingerprintOf(next, name),
    features: summary.features,
    roles: summary.roles,
    size: summary.size,
    changed,
  };
}
