# 17 回放模式（小視窗／網頁上）

- 相依：05、07、09、10、11、14、15、16（共用檔案要等 16 完成）
- 參考：`docs/requirements.mdx`「已確認的決定 › 回放模式」（2026-12-01 使用者確認方案 C：記住偏好＋回放中切換；網頁上回放的畫面示意：蓋滿分頁、海軍藍細框、「步跡回放中」標籤、底部墨色控制列）

## 目標

回放可以選「小視窗」或「在網頁上」兩種模式，由一個記住的偏好決定，播到一半也能切換並從同一個時間點接著播。

## 範圍

- **偏好**：`replayMode: "window" | "page"`（預設 `window`），`@/lib/storage` 只做新增。
- **統一的回放入口**：在 `@/lib/background/client` 加 `openReplay({ recordingId, t? })`，依偏好決定開小視窗（`openManager`）或在目前分頁播放；side panel、計時點、小選單、全部錄製的回放都改用它。
- **網頁上回放（content script）**：
  - service worker 把要播的錄製交給目前分頁的頂層 frame（事件從 IndexedDB 讀；content script 讀不到擴充功能的 IndexedDB，要由 service worker 或擴充功能頁面傳過去，大檔案分段傳，寫進紀錄）。
  - 在 Shadow DOM（外層 `rr-block`）裡用 rrweb Replayer 播放，蓋滿 viewport，1:1，尺寸不同時等比縮放置中。
  - 點擊漣漪、事件提示（規則同回放頁）、`.rr-block` 隱藏樣式。
  - 海軍藍細框、「步跡回放中 · 不能操作這個畫面」標籤；擋住對網頁的點擊與輸入。
  - 底部墨色控制列：播放／暫停、時間、事件點進度條、計時點清單（可跳轉）、改用小視窗、離開回放（Esc）。鍵盤可操作，焦點限制在控制列內。
  - 不能注入或載入失敗（CSP 等）時，自動改用小視窗並說明原因。
  - 在被錄的分頁上回放時，浮動膠囊暫時隱藏；錄製中的那段要先暫停錄製、結束後繼續（沿用 `pauseRecordingForReplay`／`resumeRecordingAfterReplay`）。
- **切換**：小視窗回放頁頂部「改在網頁上播」；網頁上控制列「改用小視窗」；都帶著目前時間點。
- **設定 UI**：side panel「最近的錄製」標題列右側、全部錄製小視窗頂部，加「小視窗 | 網頁上」切換鈕。
- 從全部錄製小視窗以網頁上模式回放時，蓋在主瀏覽器視窗的目前分頁並把該視窗帶到最前面。

## 檔案

`src/lib/storage/prefs.ts`、`src/lib/background/`（openReplay、傳送事件）、`src/lib/content/`（新的回放覆蓋層，建議 `replay-overlay*`）、`src/entrypoints/content.ts`、`src/entrypoints/sidepanel/`、`src/entrypoints/manager/`、`src/entrypoints/popup/`、`src/lib/content/capsule.ts`（回放時隱藏）

## 完成條件

- 偏好切換後，所有回放入口都照新模式；重開瀏覽器仍記得。
- 網頁上回放：畫面 1:1 蓋滿分頁、不能操作網頁、點擊漣漪與事件提示正常、計時點可跳轉、Esc 離開後網頁狀態不變。
- 兩種模式互相切換時從同一個時間點接著播。
- `chrome://` 頁面或 CSP 很嚴格的網站自動改用小視窗並說明原因。
- 回放錄製中的那段時錄製先暫停、之後繼續，回放畫面沒有被錄進去；膠囊回放時隱藏、離開後恢復。

## 紀錄

2026-12-01 完成。下面的 `<筆記>` 指共用筆記資料夾 `/Users/trendlink/Library/Application Support/Claude/side-session-notes/local_730b104e-aaf1-43fb-a3d7-ebb53ba949ba`。

### 實際做法

- **偏好**（`src/lib/storage/prefs.ts`，只新增）：`replayMode: "window" | "page"`（預設 `window`，存在 `storage.local` 的 `steptrace:pref:replayMode`）、`ReplayMode` 型別、`normalizeReplayMode`（看不懂的值當小視窗）、`getReplayMode()`。UI 用 `@/lib/ui/hooks` 的 `useReplayMode()`（按下先顯示新值、寫完以 storage 為準，其他頁面同步）。
- **統一入口** `@/lib/background/client` 的 `openReplay({ recordingId, t?, mode? })` → 訊息 `steptrace:open-replay`（帶呼叫端的 `windowId` 與螢幕範圍）→ service worker 的 `ReplayPage.open`（`src/lib/background/replay-page.ts`）：
  - `mode` 省略時照偏好；指定時（回放中切換）照指定，**不改偏好**。
  - 小視窗：`ManagerWindow.open("#/replay/<id>?t=")`，和原本一樣。
  - 網頁上：目標分頁＝呼叫端視窗（一般視窗）的作用中分頁；呼叫端是小視窗（popup 類型）時用最後使用的一般視窗。所以從全部錄製小視窗按回放，會蓋在主瀏覽器視窗的目前分頁並 `windows.update({ focused: true })` 帶到最前面。
  - 回傳 `{ mode, fallbackReason? }`。
- **入口改用 openReplay**：side panel「最近的錄製」的回放（`Library.tsx`）、錄製中計時點（`RecordingView.tsx`）、工具列小選單「回放目前錄到的內容」（`popup/Menu.tsx`）。全部錄製（`RecordingsPage.tsx`）：小視窗模式直接在視窗裡切路由（和原本一樣、比較快），網頁上模式呼叫 `openReplay`。回放頁內部的計時點跳轉照舊。
- **設定 UI**：`ReplayModeToggle`（`src/components/steptrace/`，只吃 props，用既有的 `SegmentedControl`，「小視窗 | 網頁上」各帶 lucide 圖示，group 名稱「回放模式」）。放在 side panel「最近的錄製」標題列右側（`SectionHeader` 的 `actions`，320px 寬也放得下）與全部錄製標題列（「回放方式」＋切換鈕，在匯入按鈕左邊）。
- **按需注入（不是動態 import）**：覆蓋層是 WXT unlisted script `src/entrypoints/replay-overlay.ts` → `replay-overlay.js`（約 306 KB，含 rrweb Replayer），只有選網頁上回放時才由 service worker `scripting.executeScript({ target: { tabId, frameIds: [0] }, files: ["/replay-overlay.js"] })` 注入（ISOLATED world，和錄製用的 content script 同一個 world）。理由：WXT 的 content script 打包成單一 IIFE，動態 import 會被內嵌回去；按需注入讓平常的網頁完全不載入 replayer。`content.js` 只多了膠囊隱藏用的幾十行（建置後 239 KB，裡面沒有 replayer），`replay-overlay.js` 與其他檔案都沒有 Unicode 非字元（沿用任務 05 的建置外掛，另用腳本檢查過）。
  - **manifest 多了 `scripting` 權限**（`wxt.config.ts`）：`executeScript` 需要它；沒有安裝警告（`host_permissions` 本來就是 `<all_urls>`）。
- **事件傳送與分段**（`src/lib/replay/page-transfer.ts`，純函式）：覆蓋層連 `runtime.connect({ name: "steptrace:replay-page" })` 送 `hello`；service worker 回 `start`（錄製 id、t、名稱、是否錄製中、事件總數）→ 一批批 `events` → `end`。runtime 訊息會整個 JSON 序列化、單則上限 64 MiB，所以 `chunkEvents` 依 JSON 長度切批（預設約 512 KB 一批）；單一事件超過 8 MB（很大的完整快照）時把它的 JSON 字串切成幾則 `event-part`，覆蓋層 `EventAssembler` 收齊再 `JSON.parse`。覆蓋層每 20 秒送 `ping`（長連線有訊息往來時 Chrome 不讓 service worker 休眠）；還是斷線時帶著正在播的錄製 id 重新連線一次，service worker 從 `storage.session` 的 `steptrace:replay-page` 接回暫停狀態，再斷就關掉覆蓋層。
- **覆蓋層**（`src/lib/content/replay-overlay.ts`、`.css`、`replay-overlay-model.ts`、`replay-overlay-link.ts`、`replay-presence.ts`）：
  - 宿主 `<steptrace-replay class="rr-block" popover="manual">` 掛在 `<html>` 最後，`showPopover()` 放進 top layer（網頁的 z-index、modal dialog 都蓋不過），**closed** Shadow DOM（網頁腳本拿不到回放內容）。樣式做法同膠囊：`:host { all: initial !important; … }`、token 抄進 CSS、px、Barlow 用 FontFace 載入（家族名同膠囊）。**收到 `start`（錄製已暫停）之後才掛上去**，錄製中也不會錄到。
  - rrweb `Replayer`（`skipInactive`、`insertStyleRules: REPLAY_STYLE_RULES`、`triggerFocus: false`）。舞台 `inert`：rrweb 預設會把焦點移到回放畫面裡的輸入框（iframe），之後鍵盤就到不了控制列，e2e 一開始 Esc 沒反應就是這個原因。
  - 1:1 蓋滿視窗；錄到的比視窗大時等比縮小置中（`fitStage`，不放大），視窗縮放時重算。
  - 游標改成覆蓋層放進 `.replayer-mouse` 的 SVG 白色箭頭（畫面稿的樣式）：rrweb 預設的游標是 CSS `data:` 圖片，`img-src` 嚴格的網頁會擋掉。點擊漣漪、事件提示（`toastOf`／`pushToast`，3 秒、最多 3 則、跳轉時清掉）同回放頁；提示放在錄到的畫面右上角、標籤下方。
  - 海軍藍 3px 內框、上方置中「步跡回放中 · 不能操作這個畫面」標籤（6px 下圓角，不用膠囊的藥丸形）。
  - 底部墨色控制列（浮在畫面上，寬 ≤1040px）：播放／暫停（36px 海軍藍圓鈕）、Barlow 20px 時間、事件點進度條（拖動只移動把手、放開才跳轉；左右鍵 ±5 秒、Home／End）、「計時點」（白紙清單，點了跳轉、目前位置海軍淺底，上下鍵移動）、「改用小視窗」、「離開回放」＋Esc 標示。`role="dialog" aria-modal`，Tab／Shift+Tab 只在控制列（和打開的計時點清單）裡循環，Esc 先關清單、再按離開；`k` 播放／暫停。
  - 擋住網頁：宿主蓋滿視窗吃掉滑鼠；鍵盤、滑鼠、指標、觸控、focus 事件在 Shadow DOM 根元素停止冒泡（網頁 document 上的處理收不到）；滾輪、觸控移動 `preventDefault`（後面的網頁不會捲動）；網頁自己把焦點搶走時拉回控制列。
  - 離開：斷線、移掉宿主、把焦點還給原本的元素（`preventScroll`），網頁 DOM 和捲動位置不變。換頁（`pagehide`）時自動離開。
- **不能在網頁上播時**：
  - 注入前：`pageReplayBlockReason(url)`：`chrome:`／`about:`／`edge:`／`devtools:`／`view-source:` 等內部頁面、`chrome-extension:` 頁面、Chrome 線上應用程式商店。
  - 注入失敗（`executeScript` reject）：原因帶進說明。
  - 注入後：Replayer 建不起來（例如 CSP `sandbox`，網頁的 origin 是 `"null"`），或建好 1.5 秒後檢查到覆蓋層的樣式沒套上、回放畫面（rrweb 的 iframe，每次重建完整快照後重新接上監聽）或覆蓋層自己有 CSP 違規 → 覆蓋層送 `failed`（原因＋目前時間）。網頁本身的 CSP 違規不算。
  - 改用小視窗：service worker 把說明寫進 `storage.session` 的 `steptrace:replay-notice`，開小視窗回放（同一個時間點）；回放頁 `useReplayNotice` 讀到同一段、1 分鐘內的說明就在頁首下方顯示警告色提示列並刪掉 key。
- **錄製中**：
  - 覆蓋層連上後、讀事件前先暫停錄製（回傳時事件都已寫進 IndexedDB），條件是「播的是錄製中的那段」或「蓋在正在錄的分頁上」（後者是多做的：在被錄的分頁上播別段時也暫停，滑鼠移動、點擊才不會錄到）。覆蓋層斷線（離開、換頁、關分頁）時，只繼續由它暫停、而且還是同一段、還在暫停中的錄製。
  - **切換時暫停的責任跟著交接**（`ManagerWindow` 新增 `takeReplayPause(recordingId)`／`giveReplayPause(recordingId)`）：網頁上 → 小視窗時交給小視窗（之後小視窗離開回放路由或被關掉才繼續）；小視窗 → 網頁上時網頁上接手（小視窗回到清單不會中途繼續）。
  - 膠囊：覆蓋層顯示時 `setReplayOverlayActive(true)`；旗標放在 ISOLATED world 的 `globalThis`（兩邊各自打包，共用同一個 world；網頁看不到、也不用 DOM 事件或屬性），`capsule.ts` 訂閱後加 `data-hidden`，離開後恢復。
- **切換**：
  - 小視窗回放頁頁首「改在網頁上播」（`MonitorPlay` 圖示，在下載 JSON 左邊；能播時才顯示）：先暫停播放器，`openReplay({ …, t: 目前時間, mode: "page" })`；成功後小視窗回到全部錄製（不關掉），失敗時留在原地並顯示原因。`ReplayPlayerHandle` 多了 `currentTime()`、`pause()`。
  - 網頁上控制列「改用小視窗」：送 `switch-to-window`（目前時間），service worker 交接暫停、開小視窗 `?t=`、請覆蓋層關閉。

### 測試

- 單元測試（`npm run test`，25 個檔案 395 個，新增 45 個）：
  - `src/lib/replay/page-transfer.test.ts`（5）：依 JSON 長度切批、順序不變、單一大事件拆片段後還原（模擬 JSON 序列化）、片段沒收齊報錯、訊息判斷。
  - `src/lib/background/replay-page.test.ts`（22）：偏好預設與正規化、重讀還在、client `openReplay` 送出的訊息；路由（小視窗、網頁上注入＋帶到前面＋收到完整事件、指定 mode 優先、大錄製分好幾則、chrome:// 與注入失敗與沒有分頁時改用小視窗並寫說明、覆蓋層回報 CSP 失敗時從回報的時間點開小視窗、找不到／沒有內容、同一分頁換一段不重新注入、不能播的網址）；錄製（錄製中那段先暫停再讀、斷線後繼續；在被錄分頁播別段也暫停；別的分頁不暫停；期間被停止不繼續；網頁上 → 小視窗交接；小視窗 → 網頁上接手；別段不接手；service worker 重啟後重新連線接回；子 frame 斷線）。
  - `src/lib/content/replay-overlay.test.ts`（18）：縮放置中（1:1、小的留邊、大的縮小、未知大小）、控制列鍵盤（Esc 先關清單再離開、進度條、計時點清單上下鍵、k）、Tab 循環、目前計時點、膠囊旗標、長連線（分段收齊、改用小視窗與失敗帶時間、離開時斷線不呼叫 onClose、service worker 要求關閉、重新連線一次後再斷就關、擴充功能被重新載入、讀取錯誤）。
- `npm run build`、`typecheck`、`test`、`lint` 都通過。
- **headless Chrome e2e**（Chrome for Testing，`--use-mock-keychain --password-store=basic`）：腳本 `<筆記>/17-replay-mode-e2e.mjs`（用法 `node 17-replay-mode-e2e.mjs <ext 路徑（ASCII）> <截圖資料夾>`），**54/54 通過**，結果 `<筆記>/17-screens/17-e2e-result.json`。覆蓋層是 closed Shadow DOM，腳本用 CDP 在擴充功能的 ISOLATED world 讀狀態和按鈕位置，再用真的滑鼠／鍵盤操作。走過：
  - 偏好：預設小視窗 → side panel 回放開小視窗、網頁沒有覆蓋層 → side panel 切網頁上、寫進偏好、全部錄製的切換鈕同步 → 最後切回小視窗，side panel 回放又開小視窗 → 重開瀏覽器（同一個 user data dir）仍記得「網頁上」。
  - 網頁上（side panel 回放）：覆蓋層蓋滿 1100×720、scale 1、焦點在播放鈕、事件提示出現；回放時點擊、打字、滾輪都沒傳到網頁（網頁的 click／keydown 計數 0、輸入內容與捲動不變）；Tab 順序 播放 → 進度條 → 計時點 → 改用小視窗 → 離開回放 → 播放；進度條右鍵 +5 秒；計時點清單打開、點「情境」跳到那一點；Esc 先關清單；視窗縮到 880×600 時 scale 0.8；**Esc 離開後網頁的 outerHTML、捲動 300、焦點在原本的輸入框、輸入內容都和回放前相同，MutationObserver 沒有記到網頁自己的 DOM 任何變動**。
  - `chrome://version` → 小視窗＋「目前分頁是瀏覽器的內部頁面…改用小視窗播放。」；CSP `sandbox` 的頁面 → 覆蓋層移除、小視窗＋「這個網頁的安全性設定（CSP sandbox）不允許在上面播放，改用小視窗播放。」；CSP `default-src 'none'` 的頁面 → 照樣在網頁上播（見「和計畫不同的地方」）。
  - 全部錄製小視窗（網頁上）按回放 → 蓋在主視窗的目前分頁、該分頁作用中、小視窗留在清單。
  - 網頁上暫停在 2.16 秒按「改用小視窗」→ 小視窗 `?t=2160`、覆蓋層移除；小視窗按「改在網頁上播」→ 覆蓋層從 4.5 秒（小視窗當時顯示 00:04）接著播、小視窗回到清單。
  - 錄製中：side panel 點計時點（網頁上）→ 錄製 `paused`、膠囊 `data-hidden`；Esc → `recording`、膠囊恢復。小選單「回放目前錄到的內容」→ 蓋在被錄分頁、暫停；切到小視窗仍暫停、膠囊回來（暫停中樣式）；切回網頁上仍暫停（小視窗回清單沒有繼續）；Esc 後繼續；停止後錄製檔（22 KB）裡沒有 `steptrace-replay`、「步跡回放中」、「不能操作這個畫面」、`st-bar`，有回放後的事件。
  - 另外在 320px 寬的 side panel 確認「最近的錄製」標題列放得下切換鈕。
- 截圖（`<筆記>/17-screens/`）：`17-page-playing.png`（網頁上回放）、`17-page-checkpoints.png`（計時點清單）、`17-page-after-checkpoint.png`、`17-page-scaled.png`（縮小置中）、`17-live-replay.png`（錄製中回放，膠囊隱藏）、`17-csp-strict-page.png`、`17-fallback-chrome-page.png`、`17-fallback-csp-sandbox.png`（小視窗的說明提示列）、`17-switched-to-window.png`、`17-sidepanel-toggle-window.png`／`17-sidepanel-toggle-page.png`、`17-recordings-toggle.png`。
- e2e 的陷阱（記給之後的人）：Playwright 截圖預設 `caret: "hide"`，會在所有輸入框加上 `caret-color` 再拿掉，留下 `style=""`，看起來像回放改了網頁。比對網頁狀態時截圖要加 `caret: "initial"`。

### 和計畫不同的地方

- **CSP 很嚴格的網站大多不用退回小視窗**：實測 `default-src 'none'` 的頁面，覆蓋層的 `<style>`、rrweb 回放 iframe 裡的樣式和其他網域的圖片都正常（Chrome 讓擴充功能 ISOLATED world 建立的內容不受網頁 CSP 限制），只有 rrweb 預設的 `data:` 游標圖片被擋（已改成 SVG 元素）；`require-trusted-types-for 'script'` 也正常。真的會失敗的是 CSP `sandbox`（網頁變成不透明來源，rrweb 建不出回放 iframe），這種會自動改用小視窗。偵測機制（樣式沒套上、回放畫面的 CSP 違規、Replayer 建立失敗）都在，遇到其他會擋的情況也會退回。
- 按需注入用 `scripting.executeScript`（多了 `scripting` 權限），不是 content script 裡的動態 import。
- 錄製中：除了「播錄製中的那段」，蓋在正在錄的分頁上播別段時也會暫停錄製（回放時的滑鼠、點擊才不會錄進去）。
- 回放中切換不改偏好；「改在網頁上播」成功後小視窗回到全部錄製，不關掉。
- 網頁上回放不重現輸入框的焦點（`triggerFocus: false`），小視窗回放照舊。
- 控制列沒有「略過閒置」（固定開啟）。播放速度是之後追加的，見下面「播放速度（2026-12-01 追加）」。

### 留下的問題（含要使用者手動確認的項目）

- **要在真的 Chrome 手動確認**（`npm run build` 後在 `chrome://extensions` 重新載入 `.output/chrome-mv3`；**更新後 Chrome 會因為新增 `scripting` 權限重新載入擴充功能，已開著的分頁要重新整理**）：
  1. 真的 side panel 與工具列小選單（e2e 是用一般分頁開 `sidepanel.html`、`popup.html?tabId=`）：切到「網頁上」後按回放，蓋在目前分頁。
  2. 從全部錄製小視窗（真的 popup 視窗）按回放：主瀏覽器視窗被帶到最前面（macOS 的視窗焦點在 headless 裡看不出來）。
  3. 實際網站：例如 GitHub（有 CSP、SPA）、公司內部系統；網頁本身有全螢幕、`<dialog>` 時覆蓋層仍在最上層；外接螢幕、縮放比例（瀏覽器 zoom）不是 100% 時 1:1 與置中是否正確。
  4. 很長的錄製（數十 MB）在網頁上回放的讀取時間（分段傳送有單元測試，沒用真的大檔測過）。
  5. 螢幕閱讀器：覆蓋層是 `role="dialog" aria-modal`，控制列 `role="toolbar"`，計時點清單、播放鈕、進度條（`role="slider"`）的念法。
- 網頁在 window／document 上註冊的**捕獲階段**事件處理器仍然收得到覆蓋層上的鍵盤和滑鼠事件（在 ISOLATED world 擋不到比自己早註冊的捕獲處理器）；冒泡階段的都擋掉了。
- service worker 在覆蓋層開著時被停掉、而且同時分頁被關掉，暫停的錄製不會自動繼續（要回步跡按繼續）。正常情況下覆蓋層每 20 秒 ping 一次，service worker 不會休眠。
- 錄製很久、計時點很多時，網頁上的計時點清單只有列表（沒有路線檢視）。
- 驗收清單（`docs/acceptance.mdx`）沒有改，等任務 13 補回放模式的項目。

### 播放速度（2026-12-01 追加）

使用者追加：網頁上回放的控制列也要能調整播放速度（`docs/requirements.mdx`「回放模式 › 兩種模式」）。

- **控制列**：進度條和「計時點」之間加「1× 2× 4×」分段按鈕（`SPEED_OPTIONS`，和小視窗回放頁相同）。墨色版：底槽 board-2、選中那格白底海軍藍字（和 `SegmentedControl` 同一個樣子）、Barlow 數字；`role="group"`、名稱「播放速度」，每格 `aria-pressed`，`title` 寫著快捷鍵。速度用 rrweb Replayer 的 `setConfig({ speed })`，建 Replayer 時也帶著目前速度；rrweb 的 `play(t)`／`pause(t)` 沿用設定，所以跳轉、暫停後繼續都維持選的速度（略過閒置時 rrweb 會暫時加速，結束後回到這個速度）。改速度時螢幕閱讀器的 status 念「播放速度 2 倍」。
- **鍵盤**：速度群組是一個 Tab 停留點（只有選中的那格 `tabindex=0`），Tab 順序變成 播放 → 進度條 → 速度 → 計時點 → 改用小視窗 → 離開回放。焦點在群組裡時左右鍵切換（頭尾循環，和小視窗的分段切換相同）。**快捷鍵選 `>` 加快一格、`<` 放慢一格**（到頭不動，焦點在哪裡都可以用，包括進度條上）；不和 Esc、k、進度條的左右鍵／Home／End、計時點清單的上下鍵衝突。規則在 `overlayKeyAction`（`replay-overlay-model.ts`），`stepSpeed`／`normalizeSpeed` 在 `@/lib/replay/player`。
- **窄視窗**：`max-width: 900px` 時「計時點」「改用小視窗」「離開回放」只剩圖示（`aria-label` 保留名稱，Esc 標示收起）；`640px` 以下收起速度和「改用小視窗」；`480px` 以下再收起「計時點」。播放、時間、進度條、離開一直都在；收起來的不在 Tab 順序裡（`getClientRects()` 為空），`>`／`<` 照樣能換速度。
- **切換時帶著速度**（都是向下相容的新增欄位）：`OpenReplayOptions.speed?`、`ReplayPageSession.speed?`、覆蓋層的 `switch-to-window`／`failed` 多帶 `speed?`；小視窗路由加 `&speed=2`（`parseRoute`／`formatRoute` 只認 2、4，1× 不寫進網址，舊網址照常）。小視窗回放頁 `ReplayPlayer` 的 `initialSpeed`（路由的 speed，改變時也會換），`ReplayPlayerHandle.speed()` 給「改在網頁上播」帶過去。不能在網頁上播、改用小視窗時也帶著。
- **測試**：單元測試 440 個（新增：速度快捷鍵與群組左右鍵、不衝突、`normalizeSpeed`／`stepSpeed`、長連線帶 speed、小視窗路由寫 speed、start 帶 speed 與看不懂的值、網頁上 → 小視窗與載入失敗帶 speed、退回小視窗帶 speed、路由解析）。`npm run build`、`typecheck`、`test`、`lint` 都通過。
- **headless Chrome**（`<筆記>/17-speed-e2e.mjs`，15/15，結果 `<筆記>/17-screens/17-speed-e2e-result.json`）：錄一段 40 秒一直有動作的錄製（避免略過閒置干擾量測）；1× 時每秒前進 0.99 秒、2× 時 2.00 秒（**2.01 倍**）；暫停後繼續＋跳到開頭後仍是 2×；`>` → 4×、再按不變、`<` → 2×；Tab 順序含速度；群組裡左右鍵切換且焦點跟著；760px 時速度還在、600px 時收起；「改用小視窗」網址 `?t=5187&speed=2`、小視窗的速度切換是 2×；小視窗改 4× 再「改在網頁上播」，覆蓋層是 4×。
- 截圖（`<筆記>/17-screens/`）：`17-speed-bar.png`（控制列 2×）、`17-speed-page.png`（整頁）、`17-speed-bar-760.png`（只剩圖示，鍵盤焦點在 2×）、`17-speed-bar-600.png`（收起速度）、`17-speed-window.png`（切到小視窗後是 2×）。
- 要手動確認：見 `docs/acceptance.mdx` 第 8b 節第 6 項（真網站 2×／4× 跟不跟得上、VoiceOver、中文輸入法開著時 `>`／`<`）。

### 控制列收起與固定（2026-12-01）

使用者覺得底部控制列會擋到回放內容，確認的設計寫在 `docs/requirements.mdx`「回放模式 › 兩種模式」的「控制列收起與固定」。

- **自動收起**（`BarCollapse`，`replay-overlay-model.ts`，計時器可注入）：條件 `canAutoCollapse` ＝ 播放中、沒固定、滑鼠不在控制列（或計時點清單）上、沒在拖動進度條、計時點清單沒打開、沒在用鍵盤操作控制列。條件連續成立 2 秒（`AUTO_COLLAPSE_MS`）才收起，中途不成立就重新計時。「鍵盤在控制列裡」＝ 焦點在控制列裡而且最近一次操作是按鍵（在覆蓋層上按滑鼠就不算），所以剛開始播放時程式把焦點放在播放鈕不會讓它永遠不收。
- **收起後的標籤**：底部中間的海軍藍按鈕（`--st-navy`、上圓角 6px、高 28px，和上方「步跡回放中」標籤上下對稱），內容是 lucide `chevron-up`、Barlow 目前時間、46px 小進度條、「控制列」，隨播放更新。`aria-label`「展開控制列，目前 N 秒，共 N 秒」只在顯示的秒數改變時更新（免得螢幕閱讀器一直念）；`aria-expanded`、`aria-controls="st-bar"`。滑鼠移上去（`pointerenter`，只限滑鼠）、點一下、Tab 到它按 Enter 都會展開，展開後焦點回到控制列。收起時控制列 `inert`＋`visibility: hidden`，Tab 只在標籤上；展開後標籤離開 Tab 順序。
- **「收起」按鈕**（lucide `chevron-down`＋「收起」，在「固定」右邊、「離開回放」左邊）：點了立刻收起（不管條件，固定時也收），焦點在控制列裡就移到標籤。**快捷鍵 H 收起／展開**（大小寫都可；不和 Esc、k、進度條左右鍵／Home／End、速度 `>`／`<`、計時點上下鍵衝突，覆蓋層沒有文字輸入框）。
- **「固定」切換**（lucide `pin`＋「固定」，`aria-pressed`，打開時圖示填滿、底色 board-2）：偏好 `replayBarPinned`（`@/lib/storage/prefs` 新增，預設 `false`）。固定時播放中不自動收起；按「收起」或 H 仍會收，展開後維持固定。
- **顏色與動畫**：展開的控制列維持墨色 `--st-board`；只有收起後的標籤是海軍藍。收起／展開用 220ms 的 `translateY`＋`opacity`（`--st-ease`），`visibility` 延後切換，移出後不擋回放畫面的點擊位置；`prefers-reduced-motion` 時 `transition: none` 直接切換。自動收起時焦點移到標籤上，標籤的焦點外框只在最近用鍵盤時畫（`data-input="keyboard"`）。
- **窄視窗**：480px 以下「固定」也收起來（和計時點一起）；「收起」一直保留。
- **順便修掉的問題**：用滑鼠點覆蓋層的空白處（回放畫面）時，焦點會從覆蓋層掉到網頁的 `body`，之後的按鍵就會傳到網頁上（原本的 e2e 因為點完馬上用 Tab 拉回焦點沒有測出來；自動收起後焦點常在標籤上，這個情況就出現了）。現在覆蓋層在不是按鈕、進度條的地方擋掉 `mousedown` 的預設動作，焦點還是離開覆蓋層時（`focusout` 而且下一個焦點不在覆蓋層裡）拉回控制列。
- **測試**：單元測試 456 個（新增：自動收起條件、2 秒計時與重新計時、暫停／拖動／清單／鍵盤時不收、「收起」／H 不管條件、固定後展開不再自動收、不重複通知與 dispose、H 不和其他鍵衝突、`replayBarPinned` 預設與讀寫）。`npm run build`、`typecheck`、`test`、`lint` 都通過，建置產物沒有非字元。
- **headless Chrome**：`<筆記>/17-collapse-e2e.mjs` **24/24**（結果 `<筆記>/17-screens/17-collapse-e2e-result.json`）：一開始展開且是墨色 → 滑鼠不在控制列、播放 2.7 秒後收起（控制列 `visibility: hidden`）→ 標籤在底部正中間、貼齊底邊、海軍藍 `rgb(27, 79, 156)` → 原本控制列中心點 `elementFromPoint` 不再是控制列 → 標籤 `aria-label`「展開控制列，目前 3 秒，共 1 分 5 秒」、1.2 秒後變「6 秒」→ 滑鼠移到標籤上展開 → 停在控制列上 3 秒不收 → 移開 2.6 秒後收起 → Tab 到標籤按 Enter 展開、焦點在播放鈕 → 鍵盤在控制列裡操作 3 秒不收 → H 收起、焦點到標籤、Tab 只在標籤上 → H 展開 → 暫停時 3 秒不收 → 「收起」按鈕立刻收、焦點到標籤 → 點標籤展開 → 「固定」`aria-pressed`、寫進偏好 → 固定時播放 3 秒不收 → 固定時 H 仍會收、展開後仍不自動收 → 下次回放仍是固定 → 取消固定寫回偏好 → `prefers-reduced-motion` 時轉場 0s。原本的 `17-replay-mode-e2e.mjs` 開頭先打開「固定」（它會隔幾秒用座標點控制列的按鈕），Tab 順序改成含速度、固定、收起，仍是 54/54；`17-speed-e2e.mjs` 15/15。
- 截圖（`<筆記>/17-screens/`）：`17-bar-open.png`（展開）、`17-bar-collapsed.png`（收起後整頁）、`17-bar-collapsed-tab.png`（收起後的標籤特寫）、`17-bar-pinned.png`、`17-bar-pinned-bar.png`（固定狀態的控制列特寫）。
- 要手動確認：`docs/acceptance.mdx` 第 8b 節第 7 項（真網站的收起時機、標籤 hover、重開瀏覽器記得固定、系統減少動態效果、VoiceOver）。

