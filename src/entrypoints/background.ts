import { setupBackground } from "@/lib/background";

export default defineBackground(() => {
  // 錄製流程（訊息、長連線、分頁追蹤、恢復狀態），邏輯在 src/lib/background/。
  setupBackground();

  // 點工具列圖示出現小選單（popup，任務 14），side panel 由小選單的「打開步跡」開啟。
  // 以前設過 openPanelOnActionClick: true，Chrome 會記住這個設定，所以明確改回 false。
  browser.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: false })
    .catch((error: unknown) => console.error("[StepTrace] 無法設定 side panel 行為", error));
});
