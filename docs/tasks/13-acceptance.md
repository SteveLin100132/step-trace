# 13 相容性與驗收

- 相依：01–12
- 參考：`docs/requirements.mdx`「完成條件」

## 目標

確認擴充功能達到需求文件的完成條件，並和參考實作互通。

## 範圍

- 手動驗收清單（寫成 `docs/acceptance.mdx`，逐項打勾）：
  - 一般網站錄製、停止；換頁、重新整理、換網域後自動接續。
  - SPA、有 CSP 的網站、有跨網域 iframe 的網站。
  - 回放：點擊漣漪、事件提示、進度條色點、計時點跳轉（列表與路線）。
  - 最近的錄製、管理全部錄製、單段下載、zip 匯出、多檔匯入、重複判斷、刪除確認。
  - 遮罩：預設遮罩所有輸入；取消勾選時密碼仍遮罩。
  - 浮動膠囊不會出現在回放裡。
  - 工具列小選單：開始、停止、打開 side panel、管理全部錄製、回放目前。
  - 獨立小視窗：只會有一個、記住位置大小、管理與回放互相切換並保留清單狀態；回放錄製中的那一段時暫停錄製，關掉後繼續。
  - service worker 休眠後錄製不中斷；起始分頁關閉時自動存檔。
  - 容量超過 100 MB 的提醒。
- 互通測試：
  - 步跡匯出的 JSON 和 zip 匯入參考實作，回放正常、名稱與事件清單正確。
  - 參考實作匯出的檔案匯入步跡，回放正常。
  - 用參考實作的時間軸腳本讀步跡的錄製檔，產生的操作時間軸格式正確。
- 介面比對：四個畫面和 `.impeccable/design/mockups/` 並排比對，記錄差異。
- 效能：錄製 10 分鐘的操作，網頁沒有明顯延遲；回放大檔案（50 MB 以上）可以正常載入。
- 商店素材準備（之後要上架時）：說明為什麼需要 `<all_urls>`、隱私說明。

## 檔案

`docs/acceptance.mdx`

## 完成條件

- 驗收清單全部通過，或未通過的項目都有記錄與後續處理方式。
- `npm run build` 的產出可以直接交給同事安裝使用。

## 紀錄

2026-12-01，自動化部分完成，等使用者照 [`docs/acceptance.mdx`](../acceptance.mdx) 手動驗收。

腳本、輸出、截圖都在 session 共用筆記資料夾（以下簡稱 `notes/`）：`~/Library/Application Support/Claude/side-session-notes/local_730b104e-aaf1-43fb-a3d7-ebb53ba949ba/`。全部用 Chrome for Testing 156 headless、`--use-mock-keychain --password-store=basic`，載入 `npm run build` 的 `.output/chrome-mv3`（複製到 ASCII 路徑）；playwright-core 用 `~/.cache/acceptance-recording/node_modules`，沒有加進專案。

### A1. 互通（`notes/13-interop.mjs`，結果 `notes/13-out/interop-result.json`）

參考實作不是照抄邏輯，而是直接跑 `ai-agent-rulesync/wireframe/dist`（它的 `src/demo/recorder.ts` 和 skill 的 `assets/tweaks/recorder.ts` 完全相同），用 Tweaks 面板的 UI 操作。

- **步跡 → 參考實作**：步跡下載的 JSON＋全部匯出的 zip 一起匯入 Tweaks → 「已加入 1 段，略過 1 段重複」（zip 裡是同一段，指紋相同）。清單名稱「整體驗收：請假流程」、「匯入」標記、長度 14 秒正確；IndexedDB 事件 75 筆和檔案相同；「管理全部錄製」的功能欄 `localhost:4531、leave、127.0.0.1:4532`、角色欄 `未記錄、員工、主管`。回放正常（遮罩的輸入、跨網域 iframe 內容都在），事件清單 12 項（頁面、切換角色、情境、模擬動作、重設、重新載入後繼續錄製），右上角提示出現，點事件跳轉正常。截圖：`13-interop-ref-imported.png`、`13-interop-ref-replay.png`、`13-interop-ref-replay-jump.png`、`13-interop-ref-manager.png`。
- **參考實作 → 步跡**：在 Tweaks 錄一段（切情境、模擬動作「人資核准審核中的申請」、換到異動申請紀錄、打字、重新整理）→ 下載 JSON＋全部匯出 zip → 匯入步跡：「已加入 2 段，1 段已在清單裡」。中繼資料 project `wireframe`、features `employee-profile`、roles `員工`；回放正常，計時點「開始錄製 個人資料 → 情境：有審核中的申請 → 動作：人資核准審核中的申請 → 頁面：異動申請紀錄 → 重新載入後繼續錄製」，提示出現。截圖：`13-interop-st-manager.png`、`13-interop-st-replay.png`。
- 檔案在 `notes/13-out/`：`steptrace-export.json／.zip`、`reference-export.json／.zip`。

### A2. 時間軸腳本（`notes/13-out/timeline-steptrace.txt`）

參考實作有兩支內容相同的腳本：`.rulesync/skills/feature-acceptance/scripts/timeline.mjs` 與 `acceptance-recording/scripts/timeline.mjs`（只差註解），兩支對步跡錄製檔的輸出完全相同，結束碼 0。輸入的錄製檔含 SPA 換頁、換網域到有 CSP 的頁面、跨網域 iframe、橋接五種事件、錄製中回放後繼續、整頁換頁兩次。

- 正確：開頭「操作情境／專案／rrweb 2.2.2／長度」；`[開始錄製]`、`[頁面] <feature> › <page>（<role>）`、`[切換角色]`、`[切換情境]`、`[模擬動作]`、`[重設資料]`、每次載入 `[重新載入，繼續錄製]`、`[停止錄製]`；點擊、輸入（`*`）、iframe 欄位、`[畫面]` 摘要都有。
- **格式差異**（不影響解析，影響 AI 讀到的資訊）：
  1. 參考實作的 `scenario`／`action`／`reset`／`role` 的 payload 都帶當下的 `role`、`feature`、`page`；步跡的橋接照網頁送的內容寫入，網頁只送 `label` 時時間軸顯示「（未記錄角色，在 ?）」。見「需要使用者決定」第 1 點。
  2. 自動寫入的 `page` 用 `document.title`（例如「請假申請｜Acme HR」），網頁透過橋接送的用網頁給的名字（「請假申請」），同一頁在錄製中回放後繼續時會出現兩種名字。
  3. 回放錄製中的那段後繼續錄製，會寫 `recording-start resumed: true`，時間軸顯示「[重新載入，繼續錄製]」。參考實作回放後繼續也是這樣寫（tweaks.md 有寫），格式一致，只是字面上不是重新載入。
  4. `project` 是每段自己的（例如網域），參考實作是整個專案一個名稱；腳本照樣顯示。

### A3. 端對端總跑（`notes/13-e2e-full.mjs`，結果 `notes/13-out/e2e-result.json`）

全部通過，頁面沒有任何 console error／pageerror：

- 小選單（`popup.html?tabId=`）輸入名稱按「開始錄製」→ 小選單關閉、狀態 recording、網頁出現膠囊。
- 首頁打字（文字、密碼、textarea、跨網域 iframe）→ 點擊 → SPA pushState → 橋接送 page、role、scenario、action、reset，以及兩則不合法訊息（`recording-stop`、label 是數字）。
- 錄製中從小選單「回放目前錄到的內容」→ 開出 `type: popup` 1100×720 的小視窗、狀態 paused；關掉小視窗 → recording。
- 換網域到 `127.0.0.1` 有 `default-src 'none'` CSP 的頁面（膠囊照常出現）→ 打字 → 回到 `localhost` 另一頁 → 點擊。
- side panel「停止並存檔」→ idle，最近的錄製出現。下載 JSON：檔名 `localhost-4531-整體驗收：請假流程-20261201-0833.json`，75 筆事件、4 次完整快照、4 個 Meta 網址、自訂事件順序正確、只有一筆 `recording-stop`、不合法的橋接訊息沒有寫入、錄製檔裡找不到任何打過的字、有 iframe 內容與 CSP 頁內容、沒有膠囊文字。
- 「全部匯出」zip：`localhost-4531-錄製-….zip`。
- side panel「管理全部錄製（1）」→ 同一個小視窗切到 `#/recordings` → 回放：標題「回放：整體驗收：請假流程｜步跡 StepTrace」、計時點 9 個 · 5 頁 · 2 個網域；播放時提示 4 則（角色、情境、動作、重設），同時最多 3 則；漣漪 56px 藍框；暫停後點計時點「動作：核准申請」→ 時間 3 秒、該列標示目前位置；路線檢視；「← 全部錄製」回到清單。
- 匯入 JSON＋zip＋參考實作 fixture＋壞檔 →「已加入 1 段，1 個錯誤，2 段已在清單裡」，細節列出壞檔原因與兩個重複；已開著的管理頁即時多一列。
- 刪除：確認對話框「刪除後無法復原。如果之後還需要，請先下載。」→ 刪除 → side panel 與管理頁都少一列。
- 另一個分頁開始錄製後關掉該分頁 → 自動停止，管理頁多一列「關分頁自動存檔」。
- 截圖：`notes/13-screens/13-popup-idle.png`、`13-popup-recording.png`、`13-page-recording.png`、`13-live-replay.png`、`13-panel-recording.png`、`13-panel-after-stop.png`、`13-manager-list.png`、`13-replay-toasts.png`、`13-replay-after-jump.png`、`13-replay-route.png`、`13-panel-import.png`、`13-panel-delete-dialog.png`、`13-manager-after-tabclose.png`。

### A4. 效能（`notes/13-perf.mjs`，結果 `notes/13-out/perf-result.json`）

自動操作一個持續更新的後台頁面（每 200 ms 改 5 列表格、每 2 秒新增卡片），同時每 250 ms 做一輪滑鼠移動 10 次、打字、點擊、捲動（比真人密集很多），實際錄 10 分鐘，每 30 秒取樣：

- **網頁延遲**：50 ms 計時器的漂移，錄製前基準最大 3 ms、平均 0.2 ms；錄製中每 30 秒的最大值 3–33 ms（只有第一個 30 秒到 33 ms，之後都在 17 ms 以下）、平均 0.3–0.9 ms；整段沒有任何 long task（> 50 ms）。看不出明顯延遲。
- **IndexedDB 寫入**：已寫入事件數每 30 秒穩定增加約 760 筆，從 762 到 15,242；停止後 15,256 筆，事件時間最大間隔 203 ms（就是頁面 200 ms 的更新週期），沒有斷層。停止並存檔耗時 143 ms。從擴充功能頁數事件數 5–357 ms。
- **錄製檔大小**：10 分鐘 5.05 MB（約 0.5 MB／分鐘），15,256 筆事件。
- **記憶體**（headless Chrome 全部程序 RSS）：錄製中穩定在 812–904 MB，沒有持續上升；擴充功能程序（service worker＋擴充功能頁）135–160 MB。回放這段 10 分鐘錄製：載入 245 ms，頁面 JS heap 20 MB。
- **50 MB 以上**：拿任務 13 的錄製檔接上大量 DOM 新增事件，產生 60.0 MB、1,215 筆事件的檔案 → side panel 匯入 456 ms 顯示「已加入 1 段」→ 回放頁 227 ms 出現播放畫面、JS heap 221 MB、沒有錯誤 → 點進度條 80% 的位置 580 ms 跳到 1 分 41 秒。管理頁標題「2 段 · 62.1 MB」。擴充功能程序最後 648 MB。截圖 `notes/13-screens/13-perf-big-replay.png`。另外試跑時誤產生 154 MB 的檔案，也能匯入、回放（JS heap 267 MB）、跳轉。
- 結論：錄製 10 分鐘網頁沒有明顯延遲，IndexedDB 跟得上，50 MB 以上的檔案可以正常載入。限制：headless、合成頁面；真實網站的長時間錄製列在手動清單第 14 節。

### A5. 介面比對（`notes/13-compare.mjs`）

並排圖：`notes/13-screens/13-compare-side-panel.png`、`13-compare-replay.png`、`13-compare-recordings.png`、`13-compare-capsule.png`、`13-compare-popup.png`（小選單沒有畫面稿，和 side panel 稿並排看元件一致性）。整體版面、號碼布、計時板、計時點列表／路線、最近的錄製、匯入區、回放頁首與控制列、表格欄位與日期分組、膠囊都和畫面稿一致。差異：

- side panel 頂部：第一次比對時實作是「步跡 logo＋網域」、畫面稿是「目前分頁 <網域> ☰ 全部錄製」。使用者同一天決定改成「目前分頁」資訊列（任務 09 後續），畫面稿也更新；號碼布也拿掉紙面下方的兩個別針孔。重新 build 後再跑一次 e2e 與比對（`notes/13-out-v2/`、截圖覆蓋同名檔）：資訊列（綠點目前分頁、金橘點「正在錄製另一個分頁 · 切換過去」、灰點不能錄製＋「全部錄製」）和號碼布色帶上只有兩個別針孔都和新畫面稿一致，e2e 其他項目結果相同。
- 待命表單多了「角色（選填）」欄位，名稱空白時「開始錄製」是停用並提示「先輸入操作情境名稱，才能開始錄製」；畫面稿沒有角色欄，沒填名稱的狀態是按下後紅框。這是比對當下另一個 session 正在改的內容（`PopupIdle.tsx`、side panel 表單），畫面稿是否要跟著改由主 session 決定。
- headless 用一般分頁模擬 side panel，所以截圖裡的網域是 `chrome-extension://…` 並顯示「不能錄製」，真的 side panel 不會這樣（手動清單第 1 節）。
- 回放的路線在「錄製中回放後繼續」會多一站同名頁（見 A2 差異 2、3）。
- 管理頁匯入的錄製在名稱旁和來源欄各有一個「匯入」，畫面稿也是這樣，沒有改。

### 修正清單

這次沒有找到需要修的 bug，沒有改程式碼。（第一次跑 e2e 時「關分頁自動存檔」沒有發生，查出是測試腳本兩個分頁同網址、開始錄錯分頁，改腳本後通過。改頂部後的第二次 e2e 有一次「小選單開始後沒有自動關閉」，當時的 build 是在別的 session 改 `PopupIdle.tsx` 途中產生的；用改完的程式碼重新 build 再跑就通過了，請手動驗收時留意第 1、2 節小選單開始後是否關閉。）

### 留下的問題分類

**已解決**

- 01：膠囊字型 `web_accessible_resources`（07）、content script `all_frames`／`run_at`（05）。
- 02：網頁送的 `page` 和自動 `page` 的合併（06）、橋接欄位檢查（06）；拿參考實作真正匯出的檔案雙向比對（本任務 A1，用真的 wireframe 錄製與匯出）。
- 03：service worker 重啟後讀回狀態（05 端對端停掉 service worker）；跨頁同步（本任務：side panel 匯入、刪除後已開的管理頁即時更新）；錄製中回放拿新事件（10，先 pause 再讀）；長時間錄製的 IndexedDB 寫入量（本任務 A4）。
- 04：換頁兩次三次快照、停掉 service worker 不遺失、其他分頁不被錄（05）；關掉起始分頁自動存檔（本任務 A3）。
- 11：fflate 沒拆成獨立 chunk——現在的 build 是動態載入的 `chunks/browser-*.js`（12 KB），只在匯出、匯入時載入。
- 12：兩邊都能回放（本任務 A1）；fflate chunk（同上）。

**需要使用者決定**

1. 橋接事件要不要自動補 `role`、`feature`、`page`：參考實作每則自訂事件都帶當下位置，時間軸腳本會寫「觸發時的角色：…，在 …」；步跡照網頁送的寫，網頁沒帶就是「未記錄角色，在 ?」。可以在 content script 用同網域最後一次的 `feature`／`role` 和目前頁名自動補（網頁有帶就不覆蓋）。這是錄製檔內容的改變，需要確認。
2. 回放錄製中的那段後繼續錄製，計時點／時間軸顯示「重新載入後繼續錄製」（09）：文字要不要改成「繼續錄製」，以及要不要省略接著的那筆自動 `page`（避免路線多一站）。錄製檔格式和參考實作一致，只是顯示問題。
3. `feature`／`role` 每個網域各自記住，A → B → A 時回到 A 沿用之前的值（05）；要不要改成「一離開網域就清掉」。
4. 只改查詢字串的 SPA 換頁（搜尋框同步到網址）會產生很多 `page`（05）；要在實際網站看過再決定要不要忽略。
5. 膠囊「沒有錄到畫面」的樣式、暫停中沒有停止鈕（07）。
6. 待命表單的「角色（選填）」與停用的開始按鈕和畫面稿不同（A5）；容量提醒顯示級距不是實際總量、匯入 0 段有錯誤時用錯誤色（09）。
7. 管理頁的批次列要不要 sticky（11）。

**之後再做**

- 瀏覽器當掉時最多 1 秒的事件遺失、孤兒事件在啟動時清掉（04）。
- `pagehide` 暫存超過 `storage.session` 10 MB 的情況（05）。
- 跨網域 iframe 的 token 理論風險、sandbox 沒有 `allow-scripts` 的跨網域 iframe 錄不到（05）。
- 網頁在 `DOMContentLoaded` 裡同步送的橋接訊息收不到（06）：wireframe 用 `useEffect` 送沒問題；如果 TrendMile CRM 實錄發現收不到，再加 `document_start` 的小腳本。
- 膠囊鍵盤移動角落、點膠囊時錄到的滑鼠移動、`body { transform }` 的網頁（07）。
- 展示頁的 utility 進正式 CSS、Radix 勾選框的表單送出（08）。
- 不能錄的頁面標題列顯示協定（09）；計時點縮圖用 `toMarkers` 和 side panel 點數差一兩個（11）。
- 小選單和 side panel 開始錄製的錯誤處理沒有抽共用 hook（14）。
- 大 zip 匯入沒有進度顯示（12）。
- 把參考實作真正匯出的檔案加進 `__fixtures__`（02、12）：檔案 340 KB，這次用端對端驗證取代，沒有加進單元測試。
- 商店上架素材：`<all_urls>` 理由與隱私說明已寫在 `docs/acceptance.mdx` 第 16 節，上架時再整理成商店文案。

**等手動驗收確認**（`docs/acceptance.mdx` 沒標「已自動驗證」的項目）：真的小選單／side panel、小視窗的位置大小記憶與多螢幕、service worker 自己休眠、TrendMile CRM 實錄、自己網站的長時間錄製。

### 後續：補任務 16、17 與介面調整（2026-12-01）

主 session 通知任務 16（角色欄位與開始按鈕、小選單高度、捲軸）、17（回放方式：小視窗／網頁上）完成後，更新 `docs/acceptance.mdx`，沒有改程式：

- 第 0 節：manifest 新增 `scripting`，更新後已開的分頁要重新整理（也才能在上面「網頁上」回放）；權限清單已用目前的 build 確認（`storage`、`sidePanel`、`tabs`、`unlimitedStorage`、`scripting`、`<all_urls>`）。
- 第 1 節：名稱空白的行為改成按鈕 `aria-disabled`＋說明＋紅框（拿掉舊的錯誤文字描述）；專案改顯示在號碼布色帶；角色下拉選單、標籤、「?」提示、遮罩一行；小選單高度（待命約 520px、錄製中約 403px、不出現捲軸）；捲軸規則。任務 16 留下的手動項目（選單不被切掉、Esc、VoiceOver、灰色外觀與紅框、Tooltip 位置、拖曳中海軍藍、macOS 捲軸設定）都列成要手動確認。
- 第 2 節：角色寫進錄製檔、網頁送的角色優先、記在起始分頁網域。
- 第 6 節：「最近的錄製」的回放方式切換鈕。
- 新增第 8b 節：網頁上回放。任務 17 e2e（54/54）已驗證的項目標「已自動驗證」，紀錄「留下的問題」第一點的 5 個手動項目放在後面。
- 第 9 節：全部錄製頂部回放方式切換鈕與右側兩個按鈕同一水平線（列為手動確認）。
- 第 16 節：`scripting` 的用途與「網頁上」回放的隱私說明。
- 開頭「一定要手動看的重點」重排，把小選單、回放方式、捲軸、VoiceOver 放前面；已自動驗證的項目附上 e2e 結果路徑（`notes/16-screens/16-e2e-result.json`、`16-scrollbar-result.json`、`16-popup-after.json`、`notes/17-screens/17-e2e-result.json`）。
- side panel 頂部資訊列、號碼布只剩色帶兩個別針孔的描述（第 1、2 節）確認仍正確。

用目前的程式重新 build，重跑任務 13 的總跑 `13-e2e-full.mjs`（預設回放方式是小視窗）：全部通過、沒有 console error（`notes/13-out-v3/e2e-result.json`，截圖 `notes/13-screens-v3/`）。09／14 的舊 e2e 名稱空白的預期值已經不對（現在是 `aria-disabled`、不再有錯誤文字），這部分改看任務 16 的 `16-role-e2e.mjs`（23/23），沒有再改舊腳本。

### 後續：補任務 18 編輯錄製（2026-12-01）

`docs/acceptance.mdx` 新增第 9b 節「編輯錄製」，沒有改程式：

- 要手動確認的 4 項放在該節最前面，也加進開頭「一定要手動看的重點」第 9 點：對話框文字與版面（說明區用詞、角色欄說明）、鉛筆只在滑過／聚焦時出現是否好找、回放頁儲存後停在原時間點不自動播放、用真實網站（例如 TrendMile CRM 在 console 送角色）確認網頁送的角色沒被改。
- 已自動驗證（任務 18 e2e `notes/18-screens/18-e2e-result.json`，24/24）：入口（列的鉛筆、回放頁標題旁鉛筆、匯入的也有、錄製中那段沒有）、名稱必填、角色欄位與 Esc、說明區分類與改後顯示、改名提醒、改完的資料（錄製檔 name／role、自動 page、事件數與時間不變、下載檔名與內容、角色篩選、記住角色、舊匯出檔再匯入不算重複）、網頁送的角色不被改。
- 已知行為：區分自動 `page` 與網頁送的 `page` 用推論，網頁在某網域第一次送、值剛好等於預設的那筆會一起改（主 session 已決定接受）；兩個視窗同時編輯後存的蓋過先存的。
