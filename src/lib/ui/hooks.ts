// 擴充功能頁面共用的 hooks（side panel、工具列小選單）。任務 14 從 src/entrypoints/sidepanel/hooks.ts 搬來。
import * as React from "react";
import { browser } from "wxt/browser";
import { watchRecorderState, type RecorderState } from "@/lib/background/client";
import type { RecordingMeta } from "@/lib/recording";
import {
  forgetRoleForHost,
  projectOf,
  saveProjectForHost,
  type SaveProjectResult,
  getPref,
  onPrefsChanged,
  onRecordingsChanged,
  readMetas,
  normalizeReplayMode,
  readSizeStatus,
  setPref,
  type PrefKey,
  type Prefs,
  type ReplayMode,
} from "@/lib/storage";

/** 作用中分頁 */
export interface ActiveTab {
  id: number;
  windowId: number;
  url: string | undefined;
}

/**
 * side panel／工具列小選單所在視窗的作用中分頁（切換分頁、分頁換網址時更新）。
 * 給了 `pinnedTabId` 時固定看那個分頁（小選單的 e2e 用 `popup.html?tabId=<id>` 在一般分頁裡測）。
 */
export function useActiveTab(pinnedTabId?: number): ActiveTab | null | undefined {
  // undefined＝還在讀；null＝找不到
  const [tab, setTab] = React.useState<ActiveTab | null | undefined>(undefined);

  React.useEffect(() => {
    let disposed = false;
    let windowId: number | undefined;

    const refresh = async () => {
      try {
        if (pinnedTabId !== undefined) {
          const pinned = await browser.tabs.get(pinnedTabId);
          windowId = pinned.windowId;
          if (!disposed) setTab({ id: pinnedTabId, windowId: pinned.windowId, url: pinned.url });
          return;
        }
        if (windowId === undefined) windowId = (await browser.windows.getCurrent()).id;
        const [active] = await browser.tabs.query({ active: true, windowId });
        if (disposed) return;
        setTab(active?.id !== undefined ? { id: active.id, windowId: active.windowId, url: active.url } : null);
      } catch {
        if (!disposed) setTab(null);
      }
    };

    const onActivated = (info: { windowId: number }) => {
      if (pinnedTabId !== undefined) return;
      if (windowId === undefined || info.windowId === windowId) void refresh();
    };
    const onUpdated = (tabId: number, change: { url?: string; status?: string }, updated: { active?: boolean; windowId?: number }) => {
      if (pinnedTabId !== undefined) {
        if (tabId === pinnedTabId && (change.url !== undefined || change.status === "complete")) void refresh();
        return;
      }
      if (!updated.active || (windowId !== undefined && updated.windowId !== windowId)) return;
      if (change.url !== undefined || change.status === "complete") void refresh();
    };
    browser.tabs.onActivated.addListener(onActivated);
    browser.tabs.onUpdated.addListener(onUpdated);
    void refresh();
    return () => {
      disposed = true;
      browser.tabs.onActivated.removeListener(onActivated);
      browser.tabs.onUpdated.removeListener(onUpdated);
    };
  }, [pinnedTabId]);

  return tab;
}

/** 錄製狀態；還沒讀到時 undefined */
export function useRecorderState(): { state: RecorderState | undefined; error: string | undefined } {
  const [state, setState] = React.useState<RecorderState>();
  const [error, setError] = React.useState<string>();
  React.useEffect(
    () =>
      watchRecorderState(
        (next) => {
          setState(next);
          setError(undefined);
        },
        (e) => setError(e instanceof Error ? e.message : String(e)),
      ),
    [],
  );
  return { state, error };
}

/** 每秒更新的「現在」，只在 active 時跑 */
export function useNow(active: boolean): number {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

/** 一個偏好（其他頁面改了也會更新）；還沒讀到時 undefined */
export function usePref<K extends PrefKey>(key: K): Prefs[K] | undefined {
  const [value, setValue] = React.useState<Prefs[K]>();
  React.useEffect(() => {
    let disposed = false;
    getPref(key).then(
      (v) => !disposed && setValue(v),
      () => undefined,
    );
    const off = onPrefsChanged((changed) => {
      if (key in changed) setValue(changed[key] as Prefs[K]);
    });
    return () => {
      disposed = true;
      off();
    };
  }, [key]);
  return value;
}

/**
 * 回放模式偏好（任務 17）：side panel「最近的錄製」與全部錄製小視窗頂部的切換鈕共用。
 * 改了立刻寫進 storage.local（其他頁面跟著更新，重開瀏覽器還在）；還沒讀到時當作預設的小視窗。
 */
export function useReplayMode(): [ReplayMode, (mode: ReplayMode) => void] {
  const stored = usePref("replayMode");
  // 按下去先顯示新的值；storage 的值變了（寫入完成或別的頁面改了）就以 storage 為準
  const [optimistic, setOptimistic] = React.useState<{ value: ReplayMode; base: unknown } | null>(null);
  const mode = optimistic && optimistic.base === stored ? optimistic.value : normalizeReplayMode(stored);
  const change = React.useCallback(
    (next: ReplayMode) => {
      setOptimistic({ value: next, base: stored });
      setPref("replayMode", next).catch((error: unknown) => console.warn("[StepTrace] 無法記住回放模式", error));
    },
    [stored],
  );
  return [mode, change];
}

/** 錄製清單（新到舊）與容量提醒；清單變動、偏好的已提醒級距變動時重新讀 */
export function useRecordings(): {
  metas: RecordingMeta[] | undefined;
  totalSize: number;
  warnSize: boolean;
} {
  const [data, setData] = React.useState<{ metas: RecordingMeta[]; totalSize: number; warnSize: boolean }>();
  React.useEffect(() => {
    let disposed = false;
    let seq = 0;
    const load = async () => {
      const mine = ++seq;
      try {
        const [metas, size] = await Promise.all([readMetas(), readSizeStatus()]);
        if (!disposed && mine === seq) setData({ metas, totalSize: size.totalSize, warnSize: size.warn });
      } catch (error) {
        console.error("[StepTrace] 無法讀取錄製清單", error);
        if (!disposed && mine === seq) setData({ metas: [], totalSize: 0, warnSize: false });
      }
    };
    const offRecordings = onRecordingsChanged(() => void load());
    const offPrefs = onPrefsChanged((changed) => {
      if ("sizeWarnedLevel" in changed) void load();
    });
    void load();
    return () => {
      disposed = true;
      offRecordings();
      offPrefs();
    };
  }, []);
  return { metas: data?.metas, totalSize: data?.totalSize ?? 0, warnSize: data?.warnSize ?? false };
}

/** 這個網域記住的角色（最近用的在前，偏好變動時同步）與刪除函式 */
export function useHostRoles(host: string | undefined): { roles: string[]; removeRole: (role: string) => void } {
  const map = usePref("rolesByHost");
  const roles = React.useMemo(() => {
    const list = host ? map?.[host] : undefined;
    return Array.isArray(list) ? list.filter((role): role is string => typeof role === "string" && !!role) : [];
  }, [map, host]);
  const removeRole = React.useCallback(
    (role: string) => {
      if (!host) return;
      forgetRoleForHost(host, role).catch((error: unknown) => console.warn("[StepTrace] 無法刪除記住的角色", error));
    },
    [host],
  );
  return { roles, removeRole };
}

/** 名稱欄位短暫紅框的時間 */
export const NAME_FLASH_MS = 1200;

/**
 * 開始按鈕的規則：名稱（去掉空白）沒填時 ready 為 false；
 * `block(input)` 把焦點移回名稱欄位並短暫顯示紅框（flash）。
 */
export function useNameGate(name: string): {
  ready: boolean;
  flash: boolean;
  block: (input: HTMLInputElement | null) => void;
} {
  const ready = name.trim() !== "";
  const [flash, setFlash] = React.useState(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  React.useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const block = React.useCallback((input: HTMLInputElement | null) => {
    input?.focus();
    setFlash(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setFlash(false), NAME_FLASH_MS);
  }, []);
  // 開始輸入就收掉紅框
  if (ready && flash) setFlash(false);
  return { ready, flash, block };
}

/** 名稱欄位短暫紅框的樣式 */
export const NAME_FLASH_CLASS = "border-danger! shadow-[0_0_0_3px_var(--st-danger-soft)]!";

/** 「✓ 已儲存」顯示的時間 */
export const SAVED_FLASH_MS = 1500;

/**
 * 這個網域的專案名稱（side panel 與小選單讀同一份偏好，即時同步）。
 * - `project`：顯示與開始錄製用的名稱（沒存過就是網域）；`custom`：有沒有存過自訂名稱。
 * - `save(value)`：單獨儲存（清空或和網域相同＝恢復成網域；錄製中不寫入），成功後 `saved` 為 true 約 1.5 秒。
 */
export function useHostProject(host: string | undefined): {
  project: string | undefined;
  custom: boolean;
  saved: boolean;
  save: (value: string) => Promise<SaveProjectResult>;
} {
  const map = usePref("projectByHost");
  const [saved, setSaved] = React.useState(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  React.useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const save = React.useCallback(
    async (value: string): Promise<SaveProjectResult> => {
      if (!host) return { ok: false, reason: "no-host" };
      const result = await saveProjectForHost(host, value);
      if (result.ok) {
        setSaved(true);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setSaved(false), SAVED_FLASH_MS);
      }
      return result;
    },
    [host],
  );
  if (!host || map === undefined) return { project: map === undefined ? undefined : host, custom: false, saved, save };
  return { project: projectOf(map, host), custom: projectOf(map, host) !== host, saved, save };
}
