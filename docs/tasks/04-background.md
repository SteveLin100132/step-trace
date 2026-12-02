# 04 背景 service worker 與錄製流程

- 相依：03
- 參考：`docs/requirements.mdx`「1. 錄製」、「已確認的決定」的錄製範圍

## 目標

service worker 是錄製流程唯一的指揮中心：管理錄製狀態、收 content script 送來的事件並寫進 IndexedDB、回應各頁面的操作。

## 範圍

- 狀態機：待命 → 錄製中 ⇄ 暫停中 → 待命。
- 訊息 API（給 side panel、回放頁、管理頁、浮動膠囊用）：
  - `start({ name, project, maskInputs })`：記下起始分頁的 tabId，通知該分頁開始錄製。
  - `stop()`：通知 content script 寫入 `recording-stop`、把剩下的事件寫完、產生中繼資料存進清單。
  - `pause()` / `resume()`：回放錄製中的那一段時使用；`pause` 要等事件全部寫完才回傳。
  - `getState()`：錄製中的狀態、已錄時間、最後一筆事件的說明、目前的計時點。
- 事件接收：content script 用長連線（`chrome.runtime.connect`）送事件，service worker 放在記憶體，每 1 秒批次寫入。連線存在時 service worker 不會休眠。
- 分頁追蹤：
  - 只接受起始分頁的事件，其他分頁的訊息一律忽略。
  - 起始分頁換頁或重新整理後，content script 重新連線時告訴它要接續錄製。
  - 起始分頁被關掉時，自動停止錄製並存進清單。
- service worker 被休眠又喚醒時，從 `chrome.storage.session` 恢復狀態。
- 「最後一筆」說明：從收到的 rrweb 事件推出（點擊某個元素、輸入某個欄位、換頁）。輸入有遮罩時只寫欄位，不寫內容。

## 檔案

`src/entrypoints/background.ts`、`src/lib/background/recorder.ts`、`messages.ts`（訊息型別）、`last-action.ts`

## 完成條件

- 開始錄製 → 換頁兩次 → 停止，清單裡多一段錄製，事件包含三次完整快照。
- 錄製中把 service worker 停掉（`chrome://serviceworker-internals`）再操作網頁，錄製可以接續，事件沒有遺失。
- 關掉起始分頁會自動存檔。
- 在其他分頁操作不會被錄進去。

## 紀錄

2026-11-30 完成。

### 實際做法

- `src/entrypoints/background.ts` 只呼叫 `setupBackground()` 和原本的 `sidePanel.setPanelBehavior`（工具列圖示仍然直接開 side panel）。
- `src/lib/background/`：
  - `messages.ts`：所有訊息型別與常數（頁面請求、長連線、`tabs.sendMessage` 指令、`RecorderState`、`LastAction`、`RecorderError`、`RECORDER_RUNTIME_KEY`）。頁面和 content script 都可以 import，不含任何 service worker 程式。
  - `recorder.ts`：`Recorder` 類別（狀態機、事件緩衝與批次寫入、分頁追蹤、恢復）。瀏覽器 API 都經過 `RecorderDeps`（`sendToTab`、`getTab`、`activeTabId`、`now`、`randomId`），測試換成假的分頁。
  - `last-action.ts`：`LastActionTracker`，從 rrweb 事件推出「最後一筆」。
  - `client.ts`：頁面和浮動膠囊用的 `startRecording`／`stopRecording`／`pauseRecording`／`resumeRecording`／`getRecorderState`／`watchRecorderState`。
  - `index.ts`：`setupBackground()`（接 `runtime.onMessage`、`runtime.onConnect`、`tabs.onRemoved`，設定 `storage.session` 存取層級）和 `handleRecorderRequest()`。
- **狀態**：`CurrentRecording` 存在 `storage.session`（任務 03 的 key）；另外 `steptrace:recorder-runtime` 存執行中的資料 `{ recordingId, segments, firstEvent, customEvents, lastAction }`（接續次數、計時點、最後一筆），每次批次寫入時一起更新。service worker 被喚醒時（`new Recorder` 的 `restore()`）從這兩個 key 讀回；所有請求和長連線訊息都等恢復完才處理。起始分頁在休眠期間被關掉時，喚醒後直接存檔。
- **操作依序執行**：start／stop／pause／resume／分頁關閉排在同一個佇列，不會交錯；長連線的事件和 ack 不排隊（避免 pause 等 ack 時卡住）。
- **批次寫入**：事件先放記憶體，第一筆進來後排一個 1 秒的計時器，到時把整批 `appendEvents`；寫入依序串起來，`flush()` 回傳時之前收到的事件都已寫入。沒有事件時沒有計時器。
- **開始**：檢查名稱、專案（去前後空白、不能空白）→ 決定分頁（`options.tabId` → 送出請求的分頁 → 目前視窗的作用中分頁）→ 對分頁頂層 frame 送 `steptrace:ping`，沒有 content script 就回 `tab-unavailable`（不取編號、不留狀態）→ `takeRecordingNumber()` → 寫狀態 → 記住網域的專案名稱（`rememberProjectForHost`）和遮罩選擇（`setPref("maskInputs")`）→ 送 `steptrace:connect` 請分頁連線。
- **停止**：送 `stop` 給 content script，等它寫完 `recording-stop`、送完事件回 `ack`（最多 2 秒）→ 沒收到 `recording-stop`（分頁已關、暫停中、逾時）就由 service worker 自己補一筆 → 寫完剩下的事件 → `readEvents` → `summarize`／`fingerprintOf` 組成 `RecordingMeta`（含 `number`、`project`）→ `saveMeta`（會廣播）→ 清狀態 → 通知 content script `saved` 並斷線。
- **暫停／繼續**：`pause` 先把狀態改成暫停，再送 `pause` 等 ack，最後把事件寫完才回傳，所以回放頁拿到回應後直接 `readEvents` 就是完整的。暫停中重新整理的頁面收到 `standby` 不錄。`resume` 對目前連線送 `record`（`resumed: true`）。
- **分頁追蹤**：長連線的 `sender.tab.id` 不是起始分頁或 `frameId` 不是 0 時回 `idle` 並斷線，事件一律不收。同一個起始分頁的新連線會取代舊連線。
- **最後一筆**：從完整快照和 DOM 變動建一份精簡的節點索引（標籤、幾個屬性、文字、父節點），點擊和輸入事件用節點 id 找名稱：
  - 點擊：`點擊「送出申請」按鈕`、`點擊「回首頁」圖片`、`點擊「搜尋」欄位`；點到按鈕裡的 svg 會往上找按鈕或連結；找不到名稱時 `點擊畫面`。一般容器的文字超過 30 字不當名稱。
  - 輸入：欄位名稱依序用 `aria-label`、`label[for]`、外層 `label`、`placeholder`、`title`、`name`、`id`。遮罩時 `輸入「電子郵件」`；不遮罩時 `輸入「電子郵件」：amy@…`（30 字截斷）；值全是 `*`（密碼）時一律不寫內容。勾選框 `勾選／取消勾選「…」`、單選 `選擇「…」`、下拉 `選擇「假別」：特休`。
  - 換頁：Meta 事件 `前往 hr.example.com/leave`；`page`、`role`、`scenario`、`action`、`reset` 用 `describeEvent` 的文字；第一筆 `recording-start` 是「開始錄製」，接續和停止不算。
  - service worker 不打包 rrweb：rrweb 的列舉直接用數字。建置後 `background.js` 17 KB。
- **`storage.session` 存取層級**：`setupBackground()` 呼叫 `storage.session.setAccessLevel({ accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" })`，讓 content script 也能用 `storage.session`（任務 05 要把來不及送出的事件暫存在這裡；浮動膠囊也可以用 `watchRecorderState`）。網頁本身（MAIN world）讀不到，只有擴充功能的 content script 讀得到。

### 訊息 API

**頁面 → service worker**（用 `@/lib/background/client`，不要自己 `sendMessage`；失敗拋 `RecorderError { code, message }`，`message` 可以直接顯示）

| 函式 | 請求 | 回傳 | 說明 |
|---|---|---|---|
| `startRecording({ name, project, maskInputs, tabId? })` | `steptrace:start` | `RecorderState` | side panel 要帶目前分頁的 `tabId`。錯誤：`invalid-options`、`already-recording`、`tab-unavailable` |
| `stopRecording()` | `steptrace:stop` | `{ meta: RecordingMeta \| null }` | 錄不到任何完整快照時不存檔，`meta` 為 null。錯誤：`not-recording` |
| `pauseRecording()` | `steptrace:pause` | `RecorderState` | 回傳時事件都已寫進 IndexedDB。已暫停時直接回傳 |
| `resumeRecording()` | `steptrace:resume` | `RecorderState` | 沒暫停時直接回傳 |
| `getRecorderState()` | `steptrace:get-state` | `RecorderState` | |
| `watchRecorderState(listener)` | — | 取消訂閱函式 | 先送一次，之後開始／暫停／繼續／停止、計時點或最後一筆更新（最多每秒一次）時再送 |

`RecorderState = { status: "idle" | "recording" | "paused", recording: CurrentRecording | null, elapsedMs, lastAction: { kind: "click" | "input" | "navigate" | "event", text, timestamp } | null, timeline: eventWithTime[], connected }`

- `elapsedMs`＝現在 − 開始時間（暫停時間也算，和存檔後的 `durationMs` 一致）。畫面每秒更新請用 `recording.startedAt` 自己算。
- `timeline`＝這段的第一個事件＋所有自訂事件，直接 `toMarkers(timeline)`／`toRoute(timeline)`，offset 和存檔後一致。
- 錯誤代碼：`already-recording`、`not-recording`、`invalid-options`、`tab-unavailable`、`internal`。

**service worker → content script（`tabs.sendMessage`，`frameId: 0`）**：`{ type: "steptrace:ping" }`（回 `{ ok: true }`）、`{ type: "steptrace:connect" }`（請用長連線連過來）。

**錄製長連線** `runtime.connect({ name: "steptrace:recording" })`（只有頂層 frame 連）

| 方向 | 訊息 | 說明 |
|---|---|---|
| content → SW | `{ type: "hello", recordingId, url }` | 連上後第一則。`recordingId` 是 rrweb 正在錄的那段，沒有就是 null |
| content → SW | `{ type: "events", events }` | 一批 rrweb 事件 |
| content → SW | `{ type: "ack", requestId }` | 收到 pause／stop 後，剩下的事件都送出了 |
| SW → content | `{ type: "idle" }` | 不是起始分頁／沒在錄製，接著斷線 |
| SW → content | `{ type: "record", session, resumed }` | 開始 rrweb（在跑就重開），寫 `recording-start`（`resumed` 照這裡）再寫 `page` |
| SW → content | `{ type: "continue", session }` | 同一段、rrweb 還在跑（service worker 休眠後重新連線）：照常送 |
| SW → content | `{ type: "standby", session }` | 暫停中：保持連線不錄，等 `record` |
| SW → content | `{ type: "pause", requestId }` | 停 rrweb、送完事件、回 ack |
| SW → content | `{ type: "stop", requestId }` | 寫 `recording-stop`、停 rrweb、送完事件、回 ack |
| SW → content | `{ type: "saved", recordingId, name, saved }` | 停止完成（膠囊顯示「已存檔」），接著斷線 |

`session = { id, name, project, maskInputs }`。

### 測試

`src/lib/background/recorder.test.ts`（19 個）、`last-action.test.ts`（7 個），用 WXT fake browser、`fake-indexeddb`，長連線和分頁用 `test-helpers.ts` 的 `FakePort`／`fakeDeps`（fake browser 沒有 `runtime.onConnect`、`tabs.sendMessage`、`storage.session.setAccessLevel`）。涵蓋：開始（取編號、記住專案與遮罩、分頁選擇、各種拒絕且不留狀態）、開始 → 換頁兩次（含換網域）→ 停止有三次完整快照與正確的自訂事件順序、批次寫入、其他分頁和子 frame 被忽略、沒在錄製時回 idle、關掉起始分頁自動存檔、ack 逾時、沒有快照不存檔、暫停等事件寫完才回傳、暫停中重新載入待命、繼續接續、暫停中停止、service worker 重啟後恢復（狀態、最後一筆、計時點、`continue`／接續、事件沒有遺失）、休眠時分頁被關掉、`getState` 的已錄時間／最後一筆／計時點、`setupBackground`＋`client` 的訊息接線與 `watchRecorderState`、最後一筆的各種說明。

`npm run build`、`npm run typecheck`、`npm run test`（全部 123 個）、`npm run lint` 都通過。

### 和計畫不同的地方

- 多了 `client.ts`（頁面用的函式）、`index.ts`（接線）、`test-helpers.ts`（測試用）。
- 訊息改成用 content script 回 `ack` 的方式確認「事件都送完了」，加了 `hello`／`continue`／`standby`／`saved` 和 `steptrace:ping`／`steptrace:connect`，計畫沒寫到。
- `start` 會順便記住網域的專案名稱和遮罩選擇（side panel 不用自己存）。
- 停止時沒有任何完整快照（例如一直停在不能錄的頁面）就不存檔，回傳 `meta: null`。
- content script 沒寫到 `recording-stop` 時由 service worker 補寫。
- 把 `storage.session` 的存取層級開放給 content script（理由見上）。
- 沒有另外寫測試用的 content script；連線流程只用單元測試驗證。

### 留下的問題（要等任務 05 接上才能在真的 Chrome 驗證）

- 完成條件四項（換頁兩次三次快照、`chrome://serviceworker-internals` 停掉後接續不遺失、關掉起始分頁自動存檔、其他分頁不被錄）都只在單元測試驗證，要等任務 05 在真的 Chrome 再跑一次。
- **任務 05 要做的事**：
  - 監聽 `steptrace:ping`（回 `{ ok: true }`）和 `steptrace:connect`（收到就連線）。
  - 每次載入頁面都連一次長連線，由 service worker 判斷是不是起始分頁（content script 拿不到自己的 tabId）：不是就會收到 `idle` 並被斷線。代價是每個分頁載入時會叫醒 service worker 一下。
  - service worker 休眠時長連線會斷（`onDisconnect`）：content script 要馬上用同一個 `recordingId` 重新連線，service worker 會回 `continue`。重新連線前送不出去的事件要留著補送。
  - Chrome 114 以後長連線傳訊息會重設 service worker 的閒置計時；錄製中網頁完全沒有事件超過 30 秒時 service worker 可能被停掉，靠上面的重新連線接續。
  - `pause`／`stop` 一定要回 `ack`（2 秒內），不然會等到逾時。
- 「最後一筆」的節點索引只在記憶體：service worker 重啟後要等下一次完整快照（下一次載入頁面）才認得元素，這之間顯示「點擊畫面」「輸入欄位」。很大的頁面（幾萬個元素）索引的記憶體用量要在任務 13 看。
- 瀏覽器當掉或 service worker 在批次寫入前被強制結束時，記憶體裡最多 1 秒的事件會遺失（content script 的補送只涵蓋它自己送不出去的）。瀏覽器重開後 `storage.session` 清空，IndexedDB 裡那段沒存檔的事件會變成孤兒資料（清單看不到、`totalSize` 不算），之後可以在啟動時清掉。
- 起始分頁換到不能注入 content script 的頁面（`chrome://`、Chrome 商店）時錄製會停著等，回到一般網頁才接續；這段時間不會有事件。
