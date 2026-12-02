---
name: StepTrace
description: 用 rrweb 錄下網頁操作的 Chrome 擴充功能；一段錄製就是一場路跑。
colors:
  ground: "#eef1f6"
  paper: "#ffffff"
  paper-sunken: "#f6f8fb"
  board: "#161c28"
  board-2: "#262e3d"
  text: "#161c28"
  text-2: "#3a4456"
  text-3: "#556175"
  text-on-board: "#ffffff"
  text-on-board-2: "#aab5c6"
  line: "#e1e6ee"
  line-strong: "#cbd3df"
  navy: "#1b4f9c"
  navy-hover: "#163f7d"
  navy-press: "#112f5d"
  navy-soft: "#eef4fb"
  navy-mid: "#4d84cb"
  link: "#1f5aa6"
  focus: "#348bc9"
  live: "#ed9b26"
  live-soft: "#fdf4e6"
  live-ring: "#fbe7c6"
  live-ink: "#8f4712"
  paused: "#c3cbd8"
  resume-soft: "#e6eef8"
  danger: "#c93b3b"
  danger-hover: "#a92f2f"
  danger-soft: "#fbeaea"
  danger-ink: "#8e2626"
  success: "#2e9e6b"
  success-soft: "#e7f6ee"
  success-ink: "#1d6b48"
  warning: "#e3a008"
  warning-soft: "#fcf3da"
  warning-ink: "#7a5600"
  mark-3: "#8a96a8"
typography:
  display-clock:
    fontFamily: "Barlow Semi Condensed, Avenir Next Condensed, system-ui, sans-serif"
    fontSize: "44px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.01em"
    fontFeature: "tnum"
  bib-number:
    fontFamily: "Barlow Semi Condensed, Avenir Next Condensed, system-ui, sans-serif"
    fontSize: "30px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.02em"
    fontFeature: "tnum"
  headline:
    fontFamily: "PingFang TC, Microsoft JhengHei, Noto Sans TC, system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 700
    lineHeight: 1.3
  title-bib:
    fontFamily: "PingFang TC, Microsoft JhengHei, Noto Sans TC, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 700
    lineHeight: 1.35
  title:
    fontFamily: "PingFang TC, Microsoft JhengHei, Noto Sans TC, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 700
    lineHeight: 1.3
  title-sm:
    fontFamily: "PingFang TC, Microsoft JhengHei, Noto Sans TC, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 700
    lineHeight: 1.5
  body:
    fontFamily: "PingFang TC, Microsoft JhengHei, Noto Sans TC, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.5
  body-sm:
    fontFamily: "PingFang TC, Microsoft JhengHei, Noto Sans TC, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "PingFang TC, Microsoft JhengHei, Noto Sans TC, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 400
    lineHeight: 1.5
  number:
    fontFamily: "Barlow Semi Condensed, Avenir Next Condensed, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0.01em"
    fontFeature: "tnum"
rounded:
  chip: "4px"
  control: "6px"
  card: "8px"
  capsule: "999px"
spacing:
  s1: "4px"
  s2: "8px"
  s3: "12px"
  s4: "16px"
  s5: "20px"
  s6: "24px"
  s8: "32px"
components:
  button:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "32px"
  button-hover:
    backgroundColor: "{colors.paper-sunken}"
  button-primary:
    backgroundColor: "{colors.navy}"
    textColor: "{colors.paper}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "32px"
  button-primary-hover:
    backgroundColor: "{colors.navy-hover}"
  button-danger:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.paper}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "32px"
  button-danger-hover:
    backgroundColor: "{colors.danger-hover}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.text-2}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "32px"
  input:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "36px"
  chip:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.text-2}"
    typography: "{typography.label}"
    rounded: "{rounded.chip}"
    padding: "0 7px"
    height: "20px"
  chip-import:
    backgroundColor: "{colors.navy-soft}"
    textColor: "{colors.navy}"
  chip-warn:
    backgroundColor: "{colors.warning-soft}"
    textColor: "{colors.warning-ink}"
  bib-band:
    backgroundColor: "{colors.navy}"
    textColor: "{colors.paper}"
    padding: "8px 24px 6px"
  clock-board:
    backgroundColor: "{colors.board}"
    textColor: "{colors.text-on-board}"
    rounded: "{rounded.card}"
    padding: "12px 16px"
  sheet:
    backgroundColor: "{colors.paper}"
    rounded: "{rounded.card}"
  capsule:
    backgroundColor: "{colors.board}"
    textColor: "{colors.text-on-board}"
    rounded: "{rounded.capsule}"
    padding: "0 6px 0 14px"
    height: "40px"
---

# Design System: StepTrace

## Overview

**Creative North Star: "計時晶片成績單"**

一段錄製就是一場路跑。操作情境寫在號碼布上，大會計時板在跑，每次換頁與事件都是一個有分段時間的計時點。整個系統拒絕「大紅錄製鈕＋卡片清單」這種錄影工具的類別預設，改用路跑的實物語彙：別在身上的號碼布、墨色計時板、沿路的計時點與車站。

使用情境是辦公室白天、旁邊是明亮的網頁，side panel 只有 320 到 400px 寬，而且不能搶走對網頁的注意力。所以底色是偏藍的冷灰，資訊密度高、字小但對比足，唯一會「亮起來」的東西是金橘的錄製狀態。色系沿用 TrendLink 品牌（海軍藍、金橘、冷灰、語意色），這是品牌承諾；字型、元件、圓角、版面都是 StepTrace 自己的，不沿用 TrendLink 的元件規範。

目前只有淺色主題。

**Key Characteristics:**
- 冷灰藍底上的白紙（號碼布、清單卡），配一塊墨色計時板。
- 海軍藍負責結構、主要動作與選取；金橘只代表「正在錄」。
- 中文用系統黑體（台灣標準字形，不打包字型），所有數字用打包的 Barlow Semi Condensed 等寬數字。
- 事件點大小分三個固定階級，side panel、回放、管理頁共用。
- 平面為主，陰影只給浮在網頁或畫面上的東西（對話框、提示、浮動膠囊）。

## Colors

TrendLink 的海軍藍與金橘放在偏藍的冷灰階上，金橘被收窄成單一語意。

### Primary
- **TrendLink 海軍藍**（navy）：主要按鈕、號碼布色帶、回放進度與游標鈕、路線圖的軌道與車站框、勾選框、匯入區圖示。hover 用 navy-hover，按下用 navy-press。
- **海軍淺底**（navy-soft）：選取列、批次操作列、匯入標籤、拖放進來時的匯入區，以及回放時「目前位置」的列與車站。
- **海軍中調**（navy-mid）：第二階事件點（角色、情境）。
- **連結藍**（link）：文字連結。**聚焦藍**（focus）：所有 focus 外框與輸入框聚焦光暈。

### Secondary
- **錄製金橘**（live）：計時板與膠囊上的時間、錄製中紅點位的點與脈動圈、路線圖上「現在」車站的外框、管理頁還在錄的那一列時間條尾端。
- **金橘淺底**（live-soft）、**金橘光圈**（live-ring）、**金橘墨字**（live-ink）：錄製中那一列的底色、現在車站的光圈、淺底上的文字。
- **暫停灰**（paused）：已暫停時計時板、膠囊的狀態文字與時間（錄製停住，所以不用金橘）。
- **繼續淺藍**（resume-soft）：「繼續」按鈕的底色（side panel、小選單、膠囊）。

### Neutral
- **冷灰藍底**（ground）：side panel、管理頁、回放側欄的頁面底色；也是清單卡內分隔線與預設標籤底。
- **紙白**（paper）與 **下沉紙**（paper-sunken）：號碼布、清單卡、對話框；輸入框與表頭、hover 列。
- **計時板墨色**（board）與 **板上次層**（board-2）：計時板、回放舞台、回放時間、浮動膠囊。
- **文字三階**（text / text-2 / text-3）：標題、內文、說明與時間。text-3 在白底上對比 ≥ 5.9:1，是最淺的可讀文字。板上文字用 text-on-board 與 text-on-board-2。
- **線**（line / line-strong）：卡片邊框；按鈕與輸入框邊框、拖放區虛線。
- **第三階事件點灰**（mark-3）：動作、重設。

### 語意
- **危險**（danger 系列）：刪除按鈕、錯誤提示、輸入錯誤框。
- **成功**（success 系列）：已存檔提示與膠囊「已存好」狀態文字。
- **警告**（warning 系列）：遮罩相關與容量提醒的標籤與提示列。

### Named Rules
**The 機場指標 Rule.** 金橘 live 只代表「正在錄製」。不可用在按鈕、連結、選取或一般強調。回放時的「目前位置」用海軍淺底，不用金橘。測試：畫面上沒有任何錄製在進行時，就不該看到金橘。

**The 狀態不只靠顏色 Rule.** 錄製中的點一定配上「錄製中」文字或跑動的時間。

## Typography

**Display Font:** Barlow Semi Condensed（備援 Avenir Next Condensed、system-ui），打包在擴充功能裡，只用在數字
**Body Font:** 系統字型 PingFang TC、Microsoft JhengHei、Noto Sans TC（備援 system-ui）；台灣標準字形，不打包任何中文字型

**Character:** 中文交給各平台熟悉的系統黑體，安靜、不搶網頁的注意力；系統的聲音來自半窄的 Barlow 等寬數字，讓時間、編號像計時看板一樣整齊對齊。

### Hierarchy
- **大會計時**（700，44px，1）：side panel 計時板上的錄製時間，金橘。
- **號碼布編號**（700，30px，1）：號碼布色帶上的編號；回放頁頂部標籤 26px、管理頁表格 14px 是同一個角色的縮小版。
- **Headline**（700，22px，1.3）：管理頁標題。
- **號碼布情境**（700，20px，1.35，text-wrap: balance）：號碼布上的操作情境名稱。
- **Title**（700，18px，1.3）：回放頁標題。**Title-sm**（700，15px）：對話框標題、空狀態標題。
- **Body**（400/500，13px，1.5）：內文、按鈕、區塊標題（區塊標題用 700）。
- **Body-sm**（12px）：次要內文、提示列、表頭。
- **Label**（11px）：標籤、說明、路徑、時間戳旁的補充。
- **Number**（400，13px，tabular-nums）：清單與路線上的時間與分段；回放控制列時間 20px／700。

### Named Rules
**The 數字一律 Barlow Rule.** 時間、編號、長度、分段一律用 Barlow Semi Condensed 並開啟 tabular-nums（`.num`），中文永遠不用 Barlow。

## Layout

所有間距是 4 的倍數（s1 到 s8：4、8、12、16、20、24、32px）。

- **Side panel**：窄欄單欄，畫面稿以 360px 呈現，左右內距 12px。由上到下：標題列（44px 高，名稱與網域）→ 號碼布 → 計時板 → 主要動作列（兩顆按鈕平分）→ 計時點 → 最近的錄製 → 管理與匯入。區塊標題上距 20px、下距 8px。
- **回放頁**：64px 頂列（編號標籤、標題、資訊）＋主區兩欄：左為舞台與控制列（內距 20px），右為 340px 冷灰側欄放計時點。
- **管理頁**：最寬 1240px 置中，內距 24px。表格表頭 36px、列高 48px，表頭與日期組頭都 sticky，日期組頭標出這一段畫面的時間範圍。
- 控制項高度 32px（一般）與 36px（大按鈕、輸入框）；圖示按鈕 28px。

## Elevation & Depth

平面為主。層次靠冷灰底、白紙、墨色板三種表面的明度差，以及 1px 細線。陰影只給浮在其他東西上面的元件。

### Shadow Vocabulary
- **彈出**（`0 8px 24px rgba(22, 28, 40, 0.14), 0 2px 6px rgba(22, 28, 40, 0.08)`）：對話框、回放舞台上的提示（toast）。
- **膠囊**（`0 6px 18px rgba(22, 28, 40, 0.22), 0 1px 3px rgba(22, 28, 40, 0.16)`）：網頁上的浮動錄製膠囊，要在任何網頁上都浮得起來，所以比彈出更重。
- 切換鈕選中的那一格有一層極淺的 `0 1px 2px` 墊高，屬於元件內部細節。

### Named Rules
**The 紙放在桌上 Rule.** 號碼布、清單卡、表格是平放的紙，只有邊框沒有陰影。

## Shapes

小而克制的圓角：標籤 4px、控制項 6px、卡片與計時板 8px。全圓（999px）只保留給浮動膠囊，圓形只出現在事件點、播放鈕、錄製點與路線車站上。號碼布的虛線撕線、拖放區的虛線框是系統裡僅有的兩種虛線。

**The 膠囊專屬 Rule.** 999px 的藥丸形只用在浮動膠囊，按鈕與標籤都不用。

## Components

### Buttons
- **Shape:** 6px 圓角，高 32px（大按鈕 36px），左右內距 12px（大按鈕 16px），字重 500。
- **Default:** 白底、line-strong 邊框、深色字；hover 換下沉紙底。
- **Primary:** 海軍藍實心白字，例如「停止並存檔」；hover 換 navy-hover。
- **Danger:** 紅底白字，只在確認刪除的對話框裡。
- **Ghost / Icon:** 透明底，hover 疊 6% 墨色；圖示按鈕 28px、text-3 色，刪除類 hover 變危險淺底。
- **Focus:** 全域 2px 聚焦藍外框，外推 2px。停用時透明度 0.5。
- **Link:** 連結藍、500 字重，hover 才出現底線。

### Chips
- **Style:** 20px 高、4px 圓角、11px 字。預設冷灰底；匯入用海軍淺底；遮罩與警告用警告淺底。

### Cards / Containers（清單卡）
- 白紙、1px line 邊框、8px 圓角、無陰影；列與列之間用冷灰底色細線分隔。

### Inputs / Fields
- 36px 高、6px 圓角、line-strong 邊框、白底，游標色海軍藍。
- **Focus:** 邊框換聚焦藍，加 3px 20% 聚焦藍光暈。**Error:** 邊框換危險紅，下方 11px 危險墨字說明。
- 欄位標籤 12px／500，說明 11px／text-3。勾選框用海軍藍 accent。

### Navigation（切換）
- 分段切換：line 色底槽、2px 內距；每格 24px 高、11px 字；選中那格白底、海軍藍字、500 字重。用在計時點的「列表／路線」切換。

### 號碼布（Signature）
白紙卡，頂部海軍藍色帶寫專案與 Barlow 大編號，色帶下緣是 2px 白色半透明虛線撕線。號碼布不放別針孔（2026-12-01 依使用者要求拿掉，避免和按鈕、編號擠在一起）。

### 計時板（Signature）
墨色板、8px 圓角。左邊是「錄製中」（金橘點加脈動圈）與最後一筆事件，右邊是 44px 金橘 Barlow 大時間。脈動圈 1.6 秒一輪，prefers-reduced-motion 時關閉。

### 計時點（Signature）
兩種檢視，切換狀態會記住。
- **列表：** 每列是「時間／事件點／名稱與路徑／與上一點的間隔」四欄。
- **路線：** 換頁是車站（15px 白心、3px 海軍藍框），掛在 5px 海軍藍軌道上，其他事件以小點掛在兩站之間。
- **事件點階級：** 10px 海軍藍＝換頁、開始錄製；7px 海軍中調＝角色、情境；5px 灰＝動作、重設。大小與顏色固定，side panel、回放時間軸、管理頁時間條三處共用。
- **狀態：** 錄製中的最新一點用金橘（列表淺底、車站金橘框加光圈）；回放時的目前位置用海軍淺底與海軍藍粗體。

### 摘要計時板（全部錄製頁，2026-12-01）

海軍藍底的長條，下緣號碼布同款虛線撕線；左側三格大號 Barlow 數字（段數、總長度、容量，單位小字），右側最近 14 天的長條（有錄製淺藍 `--st-blue-300` 一類、今天白色、沒錄的日子淡白底線）。和墨色計時板區分：墨色只用在錄製中的時間，海軍藍用在摘要統計。

### 浮動膠囊（Signature）
放在網頁上的 Shadow DOM 裡，外層加 `rr-block`，不會被錄進去。40px 高墨色藥丸、膠囊陰影，內含「錄製中」、18px 金橘時間、停止等按鈕與拖曳把手。四種狀態：錄製中、收合（只剩點與時間）、暫停（回放期間，時間變灰、點變灰色方塊）、已存好（白底成功墨字加連結）。

### 回放控制列
白紙條：36px 海軍藍圓形播放鈕、墨色小板上的 20px 時間、4px 時間軸（已播放段海軍藍、14px 白心海軍藍框把手、事件點依階級標在軸上）、速度切換。

### 捲軸（2026-12-01 確認）

所有可捲動區域（小選單、side panel、全部錄製表格、回放計時點清單）用同一套：標題列與底部固定，只有中間內容捲動；捲軸細（可見約 4px、點擊範圍 10px）、圓角、透明軌道、上下各留 6px；平常隱藏，滑鼠移入、捲動或鍵盤聚焦時出現，停止約 1 秒後淡出；顏色平常 `--st-line-hover`、滑過 `--st-text-3`、拖曳中 `--st-navy`；上方或下方還有內容時顯示 16px 白色（或所在底色）漸層提示，捲到頂或底就消失；有會固定到頂端的表頭時（例如全部錄製的表頭與日期組頭），不畫上方漸層，固定的表頭本身就是提示；用 `scrollbar-gutter: stable`，捲軸出現時內容不左右移動。

### 提示列與匯入區
提示列 6px 圓角、12px 字，警告／成功／錯誤三色淺底配墨字。匯入區是 line-strong 虛線框、海軍藍圖示，拖進來時邊框換海軍藍、底換海軍淺底。

## Do's and Don'ts

### Do:
- **Do** 把金橘 live 只留給「正在錄製」：計時、錄製點、膠囊、錄製中那一列。
- **Do** 回放的目前位置用 navy-soft 底與海軍藍字。
- **Do** 事件點固定用 10／7／5px 三階（換頁與開始錄製／角色與情境／動作與重設），每個畫面都一樣。
- **Do** 所有數字用 Barlow Semi Condensed 加 tabular-nums。
- **Do** 錄製點旁一定有「錄製中」文字或跑動的時間。
- **Do** 實作時把 tokens 對應成 CSS 變數，再接進 Tailwind theme 與 shadcn 的變數。
- **Do** 浮動膠囊放在 Shadow DOM 並加 rr-block。

### Don't:
- **Don't** 用金橘做按鈕、連結、選取或一般強調。
- **Don't** 用大紅錄製鈕加一般卡片清單的錄影工具樣板。
- **Don't** 把 999px 藥丸形用在膠囊以外的元件。
- **Don't** 給號碼布、清單卡、表格加陰影。
- **Don't** 沿用 TrendLink 或 wireframe Tweaks 面板的元件樣式、字型、圓角；只沿用色系。
- **Don't** 從 Google Fonts 或任何外部來源載入字型，也不要打包中文字型；中文一律用系統字型堆疊（台灣標準字形），只打包 Barlow Semi Condensed。
