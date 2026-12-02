# 07 網頁浮動錄製膠囊

- 相依：05
- 參考：`.impeccable/design/mockups/capsule.html`、`DESIGN.md` 的膠囊規則

## 目標

錄製中在起始分頁的網頁角落顯示浮動膠囊，提醒還在錄，而且不會被錄進去、不受網頁樣式影響。

## 範圍

- 用 WXT 的 `createShadowRootUi`，外層元素加 `rr-block`；只在頂層 frame 顯示。
- 原生 DOM 實作，不載入 React 和 Tailwind；樣式直接用 token 的值。
- 四種狀態：
  - 錄製中：金橘點、時間、停止、收合、拖動把手。
  - 已收合：只有點和時間。
  - 暫停中：回放錄製中的那一段時顯示「回放中，暫停錄製」。
  - 已存檔：停止後顯示 3 秒，附「開啟步跡」連結。
- 預設在右下角，可以拖到四個角落之一，位置存在 `chrome.storage.local`。
- 時間每秒更新；`prefers-reduced-motion` 時關掉脈動動畫。
- 停止按鈕呼叫 service worker 的 `stop()`。
- z-index 用最大值；網頁全螢幕（例如影片）時隱藏。

## 檔案

`src/lib/content/capsule.ts`、`capsule.css`

## 完成條件

- 回放錄製檔時看不到膠囊，也沒有黑色色塊。
- 在樣式很重的網站（例如會重設所有元素的網站）上，膠囊外觀仍然和畫面稿一致。
- 四種狀態、拖動、收合都正常，鍵盤可以操作停止和收合。

## 紀錄

2026-11-30 完成。

### 實際做法

- **檔案**：`src/lib/content/capsule.ts`（DOM、接線）、`capsule.css`（Shadow DOM 裡的樣式）、`capsule-model.ts`（不碰 DOM 的狀態對應、角落計算、偏好正規化、已錄時間）、`capsule.test.ts`。
- **接線**：`src/entrypoints/content.ts` 頂層 frame 在 `setupPageBridge` 之後呼叫 `setupCapsule(ctx, recorder)`（直接從 `@/lib/content/capsule` 匯入，沒有改 `src/lib/content/index.ts`）。`setupCapsule` 自己也會檢查 `window.top === window`。
- **什麼時候出現**：用 `recorder.subscribe({ onState, onSaved })`。只有起始分頁的頂層 frame 會進入 recording／paused／stopping，所以其他分頁不會出現膠囊。第一次要顯示時才建立 Shadow DOM UI（沒在錄製的網頁 DOM 完全不會多東西）。
  - recording → 錄製中；stopping（已按停止、等存檔）→ 錄製中但停止鈕停用；paused → 暫停中；idle → 隱藏；`onSaved` → 已存檔 3 秒。
  - 已存檔：`saved: true` 顯示「已存檔 · 5 分 47 秒」＋「開啟步跡」（呼叫 `openManager()` 開全部錄製，按了就收起）；`saved: false`（沒錄到畫面）顯示「沒有錄到畫面，這次沒有存檔」、灰字、驚嘆號圖示、沒有連結（畫面稿沒有這個狀態，用同一個白底樣式）。3 秒到時滑鼠還停在膠囊上或焦點在「開啟步跡」上，就等移開再收。
  - 時長＝收到 stopping 的時間 − 開始時間。
- **已錄時間**：開始時間先讀 `storage.session` 的 `steptrace:current-recording`（不叫醒 service worker），讀不到再 `getRecorderState()`；之後每秒用 `現在 − startedAt` 自己算（暫停的時間也算，和存檔的 durationMs 一致）。沒有用 `watchRecorderState`：它在最後一筆說明改變時最多每秒問一次 service worker，膠囊不需要。
- **和網頁隔開**：
  - `createShadowRootUi`（`position: "inline"`、`isolateEvents: true`，鍵盤事件不會冒到網頁）。宿主 `<steptrace-capsule class="rr-block">` 掛在 body 最後；網頁把它移掉時，每秒檢查一次重新掛回去。
  - **WXT 預設的 `:host{all:initial !important}` 會把 display／position 也重設掉**（Shadow DOM 裡的 `:host !important` 比網頁的 inline `!important` 還優先），所以改成 `inheritStyles: true`，自己在 `capsule.css` 寫 `:host { all: initial !important; display: block !important; position: fixed !important; width: 0 !important; height: 0 !important; z-index: 2147483647 !important; … }`。網頁用 `steptrace-capsule { display:none !important; width:500px !important; background:black !important }` 也動不到。
  - 膠囊本身 `position: fixed` 在宿主裡；宿主保持 0×0。**rrweb 回放時會把 `.rr-block` 塗成 currentColor**，宿主 0×0 回放才不會有黑色色塊。
  - 抄進 `capsule.css` 的 token：`--st-board`、`--st-board-2`、`--st-paper`、`--st-line`、`--st-text-2`、`--st-text-on-board(-2)`、`--st-live`、`--st-link`、`--st-focus`、`--st-success-ink`、`--st-capsule-divider`、`--st-capsule-icon`、`--st-capsule-grip`、`--st-r-capsule`、`--st-shadow-capsule`、`--st-ease`、`--st-dur`、`--st-font`、`--st-font-num`（值和 `src/styles/tokens.css` 相同，改那邊要同步）。全部用 px，不用 rem。
  - 圖示是 lucide 的 path，用 `createElementNS` 畫，不用 innerHTML（網頁可能開了 Trusted Types）。
- **字型**：`wxt.config.ts` 加 `web_accessible_resources: [{ resources: ["fonts/*.woff2"], matches: ["<all_urls>"] }]`。content script `fetch(browser.runtime.getURL("/fonts/barlow-semi-condensed-700-latin.woff2"))` 取二進位 → `new FontFace("StepTrace Barlow", buffer, { weight: "700" })` → `document.fonts.add`。沒有用 `@font-face`：Shadow DOM 裡的 @font-face 不生效，WXT 會把它搬到網頁的 `<style>`，那樣會被錄進去；用二進位建 FontFace 也不受網頁 CSP 的 font-src 限制。家族名稱另取，免得和網頁自己的 Barlow 撞名。時間只用 700 粗細的數字，所以只載入 latin 700 一個檔。
- **位置與收合**：存在 `chrome.storage.local` 的 `steptrace:capsule`：`{ corner: "br"|"bl"|"tr"|"tl", collapsedFor: 錄製 id | null }`。收合只對同一段錄製有效（換一段錄製回到展開），重新整理／換頁後仍然維持。先讀回偏好才開始顯示，不會先閃在右下角。拖曳只能用把手（`pointerdown` ＋ `setPointerCapture`），放開時依膠囊中心落在視窗哪一半貼到最近的角落，離邊 20px。
- **鍵盤**：停止、收合、展開、「開啟步跡」都是 `<button>`，有 `aria-label` 和 focus-visible 外框（`--st-focus`）。收合後焦點移到展開鈕，展開後移回收合鈕。把手不能用鍵盤操作（畫面稿也標成 aria-hidden）。
- **螢幕閱讀器**：膠囊有 `role="group"` 和「步跡錄製中，已錄 N 分 N 秒」的 aria-label；另有一個 `role="status"` 的隱藏文字只在狀態改變時更新，不會每秒唸時間。
- **其他**：`prefers-reduced-motion` 關掉脈動與淡出；`fullscreenchange`（含 webkit 前綴）時宿主加 `data-hidden` 隱藏。

### 驗證

- `npm run build`、`npm run typecheck`、`npm run test`（16 個檔案 273 個測試，膠囊 8 個）、`npm run lint` 都通過。建置後 manifest 只多了 `web_accessible_resources`，content script 沒有多出 CSS 檔（`capsule.css?inline` 以字串打包）。
- 端對端（headless Chrome for Testing 156，腳本在共用筆記資料夾 `07-capsule-e2e.mjs`，用法 `node 07-capsule-e2e.mjs <ext 路徑> <截圖資料夾> node_modules/rrweb/dist/rrweb.umd.cjs`，要能解析 playwright-core）：
  - 開始前網頁沒有宿主元素；錄製中宿主 0×0、class 只有 `rr-block`；`document.fonts` 有 `StepTrace Barlow/700/loaded`，時間用的就是它。
  - 鍵盤 Enter 收合 → 焦點到展開鈕；重新整理後仍收合；空白鍵展開。
  - 拖到左上 → `tl`，位置 (20, 20)，重新整理後仍在左上；拖回右下 → `br`。
  - 樣式很重的網頁（`html{font-size:40px}`、全部元素 Comic Sans＋大寫＋行高 3、button 螢光綠、svg 200px、直接針對 `steptrace-capsule` 設 display:none 和黑底 500px）：膠囊外觀不變。
  - 網頁全螢幕時宿主 display none，離開後回來。
  - 暫停中顯示「回放中，暫停錄製」與時間；繼續後回到錄製中。
  - 鍵盤停止 → 已存檔「已存檔 · 14 秒」＋「開啟步跡」，3 秒後消失。
  - 錄製檔：73 筆事件裡完全沒有「錄製中」「停止並存檔」「st-capsule」等字樣；所有 `steptrace-capsule` 節點都是 `{ class: "rr-block", rr_width: "0px", rr_height: "0px" }`、沒有子節點。用 rrweb Replayer 回放截圖看不到膠囊也沒有色塊（回放裡的 rr-block 元素 0×0）。
- 截圖（共用筆記資料夾 `07-screens/`）：`compare.png`（畫面稿與實作四種狀態並排）、`capsule-recording.png`、`capsule-collapsed.png`（含鍵盤焦點外框）、`capsule-paused.png`、`capsule-saved.png`、`capsule-heavy.png`／`capsule-heavy-page.png`（樣式很重的網頁）、`capsule-recording-page.png`、`capsule-top-left-page.png`、`capsule-replay.png`（rrweb 回放）、`mock-*.png`（畫面稿）。

### 留下的問題

- 「沒有錄到畫面、沒有存檔」的膠囊樣式畫面稿沒有，先用白底灰字＋驚嘆號，設計要確認。
- 暫停中照畫面稿沒有停止鈕；要在回放期間從網頁停止錄製，得回到步跡。
- 把手只支援滑鼠／觸控拖曳，沒有鍵盤移動角落的方式。
- 點膠囊的按鈕時，rrweb 仍會錄到滑鼠移動和對那個 0×0 宿主節點的點擊（看不到內容，只是回放時游標會停在那裡）。端對端裡「最後一筆」沒有出現膠囊相關的說明。
- 宿主掛在 body 下；網頁若用 `body { transform }` 之類建立新的 containing block，`position: fixed` 會跟著 body 走。目前只檢查了宿主自己的 transform，沒處理這個情況。
