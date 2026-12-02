import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@/styles/globals.css";
import { App } from "./App";

// 工具列小選單：待命時輸入名稱開始錄製、錄製中停止，並提供打開 side panel、獨立小視窗的入口。
// 網址帶 ?tabId=<id> 時固定看那個分頁（e2e 在一般分頁裡打開 popup.html 用）。
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
