# StepTrace

Chrome MV3 擴充功能：用 rrweb 錄製任何網頁的操作，在擴充功能裡回放、管理、匯入匯出。錄製檔要和參考實作（wireframe 的 Tweaks 錄製工具）互通，AI 會讀錄製檔裡的自訂事件產生驗收文件。

## 技術與指令

| 項目 | 內容 |
| :--- | :--- |
| 擴充功能 | WXT（`srcDir: src`）＋ React 19 ＋ Tailwind 4 ＋ shadcn ＋ Vitest |
| 固定版本 | rrweb@2.2.2、rrweb-player@2.2.2、fflate@0.8.3（不要升級） |
| 套件管理 | npm；Node 22（先 `source ~/.nvm/nvm.sh && nvm use`） |
| 文件 | NoteCraftApp（notesDir 是整個 `docs/`，生成元件在 `.notecraft/components/`） |

| 指令 | 用途 |
| :--- | :--- |
| `npm run dev` / `build` / `zip` | 擴充功能開發、建置、打包 |
| `npm run test` / `typecheck` / `lint` | 驗收前四項檢查都要通過（含 `build`） |
| `npm run notes:dev` / `notes:serve` / `notes:build` | NoteCraft 文件預覽／建置（驗證生成元件用 build） |
| `npm run skill:install` / `skill:check` / `skill:update` | 從 notecraftapp 官方安裝／檢查／更新 skill（`skill:update` 會用 `--force` 蓋掉調整過的 content-visualize、content-present） |
| `npm run plugin:check` / `plugin:update` | 檢查／更新 NoteCraft 外掛（目前裝了 er-diagram-renderer） |

## 資料夾

```
├─ src/                  擴充功能原始碼（entrypoints、components、lib、styles）
├─ public/icon/          工具列圖示（平常白色游標；錄製中金橘版在 docs/brand/）
├─ docs/                 專案文件，也是 NoteCraft 的 notesDir
│  ├─ product-story.mdx  產品故事
│  ├─ requirements.mdx   需求與「已確認的決定」（所有決定都寫回這裡）
│  ├─ bridge.mdx         給網頁開發者的自訂事件橋接說明
│  ├─ acceptance.mdx     手動驗收清單
│  ├─ user-manual.mdx    使用手冊
│  ├─ assets/illustrations/  文件插圖（手寫 SVG）
│  ├─ tasks/             任務 01–21（NoteCraft 忽略）
│  └─ brand/             logo 定稿與圖示（NoteCraft 忽略；設計探索稿封存在 repo 外）
├─ .notecraft/           NoteCraft 設定、外掛、生成元件
├─ .impeccable/          設計 token、元件樣式、畫面稿（impeccable skill 用）
├─ DESIGN.md、PRODUCT.md 設計系統與產品定位（impeccable 需要放在根目錄）
└─ scripts/              專案腳本（plugin-check）
```

`docs/`、`.notecraft/`、`.claude/` 不進擴充功能的 typecheck 與 lint。

## 工作方式

- **主 session 派工、驗收**：任務寫在 `docs/tasks/`，派給子 session 實作；主 session 重跑 test、typecheck、lint、build 並看截圖驗收，README 的狀態改成「已完成」。
- **改 UI 前先示意**：在對話中畫示意給使用者確認，定案後才實作。
- **決定寫回需求**：每個決定都寫進 `docs/requirements.mdx` 的「已確認的決定」，註明日期。
- **需求沒寫到的地方**：子 session 先問主 session，不要自己決定；要改錄製檔格式時一定要先問。
- 進度表固定兩欄：Task、狀態。

## 慣例

- 介面、擴充功能名稱、錯誤訊息只用英文名 **StepTrace**，不用「步跡」；主控台訊息前綴 `[StepTrace]`。
- 視覺規則見 `DESIGN.md`：海軍藍 #1b4f9c 負責結構與主要動作；金橘 #ed9b26 只代表「正在錄製」，不用在按鈕或一般強調；已暫停用灰色 #c3cbd8。
- Git：遠端 `SteveLin100132/step-trace`。只有使用者要求時才 commit，訊息用 Conventional Commits；推送前一定要先問。子 session 一律不 commit。
- 第三方 skill `.claude/skills/logo-design/` 不進 repo，需要時從 https://github.com/kaankiziltug/logo-design-skill 重新安裝。
- 自動化 Chrome 一律加 `--use-mock-keychain --password-store=basic`；跳出鑰匙圈提示時拒絕，不要輸入密碼。

## NoteCraft

- 寫或改 `docs/**`、`.notecraft/**` 時會自動載入 `.claude/rules/notecraft-writing.md`、`notecraft-visualize.md`。
- 視覺化流程用 `content-visualize` skill，筆記轉簡報用 `content-present` skill；對應的 subagent 是 note-scanner、visualize-planner、component-generator、mdx-writer、present-planner、slide-generator。視覺樣式依 `trendlink-design` skill。
- `@ai-visualize` 標記只能用在 `.mdx` 筆記。`docs/` 根目錄的文件都是 `.mdx`（2026-12-02 由 `.md` 改寫），生成元件依前綴對應文件：`story-`、`req-`、`bridge-`、`accept-`、`manual-`。
- 改 `.mdx` 時保留既有 `##`／`###` 標題文字（`docs/tasks/` 用「已確認的決定 › …」「第 8b 節第 6 項」引用）；改 `acceptance.mdx` 的項目或節次時，一併更新 `accept-coverage`、`accept-manual-walkthrough` 元件裡寫死的統計。
- 內文的半形冒號緊接文字（如 `1:1`、`03:15`）會被當成 directive，要寫成 `1\:1` 或放進行內程式碼。
