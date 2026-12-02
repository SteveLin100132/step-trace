# 16 角色欄位與開始按鈕

- 相依：03、04、05、09、14
- 參考：`docs/requirements.mdx`「已確認的決定 › 角色欄位與開始按鈕」（2026-12-01 使用者確認的示意：可輸入的下拉選單、標籤最多 3 個加 +N、標籤可刪除、名稱沒填時按鈕停用並說明）

## 目標

讓使用者在開始錄製前自己填角色，錄製檔的角色不再都是「未記錄」；並讓開始錄製按鈕在沒填操作情境名稱時停用，清楚說明原因。

## 範圍

- **偏好**（`@/lib/storage`，只新增）：`rolesByHost: Record<host, string[]>`，最近用的在前，每個網域最多 20 個；API：讀取、記住（移到最前面）、刪除。
- **開始錄製**：`startRecording` 的選項多一個選填的 `role`；service worker 成功開始時才記住角色；`role` 放進錄製 session，傳給 content script。
- **content script**：
  - `recording-start` 的 payload 有填角色時加 `role`，接續錄製也帶。
  - 自動寫入的 `page`，`role` 預設用這個角色（沒填才是「未記錄」）；網頁透過橋接送的角色優先，之後同網域沿用網頁的值。
- **元件**：在 `src/components/steptrace/` 新增角色下拉選單元件（combobox，用 shadcn／Radix 的 Popover＋Command 或自行實作皆可，須符合 ARIA combobox 規範）與角色標籤列（最多 3 個、+N 展開／收合、× 刪除），只吃 props。
- **開始按鈕**：名稱沒填時 `aria-disabled`、灰色、仍可聚焦；下方 `aria-live` 說明文字；停用時點擊或 Enter 把焦點移回名稱欄位並短暫紅框。
- **side panel 與工具列小選單**：待命表單都加角色欄位與按鈕規則；小選單版面較窄，標籤列同樣最多 3 個。
- **畫面稿**：更新 `.impeccable/design/mockups/side-panel.html` 待命狀態（加角色欄位、按鈕停用狀態）。

## 檔案

`src/lib/storage/prefs.ts`、`src/lib/background/`（start 選項與 session）、`src/lib/content/`（recording-start 與 page 預設角色）、`src/components/steptrace/`、`src/entrypoints/sidepanel/`、`src/entrypoints/popup/`、`.impeccable/design/mockups/side-panel.html`

## 完成條件

- 第一次使用時選單只有說明；開始錄製後角色被記住，下次出現在選單和標籤。
- 標籤超過 3 個顯示 +N，可以展開、收合、刪除；刪除後選單同步。
- 填了角色錄一段（含換頁、換網域、重新整理），錄製檔的 `recording-start` 有 `role`，自動 `page` 的 `role` 是填的值；網頁送角色後以網頁的為準。
- 全部錄製頁的角色欄與篩選顯示這個角色。
- 名稱沒填時按鈕停用並顯示說明，鍵盤可聚焦，點擊會把焦點移回名稱欄位。

## 紀錄

2026-12-01 完成。下面的 `<筆記>` 指共用筆記資料夾 `/Users/trendlink/Library/Application Support/Claude/side-session-notes/local_730b104e-aaf1-43fb-a3d7-ebb53ba949ba`。

### 實際做法

- **偏好**（`src/lib/storage/prefs.ts`，只新增）：`rolesByHost: Record<host, string[]>`（預設 `{}`）、`MAX_ROLES_PER_HOST = 20`、`getRolesForHost(host)`、`rememberRoleForHost(host, role)`（去掉空白、移到最前面、超過 20 個移除最舊的）、`forgetRoleForHost(host, role)`（刪光時把網域整個移掉）、純函式 `withRoleFirst`。都從 `@/lib/storage` 匯出。
- **service worker**（`src/lib/background/`）：`StartOptions.role?`；`Recorder.start` 去掉空白後放進 `CurrentRecording.role`（沒填就沒有這個欄位），和專案名稱一樣**在成功開始之後**記到起始分頁的網域（名稱空白、分頁不能錄等失敗都不記）。`RecordingSession.role?` 由 `sessionOf` 帶給 content script（`record`／`continue`／`standby` 都有）；長連線協定只多一個選填欄位，舊的 content script 會忽略。
- **錄製格式型別**（`src/lib/recording/types.ts`）：`CurrentRecording.role?`、`RecordingStartPayload.role?`。驗證、匯入、`summarize` 不用改（`summarize` 本來就收 `role` 欄位）。
- **content script**（`src/lib/content/`）：`recording-start` 在 session 有角色時加 `role`（每次接續都帶）；`pagePayloadOf(snapshot, context, defaultRole)` 的 `role` 依序取「網頁在這個網域送過的值 → 使用者填的角色 → 未記錄」。網頁送的角色本來就以網域存在 `PageContextStore`，所以「網頁送了之後同網域沿用網頁的值、換到別的網域回到使用者填的」自然成立。
- **元件**（`src/components/steptrace/`，只吃 props）：
  - `RoleCombobox`：自行實作的 ARIA 1.2 combobox（`role="combobox"`、`aria-expanded`、`aria-controls` 指向 `role="listbox"`、`aria-autocomplete="list"`、`aria-activedescendant`、選項 `aria-selected`）。上下鍵頭尾循環、Enter 帶入、Esc 關閉；**選單開著時 Enter 不送出表單**，關著時 Enter 照常開始錄製。點輸入框或右邊箭頭打開。沒有記住的角色時只顯示說明（同時加進 `aria-describedby`）。
  - `RoleTags`：最多 3 個＋「+N」（`aria-expanded="false"`）展開／「收合」；點標籤帶入並把焦點移到欄位；× 有 `aria-label="刪除記住的角色「X」"`，刪除後焦點移到同位置的 ×（刪光時回到角色欄位）。
  - `RoleField`：「角色（選填）」標籤＋下拉選單＋標籤列＋說明，side panel 與小選單共用。
  - `StartButton`：`type=submit`；名稱空白時 `aria-disabled="true"`（灰色 `bg-line`／`text-3`，不用 `disabled`，仍可聚焦），下方 `aria-live="polite"` 說明。分頁不能錄、正在開始時仍用真的 `disabled`（和原本一樣）。
  - 選項篩選、上下鍵、+N 的邏輯在 `role-model.ts`（純函式），文案常數也在這裡。
- **hooks**（`src/lib/ui/hooks.ts`）：`useHostRoles(host)`（訂閱偏好、提供刪除）、`useNameGate(name)`（`ready`；`block(input)` 把焦點移回名稱欄位並紅框 1.2 秒，開始輸入就收掉）、`NAME_FLASH_CLASS`。
- **side panel `IdleForm`、小選單 `PopupIdle`**：名稱下面加角色欄位（預設空白，不帶上次的值），開始按鈕換成 `StartButton`；side panel 開始成功後清空名稱與角色。原本名稱空白時的錯誤訊息「請輸入操作情境名稱，清單和檔名都會用到。」與 `aria-invalid` 拿掉，改成按鈕下方的說明＋短暫紅框（紅框時名稱欄位有 `data-flash`，方便測試）。
- **畫面稿**：`.impeccable/design/mockups/side-panel.html` 待命狀態加角色欄位（3 個標籤＋「+2」）、停用的開始按鈕與說明；「沒填名稱」改成紅框＋說明；新增「角色選單」（篩選＋新角色選項、第一次使用的說明）。

### 測試

- 單元測試 350 個全過，新增的：`storage.test.ts`（記住、排序、20 個上限、刪除）、`recorder.test.ts`（role 進錄製狀態與 session、接續也帶、成功才記、失敗不記、沒填就沒有欄位）、`content.test.ts`（payload 預設角色、`recording-start.role`、換頁／換網域／重新整理每段都帶）、`bridge.test.ts`（網頁送的 `page`／`role` 優先、同網域沿用、別網域回到使用者填的）、`role.test.tsx`（選項篩選與新角色、上下鍵、+N／收合、ARIA 屬性、`aria-disabled` 而不是 `disabled`）。專案沒有 jsdom，元件的互動由 e2e 驗。
- `npm run build`、`typecheck`、`test`、`lint` 都通過。
- headless Chrome e2e：`<筆記>/16-role-e2e.mjs`，23/23 通過，結果在 `<筆記>/16-screens/16-e2e-result.json`。走過：第一次使用（選單只有說明）→ 名稱空白（`aria-disabled`、可聚焦、Enter 和點擊都把焦點移回名稱並紅框、不開始）→ 填名稱＋新角色「員工」開始 → 同網域換頁、網頁送 `role`（員工→主管）、換網域（localhost → 127.0.0.1）、重新整理 → 停止 → IndexedDB：5 段 `recording-start` 都有 `role: "員工"`；`page` 依序是 員工、員工、主管（網頁送的，同網域沿用）、員工（換網域）、員工（重新整理）；中繼資料角色 `["員工","主管"]` → 再開 side panel，選單和標籤出現「員工」→ 再錄 4 段到 5 個角色：3 個＋「+2」、展開、點標籤帶入、刪除「人資」（標籤與選單同步）、收合變「+1」；上下鍵循環、Enter 帶入 → 小選單：停用狀態、3 個＋「+1」、從小選單開始一段帶「外包」並記住 → 全部錄製頁的角色篩選有這些角色，依「員工」篩出 2 段。

### 截圖

在 `<筆記>/16-screens/`：

- side panel：`16-panel-first-use-menu.png`（第一次使用）、`16-panel-blank-blocked.png`（名稱空白、紅框）、`16-panel-ready.png`、`16-panel-remembered-menu.png`、`16-panel-tags-collapsed.png`、`16-panel-tags-expanded.png`、`16-panel-idle.png`
- 小選單：`16-popup-idle.png`、`16-popup-menu-open.png`
- 全部錄製頁：`16-recordings-role-filter.png`
- 畫面稿：`16-mockup-a.png`（待命）、`16-mockup-b.png`（沒填名稱）、`16-mockup-c.png`（角色選單）

### 留下的問題與要使用者手動確認的項目

- **角色記在起始分頁的網域**（和專案名稱一樣）。錄到一半換到別的網域，下次在那個網域開始時不會看到這個角色。
- e2e 是把 `sidepanel.html`、`popup.html?tabId=` 當一般分頁開，以下要在真正的 side panel 和工具列小選單確認：
  1. 小選單裡打開角色選單時，選單不會被小選單視窗切掉。
  2. 小選單裡角色選單開著時按 Esc：預期只關選單；Chrome 可能會直接關掉整個小選單，請確認能不能接受。
  3. 螢幕閱讀器（VoiceOver）念得到 combobox 的選項、「使用『…』（新角色）」、開始按鈕「已停用」與下方說明的變化。
  4. 停用的開始按鈕灰色外觀、名稱欄位紅框閃一下的感覺是否合適。
- **給任務 13（驗收）**：名稱空白時不再顯示「請輸入操作情境名稱，清單和檔名都會用到。」和 `aria-invalid`，改成按鈕停用＋說明＋紅框。舊的 e2e（`09-sidepanel-e2e.mjs` 的 `nameError`、`14-popup-e2e.mjs` 的 `emptyNameInvalid`／`emptyNameError`）結果會和以前不同。`docs/acceptance.mdx` 沒有改。

### 小選單高度調整（2026-12-01 追加）

Chrome 的 popup 最大 800×600，加了角色欄位後小選單待命狀態約 650px，出現捲軸。照使用者確認的做法調整，只動小選單的版面，side panel 外觀不變：

- **專案搬進號碼布色帶**：待命時色帶左邊顯示「專案：<名稱>」，取代「新的一段」，拿掉原本單獨的「專案」那一列。錄製中的色帶照舊只寫專案名稱。
- **角色說明收進「?」**：`RoleField` 新增 `compact`，標籤旁一個 28×28 的「?」按鈕（`aria-label="角色說明"`），hover 或聚焦時用 Tooltip 顯示說明；說明文字仍在 DOM（`sr-only`），角色欄位與「?」都用 `aria-describedby` 指到它。
- **遮罩改成一行**：「遮罩所有輸入（密碼一律遮罩）」，整列（28px 高）都可以點。
- **收緊間距**：名稱與角色輸入框 30px、選單每列 36px（`Menu.tsx` 的 `h-10` → `h-9`）、號碼布 `compact`（色帶較矮、編號 24px）、表單間距 8px、開始按鈕 `compact`（32px）。
- **點擊範圍**：角色標籤、×、「+N」外觀仍是 24px，`RoleTags compact` 用透明的 `::before` 往外擴 2px，點擊範圍 28px。
- **共用元件只新增 props**：`Bib`、`RoleCombobox`、`RoleTags`、`RoleField`、`StartButton` 都多一個 `compact`，預設外觀不變（side panel 沒有傳）。

量測：`<筆記>/16-popup-height.mjs`（300px 寬打開 `popup.html?tabId=`，量 `document.documentElement.scrollHeight`；視窗設成 200px 高，量到的才是內容高度）。條件：已記住 5 個角色（顯示 3 個＋「+2」）、名稱空白（有說明列）。

| 狀態 | 調整前 | 調整後 |
| --- | --- | --- |
| 待命（名稱空白、3 個標籤＋「+2」、底部列） | 650 | 520 |
| 錄製中 | 425 | 403 |
| 錄製中＋「正在錄製另一個分頁」提示 | 467 | 445 |

截圖在 `<筆記>/16-screens/`：調整前 `16-popup-before-idle.png`、`16-popup-before-recording*.png`；調整後 `16-popup-after-idle.png`、`16-popup-after-idle-tooltip.png`（聚焦「?」）、`16-popup-after-recording.png`、`16-popup-after-recording-other-tab.png`。數字在 `16-popup-after.json`。`16-role-e2e.mjs` 重跑 23/23 通過（side panel 的完整說明不變）。

留下的問題：

- 截圖裡 Tooltip 出現在「?」上方蓋住名稱欄位，是因為量測時視窗只有 200px 高；真的小選單下方有空間時會出現在下方，要在真的小選單確認。
- 捲軸樣式這次沒有改（主 session 另外確認設計）。
- `.impeccable/design/mockups/` 沒有小選單的畫面稿要更新；如果之後要補，以上面的截圖為準。

### 捲軸樣式（2026-12-01 追加）

規則見 `DESIGN.md`「捲軸（2026-12-01 確認）」與 `docs/requirements.mdx`「小選單高度與捲軸」。

做法：

- **可重用元件 `ScrollArea`**（`src/components/ui/scroll-area.tsx`）：外層 `relative flex-col`，裡面的 viewport（`.st-scroll`）撐滿並捲動，旁邊兩個 16px 漸層（`data-slot="scroll-fade-top"`／`"scroll-fade-bottom"`，有內容在上方／下方時 `data-visible`）。props：`viewportRef`（例如記住捲動位置）、`fadeColor`（預設 `var(--st-ground)`）、`fadeTopOffset`（漸層貼在固定表頭下面）。另外匯出 `useScrollEdges`、`useScrollActivity`、`SCROLL_IDLE_MS`（1000）。
- **出現與淡出**：滑鼠移入、捲動、鍵盤聚焦（最近一次操作是鍵盤；打開頁面時的自動聚焦、滑鼠點擊不算）時加 `data-scroll-active`，都停止後 1 秒拿掉。直接改 DOM 屬性，不重新渲染。
- **全域樣式**（`src/styles/steptrace.css` 的 `.st-scroll`）：
  - `::-webkit-scrollbar` 寬 10px（點擊範圍）、thumb `border: 3px solid transparent`＋`background-clip: padding-box`，可見 4px、全圓角；軌道透明、`margin: 6px 0`。
  - **實際生效的寫法**：Chrome 121 以後元素有標準的 `scrollbar-width`／`scrollbar-color` 時會忽略 `::-webkit-scrollbar`，而 4px／10px／6px／圓角只有 `::-webkit-scrollbar` 做得到，所以 Chrome 不設標準屬性（e2e 量到 `scrollbar-width: auto`，`CSS.supports("selector(::-webkit-scrollbar)")` 為 true）；標準屬性只放在 `@supports not selector(::-webkit-scrollbar)` 裡給其他瀏覽器。
  - 淡入淡出：thumb 用 `box-shadow: inset 0 0 0 10px`（顏色是 currentColor），捲動容器的 `color` 在透明與 `--st-line-hover` 之間 200ms 轉換，`.st-scroll-content` 把文字顏色設回 `--st-text`；滑過 `--st-text-3`、拖曳中 `--st-navy`。`prefers-reduced-motion` 時沒有轉換。
  - `scrollbar-gutter: stable`、`position: relative`（內容裡絕對定位的元素，例如 sr-only 的檔案輸入框，才不會撐高整頁）、`overscroll-behavior: contain`。
- **替換的捲動容器**（只改外框，內容不動）：
  - 小選單 `popup/App.tsx`：外層 `flex max-h-[600px] flex-col`，標題列與底部（最近一段）固定，中間 `ScrollArea`；內容右邊 padding 少 10px 補回捲軸空間，和標題列對齊。
  - side panel `sidepanel/App.tsx`：外層 `h-screen flex-col`，資訊列固定，下面 `ScrollArea`。
  - 全部錄製 `manager/App.tsx`：原本的 `h-screen overflow-y-auto` 換成 `ScrollArea`（`viewportRef` 接 `useScrollMemory`，回放後回到清單捲動位置還在），`fadeTopOffset={70}` 讓上方漸層在固定表頭（36px）＋日期組頭（34px）下面。
  - 回放計時點清單 `manager/replay/ReplayScreen.tsx`：`<aside>` 裡改成 `ScrollArea`。
  - 角色下拉選單的選項清單（最多約 7 列）沒有換。

驗證：`build`、`typecheck`、`test`（395 個）、`lint` 都通過；`16-role-e2e.mjs` 23/23，小選單高度不變（待命 520、錄製中 403／445）。headless Chrome：`<筆記>/16-scrollbar-e2e.mjs`，13/13 通過，結果在 `<筆記>/16-screens/16-scrollbar-result.json`。小選單壓到 400px、side panel 與全部錄製塞 40 段假資料、錄一段有 30 個計時點的錄製；檢查標題列／底部固定、整頁不捲（只有一條捲軸）、隱藏 → 捲動時出現 → 停止 1 秒後淡出、鍵盤聚焦時出現、頂端／中間／底部的漸層、內容不左右移動（gutter 10px）、回到清單捲動位置還在、減少動態時 `transition-duration: 0s`。注意：Playwright 的 headless 預設加 `--hide-scrollbars`，腳本把它拿掉才截得到捲軸。

截圖（`<筆記>/16-screens/`）：

- 小選單：`16-scroll-popup-1-hidden.png`（隱藏、只有下方漸層）、`16-scroll-popup-2-active-middle.png`（捲動中、上下漸層）、`16-scroll-popup-3-thumb-hover.png`（滑過色，局部）、`16-scroll-popup-4-bottom.png`（到底、只有上方漸層）
- side panel：`16-scroll-sidepanel-1-hidden.png`、`16-scroll-sidepanel-2-active-middle.png`
- 全部錄製：`16-scroll-recordings-1-hidden.png`、`16-scroll-recordings-2-active-middle.png`
- 回放計時點清單：`16-scroll-replay-checkpoints-active.png`、`16-scroll-replay-checkpoints-hidden.png`

留下的問題：

- 拖曳中的海軍藍（`:active`）headless 截不到，要手動確認。
- 真的 side panel／小選單在 macOS「捲軸：自動」設定下，Chrome 可能改用系統的浮動捲軸；`::-webkit-scrollbar` 設了寬度時 Chrome 會用自訂捲軸，預期一致，但要在真機確認。
- 角色下拉選單接近小選單底部打開時，選單會撐高捲動內容（在捲動區裡往下捲才看得到），內容不超出時沒有影響。

### 專案名稱單獨設定（2026-12-01）

規格見 `docs/requirements.mdx`「project 與 page 預設值 › 單獨設定（2026-12-01 追加）」。

做法：

- **偏好**（`src/lib/storage/prefs.ts`，只新增）：
  - `saveProjectForHost(host, value)`：不用開始錄製就儲存。去掉空白後是空的、或和網域相同＝恢復成網域（移除該網域的記錄）；**錄製中回傳 `{ ok: false, reason: "recording" }` 不寫入**。開始錄製時 service worker 仍用 `rememberProjectForHost`（那時已在錄製中，不走這裡）。
  - `forgetProjectForHost(host)`、`projectOf(map, host)`（顯示用：記住的值，沒有就是網域）、型別 `SaveProjectResult`。
- **hook**（`src/lib/ui/hooks.ts`）：`useHostProject(host)` 讀 `projectByHost` 偏好（`usePref`，兩邊即時同步），回傳 `project`、`custom`、`saved`（儲存後約 1.5 秒，`SAVED_FLASH_MS`）與 `save(value)`。
- **side panel `IdleForm`**：專案欄位顯示偏好的值；編輯中保留草稿，blur 或 Enter（Enter 不開始錄製、忽略輸入法組字）就儲存，然後改回顯示偏好的值（清空時就是網域）。標籤右側 `aria-live="polite"` 的「✓ 已儲存」；說明文字改成「預設是網域，改了就記在 <網域>，之後的錄製都用這個名稱。」，有自訂名稱時旁邊「恢復成網域」連結按鈕。拿掉原本「請輸入專案名稱。」的錯誤（空白＝網域）；開始錄製時用欄位目前的值，空白就用網域。錄製中狀態本來就沒有這個欄位（e2e 確認）。
- **小選單**：新元件 `ProjectBand`（`src/components/steptrace/ProjectBand.tsx`，只吃 props）放在號碼布色帶左邊：
  - 平常是按鈕「專案：…」（`aria-label="編輯專案名稱，目前 X"`），滑過或鍵盤聚焦時 `white/10` 底＋lucide `pencil`；右邊 `aria-live` 的「✓ 已儲存」。
  - 編輯中：輸入框 24px（色帶高度不變）、`bg-white/14`、`border-white/40`、白字、`caret-color: white`；聚焦 `bg-white/20`、`border-white/85`、3px 淡藍光暈。placeholder「<網域>（留空會用網域）」。右側「儲存」白底藍勾（`check`）、「取消」半透明框線（`x`），外觀 24px、點擊範圍用 `::before` 擴到 28px。Enter 儲存、Esc 取消（`preventDefault`＋`stopPropagation`），儲存或取消後焦點回到專案按鈕。
  - `PopupIdle` 編輯時把編號藏起來（`number={null}`），`Bib` 新增 `bandClassName`（讓輸入框撐滿、不被截斷）。錄製中的 `PopupRecording` 色帶照舊只顯示文字，不能點。
- **對比**（白字／海軍藍 `#1b4f9c`）：白字在 `white/14` 底上 5.63:1、在聚焦的 `white/20` 底上 4.86:1；「已儲存」白字直接在海軍藍上 7.94:1，都符合 AA。placeholder 用 95% 白：5.26:1／4.57:1（低於 95% 就會在聚焦底上低於 4.5:1），所以看起來和真的輸入很接近，要使用者手動確認能不能分辨。

測試：

- 單元測試 462 個全過，新增：`storage.test.ts`（儲存並去空白、清空／填網域＝恢復成網域且不動別的網域、錄製中不寫入而 `rememberProjectForHost` 照常、儲存後 `onPrefsChanged` 收到同一份偏好的變動＝兩邊同步）、`role.test.tsx`（`ProjectBand` 的 aria-label、`aria-live` 已儲存、編輯中的 placeholder 與儲存／取消按鈕）。
- `npm run build`、`typecheck`、`test`、`lint` 都通過；`16-role-e2e.mjs` 23/23、`16-scrollbar-e2e.mjs` 13/13（全部錄製已改成不畫上方漸層，`hideTopFade`，測試跟著改）。
- headless Chrome：`<筆記>/16-project-e2e.mjs`，16/16 通過，結果在 `<筆記>/16-screens/16-project-result.json`。涵蓋：平常／滑過；編輯中聚焦、帶目前值、編號收起、白字白游標與光暈、按鈕 28px 點擊範圍；空白 placeholder；Esc 與 ✕ 取消不存、焦點回按鈕；Enter 與儲存按鈕都會存、「✓ 已儲存」1.5 秒後消失、side panel 即時同步；side panel Enter（不開始錄製）與 blur 儲存、「✓ 已儲存」、同步到小選單；恢復成網域與清空後儲存；錄製中小選單色帶不能點、side panel 沒有專案欄位；錄製用開始那一刻的名稱，之後改名不影響已存的錄製；小選單高度平常與編輯中都是 520px（和之前相同）。

截圖（`<筆記>/16-screens/`）：

- 小選單：`16-project-popup-1-normal.png`（平常）、`16-project-popup-2-hover.png`（滑過）、`16-project-popup-3-editing.png`（編輯中、有字）、`16-project-popup-4-editing-empty.png`（編輯中、空白）、`16-project-popup-5-saved.png`（已儲存）、`16-project-popup-6-recording.png`（錄製中不能點）
- side panel：`16-project-sidepanel-1-saved.png`（已儲存）、`16-project-sidepanel-2-reset.png`（恢復成網域）

留下的問題（`docs/acceptance.mdx` 第 1 節已補手動項目）：

- **Esc**：headless 測得到「Esc 取消、不儲存」，但真的小選單裡 Chrome 可能把 Esc 當成關閉小選單；那時編輯框跟著消失、不會儲存，✕ 一定可以取消。要手動確認。
- placeholder 為了 AA 用 95% 白，和真的輸入看起來很像（文字內容「（留空會用網域）」可以分辨），要使用者確認；如果要更淡，就得接受聚焦時低於 4.5:1，或把聚焦底色調得比 `white/20` 淡。
- 編輯框開著時點別處不會自動儲存或取消（只認 Enter／儲存／Esc／✕）。
