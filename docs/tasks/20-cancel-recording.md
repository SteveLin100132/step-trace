# 20 取消錄製

- 相依：04、05、07、09、14
- 參考：`docs/requirements.mdx`「已確認的決定 › 取消錄製」（2026-12-01 使用者確認的示意：side panel 與小選單的文字按鈕＋原地確認區；浮動膠囊的垃圾桶、原地確認、捨棄後提示）

## 目標

錄製中可以直接捨棄這段錄製：不存檔、事件全部刪除，各介面回到待命。

## 範圍

- **背景流程**（`src/lib/background/`）：新增「取消錄製」請求。停止 rrweb（所有分頁、iframe）、丟掉還在暫存或傳送中的事件、刪除 IndexedDB 裡這段的中繼資料與事件、清掉 `chrome.storage.session` 的錄製狀態、工具列圖示回到平常狀態，廣播新的狀態讓所有介面回到待命。要確認取消之後晚到的事件不會再寫回去（例如 content script 還在送、service worker 重啟後恢復）。
- **存取層**（`src/lib/storage/`）：沿用或新增刪除一段錄製（含所有事件）的函式，同一個 transaction。
- **side panel**（`RecordingView.tsx`）與**小選單**（`PopupRecording.tsx`）：主要按鈕下方的文字按鈕「取消錄製（不存檔）」，按下後原地出現確認區（文字與按鈕見需求）。確認區顯示的時間跟著計時更新。
- **浮動膠囊**（`src/lib/content/capsule.ts`、`capsule.css`）：垃圾桶按鈕、滑過變紅與提示、原地確認狀態（焦點在「返回」、Esc 返回、5 秒沒動作自動返回、沒有倒數細線）、捨棄後提示 3 秒、收合時不顯示垃圾桶。鍵盤與螢幕閱讀器的文字比照現有按鈕。
- 錄製暫停（正在回放目前錄製）時也能取消；取消後關掉回放不會再接續錄製。

## 檔案

`src/lib/background/`、`src/lib/storage/`、`src/lib/content/`、`src/entrypoints/sidepanel/`、`src/entrypoints/popup/`、相關測試；`docs/acceptance.mdx` 補手動驗收項目。

## 完成條件

- 三個入口都能取消，捨棄前一定要確認；按「繼續錄製／返回」、Esc、5 秒逾時都不影響錄製。
- 捨棄後：最近的錄製、全部錄製、容量都沒有這段；IndexedDB 沒有殘留事件；工具列圖示回到平常；膠囊顯示「已捨棄，這段沒有存檔」後消失。
- 跨分頁、iframe、暫停中、service worker 重啟後取消都正確。
- `npm run test`、`typecheck`、`lint`、`build` 都通過。

## 紀錄

2026-12-01 完成。`npm run test`（35 檔 516 項）、`typecheck`、`lint`、`build` 都通過；Chrome e2e（`notes/20-cancel-e2e.mjs`）29/29。

**做法**

- 背景：新增請求 `steptrace:cancel`（`cancelRecording()`，回傳 `{ recordingId }`）。`Recorder.cancel()` 和停止、暫停一樣排進同一個佇列，依序：
  1. 不再收事件：清掉記憶體的暫存與排定的寫入，`current`／`runtime` 設成 null（之後任何連線送來的事件、重新連線的 hello 都當成沒在錄製）。
  2. 先在 storage.session 寫「取消中」標記 `steptrace:cancelled-recording`，再清錄製狀態與執行中資料。工具列圖示、side panel、小選單都訂閱錄製狀態，所以馬上回到待命；圖示不用另外改程式。
  3. 長連線送 `discarded` 後斷線。
  4. 等正在寫的那批事件寫完，再用既有的 `removeRecordings`（中繼資料與事件同一個 transaction）刪掉，並清掉 content script 暫存在 storage.session 的事件（`steptrace:pending-events:*`）、頁面資訊、子 frame token，最後移除標記並廣播 `deleted`（讓開著這段回放的頁面知道它不見了）。
  - service worker 在取消途中被關掉：下次喚醒看到標記就把沒刪完的刪掉，不會恢復成錄製中。
- content script：`discarded` 會停 rrweb、通知子 frame 停止、丟掉 outbox 與暫存、清頁面資訊、回到待命、不重新連線，並通知訂閱者 `onDiscarded`（膠囊顯示提示）。
- 存取層：沿用 `removeRecordings`，沒有新增函式。
- side panel 與小選單共用新元件 `CancelRecording`（`src/components/steptrace/CancelRecording.tsx`，只吃 props）。
- 膠囊：`CapsuleView` 加 `confirm-discard`、`discarded`；`viewOf` 多一個 `confirming` 參數，收合、存檔中、暫停、待命時自動退出確認。
- 測試：`src/lib/background/cancel.test.ts`（16 項：錄製中、記憶體裡和寫入中的事件、晚到的事件（舊連線、同 id 重新連線、子 frame、其他分頁）、暫存資料、沒有連線時、既有錄製不受影響、停止和取消同時按、暫停中＋關掉回放、service worker 重啟後取消、取消到一半被關掉、重啟後帶舊 id 連線、工具列圖示、訊息接線）、`content.test.ts`（discarded 2 項）、`capsule.test.ts`（2 項）、`cancel.test.tsx`（2 項）。

**自行做的判斷**（需求沒寫到的地方）

- 膠囊在「回放中，暫停錄製」時沒有垃圾桶：原本暫停的膠囊就沒有任何按鈕（停止也沒有），而且網頁上回放時膠囊是隱藏的。暫停中要從 side panel 或小選單取消。
- 膠囊按了「停止」、正在存檔時，垃圾桶停用。
- 膠囊確認時的「●」用錄製中的金橘脈動點（錄製還在進行），時間也維持金橘；紅色只用在「捨棄」按鈕和垃圾桶滑過。
- 「5 秒沒有動作」：滑鼠在膠囊上移動、按鍵、焦點移動都重新計時；時間到時滑鼠還停在膠囊上就再等。逾時返回時，焦點原本在膠囊裡才移回垃圾桶，不搶網頁的焦點。
- 按「返回」或 Esc 後焦點回到垃圾桶；side panel／小選單按「繼續錄製」或 Esc 後焦點回到「取消錄製（不存檔）」。side panel／小選單打開確認區時焦點也預設放在「繼續錄製」（比照膠囊的「返回」）。
- side panel／小選單確認區的時間用 `03:15` 格式（和計時板、膠囊一致）。
- 捨棄後 side panel／小選單直接回到待命畫面，不另外顯示提示（示意沒有），並清掉上一次「已存檔」的提示，免得回到待命時看到舊訊息。
- 取消時若 content script 剛好沒連著（換頁中），膠囊在背景回應成功後自己顯示「已捨棄」。
- 停止和取消幾乎同時按：依序處理，先到的生效，後到的回「目前沒有在錄製」。

**追加（2026-12-01，主 session 交辦）**：膠囊「已存檔」的「開啟 StepTrace →」改成方案 D（`docs/requirements.mdx` 浮動膠囊）：加 lucide `arrow-right`、全圓角、padding 4px 8px；滑過或聚焦時淺藍底 #e6eef8、深海軍藍字 #163f75、箭頭右移 2px（減少動態時不移），拿掉底線。改用 `button.link` 選擇器，修掉通用 `button:hover` 的墨色底蓋過連結的問題，聚焦外框保留。截圖 `notes/20-screens/20-link-1-normal.png`、`20-link-2-hover.png`、`20-link-3-focus.png`（`notes/20-link-shot.mjs`）。

**留下的問題**

- 小選單錄製中多了一行文字按鈕，高度比任務 16 量的約 403px 多約 30px（e2e 截圖裡小選單 520px 高，仍在 600px 內、沒有捲軸），`docs/acceptance.mdx` 第 1 節的數字沒改。
- e2e 用 CDP 停 service worker，沒有確認真的重啟；真實休眠的情境列在 `docs/acceptance.mdx` 9d 第 10 項手動驗收。
