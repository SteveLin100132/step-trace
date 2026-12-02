import * as React from "react";
import { List } from "lucide-react";
import { browser } from "wxt/browser";
import { Button } from "@/components/ui/button";
import { openManager } from "@/lib/background/client";
import type { CurrentRecording } from "@/lib/recording";
import type { ActiveTab } from "@/lib/ui/hooks";
import { hostLabelOf, shortUnavailableReasonOf, tabHostOf } from "@/lib/ui/sidepanel";
import { cn } from "@/lib/utils";

/**
 * side panel 頂部的「目前分頁」資訊列（Chrome 自己的標題列已經有步跡圖示和名稱，所以這裡不再放 logo）。
 * 左：狀態點＋目前分頁說明；右：「全部錄製」捷徑。
 * - 可以錄：綠點「目前分頁 網域」
 * - 不能錄：灰點＋短原因
 * - 錄製中且是目前分頁：金橘點「正在錄製 網域」
 * - 錄製中但不是目前分頁：金橘點「正在錄製另一個分頁 · 切換過去」
 */
export function TabBar({ tab, recording }: { tab: ActiveTab | null | undefined; recording: CurrentRecording | null }) {
  const [switchError, setSwitchError] = React.useState(false);
  const host = hostLabelOf(tab?.url);
  const reason = shortUnavailableReasonOf(tab?.url);
  const otherTab = recording !== null && tab != null && tab.id !== recording.tabId;

  async function switchToRecordingTab() {
    if (!recording) return;
    setSwitchError(false);
    try {
      const target = await browser.tabs.update(recording.tabId, { active: true });
      if (target?.windowId !== undefined) await browser.windows.update(target.windowId, { focused: true });
    } catch {
      setSwitchError(true);
    }
  }

  let dot: "live" | "ok" | "off" = "off";
  let content: React.ReactNode;
  if (tab === undefined) {
    content = <span className="text-text-3">讀取目前分頁…</span>;
  } else if (recording && otherTab) {
    dot = "live";
    content = (
      <>
        <span className="truncate text-text-2">{switchError ? "找不到正在錄製的分頁" : "正在錄製另一個分頁"}</span>
        <span aria-hidden className="text-text-3">
          ·
        </span>
        <button
          type="button"
          className="shrink-0 cursor-pointer border-0 bg-transparent p-0 font-medium text-link hover:underline"
          onClick={() => void switchToRecordingTab()}
        >
          切換過去
        </button>
      </>
    );
  } else if (recording) {
    dot = "live";
    content = (
      <span className="truncate text-text-2">
        正在錄製 <b className="font-medium text-text">{host}</b>
      </span>
    );
  } else if (reason) {
    content = <span className="truncate text-text-3">{reason}</span>;
  } else {
    dot = "ok";
    content = (
      <span className="truncate text-text-2">
        目前分頁 <b className="font-medium text-text">{host}</b>
      </span>
    );
  }

  return (
    <div className="flex h-[30px] items-center justify-between gap-s2 text-11" data-tab-state={dot}>
      <p className="flex min-w-0 items-center gap-1.5" title={tab?.url} aria-live="polite">
        <span
          aria-hidden
          className={cn(
            "size-2 shrink-0 rounded-full",
            dot === "live" && "bg-live",
            dot === "ok" && "bg-success",
            dot === "off" && "bg-line-strong",
          )}
        />
        {content}
      </p>
      <Button
        variant="ghost"
        className="h-6 shrink-0 gap-1 px-1.5 text-11 [&_svg]:size-3.5"
        onClick={() => void openManager({ name: "recordings", host: tabHostOf(tab?.url) }).catch(() => undefined)}
      >
        <List aria-hidden />
        全部錄製
      </Button>
    </div>
  );
}
