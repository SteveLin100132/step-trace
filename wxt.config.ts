import tailwindcss from "@tailwindcss/vite";
import type { Plugin } from "vite";
import { defineConfig } from "wxt";

/**
 * Chrome 會拒絕載入含有 Unicode 非字元（U+FFFE、U+FFFF、U+FDD0–U+FDEF 等）的 content script，
 * 錯誤訊息是「檔案未使用 UTF-8 編碼」。rrweb 打包的 postcss 有 `"\uFFFE"`，壓縮後會變成原始字元，
 * 所以在輸出前把這些字元換回跳脫寫法（只會出現在字串和正規表示式裡，換成 `\uXXXX` 意思不變）。
 */
function escapeNoncharacters(): Plugin {
  return {
    name: "steptrace:escape-noncharacters",
    enforce: "post",
    generateBundle(_options, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== "chunk") continue;
        // 用 \uXXXX（BMP 以外拆成代理對），字串、樣板字串和正規表示式（有沒有 u 旗標）裡意思都一樣
        chunk.code = chunk.code.replace(/\p{Noncharacter_Code_Point}/gu, (char) =>
          Array.from({ length: char.length }, (_, i) => `\\u${char.charCodeAt(i).toString(16).padStart(4, "0")}`).join(""),
        );
      }
    },
  };
}

// 設定說明：https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: "src",
  modules: ["@wxt-dev/module-react"],
  manifest: {
    name: "StepTrace",
    description: "錄製任何網頁的操作，在擴充功能裡回放、管理，並匯入匯出錄製檔。",
    // scripting：網頁上回放（任務 17）按需注入回放覆蓋層（沒有安裝警告；host_permissions 已經是 <all_urls>）
    permissions: ["storage", "sidePanel", "tabs", "unlimitedStorage", "scripting"],
    host_permissions: ["<all_urls>"],
    // 點工具列圖示出現小選單（src/entrypoints/popup/，任務 14）。
    action: {
      default_title: "StepTrace",
      default_popup: "popup.html",
    },
    // 浮動膠囊（任務 07）在網頁的 Shadow DOM 裡用打包的 Barlow，只開放字型檔
    web_accessible_resources: [{ resources: ["fonts/*.woff2"], matches: ["<all_urls>"] }],
  },
  hooks: {
    // 元件展示頁（src/entrypoints/dev-components/）只在開發模式出現：
    // `npm run dev`（或 `wxt build --mode development`）會有，`npm run build`／`npm run zip` 不會打包進去。
    "entrypoints:resolved": (wxt, entrypoints) => {
      if (wxt.config.mode !== "production") return;
      const index = entrypoints.findIndex((e) => e.name === "dev-components");
      if (index !== -1) entrypoints.splice(index, 1);
    },
  },
  vite: () => ({
    plugins: [tailwindcss(), escapeNoncharacters()],
  }),
});
