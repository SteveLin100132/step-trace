import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@/styles/globals.css";
import { App } from "./App";

// 獨立小視窗（管理與回放共用）。由 service worker 用 chrome.windows.create({ type: "popup" }) 打開，
// 頁面要開它請用 `@/lib/background/client` 的 openManager(route)。
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
