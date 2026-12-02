---
version: 1
slug: "impeccable-design-mockups-side-panel-html"
primary_target: ".impeccable/design/mockups/side-panel.html"
related_targets: [".impeccable/design/mockups/replay.html",".impeccable/design/mockups/recordings.html",".impeccable/design/mockups/capsule.html"]
---

# 步跡 StepTrace：擴充功能介面

Scope: side panel（主要）、回放頁、管理全部錄製頁、網頁浮動錄製狀態。Mode: Operate。Build path: code-led（畫面稿為靜態 HTML，之後套進 React＋Tailwind＋shadcn）。

Audience/job: 內部 PM、設計、QA 在 staging 上照操作情境錄製，回放或交給 AI 產驗收文件。Constraints: side panel 約 320–400px 窄欄；TrendLink 色系；不要通用 shadcn 後台、公司官網或工程師工具感。

## Direction contract

THESIS: 一段錄製就是一場路跑：號碼布寫著操作情境，大會計時在跑，每次換頁與事件都是有分段時間的計時點。拒絕「大紅錄製鈕＋卡片清單」的類別預設。

OWN-WORLD: 冷灰藍底 #eef1f6 上的白色號碼布卡，頂部海軍藍色帶 #1b4f9c 寫編號與專案；墨色計時板 #161c28；金橘 #ed9b26 只代表「正在錄」（計時、紅點位、浮動膠囊）。中文用 Chiron Hei HK，數字用 Barlow Semi Condensed 等寬數字。號碼布四角別針孔。

STORY: 一眼看到正在錄什麼、錄了多久、最後錄到什麼；按停止就存好；往下看到經過的計時點與最近的錄製，能回放、下載、刪除、匯入。

FIRST VIEWPORT: side panel 由上到下：標題列（名稱、網域）→ 號碼布（編號、專案、操作情境、遮罩標籤）→ 墨色計時板（錄製中、最後一筆、金橘大時間）→ 停止並存檔（主要動作，海軍藍）與回放目前 → 計時點（列表／路線切換）→ 最近的錄製 → 管理全部、全部匯出、匯入區。

FORM: 自有方向清單第 7 名（計時晶片成績單），seed:ea47533f7866477f。簽名動作：計時點的「列表／路線」雙模式，換頁為車站、事件點大小依重要性階級。Raises：金橘只留給錄製狀態（機場指標）；事件點大小固定階級（星圖）；管理頁置頂日期組頭標出畫面時間範圍（辭典）。

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
