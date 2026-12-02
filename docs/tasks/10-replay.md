# 10 回放頁

- 相依：04、08、15
- 參考：`.impeccable/design/mockups/replay.html`、`docs/requirements.mdx`「3. 回放」、參考實作 `ReplayDialog.tsx`

## 目標

在獨立小視窗（任務 15）的回放畫面用 rrweb-player 回放錄製，含點擊漣漪、事件提示、進度條色點和可跳轉的計時點。

## 範圍

- 路由：`manager.html#/replay/<recordingId>?t=<毫秒>`（任務 15 的路由；從計時點跳過來時直接跳到那個時間）。
- 頁首最左邊加「← 全部錄製」，回到 `#/recordings` 並保留清單的捲動位置與篩選條件。
- 頁首：返回全部錄製、號碼牌、操作情境、專案、時間範圍、長度、遮罩標籤、rrweb 版本（版本不同時用警告色）、下載 JSON、刪除。
- 播放器：
  - rrweb-player 依舞台大小等比縮放，視窗大小改變時重新計算。
  - `insertStyleRules: [".rr-block { visibility: hidden !important; }"]`。
  - 點擊漣漪樣式加在播放器所在的頁面（藍色加白色外圈）。
  - 進度條色點用 `tags`，顏色和大小依計時點階級。
  - 控制列用步跡的樣式：播放／暫停、墨色時間、進度條、速度、略過閒置。
- 事件提示：播到 `role`、`scenario`、`action`、`reset` 時在錄到的畫面右上角顯示 3 秒，最多 3 則；比目前播放位置早超過 1 秒的不提示。
- 右側計時點：列表／路線切換，目前位置用海軍藍淺底標示，點一下跳到那個時間。
- 錄製中的那一段：進入回放時呼叫 `pause()`，頁首下方顯示「這段還在錄製中」的提示列；回到清單或關閉小視窗時呼叫 `resume()`（關閉視窗的部分由任務 15 的 `windows.onRemoved` 處理）。
- 讀取中、沒有內容可以播放、播放器載入失敗都有對應畫面。

## 檔案

`src/entrypoints/manager/replay/*`（任務 15 的路由下）、`src/lib/replay/*`

## 完成條件

- 用參考實作錄的檔案匯入後也能正常回放。
- 拖動進度條不會一次跳出一堆提示。
- 回放錄製中的那一段時，回放的畫面不會被錄進去；關掉回放後錄製繼續。

## 紀錄

2026-12-01 完成。

### 實際做法

- **檔案**
  - `src/entrypoints/manager/replay/`：`ReplayScreen.tsx`（畫面、頁首、錄製中提示列、右側計時點）、`ReplayPlayer.tsx`（rrweb-player、事件提示、縮放）、`ControlBar.tsx`（步跡控制列）、`useReplaySource.ts`（讀資料）、`replay.css`（播放器覆寫與點擊漣漪）。
  - `src/lib/replay/`（純函式＋`replay.test.ts` 11 個測試）：`toastOf`／`pushToast`（提示規則）、`REPLAY_STYLE_RULES`、`MARKER_TAG_COLORS`、`SPEED_OPTIONS`、`isPlayable`、`durationOf`、`fileInfoOf`（遮罩與 rrweb 版本）、`frameBoxIn`（提示位置）、`playerSizeOf`、`percentOf`、`keySeekTarget`、`formatTimeRange`。
  - `App.tsx` 只換一行：`ReplayPlaceholder` → `ReplayScreen`，回放容器從 `overflow-y-auto` 改 `overflow-hidden`（回放畫面自己排版，不整頁捲動）。刪掉 `ReplayPlaceholder.tsx`、`placeholder-data.ts`（任務 11 已不用）。
- **控制列：隱藏 rrweb-player 內建控制列，自己做**（`showController: false`）。rrweb-player 2.2.2 的控制器在隱藏時仍然掛著，所以播放、暫停、跳轉、速度、略過閒置都直接用它的 API（`toggle`、`goto`、`setSpeed`、`toggleSkipInactive`），時間與狀態用 `ui-update-current-time`、`ui-update-player-state` 事件。
  - 進度條色點由右側計時點同一份 `CheckpointItem[]` 畫（大小、顏色依階級，和 EventMark 相同；重複的 page 不畫）。`tags` 仍照階級顏色傳給播放器（`MARKER_TAG_COLORS`），之後如果改回內建控制列顏色也一致。
  - 拖動進度條只移動把手，放開才 `goto`（rrweb 每次跳轉都要重建畫面）；鍵盤左右鍵 ±5 秒、Home／End。速度 1×／2×／4×（畫面稿），略過閒置預設勾選。
- **播放器**：`rrweb-player` 和 `rrweb-player/dist/style.css` 動態載入（build 出獨立的 `rrweb-player-*.js`）。`width`／`height` 給舞台大小減 16px 內距，`ResizeObserver` 在舞台改變時 `$set` 新大小並 `triggerResize()`。`maxScale` 用預設 1（小的錄製不放大）。進入後直接從 `?t=`（沒有就 0）開始播放；同一段只改 `t` 時 `goto(t, true)`。
- **點擊漣漪**：`replay.css` 的 `.st-replay .replayer-mouse::before`（藍色加白色外圈，`.active` 時 0.5 秒擴散），樣式和參考實作相同。
- **事件提示**：`event-cast` 時用 `toastOf` 判斷（`role`／`scenario`／`action`／`reset`，比 `replayer.getCurrentTime()` 早超過 1 秒不提示），3 秒、最多 3 則。位置用 iframe 的 `getBoundingClientRect` 算出錄到的畫面在舞台裡的框（`frameBoxIn`），放在框的右上角內縮 12px、寬度不超過框；換頁、縮放時重算。自己跳轉（拖動、點計時點、路由 t）時先清掉舊提示。
- **計時點**：任務 09 已建好 `src/lib/ui/checkpoints.ts`，直接用 `checkpointsOf(events)` 和 `checkpointAt(items, ms)`（不需要暫時版本）。`Checkpoints` 用 playback 模式，點一下 `goto(offset)`（維持播放／暫停）。列表／路線存在偏好 `markerView`（和 side panel 共用）。
- **錄製中的那一段**：`useReplayRecordingPause`。`useReplaySource` 先 `readMeta`；清單沒有時等 pause 回傳的狀態，`recording.id` 相同才 `readEvents`。pause 5 秒沒回應時改看 `getCurrentRecording()`。頁首下方金橘淺底提示列「這段還在錄製中，播放的是到 00:10 為止錄到的內容。關掉回放後會繼續錄製。」，頁首時間寫「12/1 07:53 開始・錄製中」，沒有下載與刪除。
- **頁首**：「← 全部錄製」、`BibTag md`（匯入的沒有編號顯示「—」）、名稱、專案、時間範圍 · 長度、「匯入」、遮罩（`maskInputs` true「遮罩所有輸入」／false「只遮罩密碼」／參考實作檔沒有就不顯示）、rrweb 版本（不同時 warn 色加提示）、下載 JSON（`exportJson`＋`downloadBlob`）、刪除（`ConfirmDeleteDialog`，附「先下載」，刪完回清單）。
- **其他畫面**：讀取中、找不到（附「回到全部錄製」）、讀取失敗、沒有內容可以播放（沒有完整快照或少於兩個事件）、播放器載入失敗。

### 驗證

- `npm run build`、`typecheck`、`test`（21 個檔案 326 個）、`lint` 都通過。
- 端對端（headless Chrome for Testing 載入擴充功能，`--use-mock-keychain --password-store=basic`）：腳本 `10-replay-e2e.mjs`、截圖 `10-screens/`，都在 session 共用筆記資料夾（`~/Library/Application Support/Claude/side-session-notes/local_730b104e-…/`）。
  - 錄製中回放：狀態變 `paused`、提示列出現、標題「回放：員工申請請假後主管核准｜步跡 StepTrace」；期間網頁送的事件沒有被錄；按「← 全部錄製」後回到 `recording`；停止後的錄製檔沒有暫停期間的事件。（`10-live.png`）
  - 播放：10 則提示依序出現，同時最多 3 則，全部在錄到的畫面框內（`10-playing-toasts.png`）。
  - 拖動進度條從開頭到 90%：放開後 0 則提示（拖動前已顯示的 3 則是正常播放時的）。
  - 點計時點「頁面：待簽核清單」：時間跳到該點、該列 `aria-current`（`10-after-checkpoint.png`）；路線檢視（`10-route.png`）。
  - 改 hash `?t=4000`：不重新掛載，跳到 4 秒。
  - 視窗 1100×720 → 820×560：縮放 0.625 → 0.416（`10-small-window.png`）。
  - 點擊漣漪的 `::before` 樣式生效（56px、藍框、白外圈），截圖裡看得到。
  - 匯入 `__fixtures__` 的 `reference-basic.json`、`reference-resumed.json` 後都能回放；後者 rrweb 2.0.0-alpha.11 顯示警告色標籤（`10-imported-0.png`、`10-imported-1.png`）。
  - 刪除對話框（`10-delete-dialog.png`）、找不到（`10-missing.png`）。
  - 和畫面稿並排：`10-compare.png`（頁首、舞台、提示、控制列、側欄排版一致）。

### 和計畫不同的地方

- 進度條色點自己畫（因為藏了內建控制列），沒有靠 `tags` 顯示；`tags` 仍照傳。
- 速度只給 1×／2×／4×（畫面稿），rrweb-player 預設還有 8×。
- 路由 `t` 和目前網址相同時（又點了同一個計時點）不會再跳一次：hash 沒變就沒有 hashchange。

### 留下的問題

- 沒有在真的 popup 小視窗（`windows.create`）裡看過，e2e 用一般分頁開 `manager.html`；關掉小視窗時繼續錄製由任務 15 的 service worker 處理，這裡沒有再測。
- 開發模式 StrictMode 會建兩次播放器（第一次在動態 import 回來前就取消），正式版不會。
- 錄製中回放的內容停在打開那一刻，不會跟著更新（錄製已暫停，本來就不會再增加）。
