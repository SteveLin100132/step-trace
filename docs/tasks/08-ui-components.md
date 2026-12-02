# 08 共用介面元件

- 相依：01
- 參考：`DESIGN.md`、`.impeccable/design/components.css`、`.impeccable/design/mockups/*`

## 目標

把畫面稿裡的元件做成 React 元件，side panel、回放頁、管理頁共用。外觀以畫面稿為準，不使用 shadcn 的預設樣式。

## 範圍

- 以 shadcn 為基礎、改成步跡樣式：`Button`（一般、主要、危險、ghost）、`IconButton`、`Input`、`Checkbox`、`Select`、`SegmentedControl`、`Dialog`／`AlertDialog`（刪除確認）、`Tooltip`。
- 步跡自有元件：
  - `Bib`：號碼布（海軍藍色帶、大號碼、撕線、四角別針孔），可放表單或操作情境名稱。
  - `ClockBoard`：墨色計時板、錄製中標示、最後一筆、金橘時間。
  - `EventMark`：依重要性分 10／7／5px 的事件點。
  - `Checkpoints`：計時點，含列表與路線兩種模式、切換按鈕（記住選擇）、目前位置標示（錄製中用金橘，回放中用海軍藍淺底）、點擊回呼。
  - `RecordingRow`：最近的錄製列（名稱、匯入標記、時間、長度、回放、下載、刪除）。
  - `EventStrip`：管理頁每列的縮小事件軌，點太近時自動合併或保持最小間距。
  - `Notice`：提醒列（警告、成功、錯誤），可展開細節。
  - `DropZone`：拖曳匯入區。
- 把畫面稿裡直接寫成色碼的顏色整理成 token（按鈕 hover 邊框、輸入框提示文字、表格 hover、批次列邊框、膠囊分隔線與圖示）。
- 所有元件可用鍵盤操作，焦點樣式一致，狀態不只靠顏色表達。

## 檔案

`src/components/ui/*`（shadcn 改寫）、`src/components/steptrace/*`

## 完成條件

- 有一個開發用的元件展示頁（只在 `npm run dev` 時出現），列出所有元件和狀態，和畫面稿並排比對一致。
- `Checkpoints` 的兩種模式用同一份資料產生，切換後記住選擇。

## 紀錄

2026-11-30 完成。

### 實際做法

- **shadcn 元件**：`npx shadcn@latest add button input checkbox select dialog alert-dialog tooltip` 裝了 `radix-ui`（1.8，統一套件），但檔案被寫到專案外面的 `../src/components/ui/`，而且 `cn` 的 import 是壞的（`from "cn"`）。原因是 `.wxt/tsconfig.json` 的 paths 是 `../src/*`，shadcn 以錯的基準解析。已把檔案搬回 `src/components/ui/`、刪掉多出來的資料夾，並逐一改寫成步跡樣式。**之後再用 `shadcn add` 要檢查輸出路徑**，或直接參考現有檔案手寫。
- **`src/components/ui/`**（shadcn 改寫，外觀依 `.impeccable/design/components.css`）：
  - `button.tsx`：`Button` 的 `variant` 為 `default`／`primary`／`danger`／`ghost`，`size` 為 `default`（32px）／`lg`（36px），支援 `asChild`，預設 `type="button"`。另有 `TextLink`（連結藍、hover 才有底線）與 `buttonVariants`。
  - `icon-button.tsx`：`IconButton`，28px，`label` 必填（同時是 aria-label 和提示文字），`tone="danger"` hover 變危險淺底。
  - `input.tsx`：`Input`（36px，聚焦藍框加光暈，`aria-invalid` 變紅框）與 `Field`（標籤、說明、錯誤訊息）。
  - `checkbox.tsx`：Radix `Checkbox`（16px、海軍藍實心、支援 indeterminate）與 `CheckboxField`（標題＋說明，對應 `.check`）。
  - `select.tsx`：Radix Select，觸發鈕 36px 加 text-3 小箭頭，選單白紙加彈出陰影，選中項目海軍藍。
  - `segmented-control.tsx`：`SegmentedControl`，`aria-pressed` 按鈕群組（和畫面稿一致），左右方向鍵切換；`numeric` 讓 1×／2× 用 Barlow。
  - `dialog.tsx`、`alert-dialog.tsx`：遮罩 `--st-scrim`，白紙、彈出陰影、20px 內距、寬 min(420px, 100%−32px)。AlertDialog 焦點預設在「取消」、點遮罩不會關。
  - `tooltip.tsx`：墨色小板、11px。**頁面最外層要包 `<TooltipProvider>`**（`IconButton` 預設會顯示提示）。
- **`src/components/steptrace/`**（從 `index.ts` 匯入）：`Bib`、`BibScenario`、`BibTag`（回放頁 md／管理頁 sm 的縮小編號，沒有編號時顯示灰底「—」）、`ClockBoard`、`EventMark`、`MarkLegend`、`Checkpoints`（含 `CheckpointList`、`CheckpointRoute`）、`RecordingRow`＋`RecordingList`、`EventStrip`、`Notice`、`DropZone`、`ConfirmDeleteDialog`，以及另外抽出的 `Chip`、`LiveIndicator`（錄製中點＋文字）、`SectionHeader`。都只吃 props，不呼叫 `chrome.*`、不碰 IndexedDB。
  - 號碼布別針孔、錄製脈動、路線軌道與車站、事件軌底線這些需要偽元素的樣式放在 `src/styles/steptrace.css`（`@layer components`，class 前綴 `st-`），由 `globals.css` 匯入；其他都是 Tailwind class。
  - 純函式與測試：`format.ts`（`formatClock`、`formatGap`、`formatSpoken`、`formatBibNumber`）、`route.ts`（`toRouteStations`、`stationIndexOf`）、`strip.ts`（`layoutStrip`），測試在 `steptrace.test.ts`（10 個）。
- **新增 token**（`src/styles/tokens.css` 與 `.impeccable/design/tokens.css` 的 `:root` 逐字相同，已 diff 確認）：`--st-line-hover`（按鈕 hover 邊框）、`--st-placeholder`（輸入框提示文字）、`--st-row-hover`（表格 hover）、`--st-navy-line`（批次列邊框）、`--st-ink-hover`（ghost／圖示按鈕 hover 疊色）、`--st-scrim`、`--st-focus-glow`、`--st-capsule-divider`、`--st-capsule-icon`、`--st-capsule-grip`（膠囊分隔線、圖示、把手）、`--st-shadow-seg`、`--st-shadow-knob`。Tailwind utility 名稱照舊去掉 `--st-`：`border-line-hover`、`text-placeholder`、`bg-row-hover`、`border-navy-line`、`bg-ink-hover`、`bg-scrim`、`shadow-seg`、`shadow-knob`…。`.impeccable/design/components.css` 和 `recordings.html`、`capsule.html`、`replay.html` 原本寫死的這些色碼也改成引用 token。
- **元件展示頁**：`src/entrypoints/dev-components/`（`Showcase.tsx`）。`wxt.config.ts` 加了 `entrypoints:resolved` hook，`mode === "production"` 時把它從入口移除，所以 `npm run build`／`zip` 不會有；`npm run dev` 或 `npx wxt build --mode development` 會有，網址 `chrome-extension://<id>/dev-components.html`。內容：side panel 四個狀態、回放側欄（列表／路線／空的）、管理頁表格片段、所有基礎元件的狀態。網址加 `?dialog=delete|bulk|plain` 會直接開對話框（截圖用）。
- `.claude/launch.json`：加了兩個本機靜態伺服器設定（`dev-components` 服務 `.output/chrome-mv3-dev`、`design-mockups` 服務 `.impeccable/design/`），給 Claude 的預覽視窗用。

### `Checkpoints` 的資料型別（`src/components/steptrace/types.ts`）

```ts
type CheckpointLevel = 1 | 2 | 3; // 1 換頁、開始錄製／2 角色、情境／3 動作、重設

interface CheckpointItem {
  id: string;        // 穩定 key，也用來標目前位置
  offset: number;    // 距離開始的毫秒數，點擊時回傳
  tag: string;       // recording-start、page、role…（只放在 data-tag 上）
  level: CheckpointLevel;
  label: string;     // 列表主文字：「頁面：待簽核清單」「開始錄製」
  detail?: string;   // 列表小字：路徑或頁名
  station?: { name: string; path?: string }; // 有值＝路線上的車站（換頁、開始錄製）
}

interface RouteStation { item: CheckpointItem; name: string; path?: string; events: CheckpointItem[] }
type CheckpointsView = "list" | "route";
type CheckpointsMode = "live" | "playback" | "static";
interface StripMark { offset: number; level: CheckpointLevel } // EventStrip 用
```

- `<Checkpoints items view onViewChange mode currentId onSelect summary />`：兩種檢視都由同一份 `items` 產生；路線由 `toRouteStations(items)` 算出（有 `station` 的點開一站，其他點掛在前一站下）。
- 「記住切換選擇」交給呼叫端：元件只有 `view`／`onViewChange`，不自己存。
- 目前位置：`mode="live"` 時沒給 `currentId` 就用最後一點，列表金橘淺底、車站金橘框加光圈；`mode="playback"` 用海軍淺底與海軍藍粗體時間，路線標在所屬車站（站名變海軍藍、車站變實心）。兩者都有 `aria-current="step"` 和隱藏文字「（最新）／（目前位置）」。
- 有給 `onSelect` 時每列、每站、每個掛著的事件都是 `<button>`。
- **給主 session 對齊任務 02**：`toMarkers` 的輸出要轉成 `CheckpointItem[]`（帶 `station` 給換頁與開始錄製）。任務 02 的 `toRoute` 和這裡的 `toRouteStations` 做的是同一件事，對齊時二選一即可；這邊的版本只依賴 `CheckpointItem`。

### 和計畫不同的地方

- 多做了 `TextLink`、`Field`、`CheckboxField`、`Chip`、`LiveIndicator`、`SectionHeader`、`BibTag`、`MarkLegend`、`ConfirmDeleteDialog`，因為三個畫面都會重複用到。
- `ClockBoard` 用 `role="timer"`（畫面稿是 `role="status"`）：status 會每秒朗讀，timer 不會；名稱裡帶「錄製中，已錄 2 分 13 秒」。
- 回放中路線模式，目前那個掛著的事件文字也變海軍藍 500 字重（畫面稿只標車站），不然看不出是車站下的哪一筆。
- 元件自帶簡單的時間格式（`format.ts`）。任務 02 的 `formatOffset` 完成後可以替換，輸出格式要維持 `mm:ss`、`+m:ss`。
- `EventStrip` 合併規則：兩點距離小於 `minGap`（預設 8px）就合併，保留比較重要的階級、位置用先出現的那點，合併點的 `title` 寫「N 個計時點」。

### 驗證結果

- `npm run build`（產出裡沒有 dev-components）、`npm run typecheck`、`npm run test`（含任務 02 共 70 個）、`npm run lint` 都通過。
- 用 headless Chrome 截下展示頁和畫面稿並排比對（截圖在 session 共用筆記資料夾的 `08-screens/`）。side panel 錄製中（列表、路線）、號碼布、計時板、最近的錄製、提示列、匯入區、刪除確認對話框和畫面稿幾乎逐像素一致；修正了路線模式掛著的事件時間的右側位置（要內縮 44px）和回放時車站時間不該變色。

### 留下的問題

- 還沒在真的擴充功能頁（`chrome-extension://`）裡看過展示頁，只用本機靜態伺服器看了 dev build 的輸出。
- Tailwind 會掃到展示頁的 class，正式版 CSS 會多幾個只有展示頁用到的 utility（量很小，沒有處理）。
- 回放控制列（播放鈕、時間軸、速度）與浮動膠囊不在這個任務範圍，分別留給任務 10、07；需要的 token（`--st-shadow-knob`、膠囊三色）已經加好。
- 勾選框用 Radix（button 元素）而不是畫面稿的原生 checkbox；外觀一致，但放在 `<form>` 裡要用 `name` 屬性才會隨表單送出（Radix 會產生隱藏 input）。

