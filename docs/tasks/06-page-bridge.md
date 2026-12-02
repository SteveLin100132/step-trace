# 06 網頁自訂事件橋接

- 相依：05
- 參考：`docs/requirements.mdx`「已確認的決定」的自訂事件橋接

## 目標

讓網頁用 `window.postMessage` 送出 `role`、`scenario`、`action`、`reset`、`page` 事件，寫進錄製檔，格式和參考實作一致。

## 範圍

- 只處理 `event.source === window` 而且 `data.source === "rrweb-recorder"` 的訊息。
- 白名單與欄位檢查：
  - `role`：`from`、`to` 字串。
  - `scenario`、`action`：`label` 字串。
  - `reset`：不需要 payload。
  - `page`：`feature`、`role`、`page` 字串，`denied` 布林值可省略；自動補上 `url`、`title`。
- 不在白名單、欄位型別不對、序列化超過 10 KB 的訊息直接忽略。
- 沒有在錄製或暫停中時忽略，不回應網頁。
- 收到 `page` 或 `role` 時，更新同網域的 `feature`、`role`，給之後自動寫入的 `page` 沿用（見任務 05）。
- 寫一份給網頁開發者看的說明 `docs/bridge.mdx`，附範例程式碼。

## 檔案

`src/lib/content/bridge.ts`、`bridge.test.ts`、`docs/bridge.mdx`

## 完成條件

- 各種合法與不合法訊息都有測試。
- 準備一個測試頁面依序送出五種事件，錄製後回放，事件清單、提示和進度條色點都正確。
- 參考實作的 wireframe 改用 `postMessage` 送事件後，用步跡錄製的事件格式和原本一致。

## 紀錄

2026-11-30 完成。

### 實際做法

- `src/lib/content/bridge.ts`：
  - `parseBridgeMessage(data)`（純函式）：`data.source === "rrweb-recorder"`、tag 在 `BRIDGE_EVENT_TAGS`、payload 是物件（`reset` 可以不帶）、序列化後 UTF-8 不超過 `BRIDGE_PAYLOAD_LIMIT`（10 KB；不能序列化的，例如 BigInt，也忽略）、必要欄位型別正確（空字串可以）。payload 先轉成 JSON 再讀回來。
  - **其他欄位照原樣保留**：參考實作的 wireframe 每個事件都多帶 `role`、`feature`、`page`，`scenario`／`action` 帶 `id`（`TweaksPanel.tsx` 的 `logEvent`），去掉的話格式就和原本不一樣。網頁送的 `page` 裡的 `url`、`title` 丟掉，由擴充功能補。
  - `applyBridgeEvent`：錄製中才寫；`page` 補上目前的 `url`、`title`（去掉前後空白），經 `ContentRecorder.addBridgePage` 寫入；`page` 更新同網域的 `feature`／`role`，`role` 用 `to` 更新 `role`。沒寫入就不更新。
  - `PageBridge`：錄製中直接寫；頁面剛載入、還在確認要不要錄時暫存；開頭的自動 `page` 延後（見下面的合併規則）。
  - `listenPageBridge`：頂層 frame 監聽 `window` 的 `message`，只收 `event.source === window`（iframe、其他視窗送的都不收）。
- `src/lib/content/index.ts` 加 `setupPageBridge(ctx, recorder)`，`src/entrypoints/content.ts` 在 `setupTopFrame` 後呼叫（任務 07 的 `setupCapsule` 接在後面）。
- `src/lib/content/controller.ts`（最小改動）：
  - `BRIDGE_PAGE_MERGE_MS = 300`、`addBridgePage(payload)`、自動偵測寫 page 前比對網頁送的 page（`writeDetectedPage`）。
  - `starting` getter：待命中、而且正在讀 storage 或已連線還沒收到 `record`／`idle`。
  - `setSegmentHooks({ onSegmentStart, onNotStarting })`：`beginSegment` 寫完 `recording-start` 後先進入錄製中，再交給 `onSegmentStart` 寫開頭的 page（沒設定掛點就照舊馬上寫）；`onNotStarting` 在 `idle`／`standby`／`pause`／`stop`／`saved`（處理訊息前）、`pagehide`（最前面）、`dispose`、放棄連線、storage 顯示沒在錄製時呼叫。
- `src/lib/content/page-events.ts`：`PageWatcher` 的 `onChange` 多傳「這次改變第一個訊號的時間」。
- `docs/bridge.mdx`：給網頁開發者的說明（範例、白名單、欄位、合併規則、載入時、限制、隱私、wireframe 怎麼改）。

### 合併規則（網頁送的 page 與自動寫入的 page）

1. **換頁時**：網頁送了 page（補上 url、title 寫入），自動偵測到同一網址的改變，而且這次改變的第一個訊號在網頁送的 page 之後 300 ms 內（或之前），就不寫自動的 page。網頁先 `pushState` 再送、或先送再改標題都算。比的是「第一個訊號」的時間，因為自動偵測本身會等 300 ms。
2. **自動的已經寫出後網頁才送**：照常寫網頁那筆，`toMarkers`／`toRoute` 依 feature＋page＋url 判斷是否重複。
3. **頁面載入時**（主 session 決定 A＋C）：
   - 確認錄製前（`starting`）送的事件暫存在記憶體，最多 20 則、5 秒。
   - 收到 `record`：`recording-start` 馬上寫。暫存裡有目前網址的 page → 不寫自動 page，依序寫暫存的事件。沒有 → 開頭的自動 page 最多延後 300 ms：期間網頁送了同網址的 page 就不寫自動 page、馬上寫網頁那筆，再依序寫暫存和期間送的其他事件；沒送就 300 ms 後寫自動 page 再寫其他事件；期間 stop／pause／離開頁面先寫完（排在 `recording-stop` 前面、或跟著暫存到下一頁）。
   - 收到 `idle`／`standby` 或確定不錄、離開頁面、超過 5 秒：丟掉。
   - 「`recording-start` 後面緊接 page」的順序不變（`toRoute` 依賴）。開頭 page 的時間戳最多晚 300 ms。

### 測試

- `src/lib/content/bridge.test.ts`，68 個：五種合法訊息、reset 不帶 payload、denied、其他欄位保留、page 的 url／title 被換掉、JSON 正規化、10 KB 邊界（含中文位元組）、不合法（非物件、source、白名單外含 recording-start／stop、大小寫、各欄位型別、payload 是陣列或字串、BigInt）、`source !== window`、沒在錄製不寫也不更新 feature／role；和 `ContentRecorder` 一起：SPA 先換網址再送／先送再改標題（不寫自動 page）、自動 page 已寫出後才送（照常寫、`toMarkers`／`toRoute` 站數）、超過 300 ms 照常寫並沿用、300 ms 內換到別的網址、role 的 to 被沿用、依序送五種事件的計時點與路線、暫停與待命忽略；載入時暫存（讀 storage 時、連線後、補寫順序、有沒有同網址 page、idle／standby／離開頁面／5 秒／20 則、沒在錄製的分頁、暫停中）；開頭 page 延後（300 ms 內送、期間的其他事件排在後面、沒送、別的網址、期間 stop／pause／離開頁面、沒接橋接時照舊）。
- 刻意把合併關掉，對應的測試會失敗。
- `npm run build`、`npm run typecheck`、`npm run test`（全部 281 個）、`npm run lint` 都通過。
- **headless Chrome 端對端**（腳本在共用筆記資料夾 `06-e2e-run.mjs`，用法同任務 05：`node 06-e2e-run.mjs <ext 路徑（ASCII）> <輸出 json>`）。測試頁依序送五種事件（帶 wireframe 的額外欄位），再送不合法的訊息、iframe 用 `parent.postMessage` 送、其他分頁送、錄製前送、暫停中送，SPA `pushState` 後馬上送 page，沒送 page 的 SPA 換頁，最後四次整頁換頁（網頁在 `DOMContentLoaded` 後下一輪／`load`／`load` 後 150 ms 送 page＋action，以及不送）：
  - 五種事件寫入、額外欄位保留；所有不合法和不該收的訊息都沒有出現。
  - SPA：只有網頁送的那一站；沒送的換頁自動寫，沿用 LV-01／主管。
  - 載入時：在 record 前送的（DCL 後、load）page 和 recording-start 同一毫秒寫入（走暫存）；record 後 140 ms 送的（延後的 300 ms 內）也只有一站；四次都是一站、角色「員工」正確；不送的那次自動 page 在 302 ms 後寫入。
  - 路線：首頁 → 首頁（無權限）→ 請假單 → 清單 → 人資 load → 人資 dcl → 人資 late → 人資首頁，沒有重複站。

### 和計畫不同的地方

- 加了載入時的暫存和開頭 page 的延後（計畫寫「沒在錄製時忽略」；主 session 確認後加的，理由是 wireframe 每次載入都送 page，不處理角色會錯）。
- 改了任務 05 的 `controller.ts`、`page-events.ts`（上面列的最小改動）。
- payload 保留其他欄位（計畫只列必要欄位；參考實作實際上帶了更多欄位）。

### 留下的問題

- **太早送的收不到**：content script 是 `document_end`，實測網頁在 `DOMContentLoaded` 處理函式裡同步送的訊息收不到（`setTimeout 0` 就收得到），inline script 更早。參考實作的 wireframe 用 React `useEffect` 送，實際時間點要在任務 13 用真的 wireframe 確認；如果收不到，可以加一支 `document_start`、ISOLATED world 的小 content script 只負責先收訊息（同一個擴充功能的 content script 共用 isolated world，可以交給主程式），代價是每個頁面多注入一支小腳本。
- 網頁不知道錄製什麼時候開始（橋接不回應）：使用者在某一頁按下開始時，那一頁之前送的 page 不會在錄製檔裡，第一站是自動 page（feature 為網域、role 為「未記錄」，除非同網域這段錄製已經送過）。
- 網頁送 page 時補的 `title` 是收到當下的 `document.title`；標題晚一點才改時錄製檔裡是舊標題（站名用網頁送的 `page`，不受影響）。
- 延後期間（300 ms）內使用者的畫面操作照常錄，只是開頭 page 的時間戳比 Meta／完整快照晚；回放時開頭的計時點最多晚 300 ms。
- 第一次按下開始錄製時也會延後 300 ms（網頁通常不會在這時送 page），只影響開頭 page 的時間戳。
- 參考實作 wireframe 實際改用 `postMessage` 的驗證（完成條件第 3 點）只用測試頁模擬了相同的 payload；真的 wireframe 留給任務 13。
- 回放畫面的事件清單、提示和進度條色點要等任務 10；這裡用 `toMarkers`／`toRoute` 確認資料正確。
