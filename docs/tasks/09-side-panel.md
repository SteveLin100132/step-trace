# 09 side panel

- 相依：04、08、15
- 參考：`.impeccable/design/mockups/side-panel.html`、`docs/requirements.mdx`「1. 錄製」「4. 最近的錄製」

## 目標

完成 side panel 的待命與錄製中兩種畫面，涵蓋錄製控制、最近的錄製、匯入。

## 範圍

- 標題列：步跡 logo、目前分頁的網域。
- 待命：
  - 號碼布表單：操作情境名稱（必填，空白時按開始顯示錯誤）、專案（預設帶入網域，記住各網域上次填的值）、遮罩所有輸入（預設勾選，記住上次的選擇）、開始錄製。
  - 目前分頁不能錄製時（`chrome://` 頁面、Chrome 商店），說明原因並停用開始按鈕。
- 錄製中：
  - 號碼布顯示專案、編號、操作情境、遮罩狀態。
  - 計時板：已錄時間、最後一筆。
  - 停止並存檔、回放目前（用 `openManager` 在獨立小視窗播放錄製中的那一段）。
  - 計時點（列表／路線），點一下在獨立小視窗開啟回放並跳到那個時間。
  - 切到其他分頁時提示「正在錄製另一個分頁」，並提供切回去的按鈕。
- 最近的錄製：最新 3 段，顯示總段數與總容量；回放、下載、刪除（先確認）。
- 至少有一段時顯示「管理全部錄製（N）」（開獨立小視窗）和「全部匯出」。
- 支援從工具列小選單「匯入錄製檔」打開時，直接捲到匯入區並聚焦。
- 容量提醒。
- 匯入區與匯入結果（任務 12 的介面部分）。

## 檔案

`src/entrypoints/sidepanel/*`

## 完成條件

- 和畫面稿四種狀態一致（待命、沒填名稱、錄製中列表、錄製中路線）。
- 錄製中重新開啟 side panel，狀態、時間、計時點都正確。
- 刪除、匯入後清單即時更新。

## 紀錄

2026-12-01 完成。

### 實際做法

- 檔案：`src/entrypoints/sidepanel/`
  - `App.tsx`：標題列（logo、目前分頁網域）、待命／錄製中切換、容量提醒、最近的錄製、匯入；`useImportFocus` 處理捲到匯入區。
  - `IdleForm.tsx`：號碼布表單。編號用偏好 `nextNumber`（下一段的編號）；專案在換網域時帶 `getProjectForHost(host) ?? host`；遮罩預設讀偏好 `maskInputs`（記住由 service worker 的 `start` 做）。名稱空白按開始 → 紅框、錯誤文字、聚焦名稱；專案空白同樣處理。目前分頁不能錄時在按鈕上方用警告提示說明原因並停用按鈕；`startRecording` 回 `tab-unavailable`（分頁在安裝前打開等）時顯示 service worker 的訊息和「重新整理分頁」。
  - `RecordingView.tsx`：號碼布（專案、編號、名稱、遮罩標籤、只錄這個分頁）、計時板（已錄時間用 `recording.startedAt` 每秒算，最後一筆用 `lastAction.text`）、停止並存檔、回放目前（`openManager({ name: "replay", recordingId })`）、計時點（`checkpointsOf(state.timeline)`，`mode="live"`，點一下 `openManager({ …, t: item.offset })`，列表／路線存偏好 `markerView`）。作用中分頁不是錄製分頁時顯示「正在錄製另一個分頁」與「切回錄製的分頁」（`tabs.update` + `windows.update focused`）；狀態是 `paused`（回放目前中）時顯示暫停提示。
  - `Library.tsx`：`SizeWarning`（`readSizeStatus`／`dismissSizeWarning`）、`RecentRecordings`（最新 3 段、`N 段 · 容量`、回放／下載 `exportJson`＋`downloadBlob`／刪除先 `ConfirmDeleteDialog` 再 `deleteRecordings`、「管理全部錄製（N）」`openManager()`、「全部匯出」`exportZip`）、`ImportSection`（`DropZone` → `importFiles` → 摘要）。
  - `hooks.ts`：`useActiveTab`（side panel 所在視窗的作用中分頁，`tabs.onActivated`／`onUpdated`）、`useRecorderState`（`watchRecorderState`）、`useNow`、`usePref`、`useRecordings`（`readMetas`＋`readSizeStatus`，`onRecordingsChanged` 與 `sizeWarnedLevel` 變動時重讀）。
- 共用純函式 `src/lib/ui/sidepanel.ts`（測試 `sidepanel.test.ts`）：`recordabilityOf(url)`（http/https 可錄；`chrome://` 等內部頁、Chrome 線上應用程式商店、`file://` 不行並附原因）、`hostLabelOf`、`formatRecordedAt`（今天 16:40／昨天／11/29 16:40／2025/11/29）、`importNoticeOf`（任務 12 的摘要規則：全部成功是 4 秒後自動收起的「已加入 N 段」；有錯誤／重複／版本不同是一行摘要加可展開細節；一段都沒加入且有錯誤時用錯誤色）、`SIDEPANEL_INTENT_KEY`。任務 11、14 可以直接用。
- **從工具列小選單捲到匯入區**（給任務 14）：兩種都支援。
  1. 網址 hash：`sidepanel.html#import`（載入時或 hash 改變時），處理完把 hash 清掉。
  2. `storage.session` 旗標：小選單在點擊事件裡先 `browser.sidePanel.open({ windowId })`，再 `browser.storage.session.set({ [SIDEPANEL_INTENT_KEY]: { focus: "import", at: Date.now() } })`（`SIDEPANEL_INTENT_KEY` 從 `@/lib/ui/sidepanel` 引入）。side panel 載入時讀出並清掉，已經開著時收到變動也會處理；超過 30 秒的旗標忽略。**建議任務 14 用這個**（side panel 已經開著時 `open()` 不會換網址）。
  兩者都會把匯入區捲到上方並聚焦檔案選擇（鍵盤按空白鍵就能選檔）。

### `checkpoints.ts` 的用法（`src/lib/ui/checkpoints.ts`，測試 `checkpoints.test.ts`）

```ts
import { checkpointsOf, checkpointAt } from "@/lib/ui/checkpoints";

const { items, hosts, summary } = checkpointsOf(events); // rrweb 事件或錄製中的 state.timeline
<Checkpoints items={items} summary={summary || undefined} view={view} onViewChange={…} mode="live" />
// 回放：目前位置
const current = checkpointAt(items, currentTimeMs)?.id; // → currentId
```

- 另有 `toCheckpointItems(markers)`、`checkpointDataOf(markers)`（已有 `toMarkers` 結果時）、`checkpointSummary(items, hostCount)`、`hostsOf(markers)`。
- 規則：開始錄製後緊接的換頁併成一點（列表「開始錄製 / 頁名」，路線第一站是那一頁）；換頁前那筆「重新載入後繼續錄製」不列，同一頁重新整理才列；換頁是車站，只經過一個網域時路徑只寫路徑、跨網域時寫「網域＋路徑」；列表小字和起始網域相同時寫路徑、不同時寫網域。
- `summary`：「7 個 · 3 頁」，兩個以上網域加「 · 2 個網域」。
- id 是 `m<在 toMarkers 裡的位置>`；錄製中 timeline 只往後加，所以 id 不變。offset 和 `toMarkers` 一樣是相對第一個 rrweb 事件。
- 只用 `toMarkers`（路線由元件的 `toRouteStations` 算），沒有用 `toRoute`。

### 和計畫不同的地方

- 「沒填名稱」畫面稿只畫了名稱欄和按鈕；實作保留專案、遮罩欄位，只把名稱欄變紅框加錯誤文字並聚焦。
- 多了：專案空白的錯誤、`tab-unavailable` 時的「重新整理分頁」、停止後的「已存檔「名稱」」／「沒有錄到畫面，所以沒有存檔」提示、回放目前中（錄製暫停）的提示、沒有計時點和沒有錄製時的空白說明。
- 待命號碼布的編號顯示偏好 `nextNumber`（下一段會拿到的編號）。

### 驗證結果

- `npm run build`、`typecheck`、`test`（21 個檔案、326 個，含本任務 15 個）、`lint` 都通過。fflate 仍是動態載入的獨立 chunk（`chunks/browser-*.js`，12 KB），side panel chunk 32 KB。
- 端對端（headless Chrome for Testing、`--use-mock-keychain --password-store=basic`）：腳本在 session 共用筆記資料夾 `09-sidepanel-e2e.mjs`。side panel 用一般分頁開 `sidepanel.html`（寬 360），要錄的網頁在同一視窗另一個分頁。實際走過：`chrome://version` 停用開始並說明 → 待命（網域帶入專案）→ 名稱空白按開始（`aria-invalid`、聚焦名稱）→ 開始 → 橋接送角色／動作／情境／重設、換兩次頁 → 列表 7 個 · 3 頁 → 切路線（偏好存成 route）→ 重新載入 side panel（仍是錄製中、路線、時間正確）→ 點計時點開出 `manager.html#/replay/<id>?t=1228` → 切到其他分頁出現提示、按「切回錄製的分頁」後提示消失 → 停止（已存檔提示、最近的錄製出現）→ 下載（40 個事件的 JSON）→ 匯入（參考實作檔、錯誤檔、剛下載的重複檔 → 摘要正確、清單即時多一段）→ 塞 105 MB 假資料看容量提醒 → 刪除（確認對話框、清單 3 → 2）→「知道了」後提醒消失 → `#import` 與 storage.session 旗標都會捲到匯入區並聚焦檔案選擇、旗標被清掉。
- 截圖（session 共用筆記資料夾 `09-screens/`）：`09-idle.png`（待命，含容量提醒與匯入結果）、`09-missing-name.png`、`09-recording-list.png`、`09-recording-route.png`，另有 `09-idle-empty.png`、`09-unavailable.png`、`09-recording-other-tab.png`、`09-delete-dialog.png`。和 `.impeccable/design/mockups/side-panel.html`（`08-screens/mock-side-panel.png`）對照：號碼布、計時板、按鈕列、計時點列表／路線、最近的錄製、提示列、匯入區一致。

### 留下的問題

- **要使用者手動確認**：在真的 Chrome side panel 裡（點工具列圖示）看一次：寬度、切換分頁時網域與「另一個分頁」提示是否即時、換視窗時是否只看自己視窗的分頁。headless 測試是用一般分頁模擬 side panel。
- 用「回放目前」或點計時點開回放、關掉後錄製繼續時，計時點會多一筆「重新載入後繼續錄製」（service worker 接續時寫的 `recording-start resumed`）。文字不太對（沒有重新載入）；要改的話是任務 02 的 `describeEvent`／任務 04 的接續寫法，這邊沒動。
- 容量提醒顯示「超過 N MB」用的是 100 MB 的倍數（目前級距），不是實際總量（實際總量在「最近的錄製」標題旁）。
- 匯入摘要「已加入 0 段」且有錯誤時用錯誤色（畫面稿只有警告色的例子）。
- 標題列的網域在不能錄製的頁面顯示協定（例如 `chrome://version`）。

### 2026-12-01 後續：頂部改為目前分頁資訊列

- 原因：Chrome 的 side panel 最上方本來就有擴充功能圖示和名稱（「步跡 StepTrace」＋釘選、關閉），自己的 logo＋名稱標題列重複了。工具列小選單（`src/entrypoints/popup/`）沒有 Chrome 自帶的標題，保留自己的 logo，沒有改。
- 拿掉 side panel 的 logo＋「步跡 StepTrace」標題列，改成 `src/entrypoints/sidepanel/TabBar.tsx`：30px 高、11px 字、左右和號碼布對齊。
  - 左：狀態點＋說明。可以錄＝綠點（`--st-success`）「目前分頁 **網域**」；不能錄＝灰點（`--st-line-strong`）＋短原因（例如「chrome:// 頁面不能錄製」，新增 `shortUnavailableReasonOf(url)` 在 `@/lib/ui/sidepanel`，`recordabilityOf` 不變，小選單不受影響）；錄製中且就是目前分頁＝金橘點（`--st-live`）「正在錄製 **網域**」；錄製中但目前分頁不是起始分頁＝金橘點「正在錄製另一個分頁 · 切換過去」（連結按鈕，`tabs.update`＋`windows.update focused`）。
  - 右：「全部錄製」（lucide `list`＋文字，ghost 按鈕）→ `openManager()`。
  - 錄製中畫面原本的「正在錄製另一個分頁」提示列已移除，合併到資訊列，只出現一次。待命時表單裡「不能錄製」的完整說明（為什麼停用開始按鈕）保留。
- `.impeccable/design/mockups/side-panel.html` 四個狀態的頂部同步改成資訊列（待命、沒填名稱＝綠點「目前分頁 hr-staging.example.com」；錄製中列表＝「正在錄製 hr-staging.example.com」；錄製中路線＝「正在錄製 sso.example.com」），其他狀態的寫法記在畫面稿 `.tabbar` 的註解。
- 驗證：`npm run build`、`typecheck`、`test`（21 個檔案、329 個）、`lint` 通過；e2e 腳本（`09-sidepanel-e2e.mjs`）改用資訊列與「切換過去」，整個流程重跑通過。截圖（session 共用筆記資料夾 `09-screens/`）：`09-idle.png`、`09-missing-name.png`、`09-recording-list.png`、`09-recording-route.png`，另有 `09-unavailable.png`（灰點）、`09-recording-other-tab.png`（另一個分頁＋切換過去）、`mock-side-panel-tabbar.png`（更新後的畫面稿）。
