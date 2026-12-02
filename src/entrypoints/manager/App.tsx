import { useRef } from "react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { TooltipProvider } from "@/components/ui/tooltip";
import { managerTitle } from "@/lib/manager";
import { useDocumentTitle, useFitWindowToScreen, useScrollMemory } from "./hooks";
import { RecordingsPage } from "./recordings/RecordingsPage";
import { ReplayScreen } from "./replay/ReplayScreen";
import { useHashRoute } from "./router";

/**
 * 獨立小視窗的外框：`<TooltipProvider>`、hash 路由、文件標題。
 *
 * - 清單畫面一直掛著，回放時只是藏起來（`hidden`），所以清單元件裡的 state（篩選、勾選、載入的資料）都會保留；
 *   捲動位置由 useScrollMemory 記住，回到清單時捲回去。
 * - 每個畫面是自己的捲動容器（整頁不捲），兩個畫面的捲動位置互不影響。
 * - 回放畫面以 recordingId 當 key：換一段錄製會重新掛載；只改 `t` 時不會（任務 10 收到新的 route.t 自己跳）。
 * - 標題：清單由這裡設定；回放畫面知道名稱後自己設定（managerTitle）。
 */
export function App() {
  const route = useHashRoute();
  const onList = route.name === "recordings";
  const listRef = useRef<HTMLDivElement>(null);

  useFitWindowToScreen();
  useScrollMemory(listRef, onList);
  useDocumentTitle(managerTitle(route), onList);

  return (
    <TooltipProvider>
      {/* 不畫上方漸層：表頭與日期組頭會固定到頂端，本身就是「上面還有內容」的提示；
          固定的 70px 位置在視窗變矮、表頭還沒固定時會蓋在海軍藍摘要計時板上（2026-12-01 修正） */}
      <ScrollArea viewportRef={listRef} hidden={!onList} className="h-screen" hideTopFade data-screen="recordings">
        <RecordingsPage active={onList} incomingHost={route.name === "recordings" ? route.host : undefined} />
      </ScrollArea>
      {route.name === "replay" && (
        <div className="h-screen overflow-hidden" data-screen="replay">
          <ReplayScreen key={route.recordingId} route={route} />
        </div>
      )}
    </TooltipProvider>
  );
}
