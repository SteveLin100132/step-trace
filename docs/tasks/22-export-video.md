# 22 輸出影片（單段）

- 相依：10、12、18、21
- 參考：`docs/requirements.mdx`「已確認的決定 › 輸出影片」（2026-12-24 使用者選方案 A，第一版只做單段）

## 目標

在回放頁把目前這一段錄製輸出成 MP4，給沒有 StepTrace 的人看。

## 範圍

- **擷取**（`src/lib/transfer/video.ts`）：`getDisplayMedia`（`preferCurrentTab`）→ `CropTarget` 裁成 `.replayer-wrapper` → `MediaRecorder`。不加權限、不加套件。
- **播放器**（`ReplayPlayer.tsx`）：`exportVideo()` 從頭播一遍；結束、取消、失敗後都回到原本的時間、速度與略過閒置。
- **介面**：「下載」選單、設定對話框（`ExportVideoDialog.tsx`）、輸出中的進度列（`ExportBar.tsx`）、完成／不完整／失敗的提示列。
- 錄製檔格式不變。

不做：複選或全部輸出、GIF、錄製中的那一段、在網頁上回放時輸出。

## 完成條件

- 輸出的影片能播放、從開頭開始、長度和回放一致，畫面只有回放的內容。
- 可以取消；停止分享、長度不完整都有提示。
- `npm run test`、`typecheck`、`lint`、`build` 都通過。
