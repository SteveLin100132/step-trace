# StepTrace

**走過一遍，步步留跡。**

StepTrace 是一個 Chrome 擴充功能，用 [rrweb](https://github.com/rrweb-io/rrweb) 錄下任何網頁上的操作。錄下來的不是影片，而是一份人看得懂、AI 讀得懂、系統也能重播的紀錄：換頁、角色、情境、動作都會留下計時點，可以在擴充功能裡回放、管理、匯入匯出。

錄製檔和 wireframe 的 Tweaks 錄製工具互通，AI 可以讀取錄製檔裡的自訂事件產生驗收文件。

## 功能

- **錄製**：輸入操作情境名稱（必填）與角色（選填）後開始錄製；換頁、換網域會自動接續在同一段錄製裡，跨網域 iframe 也會錄。預設遮罩所有輸入。
- **暫停、繼續、取消**：錄製中可以暫停（暫停時間不算長度、回放時跳過），也可以直接取消不存檔。
- **三個控制入口**：工具列小選單、side panel、網頁右下角的浮動膠囊。
- **回放**：在獨立小視窗或直接在網頁上回放，有計時點清單（列表／路線圖）、播放速度、點擊漣漪與事件提示。
- **管理全部錄製**：依網域、功能、角色、來源篩選，搜尋、編輯名稱與角色、刪除、單段下載、zip 匯出、多檔匯入與重複判斷。
- **網頁自訂事件橋接**：網頁可以用 `postMessage` 主動送出角色、情境、動作、頁面資訊，寫進錄製檔。說明見 [docs/bridge.mdx](docs/bridge.mdx)。

## 安裝（從原始碼）

需要 Node 22 與 npm。

```bash
npm ci
npm run build
```

打開 `chrome://extensions`，開啟右上角的「開發人員模式」，按「載入未封裝項目」，選擇 `.output/chrome-mv3/`。建議把 StepTrace 釘選到工具列。

## 開發

| 指令 | 用途 |
| :--- | :--- |
| `npm run dev` | 開發模式（WXT，會自動重新載入擴充功能） |
| `npm run build` / `npm run zip` | 建置、打包成上架用的 zip |
| `npm run test` / `typecheck` / `lint` | 單元測試、型別檢查、ESLint |
| `npm run notes:dev` / `notes:build` | 用 NoteCraftApp 預覽／建置 `docs/` 文件 |

技術：[WXT](https://wxt.dev/)（Manifest V3）、React 19、Tailwind CSS 4、shadcn/ui、Vitest。rrweb、rrweb-player 固定在 2.2.2，fflate 固定在 0.8.3。

## 文件

| 文件 | 內容 |
| :--- | :--- |
| [產品故事](docs/product-story.mdx) | 為什麼做 StepTrace、給誰用 |
| [使用手冊](docs/user-manual.mdx) | 怎麼錄製、回放、管理錄製 |
| [需求](docs/requirements.mdx) | 需求與所有已確認的決定 |
| [自訂事件橋接](docs/bridge.mdx) | 給網頁開發者：怎麼送角色、情境、動作給 StepTrace |
| [驗收清單](docs/acceptance.mdx) | 手動驗收項目 |
| [任務](docs/tasks/README.md) | 實作任務與紀錄 |
| [DESIGN.md](DESIGN.md)、[PRODUCT.md](PRODUCT.md) | 設計系統與產品定位 |

`docs/` 用 [NoteCraftApp](https://www.npmjs.com/package/notecraftapp) 呈現，執行 `npm run notes:dev` 可以在瀏覽器裡閱讀，包含互動圖表。

## 權限說明

StepTrace 使用 `<all_urls>` host permission，因為同一段錄製要跨網域接續，換頁後要在新頁面自動重新注入。沒在錄製的分頁不會啟動 rrweb，也不會傳送任何資料；錄製檔只存在本機的 IndexedDB。

## 變更紀錄

見 [CHANGELOG.md](CHANGELOG.md)。

## 授權

[MIT](LICENSE) © 2026 SteveLin100132
