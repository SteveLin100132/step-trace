# 15 獨立小視窗（管理與回放共用）

- 相依：04、08
- 參考：`docs/requirements.mdx`「已確認的決定 › 控制介面 › 獨立小視窗」

## 目標

「全部錄製」和「回放」都在同一個獨立小視窗裡開，不開新分頁。這個任務做視窗的開啟、重用、路由與外框，兩個畫面的內容由任務 10、11 填入。

## 範圍

- 入口合併：把骨架的 `replay`、`recordings` 兩個入口合併成一個 `manager` 入口（`manager.html`），用 hash 路由：
  - `#/recordings`：全部錄製（任務 11）。
  - `#/replay/<recordingId>?t=<毫秒>`：回放（任務 10）。
- 開窗 API（放在 service worker，給 side panel、小選單、膠囊用的訊息）：`openManager(route)`。
  - 用 `chrome.windows.create({ type: "popup", url, width, height, left, top })`，預設約 1100×720。
  - 同時只有一個：記住視窗 id（存 `storage.session`），已開啟時 `windows.update({ focused: true })` 並通知頁面切到指定路由，不重開。
  - 記住上次的位置和大小（`windows.onBoundsChanged` 寫進偏好），下次照著開；超出螢幕時退回預設。
  - 視窗關閉時（`windows.onRemoved`）清掉記錄的 id；如果當時正在回放錄製中的那一段，呼叫 `resume()`。
- 頁面外框：`<TooltipProvider>`、路由切換、文件標題（「全部錄製｜步跡 StepTrace」「回放：<名稱>｜步跡 StepTrace」）。
- 從回放回到清單時，保留清單的捲動位置與篩選條件（狀態放在路由外層，或存在 `sessionStorage`）。
- 回放錄製中的那一段：進入回放路由時呼叫 `pause()`，離開該路由或關閉視窗時呼叫 `resume()`（與任務 10 一起確認）。

## 檔案

`src/entrypoints/manager/*`（取代 `replay/`、`recordings/`）、`src/lib/background/manager-window.ts`、訊息型別

## 完成條件

- 從任何地方呼叫 `openManager`，只會有一個小視窗；重複呼叫會帶到最前面並切換畫面。
- 調整大小、移動後關掉再開，位置和大小相同。
- 兩個路由先放簡單的佔位內容，可以互相切換，返回時保留清單狀態（用假資料驗證）。
- `npm run build`、`typecheck`、`test`、`lint` 都通過。

## 紀錄

2026-11-30 完成。

### 實際做法

- **入口合併**：刪掉 `src/entrypoints/replay/`、`recordings/`，改成 `src/entrypoints/manager/`，輸出 `manager.html`。其他地方原本只有提到畫面稿檔名（`.impeccable/design/mockups/replay.html`、`recordings.html`），沒有連到舊入口的網址，不用改。
- **共用的純函式** `src/lib/manager/`（`@/lib/manager`，service worker、頁面、client 都用，不碰 chrome API）：
  - `route.ts`：`ManagerRoute`、`formatRoute`、`parseRoute`（看不懂回 null）、`normalizeRouteHash`、`managerTitle`、`RECORDINGS_ROUTE`。
  - `bounds.ts`：`defaultManagerBounds(area?)`（1100×720，有螢幕資訊時置中、放不下就縮小）、`isUsableBounds`（數字正常且至少 480×360）、`fitBoundsToArea`（超出螢幕時回傳預設置中，否則 null，容許 16px 誤差）。
- **service worker** `src/lib/background/manager-window.ts`：`ManagerWindow` 類別，瀏覽器 API 都經過 `ManagerWindowDeps`（測試換成假的），所有操作排在同一個佇列（連點不會開兩個）。
  - 狀態存在 `storage.session` 的 `steptrace:manager-window`（`MANAGER_WINDOW_KEY`）：`{ windowId, pausedRecordingId }`。
  - `open(routeHash, area?)`：已有視窗且還在 → `windows.update({ focused: true })`（最小化的加 `state: "normal"`），再用 `tabs.update` 把那個分頁換成新的網址（只差 hash，Chrome 不會重新載入，頁面收到 `hashchange`）。視窗不在了（沒收到 onRemoved）就當作已關閉、重新開。新開用 `windows.create({ type: "popup", url, width, height, left?, top?, focused: true })`，大小用偏好 `managerBounds`，不能用時用 `defaultManagerBounds(呼叫端螢幕)`。
  - `handleBoundsChanged`：是小視窗、`state` 是 normal、大小正常才寫進偏好 `managerBounds`（最小化／最大化／全螢幕不記）。
  - `handleWindowRemoved`：是小視窗就清掉記錄；`pausedRecordingId` 還是錄製中那段而且在暫停中就 `resume()`（失敗只記 warning，記錄照樣清掉）。
  - `pauseForReplay(recordingId)`：只有「這段正是錄製中的那段、而且正在錄」才 `pause()` 並記下 `pausedRecordingId`；`resumeAfterReplay()`：只繼續由小視窗暫停的那段（期間被停止、換了一段、或本來就被別的原因暫停都不動）。
  - `index.ts`：新增 `setupManagerWindow(recorder, deps)`（接 `windows.onRemoved`、`windows.onBoundsChanged`）、`handleManagerRequest`；`setupBackground(deps, managerDeps)` 會呼叫，`runtime.onMessage` 同時分派錄製與小視窗的請求。長連線協定和 `Recorder` 沒有改。
- **偏好**：`Prefs` 新增 `managerBounds: WindowBounds | null`（預設 null），型別 `WindowBounds { left, top, width, height }` 從 `@/lib/storage` 匯出。既有欄位沒動。
- **頁面外框**（`src/entrypoints/manager/`）：
  - `App.tsx`：`<TooltipProvider>`、路由、標題。清單畫面一直掛著，回放時只用 `hidden` 藏起來，所以清單元件的 state 全部保留；每個畫面是自己的捲動容器，清單的捲動位置由 `useScrollMemory` 記住（實測 `hidden` 時 Chrome 會把 scrollTop 歸零，所以要自己記）。回放畫面以 `recordingId` 當 key。
  - `router.ts`：`useHashRoute()`（`useSyncExternalStore` 聽 `hashchange`；看不懂的 hash 用 replace 換成 `#/recordings`，`?t=abc` 這類也會正規化）、`navigate(route, { replace? })`、`routeHref(route)`。
  - `hooks.ts`：`useDocumentTitle`、`useSessionState(key, initial)`（存在視窗的 sessionStorage，重新整理還在）、`useScrollMemory`、`useFitWindowToScreen`（popup 視窗打開後用自己的 `screen.avail*` 檢查，超出螢幕就 `windows.update` 成預設置中）、`useReplayRecordingPause(recordingId)`。
  - 佔位畫面：`RecordingsPlaceholder.tsx`（IndexedDB 真的錄製＋48 筆假資料、篩選框、「回放」「從 00:30」連結）、`ReplayPlaceholder.tsx`（「← 全部錄製」、名稱、id、開始時間、是否為錄製中的那段）、`placeholder-data.ts`。**任務 10、11 直接取代這三個檔案**。

### 給任務 09、10、11、14 的用法

**開窗**（side panel、工具列小選單、浮動膠囊的 content script 都可以用）：

```ts
import { openManager } from "@/lib/background/client";

await openManager();                                                   // 全部錄製
await openManager({ name: "replay", recordingId: meta.id });           // 從頭回放
await openManager({ name: "replay", recordingId: meta.id, t: 83000 }); // 從計時點 01:23 開始
// → { windowId, created }；已開著時帶到最前面並切換畫面，不會開第二個。失敗拋 RecorderError（code "internal"）
```

- 會自動帶上呼叫端螢幕的可用範圍，讓第一次開的視窗置中。
- 工具列小選單（任務 14）在 popup 裡呼叫後可以直接 `window.close()`：開窗由 service worker 做，popup 關掉不影響。

**路由**（只在 manager 頁面裡）：

| hash | 畫面 | 標題 |
|---|---|---|
| `#/recordings`（也接受空 hash） | 全部錄製（任務 11） | 全部錄製｜步跡 StepTrace |
| `#/replay/<recordingId>?t=<毫秒>` | 回放（任務 10），`t` 可省略 | 回放：<名稱>｜步跡 StepTrace（名稱未知時「回放｜…」） |

- 換畫面：`navigate({ name: "replay", recordingId })`、`navigate(RECORDINGS_ROUTE)`，或 `<a href={routeHref(route)}>`。id 會 `encodeURIComponent`。
- 回放元件收到 `route: { recordingId, t? }`；同一段只改 `t`（例如又從 side panel 點了別的計時點）不會重新掛載，任務 10 要在 `route.t` 改變時自己跳到那個時間。
- 回放畫面要自己設標題：`useDocumentTitle(managerTitle(route, meta?.name))`。
- 任務 11：清單元件會一直掛著，篩選、排序、勾選放在元件 state 就會保留；想在重新整理後也保留就用 `useSessionState("<key>", 初始值)`。捲動容器是 App 的外層 `div`，不要在清單裡再做一層整頁捲動。
- 任務 10：回放錄製中的那段用 `useReplayRecordingPause(recordingId)`（目前佔位畫面已呼叫）：進入時暫停、離開時繼續，回傳的 `state.recording?.id === recordingId` 時事件已全部寫進 IndexedDB，可以直接 `readEvents`。如果決定改成「按播放才暫停」，改呼叫 client 的 `pauseRecordingForReplay(id)`／`resumeRecordingAfterReplay()` 即可，service worker 端不用動。直接關掉小視窗時由 service worker 繼續錄製。

### 測試

- `src/lib/manager/manager.test.ts`（8 個）：路由轉換、特殊字元、看不懂的 hash、`t` 正規化、標題、預設大小置中與縮小、記錄可不可用、超出螢幕判斷。
- `src/lib/background/manager-window.test.ts`（19 個，自己寫的假 `ManagerWindowDeps` 與假 Recorder）：第一次開窗與預設大小、置中、已開時聚焦並切路由、最小化還原、連續呼叫只開一個、看不懂的路由、記錄的視窗已不在時重開、service worker 重啟後還認得視窗、移動調整後關掉再開照原位置、不該記的 bounds 不記、壞掉的記錄退回預設、關閉清理、回放錄製中那段的暫停／繼續、別段不動、不是小視窗暫停的不繼續、關窗時繼續錄製、期間錄製已停止不繼續、繼續失敗仍清理，以及 `setupBackground`＋`openManager` 的接線（fake browser 的 `windows.onRemoved` 觸發清理）。
- `recorder.test.ts` 的接線測試多補一個假的 `windows.onBoundsChanged`（fake browser 沒有），其他沒動。
- `npm run build`、`npm run typecheck`、`npm run test`（含同時進行的任務 05 共 185 個）、`npm run lint` 都通過。
- 用 dev build 的 `manager.html` 加一段假的 `chrome` API，在本機靜態伺服器實際操作：輸入篩選「人資」→ 捲動 → 點「從 00:30」進回放（標題「回放：員工資料維護 17｜步跡 StepTrace」）→「← 全部錄製」回來，篩選和捲動位置（500px）都在；重新整理後篩選還在；`#/bogus/x` 被換成 `#/recordings`；console 沒有錯誤。

### 和計畫不同的地方

- 「通知頁面切換路由」用 `tabs.update` 換分頁網址的 hash，沒有另外定訊息：頁面還在載入時也不會漏掉。
- 「超出螢幕退回預設」放在頁面打開後檢查（service worker 拿不到螢幕資訊，用 `system.display` 要多一個權限）。service worker 只檢查記錄的數字是否正常。所以超出螢幕時視窗會先在原位置出現、再跳回預設位置。
- 多了 client 的 `pauseRecordingForReplay`／`resumeRecordingAfterReplay` 和 `pausedRecordingId`：只繼續「由小視窗暫停」的錄製，避免關窗時把別人暫停的錄製繼續。
- 多了 `useSessionState`、`useFitWindowToScreen` 和 `@/lib/manager`。

### 留下的問題（要在真的 Chrome 手動確認）

這台只有 Google Chrome 正式版（不支援 `--load-extension`），沒辦法自動載入擴充功能，以下要手動做（載入 `.output/chrome-mv3/`）：

1. 在 side panel 的 DevTools console 執行（任務 09 接上按鈕前）：
   `chrome.runtime.sendMessage({ type: "steptrace:open-manager", route: "#/recordings" })` → 開出沒有分頁列和網址列的小視窗，約 1100×720、置中。
2. 再送一次 `route: "#/replay/demo-05?t=30000"` → 不會開第二個，原視窗到最前面並切到回放（標題變「回放：簽核待辦 05｜步跡 StepTrace」），頁面沒有重新載入（清單的篩選還在）。最小化後再送一次會還原。
3. 移動、調整大小 → 關掉 → 再開，位置和大小相同（確認 macOS 上「只移動」也會觸發 `windows.onBoundsChanged`；如果不會，要在頁面加輪詢補記）。
4. 把小視窗拖到外接螢幕後關掉、拔掉外接螢幕再開 → 跳回主螢幕預設位置。
5. 錄製中（任務 05 接上後）開 `#/replay/<錄製中的 id>` → 錄製變成暫停；按「← 全部錄製」→ 繼續；再進回放後直接關掉小視窗 → 繼續。
6. 小視窗開著時把 service worker 停掉（`chrome://serviceworker-internals`），再開一次 → 還是重用同一個視窗。

其他：

- 開發模式（`npm run dev`）的 React StrictMode 會讓回放畫面的 effect 跑兩次，錄製中的那段會「暫停→繼續→暫停」一次；正式版不會。
- 用一般分頁直接打開 `manager.html` 不算小視窗（不記 id、不檢查螢幕），關掉分頁時不會自動繼續錄製，只有離開回放路由時會。
