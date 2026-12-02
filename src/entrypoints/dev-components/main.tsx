import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { TooltipProvider } from "@/components/ui/tooltip";
import "@/styles/globals.css";
import { Showcase } from "./Showcase";

// 開發用的元件展示頁：只在開發模式存在（見 wxt.config.ts 的 hooks）。
// 開啟：npm run dev 後到 chrome-extension://<id>/dev-components.html
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TooltipProvider>
      <Showcase />
    </TooltipProvider>
  </StrictMode>,
);
