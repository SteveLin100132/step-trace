# 11 管理全部錄製頁

- 相依：04、08、15
- 參考：`.impeccable/design/mockups/recordings.html`、`docs/requirements.mdx`「5. 管理全部錄製」、參考實作 `RecordingsDialog.tsx`

## 目標

在獨立小視窗（任務 15）的「全部錄製」畫面管理所有錄製：搜尋、篩選、依日期分組、批次匯出或刪除。

## 範圍

- 標題：全部錄製、段數、總容量、本機與匯入各幾段；匯入錄製檔、全部匯出。
- 容量提醒。
- 工具列：依操作情境名稱搜尋；依功能、角色、來源篩選，沒有資料的顯示「未記錄」。
- 表格欄位：勾選、操作情境（含號碼牌、匯入標記、版本不同標記）、計時點縮圖、來源、功能、角色、時間、長度、回放、下載。
- 依日期分組（今天、11/25…），新的在上；組頭固定在表頭下方，顯示當天段數與時間範圍（由早到晚）。
- 錄製中的那一段排在最上面，只能回放，不能勾選。
- 勾選：全選只選目前篩選出來的錄製；勾選後顯示批次列，可以匯出所選（zip）或刪除所選。
- 刪除確認：列出要刪除的名稱，提醒無法復原，提供「先匯出」。
- 空狀態：沒有任何錄製時，說明如何開始錄製；篩選沒有結果時，提供清除篩選。
- 回放按鈕切到同一個小視窗的 `#/replay/<id>`；從回放返回時保留捲動位置與篩選條件。
- 版面以小視窗預設寬度 1100px 為準，視窗拉窄到約 800px 時，功能、角色欄可以收進操作情境下方的小字。

## 檔案

`src/entrypoints/manager/recordings/*`（任務 15 的路由下）

## 完成條件

- 和畫面稿一致，捲動時日期組頭固定在表頭下方。
- 搜尋、三種篩選可以同時使用，全選只選到篩選結果。
- 批次匯出的 zip 可以再匯入，而且全部判斷為重複。

## 紀錄

2026-12-01 完成。

### 實際做法

- 檔案都在 `src/entrypoints/manager/recordings/`：
  - `RecordingsPage.tsx`：標題（段數、總容量、本機／匯入段數）、匯入錄製檔／全部匯出、提示列（讀取錯誤、容量提醒、匯入結果、動作失敗）、工具列（搜尋＋功能／角色／來源三個下拉＋「清除篩選」）、批次列、表格或空狀態、刪除確認、拖曳到整個視窗的蓋版。
  - `RecordingsTable.tsx`：表格。`table-layout: fixed`，操作情境欄拿剩下的寬度，名稱、功能、角色、版本標記過長時截斷（滑過看完整文字）；表頭 `sticky top-0`、日期組頭 `sticky top-9`（貼在 36px 表頭下）。錄製中那一列（金橘淺底、`LiveIndicator`、事件軌尾端金橘）不能勾選、只有「回放目前錄到的內容」。
  - `hooks.ts`：`useRecordings`（`readMetas`＋`readSizeStatus`，`onRecordingsChanged` 時重讀，只用最新一次結果）、`useLiveRecording`（`watchRecorderState`，每秒更新已錄時間；功能、角色用 `summarize(state.timeline)`，計時點用 `previewOf(timeline)`）、`usePreviews`（見下）、`useMediaQuery`、`usePageFileDrop`。
  - `model.ts`（＋`model.test.ts`）：篩選、篩選選項（「未記錄」排最後）、依日期分組、全選狀態、文字（標題小字、容量門檻、刪除確認、匯入摘要、長度）。
- `App.tsx` 只改兩行：換成 `<RecordingsPage active={onList} />`（`active` 為 false 時不接受拖進來的檔案）。刪掉 `RecordingsPlaceholder.tsx`；`placeholder-data.ts` 原本還被回放佔位畫面用，留給任務 10 處理（任務 10 已換成 `ReplayScreen`，現在沒人引用，可以刪）。
- 篩選條件存在 `useSessionState("recordings-filters")`（重新整理還在）；勾選放元件 state。勾選只算目前看得到的：改篩選時把看不到的勾選拿掉，所以清除篩選後不會冒出原本被藏起來的勾選；表頭勾選框只看篩選結果（部分勾選顯示「－」）。批次列在有篩選時才加「（只選目前篩選出來的錄製）」。
- 錄製中那一段也套用搜尋與三種篩選（來源算本機）；沒有中繼資料，所以只能回放。
- 日期分組依開始時間，今天的組頭是「今天　12/1 · 3 段 · 09:12 – 16:40」，其他天是「11/29　週日 · 2 段 · …」，只有一段不寫範圍、同一分鐘只寫一個時間，不是今年加年份。
- 匯入：標題的按鈕（隱藏的 file input）和拖到視窗任何地方都可以，結果摘要依任務 12 的規則：全部成功短暫顯示「已加入 N 段。」（4 秒）；否則一行摘要＋「看細節」列出檔案（錯誤、版本不同、重複）。
- 刪除確認用 `ConfirmDeleteDialog`：一段時「刪除「名稱」？」；多段「刪除所選的 N 段錄製？」，列出最多 5 個名稱（其餘「等 N 段」），粗體「刪除後無法復原」，「先匯出」下載所選（一段 JSON、多段 zip）後關閉對話框。
- 長度欄用自己的 `formatLength`（有分鐘時秒數補兩位，「1 分 05 秒」，和畫面稿相同）；共用的 `formatDuration` 沒改。
- 視窗寬度 ≤ 960px 時拿掉功能、角色欄，改成名稱下方的 11px 小字「功能 · 角色」，計時點縮圖從 140px 縮成 100px。800px 寬不會出現水平捲軸。

### 計時點縮圖的資料來源

選「頁面延遲讀事件計算，結果回寫中繼資料當快取」，沒有改存檔流程（`recorder.ts`、`import.ts` 都沒動）：

- `RecordingMeta` 新增選填欄位 `preview?: RecordingPreview`（`{ marks: { offset, level }[]; rrwebVersion? }`，型別在 `@/lib/recording/types.ts`）。
- `@/lib/storage` 新增 `preview.ts`：`previewOf(events)`（`toMarkers` 的 offset／level，加上 recording-start 的 rrweb 版本）、`savePreview(id, preview)`（同一個 transaction 讀出再寫回，只改 `preview`，不廣播；中繼資料已被刪就不寫）、`ensurePreview(meta)`（有快取直接回傳，沒有就讀事件算並回寫）。測試在 `preview.test.ts`。
- 頁面用一個 `IntersectionObserver` 看每列的計時點格子，捲進畫面（上下 200px）才排進佇列，一次算一段；算完回寫，之後打開直接用。新錄的或匯入的錄製第一次出現在畫面時算一次。
- 「版本不同」標記（例如 `rrweb 2.1.0`）也用同一份 `preview.rrwebVersion`，因為中繼資料本來沒有版本。所以還沒捲到的列，標記會在捲進畫面後才出現。

### 驗證

- `npm run build`、`typecheck`、`test`（21 個檔、328 個）、`lint` 都通過。
- headless Chrome for Testing（`--use-mock-keychain --password-store=basic`、`--load-extension`）載入 `.output/chrome-mv3` 的複本，直接開 `manager.html#/recordings`。腳本：side-session-notes 資料夾的 `11-recordings-e2e.mjs`。資料：30 段本機錄製（直接寫進 IndexedDB，size 故意放大到超過 100 MB）＋匯入 `__fixtures__` 的 4 個檔、自己產生的「薪資試算」「舊版錄製（rrweb 2.1.0）」、一個壞掉的 JSON；另外在本機 http 頁面真的開始錄一段（錄製中那一列）。全部通過：
  - 空狀態；匯入摘要（有錯誤時一行＋細節）；錄製中那一列在最上面且不能勾選；容量提醒；版本不同標記；捲過的列都回寫了 `preview`。
  - 捲動 900px 後表頭 top 為 0、日期組頭貼在表頭下方。
  - 搜尋「請假」＋功能 leave＋角色 主管＋來源 本機 → 2 列，全選只選這 2 段；點回放 → `#/replay/rec-43`，回來篩選還在；清除篩選後勾選仍是 2 段。
  - 加選 4 段後「匯出所選（zip）」→ 下載 `人資系統-錄製-….zip`，再匯入 → 「已加入 0 段，6 段已經在清單裡，已略過。」
  - 單段下載 JSON；刪除確認文字、「先匯出」下載 zip、「刪除 6 段」後清單少 6 段；拖曳檔案到頁面顯示「放開就匯入」並匯入；篩選沒結果的空狀態；800px 收合且沒有水平捲動；停止錄製後錄製中那一列換成清單裡的一般列；全選刪除後回到空狀態。
- 截圖：`side-session-notes/local_730b104e-…/11-screens/`。`compare.png` 是畫面稿與實作（1100px）並排；`01-empty`、`02-import-summary`、`03-overview-1100`、`04-sticky-scrolled`、`05-filter-select-all`、`06-bulk-selected`、`07-zip-reimport-duplicates`、`08-delete-confirm`、`09-drag-over`、`10-no-match`、`11-narrow-800`、`12-after-stop`；`e2e.log` 是最後一次的輸出。

### 和計畫不同的地方

- 日期組頭捲動時是「後一個蓋過前一個」，不是「推走前一個」：sticky 的表格儲存格受整個表格限制，不受所在的 `<tbody>` 限制（實測），和畫面稿的 CSS 行為相同。
- 多了「清除篩選」文字連結（工具列，有篩選時才出現）和匯入結果的「關閉」。

### 留下的問題

- 批次列和畫面稿一樣不是 sticky，在很下面勾選後要捲回上面才看得到「匯出所選」「刪除所選」。要的話可以改成 sticky 或貼在視窗底部。
- 計時點縮圖用 `toMarkers`，和任務 09 的 `checkpointsOf`（把開始錄製與第一次換頁合併）點數可能差一兩個；縮圖太小看不出來，要一致的話把 `previewOf` 改成用 `@/lib/ui/checkpoints`。
- 任務 12 交接提到「接上後確認 fflate 被拆成獨立 chunk」：目前 build 沒有獨立的 fflate chunk（被併進共用的 chunk），功能正常，只是頁面一開就載入。
- e2e 裡點「回放」進到任務 10 的回放畫面時，rrweb-player 對我產生的極簡快照（空文件）丟出 `insertBefore` 錯誤，是測試資料不完整造成，和清單無關；真的錄製檔不會這樣。
- 真實 Chrome 的手動確認（拉視窗寬度、從 side panel 開窗後切換）留給任務 13。

### 摘要計時板（2026-12-01）

依 `docs/requirements.mdx`「已確認的決定 › 全部錄製頁的摘要計時板」與 `DESIGN.md`「摘要計時板」。

- 元件 `src/components/steptrace/SummaryBoard.tsx`（只吃 props），純函式 `src/components/steptrace/summary.ts`（＋`summary.test.ts`），都從 `@/components/steptrace` 匯出：
  - `summarizeRecordings(items, now?, days = 14)` → 段數、本機／匯入、總長度、總容量、最近 14 天（由舊到新，最後一天是今天，`MM/DD` 標籤）、今天段數、長條刻度（當中最多的一天，至少 3）。切日用使用者當地時間，14 天以前的錄製算進總數但不進長條。
  - `formatTotalLength(ms)`：不到 1 分鐘「秒」、不到 1 小時「分」（整數，捨去）、之後「小時」（一位小數，.0 省略）。`formatTotalSize(bytes)`：MB、一位小數。
- 外觀：`bg-navy` 白字、圓角 8px、下緣 `border-b-2 border-dashed border-b-white/35`（同號碼布色帶）。左三格 Barlow 30px 數字＋小字單位，格線 `white/20`；「錄製」格下方小字「本機 N · 匯入 N」（取代原本的副標題）。右側 14 根長條：今天白色、有錄製用 `--st-navy-line`（tokens 沒有 `--st-blue-300`，用現有最接近的淺藍）、沒錄的日子 2px `white/20` 底線；每根最寬 14px。每根長條可 Tab 聚焦，`role="img"`＋`aria-label`「12/01 · 2 段」（今天前面加「今天」），滑過或聚焦用 `SimpleTooltip` 顯示同樣文字。不用金橘。
- 頁面：`RecordingsPage` 拿掉標題下的副標題（`headerSummary` 與它的測試一併刪除），在標題列和提示列／搜尋篩選之間放 `<SummaryBoard>`。統計用 `useRecordings` 的 `metas`（含匯入、不含錄製中那段），不經過篩選，所以清單變動即時更新、篩選不影響。新增 `useToday()`（每分鐘檢查一次，過午夜換日）。回放畫面沒動。
- 驗收清單 `docs/acceptance.mdx` 第 9 節第一項改成計時板的手動項目。

**驗證**：`npm run build`、`typecheck`、`test`（29 個檔、446 個）、`lint` 都通過。headless Chrome for Testing（`--use-mock-keychain --password-store=basic`）載入擴充功能，腳本 `side-session-notes/…/11-summary-e2e.mjs`，全部通過：0 段時顯示 0；少量（2 段都在今天）→「2 段、本機 2 · 匯入 0、3 分、2.4 MB、今天 2 段」，14 根長條最後一根是今天；多筆（25 段本機分散在 14 天＋2 段匯入，其中 1 段在 20 天前）→「27 段、本機 25 · 匯入 2、2.5 小時、今天 3 段」；鍵盤聚焦長條出現「11/28 · 6 段」；搜尋不影響計時板；刪除一段後即時變成 26 段；800px 沒有水平捲動；沒有 console 錯誤。

**截圖**（`side-session-notes/local_730b104e-…/11-screens/summary/`）：`summary-a-two-today.png`（少量，整頁）、`summary-a-board.png`、`summary-b-fourteen-days.png`（多筆，整頁）、`summary-b-board.png`、`summary-b-tooltip.png`（聚焦提示）、`summary-b-narrow-800.png`、`summary-0-empty.png`。

**留下的問題**：`--st-blue-300` 不在 tokens 裡，暫用 `--st-navy-line`；之後若在 tokens 加了淺藍，換掉 `SummaryBoard` 裡的 `bg-navy-line` 即可。視窗很窄（< 約 760px）時長條區會換到三格下面一行。

### 列上的刪除（2026-12-01）

依 `docs/requirements.mdx`「5. 管理全部錄製」追加的需求：每一列可以直接刪除單一錄製，不用先勾選。

- `RecordingsTable`：列操作最右邊（編輯、回放、下載之後）加 `IconButton`（lucide `Trash2`、`tone="danger"`、`label="刪除「名稱」"`、`data-action="delete"`），顯示規則和鉛筆共用 `rowActionReveal`（平常透明，滑過那列或列裡有鍵盤焦點時顯示，隱藏時仍可 Tab）。錄製中的那一列沒有。動作欄從 112px 加寬到 140px（四顆 28px 按鈕），窄視窗（800px）仍沒有水平捲動。
- `RecordingsPage`：列上的刪除沿用批次刪除的 `pendingDelete` 與 `ConfirmDeleteDialog`。`deleteConfirmText` 多回傳 `secondaryLabel`：一段時「先下載」（下載 JSON，說明文字「請先下載」），多段時「先匯出」（zip）。所以只勾一段再按「刪除所選」也是「先下載」。
- 刪除後：被刪的 id 從勾選裡拿掉；清單、摘要計時板、容量提醒都靠原本的 `onRecordingsChanged` 重讀而即時更新。
- 焦點：新的純函式 `focusAfterDelete(rowIds, removed)`（畫面上由上到下的列，回傳被刪的第一列之後第一個還在的列，沒有就往前找，都沒有回傳 null）。按「刪除」時記下目標，等清單重新讀進來、被刪的列都消失後，把焦點放到那一列的刪除按鈕，沒有就放到搜尋框。批次刪除也套用。
- `ConfirmDeleteDialog` 新增選填 `onCloseAutoFocus`（向下相容）：刪除時 `preventDefault()`，避免 Radix 關閉後把焦點還給已經不在的按鈕。

**測試**：`model.test.ts` 加 `focusAfterDelete`（下一列、上一列、全刪、不在畫面上）與 `secondaryLabel`。`npm run build`、`typecheck`、`test`（449 個）、`lint` 都通過。

**headless Chrome**（腳本 `side-session-notes/…/11-row-delete-e2e.mjs`，全部通過）：4 段（其中 1 段匯入，總容量 111 MB）→ 刪除按鈕平常 opacity 0、滑過那列變 1；從「下載」按 Tab 到「刪除「主管退回請假申請」」；Enter 開對話框，文字「刪除「主管退回請假申請」？……刪除後無法復原。如果之後還需要，請先下載。」，按鈕「取消／先下載／刪除」；「先下載」下載 `人資系統-主管退回請假申請-….json`；刪除後列消失、原本勾選的這列從批次列拿掉（批次列消失）、焦點到下一列「刪除「首頁公告瀏覽」」、計時板變 3 段且今天 2 段、容量提醒消失（降到 100 MB 以下）；刪最後一列時焦點到上一列；全刪光焦點到搜尋框；沒有 console 錯誤。原本的整套 e2e（`11-recordings-e2e.mjs`）另外加了「錄製中那一列沒有刪除、編輯按鈕」並重跑通過。

**截圖**（`side-session-notes/local_730b104e-…/11-screens/row-delete/`）：`row-delete-hover.png`（滑過那列，鉛筆與垃圾桶出現）、`row-delete-dialog.png`（確認對話框）、`row-delete-after.png`（刪除後）。

**備註**：其他 session 把清單外框換成 `ScrollArea` 後，捲動元素變成 `[data-screen="recordings"] [data-slot="scroll-viewport"]`；原本 e2e 腳本的捲動選擇器已跟著改。

- 2026-12-01 視窗高度縮小時計時板上的白色光暈（主 session 修：`ScrollArea` 新增 `hideTopFade`，全部錄製不畫上方漸層）：headless Chrome 在 1100×420、1100×360 各截頂端、捲 80px（計時板一半在頂端）、捲到一半、捲到底，確認計時板上沒有任何元素蓋住（`elementFromPoint` 逐點檢查）、沒有上方漸層、捲到一半時表頭在頂端且日期組頭貼在表頭下、底部漸層在前三個位置出現、捲到底時消失，全部通過。腳本 `side-session-notes/…/11-short-window-e2e.mjs`，截圖 `side-session-notes/local_730b104e-…/11-screens/short-window/short-{420,360}-{top,partial,middle,bottom}.png`。`DESIGN.md`「捲軸」補上「有會固定到頂端的表頭時，不畫上方漸層」。

