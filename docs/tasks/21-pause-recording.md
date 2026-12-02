# 21 暫停錄製

- 相依：04、05、07、09、14、17、20
- 參考：`docs/requirements.mdx`「已確認的決定 › 暫停錄製」（2026-12-01 使用者確認的示意：side panel、小選單的「暫停／繼續」按鈕，膠囊的暫停鈕，已暫停時灰色計時板）

## 目標

錄製中可以手動暫停、繼續，仍是同一段錄製；暫停時間不算長度、回放跳過暫停期間。

## 範圍

- **背景流程**（`src/lib/background/`）：新增「暫停」「繼續」請求。沿用回放時自動暫停的機制，但要區分「手動暫停」與「回放造成的暫停」：手動暫停後回放再關掉，維持暫停。錄製狀態要能表達兩者（例如原因旗標），service worker 重啟後也要正確恢復。
- **錄製檔**：暫停寫 `recording-stop`、繼續寫 `recording-start`（`resumed: true`）；先確認現在回放自動暫停時寫了什麼，兩者一致。不新增事件種類；要改格式先問主 session。
- **時間**：已錄時間扣掉暫停期間（計時板、膠囊、清單的長度、錄製檔中繼資料的長度一致）。
- **回放**：暫停期間跳過（例如 rrweb-player 的 skipInactive 或依 stop／start 區間處理），計時點的時間軸也要對得上。
- **介面**：side panel（`RecordingView.tsx`）、小選單（`PopupRecording.tsx`）、膠囊（`capsule.ts`、`capsule.css`）照需求的版面與顏色；已暫停的計時板用灰色、「已暫停」。暫停時仍可停止並存檔、回放目前、取消錄製（任務 20）。
- **工具列圖示**：暫停時白色、繼續時金橘。

## 檔案

`src/lib/background/`、`src/lib/content/`、`src/lib/recording/`、`src/lib/replay/`、`src/components/steptrace/`、`src/entrypoints/sidepanel/`、`src/entrypoints/popup/`、`src/entrypoints/manager/replay/`、相關測試；`docs/acceptance.mdx` 補手動驗收項目。

## 完成條件

- 三個入口都能暫停、繼續；暫停期間網頁操作、換頁、換分頁都不被錄。
- 長度不含暫停時間；回放不出現暫停期間的空白；計時點時間正確。
- 錄製檔可以匯入參考實作並正常回放。
- 手動暫停＋回放、暫停中停止並存檔、暫停中取消、service worker 重啟後的暫停狀態都正確。
- `npm run test`、`typecheck`、`lint`、`build` 都通過。

## 紀錄

2026-12-01 完成。`npm run test`（37 檔 533 項）、`typecheck`、`lint`、`build` 都通過；Chrome e2e（`notes/21-pause-e2e.mjs`）23/23，含匯入參考實作（`ai-agent-rulesync/wireframe/dist`）回放。

**開工前和主 session 確認的決定**：回放造成的自動暫停與手動暫停一致（使用者選 A）：都寫 `recording-stop`、都不算長度、回放都跳過。已存檔的舊錄製不受影響（舊的回放暫停沒有 `recording-stop`，所以沒有暫停區間）。回放造成的暫停中按「暫停」轉成手動暫停。跳過暫停的做法是只在回放與計時點計算時平移時間。

**做法**

- **錄製檔**：不新增事件種類。暫停時由 service worker 在 content script 送完剩下的事件（ack）之後補一筆 `recording-stop`，繼續時沿用原本的流程：content script 寫 `recording-start`（`resumed: true`）並重新拍完整快照。停止時如果最後一筆起訖事件已經是 `recording-stop`（暫停中停止），就不再補寫。
- **時間軸**（`src/lib/recording/pauses.ts`）：暫停區間＝`recording-stop` 到它後面下一筆 `recording-start`。最後的停止、換頁接續（只有 `recording-start`）都不算。
  - `compressPauses`：把暫停區間之後的事件時間往前平移。重複平移結果不變，所以原始或已平移的事件丟給 `toMarkers` 都對得上。
  - `activeDurationOf`：`summarize` 的 `durationMs` 與回放頁的 `durationOf` 都用它，長度扣掉暫停。
  - `elapsedOf`：計時板、膠囊、小選單、全部錄製的錄製中那一列都用它，已錄時間扣掉暫停，暫停中停住。
  - 回放：小視窗（`ReplayPlayer.tsx`）與網頁上（`replay-overlay.ts`）在交給 rrweb 前平移；`toMarkers`／`toRoute` 內部也平移，所以計時點、事件提示、跳轉三者用同一個時間軸。
- **下載與匯出**：保留原始時間戳，參考實作回放時會看到暫停那段空白（e2e 截圖 `21-reference-replay.png`）。
- **錄製狀態**（`CurrentRecording`，storage.session）：加 `manualPause`、`pausedAt`、`pausedMs`。service worker 重啟後照樣恢復。
- **背景**：新增請求 `steptrace:pause-manual`、`steptrace:resume-manual`（`pauseRecordingManually()`、`resumeRecordingManually()`）。
  - 原本的 `pause()`／`resume()` 改成回放專用：`resume()` 遇到手動暫停不繼續，所以小視窗、網頁上回放關掉時都維持手動暫停，不用改 ManagerWindow／ReplayPage。
  - 暫停中（ack 之後）service worker 不再收任何事件，防止 content script 萬一還在送。
- **工具列圖示**：`action-icon.ts` 原本就把暫停狀態顯示成白色圖示，不用改（測試補在 `pause.test.ts`）。
- **介面**：
  - 新元件 `PauseButton`（64px）。
  - `ClockBoard` 加 `paused`：灰色 #c3cbd8、暫停圖示、「已暫停」。
  - 新 token `--st-paused`、`--st-resume-soft`（`src/styles/tokens.css`、膠囊 CSS）。
  - side panel 改成「停止並存檔＋暫停」一列、「回放目前」一列；小選單「停止並存檔＋暫停」。
  - 膠囊加暫停鈕與「已暫停」狀態。capsule 改成訂閱 storage.session 的錄製狀態，判斷手動暫停、計算時間。
- **測試**：
  - `pauses.test.ts`（5 項）：暫停區間、長度、平移、計時點、已錄時間。
  - `pause.test.ts`（11 項）：暫停／繼續寫的事件與長度；暫停中重新整理、其他分頁不錄；重複操作；暫停中停止、取消；回放暫停一致、手動暫停＋回放、回放暫停轉手動；service worker 重啟；工具列圖示；訊息接線。
  - `capsule.test.ts`：手動暫停的畫面、已錄時間。
  - `recorder.test.ts`：原本「pause 等 content script 送完」的預期改成多一筆 `recording-stop`（決定 A）。

**自行做的判斷**（需求沒寫到的地方）

- 回放造成的暫停中：計時板也是灰色「已暫停」（時間也停住，因為決定 A 不算長度），並保留原本「正在回放目前的錄製，錄製暫停中。關掉回放就會繼續錄。」的提示；手動暫停時不顯示這行。膠囊維持原本的「回放中，暫停錄製」，沒有按鈕。原本回放暫停用的灰色（#aab5c6）改成同一個 #c3cbd8。
- 計時點：暫停後接續的 `recording-start` 顯示成「暫停後繼續錄製」，和換頁的「重新載入後繼續錄製」區分。只改介面文字，錄製檔不變。暫停的 `recording-stop` 本來就不列。
- side panel／小選單的「暫停／繼續」只有文字、沒有圖示（64px 放不下圖示加文字）；aria-label 是「暫停錄製／繼續錄製」。
- 膠囊暫停鈕滑過：平常同其他按鈕；「繼續」滑過時淺藍加深一點（#d4e2f5），不變成墨色。
- 膠囊按暫停／繼續後，焦點留在同一顆按鈕（鍵盤操作時）。
- 暫停中也可以從膠囊取消錄製（垃圾桶仍在），確認畫面的點是灰色方塊。
- 暫停中按繼續後，已錄時間用 service worker 記的暫停時間（`pausedMs`），和錄製檔裡 stop → start 的區間可能差幾毫秒到換頁載入的時間；存檔後的長度以錄製檔為準。

**留下的問題**

- 新 token 只加在 `src/styles/tokens.css`，`.impeccable/design/tokens.css` 與 `DESIGN.md` 沒有同步。
- 截圖：`notes/21-screens/`（絕對路徑見回報）。
