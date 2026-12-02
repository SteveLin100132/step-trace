# 錄製檔測試資料

依參考實作（wireframe 專案 `tweaks/recorder.ts`）的寫法手寫的錄製檔：rrweb 事件陣列，每次載入頁面是 type 4（Meta）＋ type 2（完整快照），操作是 type 3，自訂事件是 type 5 的 `{ tag, payload }`。時間從 `1796000000000` 起算。

| 檔案 | 內容 |
|---|---|
| `reference-basic.json` | 參考實作一次錄完：`recording-start`、`page`（含同一頁的重複 `page`、`denied`）、`role`、`action`、`scenario`、`reset`、`recording-stop` |
| `reference-resumed.json` | 參考實作重新整理兩次後換頁：接續的 `recording-start`（`resumed: true`）、重複的 `page`；rrweb 版本是 `2.0.0-alpha.11` |
| `no-recording-start.json` | 其他工具錄的 rrweb 檔，沒有自訂事件 |
| `extension-cross-domain.json` | 擴充功能的格式：`project`、`maskInputs`、自動寫入的 `page`（`url`、`title`）、跨網域、同一頁重新整理 |

之後拿到參考實作真正匯出的檔案時，放進這個資料夾並在測試裡加一組比對。
