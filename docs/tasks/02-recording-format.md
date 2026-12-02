# 02 錄製檔格式與共用函式

- 相依：01
- 參考：參考實作 `recorder.ts`（`summarize`、`startTimestampOf`、`fingerprintOf`、`toFileNamePart`、`toFileNameTime`、`parseRecordingFile`、`formatSize`、`formatDuration`）、`ReplayDialog.tsx`（`describeEvent`、`toMarkers`）

## 目標

把錄製檔格式和所有不依賴瀏覽器 API 的邏輯集中在 `src/lib/`，讓背景程式、content script、各頁面共用，並用單元測試確保和參考實作相容。

## 範圍

- 型別：`RecordingMeta`（多一個 `project` 欄位）、`CurrentRecording`、`ImportSummary`、`RecordingEventTag`、各自訂事件的 payload 型別。
- 常數：`RRWEB_VERSION = "2.2.2"`、`SIZE_WARNING_STEP = 100 MB`、自訂事件白名單、計時點的重要性階級（換頁與開始錄製／角色與情境／動作與重設）。
- 函式（行為與參考實作一致）：
  - `summarize(events)`：功能、角色、長度、大小。
  - `startTimestampOf(events)`、`fingerprintOf(events, name)`。
  - `fileNameOf(meta)`：`<專案>-<操作情境>-<停止時間 yyyyMMdd-HHmm>.json`，不能用的字元和空白換成 `-`，中文保留。
  - `zipFileName(metas, now)`：`<專案>-錄製-<時間>.zip`，多個專案時用「多個專案」。
  - `parseRecordingFile(text)`：非空陣列、每個元素有數字型別的 `type` 和 `timestamp`、要有完整快照；取出 `name`、`project`、`rrwebVersion`。錯誤訊息用參考實作的中文句子。
  - `describeEvent(data)`：事件清單和提示共用的文字；自動寫入的 `page` 支援 `url`、`title`。
  - `toMarkers(events)`：列表模式用；功能和頁面都沒變的重複 `page` 不列，連續的「重新載入後繼續錄製」只留第一筆。
  - `toRoute(events)`：路線模式用；換頁是車站，其他事件掛在所屬車站下。
  - `formatSize`、`formatDuration`、`formatOffset`。

## 檔案

`src/lib/recording/types.ts`、`constants.ts`、`summarize.ts`、`filename.ts`、`parse.ts`、`markers.ts`、`format.ts`，以及對應的 `*.test.ts`

## 完成條件

- 用參考實作匯出的錄製檔當測試資料（放 `src/lib/recording/__fixtures__/`），`parseRecordingFile`、`fingerprintOf`、`summarize` 的結果和參考實作一致。
- 檔名規則、格式檢查的各種錯誤、zip 檔名都有測試。
- `toMarkers`、`toRoute` 對換頁、換網域、重複 `page`、接續錄製都有測試。

## 紀錄

2026-11-30 完成。

### 實際做法

- 檔案都在 `src/lib/recording/`，從 `@/lib/recording` 一次引入（`index.ts`）。全部是純函式，不用 `chrome.*`、IndexedDB、DOM；只用到 `TextEncoder` 和 `URL`（service worker 和 Node 都有）。rrweb 只 `import type { eventWithTime }`，不會打包進 rrweb 本體。
  - `types.ts`：`RecordingMeta`（多 `project`）、`CurrentRecording`（也多 `project`）、`ImportSummary`、`ImportedRecording`（多 `project`）、`RecordingEventTag`、各 tag 的 payload 型別（`RecordingEventPayloads`）、讀檔用的 `CustomEventData`、`MarkLevel`。
  - `constants.ts`：`RRWEB_VERSION`、`SIZE_WARNING_STEP`、`RECORDING_EVENT_TAGS`、橋接白名單 `BRIDGE_EVENT_TAGS`、`BRIDGE_PAYLOAD_LIMIT`（10 KB）、`BRIDGE_SOURCE`、`MARK_LEVELS`（1＝換頁與開始錄製、2＝角色與情境、3＝動作與重設；`recording-stop` 也算 1）、`IMPORTED_PROJECT`（「匯入」）、`MULTIPLE_PROJECTS`、`NOT_RECORDED`。
  - `summarize.ts`：`summarize`、`startTimestampOf`、`fingerprintOf`，另外有 `customDataOf`（取出 type 5 的 `{ tag, payload }`）和 `jsonSizeOf`。
  - `filename.ts`：`toFileNamePart`、`toFileNameTime`、`fileNameOf`、`zipFileName(metas, now)`，另外有 `uniqueFileNames`（zip 裡同名加 `-2`、`-3`，給任務 12 用）。
  - `parse.ts`：`parseRecordingFile`，多取出 `project`。
  - `markers.ts`：`describeEvent`、`toMarkers`、`toRoute`。
  - `format.ts`：`formatSize`、`formatDuration`、`formatOffset`，另外有 `formatClock`（`00:21`、超過一小時 `1:02:03`）和 `formatGap`（`+0:21`），對應畫面稿的計時點時間和間隔。
- `Marker` 除了參考實作的 `offset`、`text`，多了 `tag`、`level`，`page` 還有 `url`、`host`、`path`（從網址拆出，畫面稿的小字路徑用）。
- `toRoute` 回傳 `{ before, stations, hosts }`：
  - 每個不重複的 `page` 是一個車站（`title`、`feature`、`role`、`denied`、`url`、`host`、`path`），其他事件依序放進最近一站的 `events`。第一站之前的事件放 `before`（例如沒有 `page` 的錄製檔）。`hosts` 是經過的網域，給「4 頁 · 2 個網域」這類摘要用。
  - 換頁時會先寫一筆接續的 `recording-start` 再寫 `page`。後面接著新車站的「重新載入後繼續錄製」屬於換頁本身，不放進上一站；同一頁重新整理（後面接相同的 `page`）才放進這一站。連續的「重新載入」只留第一筆。
- 測試資料（`__fixtures__/`，說明在該資料夾的 README）：依參考實作的寫法手寫 4 個錄製檔：參考實作一次錄完、參考實作接續錄製（重新整理兩次後換頁、重複 `page`、舊版 rrweb）、沒有 `recording-start` 的 rrweb 檔、擴充功能跨網域。`__fixtures__/reference.ts` 是參考實作函式的原樣副本（只改型別），測試把兩邊的結果放在一起比對。
- 測試 57 個（5 個檔案），全部通過；`npm run typecheck`、`npm run test`（含其他任務的測試共 59 個）、`npm run lint` 都通過。

### 和參考實作行為不同的地方

- `fileNameOf(meta)` 的專案取 `meta.project`，而且專案名稱也會換掉不能用的字元（參考實作的專案名稱是程式寫死的，不用換）。例如 `localhost:5173` 會變成 `localhost-5173`。
- `describeEvent` 的 `page`：沒有 `page` 時依序改用 `title`、網址路徑；沒有 `role` 時顯示「未記錄」，參考實作會顯示 `undefined`。參考實作的錄製檔一定有這兩個欄位，所以文字完全一樣（有測試比對）。
- 判斷重複 `page` 時，除了功能和頁面，也比對 `url`。參考實作的錄製檔沒有 `url`，結果不變；擴充功能裡同名但網址不同的頁面（例如 SPA 沒改標題）會算換頁。
- `toMarkers` 只合併連續的「重新載入後繼續錄製」。參考實作會合併任何文字相同的連續計時點，所以連按兩次同一個模擬動作只會列一次，同名不同網址的兩頁也會被合併；這裡都照實列出。四個測試檔案的結果和參考實作相同。
- `startTimestampOf([])` 回傳 `undefined`，參考實作會拋錯；`fingerprintOf` 對空陣列本來就不會呼叫它，結果相同。

### 和計畫不同的地方

- 多了 `index.ts`、`__fixtures__/index.ts`、`__fixtures__/reference.ts`、`__fixtures__/README.md`，以及 `uniqueFileNames`、`formatClock`、`formatGap`、`customDataOf`、`jsonSizeOf` 和橋接相關常數。
- 沒有參考實作真正匯出的檔案，測試資料是照參考實作的程式手寫的。

### 留下的問題

- 拿到參考實作真正匯出的錄製檔時，放進 `__fixtures__/` 再跑一次比對（任務 13 也會做雙向匯入）。
- ~~畫面稿的計時點文字和參考實作不同~~：已決定，見下方「後續決定」。
- 網頁透過橋接送 `page`、擴充功能又自動寫一筆 `page` 時，如果兩筆的 `feature` 或 `page` 不同，路線上會變成兩站。任務 05／06 決定寫入順序或是否合併。
- 橋接 payload 的欄位檢查（白名單、型別、10 KB）這次只放了常數，檢查函式留給任務 06。

### 後續決定（2026-11-30）

- 主 session 決定計時點文字改用畫面稿的寫法，只影響介面，錄製檔格式不變：`describeEvent` 改成「頁面：<page>」（不附角色，沒有權限時加「（沒有權限）」）、「情境：<label>」、「動作：<label>」；角色、重設不變。第一筆非接續的 `recording-start` 在列表列為「開始錄製」，路線模式不列（從第一站開始）。和參考實作比對的測試改成只比對列出的事件數量與時間位置（拿掉「開始錄製」後比對），不比對文字。測試共 58 個。
