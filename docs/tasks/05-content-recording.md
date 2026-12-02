# 05 content script 錄製

- 相依：04
- 參考：`docs/requirements.mdx`「1. 錄製」「2. 自訂事件」「擴充功能要另外處理的事」、「已確認的決定」的輸入遮罩、project 與 page 預設值

## 目標

在起始分頁（含所有 frame）裡用 rrweb 錄製，每次載入頁面都產生新的完整快照，事件接在同一段錄製裡。

## 範圍

- 注入：`matches: ["<all_urls>"]`、`all_frames: true`、`run_at: "document_idle"`、`world: "ISOLATED"`（動工前確認，見 tasks README）。
- 平常只監聽，不啟動 rrweb；載入時問 service worker 自己是不是起始分頁、是否在錄製中。
- 頂層 frame：
  - `record()` 選項：`blockClass: "rr-block"`、`maskInputOptions: { password: true }`；勾選「遮罩所有輸入」時加 `maskAllInputs: true`；`recordCrossOriginIframes: true`。
  - 開始或接續時寫 `recording-start`（`name`、`project`、`resumed`、`rrwebVersion`、`maskInputs`），接著寫一筆 `page`。
  - SPA 換頁（`history.pushState`、`replaceState`、`popstate`、`hashchange`）和標題改變時寫 `page`。`page` 的 payload 為 `url`、`title`、`page`（標題，沒有就用路徑）、`feature`、`role`；`feature`、`role` 沿用同網域內網頁最後一次送來的值，沒有就填網域和「未記錄」。
  - 停止時寫 `recording-stop`（`name`）。
- 子 frame：只在錄製中啟動 rrweb 的跨 frame 模式，把事件交給頂層 frame。
- 事件傳送：透過長連線即時送給 service worker。`pagehide` 時把還沒送出的事件一次送完；送不出去的存進 `chrome.storage.session`，下次載入補送。
- 暫停與繼續：收到暫停時停止 rrweb，繼續時重新開始並寫 `resumed: true` 的 `recording-start`。

## 檔案

`src/entrypoints/content.ts`、`src/lib/content/record.ts`、`page-events.ts`、`port.ts`

## 完成條件

- 一般網站、SPA（例如切換路由）、有 CSP 的網站都能錄，回放正常。
- 有跨網域 iframe 的頁面，iframe 裡的操作也錄得到。
- 預設勾選遮罩時，任何輸入在回放裡都看不到內容；取消勾選時，密碼仍然遮罩。
- 換網域（例如 SSO 登入後跳回）時錄製不中斷，計時點出現新網域的車站。

## 紀錄

2026-11-30 完成。

### 實際做法

- `src/entrypoints/content.ts`：`matches: ["<all_urls>"]`、`allFrames: true`、`world: "ISOLATED"`、**`runAt: "document_end"`**。頂層 frame 呼叫 `setupTopFrame(ctx)`，子 frame 呼叫 `setupChildFrame(ctx)`；任務 06、07 的接點寫在註解裡。
- `src/lib/content/`：
  - `record.ts`：`RrwebRecorder`（包 rrweb 的 `record`／`addCustomEvent`，rrweb 介面可以換成假的）、`recordOptionsOf(maskInputs, emit)`：`blockClass: "rr-block"`、`maskInputOptions: { password: true }`、勾選時加 `maskAllInputs: true`、`recordCrossOriginIframes: true`、`recordAfter: "DOMContentLoaded"`。
  - `port.ts`：`RecordingConnection`（長連線、hello、outbox 每 100 ms 送一批、收到回覆前先留著）、`PendingStore`（送不出去的事件存 `storage.session`）。
  - `page-events.ts`：`pagePayloadOf`（`url`、`title`、`page`＝標題或路徑、`feature`、`role`）、`PageContextStore`（各網域的 feature／role）、`PageWatcher`＋`browserPageSignals`（SPA 換頁偵測）。
  - `frames.ts`：子 frame 的開始／停止（`FrameRelay`、`TopFrameCoordinator`、`ChildFrameRecorder`）。
  - `controller.ts`：`ContentRecorder`，頂層 frame 的錄製流程。
  - `index.ts`：瀏覽器接線（`runtime.onMessage`、`pagehide`、`pageshow`、`visibilitychange`、`ctx.onInvalidated`）。
  - `test-helpers.ts`、`content.test.ts`：測試。
- **連線時機**：載入時先讀 `storage.session` 的 `steptrace:current-recording`，有錄製中的狀態才連線（沒在錄製時不叫醒 service worker、不送任何資料）；讀不到就當成可能在錄。收到 `steptrace:connect` 時連線，`steptrace:ping` 回 `{ ok: true }`。是不是起始分頁照樣由 service worker 判斷（其他分頁收到 `idle`）。
- **流程**：
  - `record`：先補送上一頁暫存的事件 → 開始 rrweb（Meta＋完整快照）→ `recording-start`（`name`、`project`、`resumed`、`rrwebVersion`、`maskInputs`）→ `page` → 通知子 frame。
  - `continue`：rrweb 照常跑，補送斷線期間留在 outbox 的事件，不產生新快照。
  - `standby`：不錄，等 `record`。
  - `pause`：停 rrweb 和子 frame → 送完 → `ack`。`stop`：先比對一次網址（最後的換頁寫進去）→ `recording-stop` → 停 rrweb → 送完 → `ack`。`saved`：回到待命，清掉暫存與頁面資訊，通知訂閱者。`idle`：不錄、不重新連線。
  - 收到的訊息依序處理（有非同步的讀取），不會交錯。
- **斷線重連**：連線不是因為 `idle`／`saved`／離開頁面而斷的（service worker 休眠或被停掉），馬上用同一個 `recordingId` 重新連線（第 1 次立刻，之後 0.5、1、2、4、5 秒…）；連線期間的事件留在 outbox，收到 `continue` 後補送。`runtime.connect` 拋錯（擴充功能被重新載入）時停掉 rrweb、回到待命。
- **pagehide**：先比對一次網址 → 停 rrweb 和子 frame → 連線在就把 outbox 送完；不在就存進 `storage.session`。不再重新連線。從 bfcache 回來（`pageshow` 的 `persisted`）時重新連線，hello 帶 null，所以會重新產生完整快照（`resumed: true`）。分頁隱藏（`visibilitychange`）時先把 outbox 送出。
- **暫存格式**：每次暫存寫一個新 key `steptrace:pending-events:<時間>-<序號>`，值是 `{ recordingId, events }`。pagehide 裡頁面關掉後 callback 不會再跑，所以不能先讀再寫，只送一個 `set`。下一頁收到 `record`／`continue`／`standby` 時依 key 順序讀出同一段錄製的事件，排在新快照前面送出，別段的丟掉。
- **page 事件**：
  - content script 在 ISOLATED world，改寫 `history.pushState` 攔不到網頁的呼叫，所以用 DOM 事件偵測：Navigation API 的 `currententrychange`（pushState／replaceState 也會觸發）、`popstate`、`hashchange`、`<head>` 的 MutationObserver（標題）、每秒比對一次網址（保險）。
  - 訊號來了等 300 ms 再比對網址和標題，都沒變不寫；SPA 先改網址、稍後改標題會合成一筆。
  - `feature`／`role` 存在 `storage.session` 的 `steptrace:page-context`（`{ recordingId, hosts: { [網域]: { feature, role } } }`），換頁後下一頁讀得到，只對同一段錄製有效，存檔後清掉。沒有值時 `feature` 填網域（含 port）、`role` 填「未記錄」。
- **子 frame**：
  - 父 frame 開始錄製時對每個子 frame `postMessage` `{ source: "steptrace-frame", type: "start", token, maskInputs }`，暫停、停止、離開頁面時送 `stop`；子 frame 再往下傳。子 frame 載入時對父 frame 送 `query`，父 frame 正在錄就回 `start`（只回答自己的直接子 frame）。
  - 子 frame 開始 rrweb（同樣的選項），rrweb 會自己判斷：和父 frame 跨網域就把事件 postMessage 給父 frame（頂層 frame 的 rrweb 收進同一串事件）；同網域的由父 frame 的 rrweb 直接錄，子 frame 不做事。
  - **token**：`postMessage` 網頁也送得出來，惡意網頁可以把別的網站放進 iframe 假裝叫它開始錄，讓 rrweb 把 iframe 內容 postMessage 給自己。所以頂層 frame 每次開始錄製時產生一個 token 寫進 `storage.session` 的 `steptrace:frame-token`（網頁讀不到），子 frame 比對一致才開始；停止時刪掉。
- **任務 06、07 的接點**（`setupTopFrame` 回傳的 `ContentRecorder`）：
  - `recorder.addCustomEvent(tag, payload)`：錄製中才寫，回傳是否寫入（暫停、待命時回傳 false，橋接直接忽略即可）。
  - `recorder.pageContext.update(location.href, { feature, role })`：網頁送 `page`／`role` 時更新同網域的值；`recorder.pageContext.get(url)` 讀。`pagePayloadOf`、`hostOf` 也有匯出。
  - `recorder.subscribe({ onState, onSaved })`：`onState({ status: "idle" | "recording" | "paused" | "stopping", session })`（訂閱時先送一次）、`onSaved({ recordingId, name, saved })`。已錄時間用 `@/lib/background/client` 的 `watchRecorderState`（content script 也能用）。
- 建置後 `content.js` 209 KB（rrweb 的 replayer 沒有被打包進來）。

### 測試

- `src/lib/content/content.test.ts`，35 個：rrweb 選項（遮罩／不遮罩，密碼一律遮罩）、page payload 預設值與路徑、`PageContextStore`（同網域沿用、別網域預設、下一頁讀回、別段錄製不沿用）、`PageWatcher`（網址＋標題合成一筆、hashchange、只改標題、沒變不寫）、`RecordingConnection`（回覆前留著、批次）、`PendingStore`（順序、別段丟掉、只送一個 set）、`ContentRecorder`（沒在錄製不連線、`connect`、`idle`、`record` 的事件順序與 payload、SPA 換頁與 feature／role 沿用、`addCustomEvent`、pause／ack／resume、stop／saved、standby、service worker 休眠重連＋補送不產生新快照、連線失敗、換頁暫存與補送、換頁兩次含換網域三次快照與自訂事件順序（再交給 `toRoute` 確認三站）、bfcache、dispose）、子 frame（token、只回答直接子 frame、往下傳、停止）。
- `npm run build`、`npm run typecheck`、`npm run test`（全部 185 個）、`npm run lint` 都通過。
- **headless Chrome 端對端**（Playwright `playwright-core` 裝在 scratchpad，不是專案的 devDependency；用本機快取的 Chrome for Testing 156 載入 `.output/chrome-mv3`；腳本留在共用筆記資料夾 `05-e2e-run.mjs`）。兩個本機伺服器 `localhost:4501`、`127.0.0.1:4502` 當兩個網域，首頁有跨網域 iframe、第三頁有嚴格 CSP（`default-src 'none'`）。流程：開始錄製（從擴充功能頁面送 `steptrace:start`）→ 打字（文字、密碼、iframe 欄位）→ SPA pushState（稍後改標題）→ hash 換頁 → 換網域到登入頁 → 打字 → 換回來 → 停止，讀 IndexedDB：
  - 3 次完整快照、3 個 Meta（三個網址）；自訂事件依序 `recording-start`（resumed false）→ `page` 首頁 → `page` 請假（SPA，網址和標題合成一筆）→ `page` `#step2` → `recording-start`（resumed true）→ `page` 登入（feature 為另一個網域）→ `recording-start` → `page` 年度考核 → `recording-stop`，只有一筆 `recording-stop`。
  - 遮罩勾選：6 個輸入事件全是 `*`，錄製檔裡找不到任何輸入的文字；不勾選：文字、iframe、textarea 看得到，兩個密碼仍然是 `*`。
  - 跨網域 iframe 的內容和輸入有錄到；CSP 頁面有錄到；另一個分頁的輸入沒有被錄。
  - 在 `chrome://serviceworker-internals` 按 Stop 停掉 service worker（舊的執行環境確實被銷毀）後打字：content script 重新連線，那筆輸入有存進去，仍然只有 3 次完整快照（拿到 `continue`，沒有多一次快照）。

### 和計畫不同的地方

- `run_at` 改成 `document_end`（計畫是 `document_idle`）：DOM 已經解析完就可以產生完整快照；`document_idle` 最晚要等到 load，載入慢的頁面開頭的操作會錄不到。rrweb 用 `recordAfter: "DOMContentLoaded"`，不會再等 load。
- 多了 `controller.ts`、`frames.ts`、`index.ts`、`test-helpers.ts`、`content.test.ts`。
- **改了 `wxt.config.ts`**：加一個建置外掛 `escapeNoncharacters`。rrweb 打包的 postcss 有 `"\uFFFE"`，壓縮後變成原始的 U+FFFE 字元，Chrome 會以「檔案未使用 UTF-8 編碼」拒絕載入整個擴充功能。外掛在輸出前把 Unicode 非字元換回 `\uXXXX`。這是只有在真的 Chrome 載入時才會發現的問題，單元測試抓不到。
- 載入時先讀 `storage.session` 判斷要不要連線（任務 04 的紀錄原本是每次載入都連）。
- 子 frame 的開始／停止用 `postMessage`＋`storage.session` 的 token（計畫只寫「把事件交給頂層 frame」）。
- 沒有改 `src/lib/background/`，長連線協定照任務 04。

### 留下的問題

- **要在真的 Chrome 手動確認**（side panel 是任務 09，現在要從擴充功能頁面的 DevTools console 開始錄製）：
  1. `npm run build`，在 `chrome://extensions` 開啟開發人員模式，「載入未封裝項目」選 `.output/chrome-mv3`。**擴充功能安裝或重新載入前就開著的分頁沒有 content script，要重新整理才能錄。**
  2. 開一個 SPA（例如 GitHub 的 repo 頁面，有 CSP），在另一個分頁開 `chrome-extension://<擴充功能 id>/sidepanel.html`，打開它的 DevTools console 執行（service worker 自己的 console 送 `runtime.sendMessage` 自己收不到）：
     `const [tab] = await chrome.tabs.query({ url: "https://github.com/*" }); await chrome.runtime.sendMessage({ type: "steptrace:start", options: { name: "手動測試", project: "github", maskInputs: true, tabId: tab.id } })`
  3. 在網頁點幾個連結（SPA 換頁）、搜尋框打字、換到另一個網域（例如 SSO 登入再跳回）、按上一頁（bfcache）。
  4. 不動網頁超過 30 秒，讓 service worker 自己休眠，再操作一下（應該接續、不遺失）。
  5. `chrome.runtime.sendMessage({ type: "steptrace:stop" })`，到 IndexedDB `steptrace` 的 `events` 看：每次載入一次完整快照、`page` 事件、輸入都是 `*`。
  6. 回放要等任務 10（或任務 15 的小視窗）確認：畫面正常、跨網域 iframe 有顯示、輸入看不到內容。
  7. 開著 DevTools 的 Network → Disable cache 測試快速連續換頁，看暫存補送（pagehide 時連線剛好斷掉的情況在自動化裡做不出來）。
- pagehide 時存進 `storage.session` 是「送出請求」而已，頁面關掉後 Chrome 一般還會完成寫入，但沒有保證；`storage.session` 上限 10 MB，很大的完整快照可能存不進去。這種情況只會發生在 service worker 剛好斷線、頁面又剛好離開時。
- SPA 每打一個字就 `replaceState` 改網址的網頁（例如搜尋框同步到網址）會產生很多 `page` 事件（有 300 ms 的合併）。任務 13 看實際網站再決定要不要忽略只有查詢字串改變的情況。
- `feature`／`role` 是「每個網域各自記住」：A → B → A 時，回到 A 會沿用 A 之前的值，不會變回預設。需求寫「已經換到別的網域就用預設」，這裡解讀成 B 上不沿用 A 的值；如果要「一離開就清掉」再改 `PageContextStore`。
- 網頁送 `page` 和自動寫入的 `page` 怎麼合併（同一頁出現兩站）仍然留給任務 06。
- 跨網域 iframe 的事件是 rrweb 用 `postMessage(…, "*")` 送給父網頁的，錄製中父網頁的腳本看得到 iframe 的內容（已遮罩的輸入除外）。這是 rrweb `recordCrossOriginIframes` 的設計，只在使用者錄製的那個分頁發生。token 防的是「沒在錄的分頁被叫起來錄」；被錄分頁裡的 iframe 本身看得到 token，理論上能在錄製期間拿去別的分頁用，風險很低，先記下。
- `sandbox` 沒有 `allow-scripts` 的 iframe、`about:blank` iframe 不會注入 content script（後者由父 frame 的 rrweb 直接錄）；跨網域的 sandbox iframe 錄不到，任務 13 看實際網站。
- 子 frame 收到同一個 token 的 `start` 不會重開；父 frame 每段錄製換新 token，所以每次換頁、繼續錄製時子 frame 都會重新產生快照。
