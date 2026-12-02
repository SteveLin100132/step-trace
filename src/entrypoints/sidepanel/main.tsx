import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@/styles/globals.css";
import { App } from "./App";

// side panel：錄製控制、最近的錄製、匯入。由工具列小選單的「打開步跡」開啟。
// 網址帶 #import（或 storage.session 的 SIDEPANEL_INTENT_KEY）時捲到匯入區。
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
