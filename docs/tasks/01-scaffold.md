# 01 專案骨架與設計 token

- 相依：無
- 參考：`docs/requirements.mdx`「技術選型」「權限」、`DESIGN.md`、`.impeccable/design/tokens.css`

## 目標

建好可以 `npm run dev`、`npm run build`、`npm run zip` 的 WXT 專案，載入 Chrome 後看得到空白的 side panel、回放頁、管理頁，而且套用了步跡的 token。

## 範圍

- 用 WXT 建立專案（React＋TypeScript），`wxt.config.ts` 設定 `srcDir: "src"`。
- npm scripts：`dev`、`build`、`zip`、`typecheck`、`test`（Vitest）、`lint`。
- manifest：
  - 名稱「步跡 StepTrace」，MV3。
  - 權限：`storage`、`sidePanel`、`tabs`、`unlimitedStorage`；host permission `<all_urls>`。
  - 點工具列圖示時開啟 side panel（`sidePanel.setPanelBehavior({ openPanelOnActionClick: true })`）。
- 入口（先放空白頁面）：`background`、`content`、`sidepanel`、`replay`、`recordings`。
- Tailwind 與 shadcn 初始化。把 `.impeccable/design/tokens.css` 的變數搬到 `src/styles/tokens.css`，並接到 Tailwind 主題（顏色、字級、圓角、陰影、間距）。
- 字型：中文用系統字型，`Barlow Semi Condensed`（400、700，含 latin-ext）放在 `public/fonts/` 並以 `@font-face` 宣告。不從外部載入任何字型。
- 固定版本安裝 `rrweb@2.2.2`、`rrweb-player@2.2.2`、`fflate@0.8.3`。
- 圖示用 `lucide-react`。擴充功能圖示（16/32/48/128）先用畫面稿上的步跡 logo 產生。
- `.gitignore`（`.output/`、`.wxt/`、`node_modules/`）。

## 檔案

`package.json`、`wxt.config.ts`、`tsconfig.json`、`components.json`（shadcn）、`src/entrypoints/*`、`src/styles/`、`public/fonts/`、`public/icon/`

## 完成條件

- `npm run build` 產生 `.output/chrome-mv3/`，可以用「載入未封裝項目」安裝，沒有錯誤。
- 點工具列圖示會開啟 side panel；回放頁、管理頁可以用擴充功能網址打開。
- 頁面底色、文字色、Barlow 數字都和畫面稿一致。
- `npm run typecheck`、`npm run test`（空的測試也算）都通過。

## 紀錄

2026-11-30 完成。

### 實際做法

- **Node 版本**：WXT 0.21 和 Vitest 5 需要 Node 22 以上，這台機器預設的 `node` 是 v16。用 nvm 的 v22.16.0 執行，並加了 `.nvmrc`（`22`）和 `package.json` 的 `engines.node >=22.12.0`。之後的任務先 `nvm use` 再跑指令。
- **沒有用 `wxt init` 和 `shadcn init`**（兩個都是互動式，而且會覆蓋 CSS），改成手動建立等效的檔案：`package.json`、`wxt.config.ts`、`tsconfig.json`（extends `.wxt/tsconfig.json`，`@/` 指到 `src/`）、`components.json`、`src/lib/utils.ts`。
- **套件版本**：WXT 0.21.5、React 19.3、Tailwind 4.3（`@tailwindcss/vite`，沒有 `tailwind.config.*`，主題寫在 CSS 的 `@theme`）、shadcn 設定為 new-york／lucide、Vitest 5.1、ESLint 10 flat config。`rrweb@2.2.2`、`rrweb-player@2.2.2`、`fflate@0.8.3` 用 `--save-exact` 固定。
- **TypeScript 固定在 `~6.0.3`**：npm 上的 latest 已經是 7.0（Go 版），但 `typescript-eslint` 的 peer 只支援 `<6.1.0`。
- **manifest**（`wxt.config.ts`）：名稱、說明、`storage`／`sidePanel`／`tabs`／`unlimitedStorage`、`<all_urls>`。沒有 popup，所以另外宣告 `action.default_title`，工具列圖示才會出現；`background.ts` 呼叫 `sidePanel.setPanelBehavior({ openPanelOnActionClick: true })`。`side_panel.default_path` 由 WXT 依 `sidepanel/` 入口自動產生。
- **入口**：`background.ts`、`content.ts`（`matches: <all_urls>`、`world: "ISOLATED"`，`main()` 是空的）、`sidepanel/`、`replay/`、`recordings/`。三個頁面共用 `src/components/PagePlaceholder.tsx`：logo、頁名和一個 Barlow 的 `00:00`，用來確認 token 和字型。輸出為 `sidepanel.html`、`replay.html`、`recordings.html`，可用 `chrome-extension://<id>/replay.html` 打開。
- **token**：`src/styles/tokens.css` 的 `:root` 變數和 `.impeccable/design/tokens.css` 逐字相同（已用 diff 確認）。`@font-face` 改成 `/fonts/...` 絕對路徑，400、700 各有 latin 和 latin-ext 兩份，用 `unicode-range` 分開。字型檔從 `.impeccable/design/assets/fonts/` 複製到 `public/fonts/`。
- **Tailwind 主題**（`src/styles/globals.css`，`@theme inline`，utility 直接輸出 `var(--st-*)`）：
  - 顏色：`bg-ground`、`bg-paper`、`bg-board`、`text-text-2`、`text-text-3`、`border-line`、`bg-navy`、`text-live-ink`、`bg-danger-soft`、`bg-mark-1` 等，名稱就是 token 去掉 `--st-`。
  - 字級：`text-11` … `text-22`、`text-num-13`、`text-num-20`、`text-num-44`。
  - 圓角：`rounded-chip`／`rounded-control`／`rounded-card`／`rounded-capsule`，另外 `rounded-sm/md/lg` 對應 4／6／8 給 shadcn 元件用。
  - 陰影：`shadow-pop`、`shadow-capsule`。字型：`font-sans`（系統中文）、`font-num`。
  - 間距：`--spacing: 4px`，所以 `p-1`＝4px、`p-4`＝16px；也可以用 token 名 `p-s1` … `p-s8`、`h-control`、`h-control-lg`。
  - 自訂 utility：`num`（Barlow＋等寬數字，對應 components.css 的 `.num`）、`mark-1/2/3`（計時點大小）。
  - shadcn 的語意變數（`--background`、`--primary`、`--destructive`、`--ring`…）全部指到步跡 token，只有淺色主題。
  - body 底色、文字、字級、`::selection`、`:focus-visible` 照 `.impeccable/design/components.css` 的基本規則。
- **`cn()`**：用 `extendTailwindMerge` 登記步跡的字級，不然 tailwind-merge 會把 `text-13` 當成文字顏色，和 `text-navy` 互相蓋掉。測試 `src/lib/utils.test.ts` 就是驗證這件事。
- **擴充功能圖示**：用畫面稿的 logo SVG，以 headless Chrome 截出 16／32／48／128 的透明 PNG，放在 `public/icon/`。
- `npm run lint` 會略過 `.impeccable/design/`、`.output/`、`.wxt/`。

### 驗證結果

- `npm run build`：成功，產生 `.output/chrome-mv3/`；manifest 內容如上述，權限、host permission、`side_panel`、`action`、content script `world: ISOLATED` 都正確。
- `npm run typecheck`、`npm run test`（2 個測試）、`npm run lint`、`npm run zip` 都通過。
- 產出的 CSS 沒有任何外部字型網址。把建置後的 `sidepanel.html` 用 headless Chrome 截圖，底色、紙卡、Barlow 數字和畫面稿一致。

### 和計畫不同的地方

- 沒有跑 `wxt init`／`shadcn init`，改成手動建立相同的檔案（原因見上）。`src/components/ui/` 還是空的，任務 08 用 `npx shadcn@latest add <元件>` 加元件。
- 需要 Node 22（計畫沒寫到）。

### 留下的問題

- **還沒在真的 Chrome 裡載入確認**：「載入未封裝項目」沒有錯誤、點工具列圖示會開 side panel、`replay.html`／`recordings.html` 可以用擴充功能網址打開，這幾項要手動確認。
- 浮動膠囊（任務 07）在網頁的 Shadow DOM 裡用 Barlow 時，字型要透過 `browser.runtime.getURL("/fonts/...")` 載入，並把 `fonts/*.woff2` 加進 `web_accessible_resources`。這次沒有加，留給任務 07。
- content script 目前沒有設定 `all_frames`、`run_at`，留給任務 05 決定。
