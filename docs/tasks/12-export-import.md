# 12 匯出與匯入

- 相依：02、03
- 參考：`docs/requirements.mdx`「6. 匯出」「7. 匯入」、參考實作 `recorder.ts` 的 `download`、`exportZip`、`importFiles`

## 目標

單段下載 JSON、多段打包 zip、一次匯入多個 JSON 或 zip，行為和參考實作一致。

## 範圍

- 匯出：
  - 單段：`fileNameOf(meta)`，內容是事件陣列。
  - 多段：fflate 只在匯出時動態載入，zip 內同名檔案加 `-2`、`-3`；檔名用 `zipFileName`。
  - 下載用 `chrome.downloads` 或 `<a download>`（擇一，建議 `<a download>` 以免多要權限）。
- 匯入：
  - 選檔或拖曳，一次多個 JSON 或 zip；解 zip 時略過 `__MACOSX/`，zip 裡沒有 JSON 時列為錯誤。
  - `parseRecordingFile` 檢查格式，不符合的列為錯誤。
  - 指紋（開始錄製時間＋名稱）判斷重複；舊資料沒有指紋時補上。
  - rrweb 版本不同仍加入，但列在摘要裡。
  - 名稱取 `recording-start` 的 `name`，沒有就用檔名；專案取 `project`，沒有就填「匯入」。
  - 匯入的錄製標示「匯入」，沒有編號。
- 匯入結果摘要：全部成功時短暫顯示「已加入 N 段」；有錯誤、重複或版本不同時顯示一行摘要，點開列出檔案與原因。
- 匯出與匯入的邏輯放在 `src/lib/`，side panel 和管理頁共用。

## 檔案

`src/lib/transfer/export.ts`、`import.ts` 及測試

## 完成條件

- 同一個檔案匯入兩次，第二次判斷為重複。
- 參考實作匯出的 JSON 和 zip 可以匯入步跡；步跡匯出的檔案可以匯入參考實作，兩邊都能回放。
- 壞檔、空陣列、沒有完整快照、不是 JSON、zip 解不開，都有正確的錯誤訊息。

## 紀錄

2026-11-30 完成（只做邏輯層；按鈕、拖曳區、結果摘要的畫面由任務 09、11 接上）。

### 實際做法

- 程式在 `src/lib/transfer/`：`export.ts`、`import.ts`、`index.ts`（全部從 `@/lib/transfer` 引入）、`transfer.test.ts`。
- 匯出：JSON 內容就是 `readEvents(meta.id)` 的事件陣列（和參考實作的 `download` 相同），檔名 `fileNameOf(meta)`。zip 每段一個 JSON，檔名先過 `uniqueFileNames`（同名加 `-2`、`-3`），zip 檔名 `zipFileName(metas, now)`，`zipSync(files, { level: 6 })` 和參考實作相同。
- fflate 只在 `exportZip` 和匯入 zip 時用 `await import("fflate")` 載入。
- 下載用 `<a download>` ＋ `URL.createObjectURL`，10 秒後 `revokeObjectURL`（參考實作的 `saveBlob`），manifest 不加 downloads 權限。
- 匯入流程照參考實作的 `importFiles`：先把所有檔案攤平成要解析的錄製檔（zip 用 `unzipSync`，只取 `.json`、略過 `__MACOSX/`，子資料夾取最後一段當檔名）→ 讀清單的指紋（舊資料沒有 `fingerprint` 時讀事件算出來並 `saveMeta` 補上）→ 每個檔案 `parseRecordingFile` → 指紋重複就略過（同一次匯入裡的重複也算）→ rrweb 版本和 `RRWEB_VERSION` 不同時列進 `versionMismatch`，仍然加入 → `saveRecording(meta, events)` 一次寫入（同一個 transaction，會廣播 `saved`）。
- 匯入的中繼資料（`importedMetaOf`）：`id` 是 `import-<uuid>`；名稱取 `recording-start.name`，沒有就用檔名去掉 `.json`；專案取 `recording-start.project`，沒有就是 `IMPORTED_PROJECT`（「匯入」）；`startedAt` 是第一筆不是接續的 `recording-start`（沒有就第一個事件）；`stoppedAt` 是最後一個事件；功能、角色、長度、大小用 `summarize`；`source: "imported"`、`fingerprint`；沒有 `number`。

### API（給任務 09、11）

```ts
import { downloadBlob, exportJson, exportZip, importFiles } from "@/lib/transfer";

// 單段下載
const { blob, fileName } = await exportJson(meta);
downloadBlob(blob, fileName);

// 多段打包（metas 不能是空陣列，否則丟出「沒有選擇要匯出的錄製。」）
const zip = await exportZip(selectedMetas); // 第二個參數 now 預設 new Date()，測試用
downloadBlob(zip.blob, zip.fileName);

// 匯入：<input type="file" multiple accept=".json,.zip,application/json,application/zip"> 的 files，
// 或拖曳的 event.dataTransfer.files（FileList、File[] 都可以）
const summary = await importFiles(files);
```

- `exportJson(meta: RecordingMeta): Promise<{ blob, fileName }>`
- `exportZip(metas: readonly RecordingMeta[], now?: Date): Promise<{ blob, fileName }>`
- `downloadBlob(blob, fileName): void`：要有 `document`（side panel、管理頁可以，service worker 不行）。
- `importFiles(files: Iterable<File> | ArrayLike<File>): Promise<ImportSummary>`：不會丟出錯誤，每個檔案的問題都在摘要裡。寫入後 `saveRecording` 已經廣播，頁面靠原本的 `onRecordingsChanged` 重新 `readMetas()` 即可，不用自己刷新。
- `ImportSummary`（`@/lib/recording`）：`added`（加入的錄製名稱）、`duplicates`（略過的檔名）、`errors`（`{ fileName, reason }`）、`versionMismatch`（`{ fileName, rrwebVersion }`）。zip 裡的檔案，`fileName` 是 `<zip 檔名> › <JSON 檔名>`。
- 摘要的顯示規則（任務 09、11 做）：`errors`、`duplicates`、`versionMismatch` 都是空的時短暫顯示「已加入 N 段」（N＝`added.length`）；否則顯示一行摘要，點開列出檔案與原因。
- 錯誤訊息：`parseRecordingFile` 的三句（不是 JSON、不是事件陣列、沒有完整快照）＋ `ZIP_BROKEN`「沒辦法解壓縮這個 zip。」、`ZIP_EMPTY`「zip 裡沒有 JSON 檔。」、`READ_FAILED`「讀取失敗。」，以及「寫入失敗，可能是儲存空間不足。」。
- `importedMetaOf(parsed, baseName, id?)` 也有匯出，一般用不到。

### 測試

`src/lib/transfer/transfer.test.ts`，20 個：JSON 內容與檔名、zip 內容與同名加 `-2`、單一／多個專案的 zip 檔名、空選擇、`downloadBlob`；匯入的名稱／專案／匯入標示／沒有編號／事件完整／廣播、同檔匯入兩次是重複、同一次選兩個相同檔、舊資料補指紋、接續錄製的開始時間、版本不同仍加入、沒有 `recording-start`（檔名當名稱、專案「匯入」）、壞檔／空陣列／不是陣列／事件型別錯／沒有完整快照／不是 JSON、zip 解不開、zip 沒有 JSON（只有 `__MACOSX/`）、檔案讀不出來、zip 子資料夾與 `__MACOSX/`、`FileList` 形式。

互通（測試裡照參考實作 `exportZip`／`importFiles` 的寫法做讀寫，解析和指紋用 `__fixtures__/reference.ts` 的函式）：
- 參考格式的 JSON 和 zip（含同名序號）→ 步跡匯入，事件不變，指紋和參考實作算的相同。
- 步跡匯出的 JSON 和 zip → 參考實作的方式讀回，事件不變、指紋相同（所以兩邊判斷重複的結果一致）。
- 步跡匯出 zip 再匯入步跡 → 重複。

`npm run build`、`npm run typecheck`、`npm run test`（全部 205 個）、`npm run lint` 都通過。

### 和參考實作的差異

- 參考實作的檔名專案部分是整個專案共用的 `projectName`，步跡每段用自己的 `meta.project`；zip 有多個專案時用「多個專案」（`zipFileName`）。
- 參考實作匯入時先 `appendEvents` 再 `saveMeta`（兩個 transaction），步跡用 `saveRecording` 一次寫入，不會留下寫一半的錄製；寫入失敗（例如容量不足）列為錯誤，繼續處理下一個檔案。
- 參考實作匯入後呼叫 `refresh()`；步跡靠 `saveRecording` 的廣播。
- 匯入的錄製多了 `project`（取 `recording-start.project`，沒有就「匯入」）。
- `file.text()` 失敗時列為「讀取失敗。」（參考實作會整個中斷）。
- `exportZip([])` 丟出錯誤（參考實作直接 return）；畫面上沒有選擇時應該讓按鈕不能按。

### 留下的問題

- 「兩邊都能回放」只用事件陣列完全相同來驗證（回放用的就是這個陣列）；實際在參考實作的回放對話框和步跡回放頁播放，等任務 10、13 驗收時做。目前的參考格式檔是手寫的 fixture，拿到參考實作真正匯出的檔案時，放進 `__fixtures__` 加一組測試。
- 目前還沒有頁面引入 `@/lib/transfer`，所以 build 產物裡還看不到 fflate 被拆成獨立 chunk；任務 09、11 接上後確認 fflate 沒有進主 bundle。
- 匯入很大的 zip 時是全部解壓在記憶體裡（和參考實作相同），沒有進度顯示。
- 錄製中的那段不在清單裡，所以不會被匯出；指紋判斷也不包含錄製中的那段。
