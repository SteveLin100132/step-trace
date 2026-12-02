# 19 依網域顯示錄製

- 相依：03、09、11、14、16（共用檔案等 16 的「專案名稱單獨設定」完成後再改）
- 參考：`docs/requirements.mdx`「已確認的決定 › 依網域顯示錄製」（2026-12-01 使用者確認的示意：side panel 標題下方的「這個網域 | 全部」頁籤與空狀態、小選單底部、全部錄製的網域篩選；功能欄改成網域欄）

## 目標

各處依目前分頁的網域呈現對應的錄製，不同網站的錄製不會混在一起；全部錄製仍能看全部。

## 範圍

- **資料**：`RecordingMeta` 新增 `host`（開始錄製時的網域，含 port）；存檔時由 service worker 寫入；舊錄製與匯入錄製從錄製檔第一個頁面網址補上（讀一次事件後回寫，和 `fingerprint`／`preview` 補寫的做法一致）；都沒有時為未知網域。
- **功能判斷**：純函式區分「網頁送的功能」與「以網域代替的預設值」（feature 等於該頁網域時不算）；`RecordingMeta` 新增真正的功能清單（或改寫 `features` 的計算，二選一，寫進紀錄；匯出的錄製檔格式不變）。
- **side panel**：最近的錄製加「這個網域 N | 全部 N」頁籤（記住選擇）、目前分頁換網域即時更新、「全部」時每列顯示網域、空狀態。
- **工具列小選單**：底部「這個網域最近」、管理全部錄製右側「這個網域 N · 全部 N」。
- **全部錄製**：網域篩選（含段數、✕ 清除、結果列「顯示 N / 全部 N 段 · 看全部網域」）；`openManager` 可帶入網域，從 side panel／小選單／膠囊打開時自動帶入，已開著時也換；表格「功能」欄改「網域」欄，真正的功能以小字放名稱下方；功能篩選只列真正的功能，沒有時隱藏。
- 摘要計時板不受篩選影響。

## 完成條件

- 在 A 網域錄、換到 B 網域：side panel 預設看不到 A 的錄製、空狀態可切到全部；回到 A 又看得到。
- 從 B 網域的小選單打開全部錄製，網域篩選是 B；已開著的視窗從 A 的 side panel 打開時換成 A。
- 舊錄製、匯入的錄製都有網域；參考實作格式（沒有 url）的匯入檔歸為未知網域或依 Meta 補上。
- 一般網站的錄製不出現「功能」篩選；wireframe 送了 feature 的錄製可以依功能篩，功能顯示在名稱下方。

## 紀錄

### 實作（2026-12-01）

**資料**

- `RecordingMeta` 新增兩個選填欄位（`src/lib/recording/types.ts`）：`host`（開始錄製時的網域，含 port；空字串＝未知網域）與 `pageFeatures`（網頁真正送的功能）。**功能判斷選「新增欄位」**：`features` 和 `summarize` 都不改（仍和參考實作的計算相同，`summarize.test.ts` 比對參考實作的測試照舊），畫面與篩選改用 `pageFeatures`。錄製檔格式不變。
- 純函式 `src/lib/recording/domain.ts`：
  - `recordingHostOf(events)`：沿用任務 18 的 `startHostOf`（第一筆 Meta 的 `href`，沒有就第一筆 `page.url`），中途換網域仍是起始網域。
  - `pageFeaturesOf(events)`：每個帶 `feature` 的自訂事件（`recording-start` 除外，同 `summarize`）判斷所在頁面的網域（事件自己的 `url`，沒有就用前面最近一個 Meta／page 網址），`feature` 等於那個網域的不算（`isHostFeature`）。參考實作的錄製檔 page 沒有 url，用 Meta 的網域判斷，wireframe 的 `leave` 等照算。
  - `domainInfoOf`、`needsDomainInfo`、`hostLabel`（空字串顯示「未知網域」）。
- 寫入：service worker 存檔（`recorder.ts`）與匯入（`importedMetaOf`）都 `...domainInfoOf(events)`。
- 補寫（`src/lib/storage/domain.ts`）：`@/lib/storage` 匯出的 `readMetas` 改成先 `ensureDomainInfo`：缺欄位的讀一次事件算出、在同一個 transaction 讀出再寫回（只補這兩個欄位），不廣播（同 `preview` 補寫）；推不出網域的寫空字串，之後不會重算。`db.ts` 的 `readMetas` 不變（`totalSize` 等內部用）。所有頁面都經過這裡，所以 side panel／小選單第一次打開就有網域。
- 偏好新增 `recentScope: "host" | "all"`（預設 `"host"`，`prefs.ts` 只新增型別與預設值；任務 16 的專案名稱段落已完成後才改）。

**全部錄製**（`src/entrypoints/manager/recordings/`）

- 路由 `#/recordings?host=<網域>`（`src/lib/manager/route.ts`）；`host=` 空值＝打開的地方沒有網域（chrome:// 等），網域篩選換回全部。`RecordingsPage` 收到（`App` 傳 `incomingHost`）就用函式更新把 `filters.host` 換掉（搜尋與其他篩選不變），再 `navigate(#/recordings, replace)`，所以之後直接切路由（回放「← 全部錄製」）不改篩選，下次從外面打開也一定有 hashchange。
- `openManager` 不用改簽名，呼叫端傳 `{ name: "recordings", host }`：side panel「管理全部錄製」與標題列「全部錄製」、小選單待命與錄製中的「管理全部錄製」、膠囊「開啟步跡」（`location.host`）。目前分頁的網域用新的 `tabHostOf(url)`（只有 http/https 有網域）。
- `model.ts`：`Filters.host`（`ALL`／網域／`UNKNOWN_HOST`），`normalizeFilters` 補舊 sessionStorage 沒有的 host；`hostOptions`（段數多的在前、未知網域最後、選著的保留）；`filterOptions` 改用 `pageFeatures`，多回傳 `showFeature`；**功能、角色選項依網域篩選後的錄製計算**（一般網站的網域就沒有功能篩選；決定寫在這裡）；`resultCountText`。段數與選項含錄製中的那段（它的 host、功能從目前的 timeline 推）。
- 介面：工具列多「網域」篩選（Globe 圖示，選著時 `navy-soft` 底、海軍藍字與框，右邊接 ✕ `清除網域篩選（…）`）；篩選中顯示結果列「顯示 N / 全部 N 段 · 看全部網域」（數字 `role=status`）；「功能」篩選只有 `showFeature` 時顯示。
- 表格：「功能」欄改「網域」欄（寬度維持原本的 128px，長的截斷、滑過看全文；試過 148px 會把操作情境欄擠窄，任務 11 e2e 的「rrweb 2.1.0」標記被擠到看不見，所以改回 128）；網頁送的功能以「功能 leave、approval」小字放名稱下方；拉窄時下方小字改成「網域 · 角色」。
- 摘要計時板仍用全部 metas，不受篩選影響。

**side panel**（`Library.tsx`、`App.tsx`、`TabBar.tsx`；沒動 `IdleForm`）

- 標題列維持「最近的錄製」＋回放方式切換；數量說明改成只顯示總容量（段數改在頁籤上）。
- 標題下方 `role=tablist`「這個網域 N」「全部 N」：選中 `aria-selected`、海軍藍粗體＋2px 底線，roving tabindex，左右鍵／Home／End 切換並聚焦（`nextTabOnKey`）；`role=tabpanel` 以 `aria-labelledby` 指回頁籤。選擇存在偏好 `recentScope`（各 side panel 同步，樂觀更新同 `useReplayMode`）。
- 「這個網域」用 `recentViewOf(metas, host, scope)`；分頁換網址時 `useActiveTab` 更新，清單即時換。「全部」時 `RecordingRow` 新增的 `host` prop 在小字最後顯示網域（`text-navy`）。
- 空狀態：「這個網域還沒有錄製」、「在 <網域> 錄的會列在這裡。其他網域共有 N 段。」、「看全部錄製 →」（切到全部並把焦點移到「全部」頁籤）。目前分頁沒有網域時標題是「目前分頁沒有網域」。全部都沒有錄製時維持原本的「還沒有存好的錄製。」。

**小選單**（`popup/App.tsx`、`Menu.tsx`；沒動 `PopupIdle`）

- 底部「這個網域最近：<名稱> · <日期>」，沒有時「這個網域還沒有錄製」（目前分頁沒有網域時「目前分頁沒有網域」），右邊總容量照舊是全部。
- 「管理全部錄製」右側「這個網域 N · 全部 N」。

### 測試

- 單元測試 487 個全過（新增 21 個）：`src/lib/recording/domain.test.ts`（網域推得、Meta／page.url／未知、跨網域、功能判斷含參考實作 fixtures 與混合情況）、`src/lib/storage/domain.test.ts`（補寫並回寫、第二次不讀事件、未知網域不重算、已有欄位不讀事件）、`src/lib/ui/domain.test.ts`（`tabHostOf`、`isOfHost`、頁籤的段數與清單、換網域、`normalizeRecentScope`、左右鍵）、`model.test.ts`（網域篩選、未知網域、選項、`showFeature`、`normalizeFilters`、結果列）、`transfer.test.ts`（匯入的 host／pageFeatures，含沒有 Meta 的參考檔）、`manager.test.ts`（路由帶 host）。
- `npm run build`、`typecheck`、`test`、`lint` 都通過。
- headless Chrome（`--use-mock-keychain --password-store=basic`）：`/Users/trendlink/Library/Application Support/Claude/side-session-notes/local_730b104e-aaf1-43fb-a3d7-ebb53ba949ba/19-domain-e2e.mjs`，**17/17**，結果 `/Users/trendlink/Library/Application Support/Claude/side-session-notes/local_730b104e-aaf1-43fb-a3d7-ebb53ba949ba/19-screens/19-domain-result.json`。流程：IndexedDB 放一段舊格式錄製（沒有 host）→ 在 A（`localhost:8779`）真的錄一段 → 換到 B（`127.0.0.1:8779`）看 side panel → 看全部錄製 → 重新載入記住頁籤、左鍵切回 → 回到 A → B 的小選單 → 小選單打開全部錄製（B）→ 匯入參考檔與沒有 Meta 的參考檔 → 搜尋「申請」後從 A 的 side panel 打開（同一個視窗換成 A、搜尋保留）→ 網域選單 → 選 `localhost:5173`（wireframe 參考檔）依功能篩 → 看全部網域、表格網域欄 → ✕ 鍵盤清除 → 在 B 再錄一段，膠囊「開啟步跡」帶入 B → A 的小選單。
- 回歸：任務 11 的 `11-recordings-e2e.mjs` 22 項全過（`rrweb-player` 的 `insertBefore` console 訊息是回放既有的，那支腳本本來就不算錯誤）；任務 14 的 `14-popup-e2e.mjs` 結果中「管理全部錄製」的提示與底部文字已是新的「這個網域 0 · 全部 0」「這個網域還沒有錄製」（那支腳本只輸出結果，沒有判斷）。

截圖（`/Users/trendlink/Library/Application Support/Claude/side-session-notes/local_730b104e-aaf1-43fb-a3d7-ebb53ba949ba/19-screens/`）：

- side panel：`19-sidepanel-1-empty.png`（B 網域，這個網域 0 的空狀態）、`19-sidepanel-2-all.png`（全部頁籤，每列藍色網域）、`19-sidepanel-3-host-A.png`（回到 A）
- 小選單：`19-popup-1-B.png`（整個小選單）、`19-popup-1-B-footer.png`（B 的底部）、`19-popup-2-A-footer.png`（A 的底部「這個網域最近：…」）
- 全部錄製：`19-manager-1-domain-A.png`（從 A 打開，網域篩選 A、沒有功能篩選、結果列）、`19-manager-2-domain-menu.png`（網域選單與段數、未知網域）、`19-manager-3-features.png`（wireframe 的錄製依功能篩，功能在名稱下方）、`19-manager-4-table.png`（全部網域，網域欄、未知網域）

### 留下的問題

- **真的 side panel／小選單／小視窗**：headless 用一般分頁開 `sidepanel.html`、`popup.html?tabId=` 驗證；真的 side panel 切分頁的即時更新、小選單寬度、已開著的小視窗被帶到前面並換篩選，要手動看（`docs/acceptance.mdx` 第 9c 節）。
- **補寫的速度**：舊錄製第一次讀清單時每段讀一次事件（之後不會再讀）。錄製很多、很大時第一次打開可能慢一下；所有頁面同時打開時可能重複補寫（結果相同、不會壞資料）。
- **目前分頁沒有網域**（chrome:// 等）：「這個網域」頁籤是 0，空狀態標題改成「目前分頁沒有網域」；小選單底部同；從那裡打開全部錄製時網域篩選換回全部。需求沒寫這種情況，是這次的判斷。
- **功能、角色選項跟著網域**：網域篩選中只列那個網域的功能與角色；需求只說「只列真正的功能、沒有時隱藏」，這裡把範圍限縮在目前網域，讓一般網站的網域不出現功能篩選。
- **side panel 標題旁的數量說明**：原本「N 段 · 容量」改成只有容量（段數已在頁籤上），如果要保留段數再說。
- 「未知網域」的錄製只會出現在「全部」頁籤與全部錄製的「未知網域」篩選，不屬於任何分頁的「這個網域」。
