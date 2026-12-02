import * as React from "react";
import { ChevronRight, FileInput, LayoutList, PanelRight, Play } from "lucide-react";
import { browser } from "wxt/browser";
import { Notice } from "@/components/steptrace";
import { openManager, openReplay, type ManagerRoute } from "@/lib/background/client";
import type { ActiveTab } from "@/lib/ui/hooks";
import { SIDEPANEL_INTENT_KEY, type SidepanelIntent } from "@/lib/ui/sidepanel";

const errorText = (prefix: string, e: unknown) => `${prefix}：${e instanceof Error ? e.message : String(e)}`;

/**
 * 小選單裡的動作。
 * - 打開 side panel：`sidePanel.open()` 要在點擊事件裡同步呼叫（使用者手勢），前面不能先 await。
 * - 打開獨立小視窗：交給 service worker（openManager），回來就關小選單。
 * - 回放：openReplay 依偏好開小視窗或在目前分頁上播（任務 17），回來就關小選單。
 */
function useMenuActions(tab: ActiveTab | null | undefined) {
  const [error, setError] = React.useState<string>();

  function openSidePanel(intent?: SidepanelIntent) {
    setError(undefined);
    if (tab?.windowId === undefined) {
      setError("找不到目前的視窗，請在 Chrome 視窗裡重新點工具列圖示。");
      return;
    }
    // 先送出 intent（不等），再同步呼叫 open，兩個都在手勢裡發出
    const pending = [
      intent ? browser.storage.session.set({ [SIDEPANEL_INTENT_KEY]: intent }) : Promise.resolve(),
      browser.sidePanel.open({ windowId: tab.windowId }),
    ];
    Promise.all(pending).then(
      () => window.close(),
      (e: unknown) => setError(errorText("無法打開 StepTrace", e)),
    );
  }

  function openWindow(route?: ManagerRoute) {
    setError(undefined);
    openManager(route).then(
      () => window.close(),
      (e: unknown) => setError(errorText("無法打開小視窗", e)),
    );
  }

  function replay(recordingId: string) {
    setError(undefined);
    openReplay({ recordingId }).then(
      () => window.close(),
      (e: unknown) => setError(errorText("無法打開回放", e)),
    );
  }

  return { error, openSidePanel, openWindow, replay };
}

function MenuItem({
  icon,
  label,
  hint,
  onClick,
}: {
  icon: React.ReactNode;
  label: React.ReactNode;
  hint?: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className="flex h-9 w-full cursor-pointer items-center gap-s2 border-0 bg-transparent px-s3 text-left text-13 text-text transition-colors duration-(--st-dur-fast) hover:bg-ink-hover [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:stroke-[1.75] [&>svg]:text-text-2"
      >
        {icon}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {hint != null ? <span className="shrink-0 text-11 text-text-3">{hint}</span> : null}
        <ChevronRight aria-hidden className="!size-3.5 !text-text-3" />
      </button>
    </li>
  );
}

function MenuList({ children, error }: { children: React.ReactNode; error?: string }) {
  return (
    <>
      <nav aria-label="StepTrace 選單">
        <ul className="m-0 list-none divide-y divide-line overflow-hidden rounded-card border border-line bg-paper p-0">
          {children}
        </ul>
      </nav>
      {error ? <Notice tone="error">{error}</Notice> : null}
    </>
  );
}

/**
 * 待命時的選單：打開步跡、管理全部錄製（這個網域 N · 全部 N）、匯入錄製檔。
 * `host` 是目前分頁的網域：打開全部錄製時帶入網域篩選（任務 19）。
 */
export function IdleMenu({
  tab,
  host,
  counts,
}: {
  tab: ActiveTab | null | undefined;
  host: string;
  counts: { host: number; all: number } | undefined;
}) {
  const { error, openSidePanel, openWindow } = useMenuActions(tab);
  return (
    <MenuList error={error}>
      <MenuItem icon={<PanelRight aria-hidden />} label="打開 StepTrace" hint="側邊欄" onClick={() => openSidePanel()} />
      <MenuItem
        icon={<LayoutList aria-hidden />}
        label="管理全部錄製"
        hint={
          counts !== undefined ? (
            <span data-slot="manage-counts">
              這個網域 <span className="num">{counts.host}</span> · 全部 <span className="num">{counts.all}</span>
            </span>
          ) : undefined
        }
        onClick={() => openWindow({ name: "recordings", host })}
      />
      <MenuItem
        icon={<FileInput aria-hidden />}
        label="匯入錄製檔"
        onClick={() => openSidePanel({ focus: "import", at: Date.now() })}
      />
    </MenuList>
  );
}

/** 錄製中的選單：打開步跡（看計時點）、回放目前錄到的內容、管理全部錄製（帶入目前分頁的網域） */
export function RecordingMenu({
  tab,
  host,
  recordingId,
}: {
  tab: ActiveTab | null | undefined;
  host: string;
  recordingId: string;
}) {
  const { error, openSidePanel, openWindow, replay } = useMenuActions(tab);
  return (
    <MenuList error={error}>
      <MenuItem icon={<PanelRight aria-hidden />} label="打開 StepTrace" hint="看計時點" onClick={() => openSidePanel()} />
      <MenuItem icon={<Play aria-hidden />} label="回放目前錄到的內容" onClick={() => replay(recordingId)} />
      <MenuItem
        icon={<LayoutList aria-hidden />}
        label="管理全部錄製"
        onClick={() => openWindow({ name: "recordings", host })}
      />
    </MenuList>
  );
}
