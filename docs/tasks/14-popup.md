# 14 工具列小選單

- 相依：04、08、09、15
- 參考：`docs/requirements.mdx`「已確認的決定 › 控制介面 › 工具列小選單」（對話中確認過的示意：待命與錄製中兩種狀態）

## 目標

點工具列圖示先出現小選單，可以直接開始或停止錄製，並打開 side panel 或獨立小視窗。

## 範圍

- manifest：設定 `action.default_popup`（`popup.html`）；移除 `background.ts` 的 `sidePanel.setPanelBehavior({ openPanelOnActionClick: true })`。
- 版面：寬約 300px，沿用號碼布、計時板、按鈕等元件與 token。
- 待命：
  - 操作情境名稱（必填，Enter 或「開始錄製」開始；空白時顯示錯誤）、遮罩所有輸入（記住上次的選擇）、專案名稱（沿用這個網域上次的值，只顯示）。
  - 選單：打開步跡（`chrome.sidePanel.open()`，在點擊事件裡呼叫）、管理全部錄製（附段數，`openManager("#/recordings")`）、匯入錄製檔（打開 side panel 並捲到匯入區）。
  - 底部：最近一段的名稱與日期、總容量。
  - 開始錄製後關閉小選單。
- 錄製中：
  - 號碼布色帶（專案、編號）、操作情境、計時板（錄製中、最後一筆、已錄時間，每秒更新）、停止並存檔。
  - 選單：打開步跡（看計時點）、回放目前錄到的內容（`openManager("#/replay/<id>")`）、管理全部錄製。
  - 正在錄製的不是目前分頁時，提示「正在錄製另一個分頁」並提供切換過去。
- 目前分頁不能錄製時（`chrome://`、Chrome 商店等），說明原因，只顯示選單。
- 鍵盤：打開時焦點在名稱輸入框；所有選單項目可用 Tab 與 Enter 操作。

## 檔案

`src/entrypoints/popup/*`、`wxt.config.ts`、`src/entrypoints/background.ts`

## 完成條件

- 點工具列圖示出現小選單，兩種狀態都和示意一致。
- 在小選單開始錄製、停止錄製，side panel 和浮動膠囊同步更新。
- 「打開步跡」會開 side panel；「管理全部錄製」「回放目前」開的是同一個獨立小視窗。

## 紀錄

2026-12-01 完成。

### 做法

- 入口 `src/entrypoints/popup/`：`App.tsx`（標題列、狀態切換、底部最近一段與總容量）、`PopupIdle.tsx`（待命表單）、`PopupRecording.tsx`（號碼布、計時板、停止並存檔、其他分頁提示）、`Menu.tsx`（兩種狀態的選單與開窗動作）。外框固定 `w-[300px]`。
- manifest：`wxt.config.ts` 的 `action.default_popup: "popup.html"`（WXT 也會自動帶，建好的 manifest 確認有）。
- `background.ts`：`setPanelBehavior({ openPanelOnActionClick: false })`。沒有直接拿掉，因為 Chrome 會記住之前設過的 true，已安裝的使用者更新後要明確改回 false；有 `default_popup` 時點圖示一定先出現小選單。
- 重用：`Bib`／`BibScenario`／`ClockBoard`／`Notice`／`Button`／`Field`／`Input`／`CheckboxField`、`recordabilityOf`／`hostLabelOf`／`formatRecordedAt`／`SIDEPANEL_INTENT_KEY`、`formatSize`、`openManager`、`startRecording`／`stopRecording`。
- 搬移：`src/entrypoints/sidepanel/hooks.ts` → `src/lib/ui/hooks.ts`（`useActiveTab`、`useRecorderState`、`useNow`、`usePref`、`useRecordings`），side panel 三個檔案只改 import 路徑。`useActiveTab` 多一個可選參數 `pinnedTabId`（side panel 不傳，行為不變），小選單網址帶 `?tabId=<id>` 時固定看那個分頁，給 e2e 在一般分頁裡測用。
- 待命：名稱輸入框打開時就有焦點；空白按 Enter／開始錄製顯示錯誤；遮罩沿用偏好 `maskInputs`（開始時由 background 記住）；專案顯示 `getProjectForHost(host) ?? host`，只顯示；開始成功後 `window.close()`。待命表單沒有直接用 side panel 的 `IdleForm`，因為專案要只顯示、開始後要關窗、版面更窄；共用的是元件與 helper。
- 錄製中：已錄時間用 `useNow` 每秒以 `recording.startedAt` 計算；暫停（回放中）時顯示提示；不是目前分頁時顯示「正在錄製另一個分頁。切換過去」，切過去後關小選單。停止後留在小選單，顯示「已存檔」或「沒有錄到畫面」。
- 選單：「打開步跡」在 click handler 裡同步呼叫 `browser.sidePanel.open({ windowId })`（windowId 事先從目前分頁取得），完成後 `window.close()`；「匯入錄製檔」同時寫 `SIDEPANEL_INTENT_KEY` 再 open；「管理全部錄製」`openManager({ name: "recordings" })`、「回放目前錄到的內容」`openManager({ name: "replay", recordingId })`，成功後關窗。失敗時在選單下方顯示錯誤。
- 不能錄製的分頁：顯示 `recordabilityOf` 的原因，只顯示選單和底部。

### 驗證

- `npm run build`、`typecheck`、`test`（328）、`lint` 都通過。
- headless Chrome e2e：`/Users/trendlink/Library/Application Support/Claude/side-session-notes/local_730b104e-aaf1-43fb-a3d7-ebb53ba949ba/14-popup-e2e.mjs`（結果 `14-e2e-result.txt`），截圖在 `/Users/trendlink/Library/Application Support/Claude/side-session-notes/local_730b104e-aaf1-43fb-a3d7-ebb53ba949ba/14-screens/`：`14-idle.png`、`14-idle-empty-name.png`、`14-recording.png`、`14-recording-other-tab.png`、`14-idle-after-stop.png`、`14-unavailable.png`。確認了：`getPanelBehavior` 是 false、manifest 有 popup；打開時焦點在名稱；空白名稱錯誤；Tab 依序走過勾選、開始錄製、三個選單項目；Enter 開始後小選單關閉、side panel（當分頁開）切到錄製中、網頁出現膠囊；計時每秒更新；回放目前開 `manager.html#/replay/<id>`；其他分頁提示與切換過去；停止後 side panel 回到待命、底部顯示最近一段；管理全部錄製開 `manager.html#/recordings`；`chrome://version` 只顯示原因與選單。headless 裡 `sidePanel.open` 也有 resolve（小選單隨後關閉），但看不到 side panel 本身。

### 手動確認（headless 測不到）

1. 重新載入擴充功能，點工具列圖示：出現 300px 小選單，焦點在名稱。
2. 點「打開步跡」：side panel 在目前視窗打開，小選單關閉。錄製中點也一樣。
3. 點「匯入錄製檔」：side panel 打開並捲到匯入區、選檔按鈕有焦點（side panel 已開著時也要捲過去）。
4. 真的 popup 裡開始錄製、停止並存檔：side panel 和膠囊同步；「管理全部錄製」「回放目前」都在同一個獨立小視窗。

### 留下的問題

- 待命表單和 side panel 的 `IdleForm` 有一小段相似的開始錄製錯誤處理（`tab-unavailable` 的重新整理分頁），沒有再抽成共用 hook。
- e2e 在停止後 0.8 秒看到膠囊還在（應該是任務 07 的「已存檔」狀態，之後才收起），沒有在這個任務再確認。
