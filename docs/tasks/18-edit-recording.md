# 18 編輯錄製（情境名稱與角色）

- 相依：03、10、11、16、17
- 參考：`docs/requirements.mdx`「已確認的決定 › 編輯錄製」（2026-12-01 使用者確認的示意：全部錄製每列與回放頁標題旁的鉛筆、共用的編輯對話框、錄製中出現的角色說明區、改名稱的重複判斷提醒）

## 目標

已存好的錄製可以修改操作情境名稱和開始錄製時的角色，錄製檔內容、中繼資料、畫面都一致更新。

## 範圍

- **純函式**（`@/lib/recording`）：`editRecordingEvents(events, { name, role })` 回傳改後的事件與統計；規則見需求。重點是區分「自動寫入、以開始時角色為預設」的 `page` 與「網頁橋接送的」`page`／`role`：
  - 先檢查現有錄製檔能不能可靠區分；做不到時，提出做法（例如之後新的錄製在自動 `page` 加一個標記欄位、舊錄製用「role 等於開始時角色且同網域之前沒有網頁送過角色」推斷），**改錄製檔格式前先問主 session**。
- **存取層**（`@/lib/storage`，只新增）：`updateRecording(id, { name, role })`：同一個 transaction 改事件與中繼資料、重算 `fingerprint`、角色清單、大小；完成後廣播 `saved`。錄製中的那段拒絕。
- **元件**：`EditRecordingDialog`（`src/components/steptrace/`，只吃 props），沿用 `RoleField`、`StartButton` 的停用規則（改成「儲存」）、`Dialog`。
- **入口**：全部錄製每列的鉛筆（滑過或聚焦時顯示）、回放頁標題旁的鉛筆；錄製中的那段不顯示。儲存後回放頁的標題、計時點、事件提示更新（回放器可以重新載入事件並停在原本的時間點）。
- 新角色依起始網域記住（`rememberRoleForHost`）。

## 檔案

`src/lib/recording/`、`src/lib/storage/`、`src/components/steptrace/`、`src/entrypoints/manager/recordings/`、`src/entrypoints/manager/replay*`

## 完成條件

- 改名稱：清單、回放頁、下載的檔名與內容、`recording-start`／`recording-stop` 的 name、指紋都是新名稱；舊的匯出檔再匯入不會被判斷為重複（照需求）。
- 改角色：`recording-start.role` 與自動 `page` 的 role 改成新值；網頁送的角色不變；全部錄製的角色欄與篩選更新；清空角色時恢復「未記錄」。
- 名稱空白不能儲存；錄製中的那段沒有編輯入口。
- 改寫失敗時資料不變。

## 紀錄

2026-12-01 完成。`npm run build`、`typecheck`、`lint`、`test`（28 檔 419 個測試）都通過；headless Chrome 端對端 24/24 通過。

### 自動 `page` 與網頁送的 `page`／`role` 怎麼區分

錄製檔沒有欄位標明一筆 `page` 是誰寫的（網頁送的 `page` 也會被補上 `url`、`title`，欄位可能和自動寫入的完全一樣），所以**不改錄製檔格式**，照寫入時的規則（`pagePayloadOf`、`PageContextStore`）倒推。依事件順序追蹤目前網址（type 4 Meta 的 `href`、`page.url`）與各網域「網頁送過的 feature／role」，一筆 `page` 同時符合下面四點才算「自動寫入、以開始時角色為預設」，會跟著改：

1. payload 只有 `url`、`title`、`page`、`feature`、`role`；
2. 這個網域之前沒出現過網頁送的角色（`role` 事件的 `to`，或網頁送的 `page` 的 `role`）；
3. `feature` 等於自動寫入時會用的值（網頁送過的 feature，沒有就是網域）；
4. `role` 等於這一段 `recording-start.role`（沒有就是「未記錄」）。

其他 `page` 都當成網頁送的，不改。參考實作的錄製檔（`page` 沒有 `url`）全部不改。唯一分不出來的情況：網頁在某個網域**第一次**送 `page`，而且剛好 feature＝網域、role＝開始時角色、沒帶其他欄位；這時會被一起改（值本來就和開始時角色相同）。這是**已知行為**：網頁送的 `page` 被補上 `url`、`title` 後和自動寫入的完全相同，錄製檔裡沒有資訊可以分辨。

**決定（主 session 2026-12-01）：只用推論，不改錄製檔格式**（不加標記欄位）。理由：格式要和參考實作、AI 腳本保持一致；誤判只發生在上面那種情況，改了也只是和開始時角色一起變，影響很小。

對話框「錄製中出現的角色」說明區照同一套推論分類顯示（`recordingRoleSources`）：被判斷為自動 `page` 或 `recording-start` 的角色標「開始時填的 · 會跟著改」，其餘標「網頁送的 · 不會改」，使用者儲存前看得到哪些會被改（上面的誤判情況會顯示成「會跟著改」）。

### 實際做法

- `@/lib/recording/edit.ts`（新增）：`editRecordingEvents(events, { name, role })` 改所有 `recording-start`／`recording-stop` 的 `name`、所有 `recording-start` 的 `role`（清空時移除欄位）、自動 `page` 的 `role`（清空時「未記錄」）；沒改到的事件沿用原物件，時間、順序、其他欄位不變；回傳新事件與重算的 `fingerprint`（開始時間＋新名稱）、`features`、`roles`、`size`。另有 `recordingRoleSources`（說明區用）、`startRoleOf`、`startHostOf`。
- `@/lib/storage/edit.ts`（新增）：`rewriteRecording` 在**同一個 readwrite transaction** 讀中繼資料、用 index cursor 讀事件（記下主鍵）、改寫、依原主鍵 `put` 回去並寫中繼資料；任何一步拋錯就 `abort`，資料維持原樣。`index.ts` 新增 `updateRecording(id, edit)`：錄製中的那段、名稱空白都拒絕；成功後依起始網域 `rememberRoleForHost`，再廣播 `saved`。`preview`（計時點縮圖）、`number`、`project`、時間欄位保留。
- 元件：`EditRecordingDialog`（`src/components/steptrace/`，只吃 props）＋`edit-model.ts`（文字、`roleRowsOf`）。號碼牌、專案、開始時間、長度；名稱必填（空白時「儲存」`aria-disabled`、下方說明、點了焦點回名稱並短暫紅框，同開始錄製）；`RoleField`（新增 `label` prop，標籤改「開始錄製時的角色（選填）」）；「錄製中出現的角色」列出每個角色與「開始時填的 · 會跟著改」／「網頁送的 · 不會改」，改了角色時顯示「員工 → 人資」；改名稱時顯示需求裡的重複判斷提醒；角色選單開著時 Esc 只關選單。`StartButton` 的停用外觀抽成 `NOT_READY_BUTTON_CLASS` 共用。
- 入口：`src/entrypoints/manager/EditRecording.tsx` 讀事件（回放頁直接用已載入的事件）、算開始時角色、起始網域記住的角色，呼叫 `updateRecording`。全部錄製每列操作多一支鉛筆（欄寬 84→112px），平常 `opacity-0`，滑過那列、或那列有鍵盤焦點（`:focus-visible`）時顯示，可以 Tab 到；錄製中那列沒有。回放頁標題旁一支鉛筆（錄製中那段沒有）；打開時先暫停，儲存後讀回改寫後的事件換掉來源，標題、文件標題、計時點、事件提示更新，`ReplayPlayer` 事件換了時從原本的時間點重建且不自動播放。

### 測試

- 單元：`src/lib/recording/edit.test.ts`（「區分規則」一組逐條測每個條件：欄位多一個或沒有 url 就不算、網域之前有網頁送的 role／page、feature 不等於網域、網頁只送過 feature 時以它為預設、role 不等於該段開始角色、沒有角色時預設「未記錄」、換網域後重新判斷、接續錄製多段 recording-start 各自判斷，以及標註為已知行為的誤判測試；另有改名稱、改角色、清空角色、網頁送的 page／role 不變、網頁送的 role 剛好等於開始時角色、舊錄製沒有 role、接續錄製多段 `recording-start`、參考實作與沒有自訂事件的錄製檔、指紋與大小、不改原陣列）、`src/lib/storage/edit.test.ts`（同一筆寫入、中繼資料重算與保留、廣播、記住角色、錄製中拒絕、改寫函式拋錯與寫到一半失敗都不留半套）、`src/components/steptrace/edit.test.tsx`。
- 端對端：`/Users/trendlink/Library/Application Support/Claude/side-session-notes/local_730b104e-aaf1-43fb-a3d7-ebb53ba949ba/18-edit-e2e.mjs`（結果 `18-screens/18-e2e-result.json`）。錄一段開始時角色「員工」、網頁在 /approvals 送 `page`（角色「主管」）、換網域的錄製 → 下載原始 JSON → 全部錄製鉛筆（隱藏／滑過／鍵盤）→ 對話框說明區、名稱空白、改名提醒 → 改名稱與角色「人資」→ IndexedDB（每段 `recording-start`、`recording-stop`、自動 page 改成人資，網頁送的 page 與之後同網域頁面維持主管，指紋、角色、大小重算，事件數與時間不變）、記住的角色、角色篩選、下載的檔名與內容 → 回放頁鉛筆清空角色（標題更新、停在原本的 4 秒）→ 匯入原始 JSON「已加入 1 段」→ 錄製中的那段清單列與回放頁都沒有鉛筆。

截圖（`/Users/trendlink/Library/Application Support/Claude/side-session-notes/local_730b104e-aaf1-43fb-a3d7-ebb53ba949ba/18-screens/`）：`18-row-pencil-hover.png`（列的鉛筆）、`18-dialog-open.png`、`18-dialog-blank-name.png`、`18-dialog-edited.png`（改名提醒與角色箭頭）、`18-replay-title-pencil.png`（回放頁標題旁鉛筆）、`18-replay-dialog.png`、`18-replay-after-save.png`、`18-recordings-after-import.png`。

### 留下的問題

- 區分規則的已知誤判情況（見上），主 session 已決定接受、不改格式。
- `summarize` 的角色清單只取 `payload.role`，`role` 事件的 `to` 不算（任務 02 的既有規則，和 `RecordingMeta.roles` 註解寫的「取自 page、role 事件」不一致）。編輯沿用 `summarize`，沒改這個行為。
- 只在一個視窗編輯時驗證過；同一段在兩個視窗同時打開編輯對話框，後存的名稱與角色會蓋過先存的（每次儲存都在 transaction 裡重讀最新的事件再改寫，不會壞檔；但對話框裡的說明區不會自動更新）。
- 要使用者手動確認：對話框的文字與版面（尤其說明區的標籤用詞「開始時填的 · 會跟著改」「網頁送的 · 不會改」、角色欄說明文字）；鉛筆只在滑過或鍵盤聚焦時出現是否好找；回放頁儲存後停在原時間點、不自動播放的行為是否符合預期；用真的網站錄一段網頁會送角色的錄製再編輯，確認網頁送的角色沒被改。驗收清單 `docs/acceptance.mdx` 沒有改，等主 session 請任務 13 補。
