# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Chrome 擴充功能（Manifest V3）。打包用 WXT（Vite、TypeScript）。擴充功能頁面（side panel、回放頁、管理頁）用 React＋Tailwind＋shadcn，網頁上的浮動錄製狀態用原生 DOM＋Shadow DOM。錄製用 `rrweb@2.2.2`、`rrweb-player@2.2.2`，zip 用 `fflate@0.8.3`。細節見 `docs/requirements.mdx`。

## Users

公司內部的 PM、設計師、QA。他們懂產品，但不一定懂技術。

使用情境：在 staging 或測試站上，照著某個操作情境（例如「員工申請請假後主管核准」）實際操作一遍，把過程錄下來，再：

- 匯出錄製檔交給 AI，AI 對照規格產生驗收文件；
- 或是回放給同事看，確認流程、回報問題。

## Product Purpose

StepTrace 用 rrweb 錄下任何網頁上的操作，在擴充功能裡回放、管理、匯入、匯出錄製檔。

成功的樣子：錄一段操作不需要事前準備，按下開始、照常操作、按下停止就好；錄出來的檔案可以直接交給 AI，或是和 wireframe 專案的錄製工具互相匯入。

## Positioning

錄的不是影片，而是可以被 AI 讀懂的操作紀錄。錄製檔裡有固定格式的自訂事件（換頁、切換角色、情境、模擬動作），AI 會用腳本轉成操作時間軸，對照規格產生驗收文件。格式和 wireframe 專案 Tweaks 面板裡的錄製工具相容。

## Operating Context

- 側邊的 side panel 一邊開著，一邊在網頁上操作，所以 side panel 是窄欄（約 320 到 400px），而且不能搶走對網頁的注意力。
- 錄製時網頁角落有一個浮動的錄製狀態，提醒還在錄。
- 回放和管理全部錄製在擴充功能自己的分頁進行，通常是錄完之後的檢查、整理、匯出。
- 錄製檔會用 JSON 或 zip 在同事之間傳遞，並交給 AI。

## Capabilities and Constraints

完整功能與已確認的決定見 `docs/requirements.mdx`。重點：

- 只錄起始分頁，換頁、換網域都接在同一段錄製裡。
- 密碼一律遮罩，其他輸入預設遮罩，可以在開始前取消。
- 網頁可以用 `postMessage` 送出 `role`、`scenario`、`action`、`reset`、`page` 事件。
- 錄製工具自己的介面不能被錄進去（`rr-block`、Shadow DOM）。
- 用語：「操作情境」是一段錄製的名稱；「錄製」是一段；「匯入」是從檔案加進來的錄製；`project` 預設是網域。
- 介面語言是繁體中文（台灣）。

## Brand Commitments

- 名稱：只用英文「StepTrace」（2026-12-01 起不再使用中文名「步跡」），工具列、介面、Chrome 商店都一樣。
- 色系沿用聯和趨動 TrendLink 的品牌色（海軍藍 `#1b4f9c` 為主、金橘 `#ed9b26` 為輔、偏藍的冷灰階，語意色同 TrendLink）。色票來源：trendlink-design skill 的 `tokens/colors.css`。
- 只沿用色系。字型、元件、圓角、版面都重新設計，不沿用 TrendLink 的元件規範，也不沿用參考實作（wireframe Tweaks 面板）的樣式。

## Evidence on Hand

- 需求文件：`docs/requirements.mdx`。
- 參考實作：`ai-agent-rulesync` repo 的 `.rulesync/skills/feature-wireframe/assets/tweaks/`（只參考功能和行為）。
- 還沒有真實的錄製資料、使用者回饋或商店素材，畫面稿裡的資料都是示意用的。

## Product Principles

1. 錄製不打擾操作：開始和停止要快，錄製中只留最少的狀態提示，注意力留在網頁上。
2. 看得出錄到了什麼：錄製中、暫停、遮罩、匯入、版本不符這些狀態都要說清楚，不讓使用者猜。
3. 錄製檔是給人和 AI 讀的：名稱、事件、時間要清楚可辨。
4. 不會意外弄丟或洩漏資料：刪除前確認，預設遮罩，容量過大時提醒。

## Accessibility & Inclusion

沒有額外指定的標準，以 WCAG AA 對比與完整的鍵盤操作為基本要求。錄製中的紅點不能只用顏色表達狀態，要搭配文字或時間。
