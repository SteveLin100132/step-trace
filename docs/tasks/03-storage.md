# 03 資料存放（IndexedDB 與錄製狀態）

- 相依：02
- 參考：`docs/requirements.mdx`「8. 資料存放」、參考實作 `recorder.ts` 的 IndexedDB 區塊

## 目標

所有錄製都存在擴充功能自己的 IndexedDB，不碰各網站的 storage。提供一組非同步 API 給 service worker 和擴充功能頁面使用。

## 範圍

- IndexedDB `steptrace`：
  - `recordings`：中繼資料，`keyPath: "id"`。
  - `events`：`{ recordingId, event }`，自動遞增，`recordingId` 建索引。
- API：`appendEvents`、`readEvents`、`readMetas`（依開始時間由新到舊）、`saveMeta`、`deleteRecordings`、`totalSize`。
- 錄製中的狀態（`CurrentRecording`：id、名稱、專案、開始時間、起始分頁 tabId、遮罩設定、編號、暫停中與否）存在 `chrome.storage.session`，service worker 休眠或重啟後可以讀回。
- 使用者偏好存在 `chrome.storage.local`：遮罩勾選、各網域上次填的專案名稱、計時點顯示方式（列表或路線）、已提醒過的容量級距。
- 錄製編號（NO. 0043）：本機錄製依序遞增，存在 `chrome.storage.local`；匯入的錄製沒有編號。
- 容量提醒：總容量每超過一個 100 MB 級距提醒一次；刪除後級距降回去，下次超過再提醒。
- 頁面之間的同步：資料變動時廣播（`chrome.runtime` 訊息或 `chrome.storage.onChanged`），side panel、管理頁即時更新。

## 檔案

`src/lib/storage/db.ts`、`state.ts`、`prefs.ts`、`events.ts`（變動廣播）及測試（用 `fake-indexeddb`）

## 完成條件

- 讀寫、依錄製刪除事件、總容量、容量級距都有測試。
- service worker 重啟後可以讀回錄製中的狀態。
- 在 side panel 刪除一段錄製，已開啟的管理頁會同步更新。

## 紀錄

2026-11-30 完成。

### 實際做法

- 全部從 `@/lib/storage` 引入（`index.ts`）。用 WXT 的 `browser`（`wxt/browser`），Vitest 裡自動換成 WXT 的 fake browser；IndexedDB 用 `fake-indexeddb`（devDependency，`^6.2.8`）。
- `db.ts`：資料庫 `steptrace` 版本 1，store `recordings`（`keyPath: "id"`）、`events`（自動遞增，索引名 `recordingId`）。寫法照參考實作的 `openDb`／`withTx`，差別是連線會快取（`onversionchange` 時自動關閉，下次再開），每個 transaction 等 `oncomplete` 才回傳，確保資料已寫入。
- `state.ts`：錄製中的狀態存在 `chrome.storage.session` 的 `steptrace:current-recording`。
- `prefs.ts`：每個偏好一個 key（`steptrace:pref:<名稱>`），存在 `chrome.storage.local`，沒存過用 `DEFAULT_PREFS`。
- `events.ts`：錄製清單的變動廣播。每次存檔、匯入、刪除後，在 `chrome.storage.session` 寫一筆 `steptrace:recordings-change`（`{ kind, ids, at, nonce }`），各頁面用 `storage.onChanged` 收到。選這個做法而不是 `runtime.sendMessage` 的原因：`onChanged` 會送到所有擴充功能頁面和 service worker（包含寫入的那一頁自己），沒有接收者時也不會拋錯；`nonce` 確保連續兩次相同的變動也會各觸發一次。
- `types.ts` 只做新增：`CurrentRecording` 加 `tabId`、`maskInputs`、`number`、`paused`（必填）；`RecordingMeta` 加 `number?`（停止時從 `CurrentRecording.number` 寫入，匯入的沒有；號碼布元件 `Bib` 的 `number` 就讀這個）。

### 對外提供的 API（`@/lib/storage`）

**IndexedDB**

| 函式 | 說明 |
|---|---|
| `appendEvents(recordingId, events)` | 把一批事件接在後面（空陣列不寫）。**不廣播** |
| `readEvents(recordingId)` | 依寫入順序讀出事件 |
| `countEvents(recordingId)` | 事件數 |
| `readMetas()` | 所有中繼資料，依 `startedAt` 由新到舊（相同時依 id） |
| `readMeta(id)` | 一段的中繼資料，沒有時 `undefined` |
| `saveMeta(meta)` | 新增或覆蓋中繼資料，並廣播 `saved` |
| `saveRecording(meta, events)` | 中繼資料和事件在同一個 transaction 寫入（匯入用），並廣播 `saved` |
| `deleteRecordings(ids)` | 刪除中繼資料和事件；**錄製中的那段會被略過**；刪除後同步已提醒的容量級距；廣播 `deleted`；回傳實際刪掉的 id |
| `totalSize()`、`sumSize(metas)` | 總容量＝中繼資料 `size` 的總和（不含錄製中的那段） |
| `readSizeStatus()` | `{ totalSize, warn }`，side panel／管理頁顯示容量和提醒用 |
| `openDb()`、`closeDb()`、`sortMetas()`、常數 `DB_NAME`／`META_STORE`／`EVENT_STORE` | 低階用（測試、升級） |

**錄製中的狀態（`storage.session`）**

| 函式 | 說明 |
|---|---|
| `getCurrentRecording()` | 沒在錄製時回傳 `null` |
| `setCurrentRecording(current)` | 開始錄製時寫入 |
| `updateCurrentRecording(patch)` | 部分更新（例如 `{ paused: true }`）；沒在錄製時回傳 `null` |
| `clearCurrentRecording()` | 停止時清掉 |
| `onCurrentRecordingChanged(listener)` | 開始、暫停、繼續、停止都會通知；停止時收到 `null`。回傳取消訂閱函式 |

**偏好（`storage.local`）**：`Prefs = { maskInputs, projectByHost, markerView: "list" | "route", sizeWarnedLevel, nextNumber }`

| 函式 | 說明 |
|---|---|
| `getPrefs()`、`getPref(key)`、`setPref(key, value)`、`DEFAULT_PREFS` | 預設：遮罩勾選、`list`、級距 0、編號 1 |
| `onPrefsChanged(listener)` | 只送變動的偏好（`Partial<Prefs>`） |
| `getProjectForHost(host)`、`rememberProjectForHost(host, project)` | 網域含 port；名稱前後空白會去掉，空白不記 |
| `takeRecordingNumber()` | 回傳下一個編號並加一 |
| `sizeLevelOf(total)`、`shouldWarnSize(total, warnedLevel)` | 純函式，100 MB 一級 |
| `dismissSizeWarning(total)` | 使用者按「知道了」：把目前級距記成已提醒 |
| `syncSizeWarnedLevel(total)` | 容量降回去時把已提醒級距往下調（`deleteRecordings` 會自動呼叫） |

**廣播**：`onRecordingsChanged(listener)`（收到 `RecordingsChange { kind: "saved" | "deleted", ids, at, nonce }`，回傳取消訂閱函式）、`notifyRecordingsChanged(kind, ids)`（一般不用自己呼叫）、`onStorageKeyChanged`（在 `events.ts`，內部用）。

### 測試

`src/lib/storage/storage.test.ts`，27 個測試：事件讀寫與順序、不同錄製互不影響、中繼資料排序與覆蓋、`saveRecording`、依錄製刪除事件（含沒有中繼資料的事件、不刪錄製中的那段）、總容量、容量級距（提醒一次、按知道了、再超過一級、刪除後降級再提醒）、session 狀態讀寫與通知、模組重新載入（模擬 service worker 重啟）後讀回狀態和事件、偏好預設值與讀寫、網域專案名稱、編號遞增、「刪除一段 → 已訂閱的管理頁收到通知並讀到新清單」、`appendEvents` 不廣播。`npm run typecheck`、`npm run test`（全部 97 個）、`npm run lint` 都通過。

### 和計畫不同的地方

- 多了 `index.ts`、`readMeta`、`countEvents`、`saveRecording`、`readSizeStatus`、`updateCurrentRecording`、各訂閱函式，以及 `RecordingMeta.number`。
- 容量提醒照參考實作：「要不要提醒」是 `級距 > 已提醒級距`，按「知道了」才記成已提醒（不是寫入時自動記）。
- `deleteRecordings` 會略過錄製中的那段（參考實作是在頁面的 `remove` 裡過濾，這裡放進存取層）。
- `appendEvents` 不廣播（錄製中每秒寫一次，清單不需要跟著更新）。

### 留下的問題（要等任務 04 以後才能確認）

- **真的 service worker 休眠／重啟後讀回狀態**：單元測試只模擬「模組重新載入」，`chrome.storage.session` 在真的 Chrome 裡跨 service worker 重啟保留、瀏覽器關掉清空，要在任務 04 用 `chrome://serviceworker-internals` 停掉再確認。
- **跨頁同步**：fake browser 的 `storage.onChanged` 是同一個 JS 環境裡的觸發；side panel 刪除 → 已開的管理頁更新，要等任務 09／11 在真的 Chrome 裡確認。
- **content script 讀不到 `storage.session`**（預設存取層級是 trusted contexts），也不能直接寫擴充功能的 IndexedDB。content script 要的狀態（是否錄製中、遮罩設定、暫停）由 service worker 透過訊息給（任務 04／05）。
- `takeRecordingNumber`、`updateCurrentRecording` 是「讀再寫」，不是原子操作，只能由 service worker 一個地方呼叫。
- 回放「錄製中的那一段」時，因為 `appendEvents` 不廣播，回放頁要的新事件由任務 04／10 決定怎麼拿（例如 `pause` 後再 `readEvents`）。
- 實際寫入量大時（長時間錄製）IndexedDB 的效能、`unlimitedStorage` 下的配額，要在任務 13 驗收時看。
