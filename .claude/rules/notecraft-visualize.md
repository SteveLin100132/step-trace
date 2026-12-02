---
paths:
  - "docs/**"
  - ".notecraft/**"
---

# NoteCraft 視覺化與插圖規範

目標是**幫助理解**，不是每篇都要有圖。調性：專業、克制，像技術文件或顧問報告裡的圖，不走 Q 版或卡通路線。
生成流程依 `.claude/skills/content-visualize/SKILL.md`，視覺樣式依 trendlink-design skill。

## `@ai-visualize` 標記

```mdx
{/_ @ai-visualize
id: customer-field-masking
type: motion
prompt: |
核心洞察：同一筆客戶資料，admin 與 viewer 拿到的 payload 不同，遮蔽在後端完成。
互動：tab 切換 admin／viewer，按鈕「送出請求」逐步播放。
圖形：左側瀏覽器、中間 API guard 與 service、右側 DB；回傳的 JSON 中 email、phone 在 viewer 時顯示 null 並標橘。
資料/數值：customers 欄位 id、name、email、phone、status。
caption: 切換角色，看 payload 在哪一層被遮蔽
status: pending
_/}
```

- `id` 為 kebab-case，同時是元件檔名 `.notecraft/components/<id>.tsx`
- `type`：`diagram`、`chart`、`timeline`、`table`、`motion`、`free`（只是提示）
- `status`：`pending` 待生成、`generated` 已生成（明確要求才重生）、`locked` 永遠跳過、`failed` 生成失敗
- prompt 一定寫「互動」與「圖形」兩段；有數值就寫「資料/數值」
- 標記不要包在 ` ``` ` 圍欄裡（會把 prompt 顯示給讀者）
- 生成後 skill 會在標記下方寫入 `GeneratedFrame` 與 import，不要手動改格式；有互動才加 `client:visible`
- 請 Claude 處理時說「處理 `docs/xxx.mdx` 的視覺化標記」

## 何時加互動元件

- 內容有「變化、取捨、流程、比較」才下標記；純觀念或查表型文件只用文字與表格
- **互動優先**：slider、stepper／tab 走查、並排模擬、逐步揭露動畫；內容本質靜態（查表、結構快照）才用靜態圖

## 圖形

- 首選資訊圖形：時間軸、甘特圖、流程圖、泳道圖、狀態機、雷達圖、座標圖、架構圖、看板
- 需要具象畫面時只畫物件或場景的簡化示意（伺服器、文件、佇列、瀏覽器）
- **不畫 Q 版人物**（大頭、腮紅、表情、冒汗、歡呼）；表示「人／角色」用中性角色標籤或簡單剪影
- 不加裝飾元素（星光、彩帶、太陽、樹、金幣）
- 圖要參與互動：隨 state 改變位置、長度、數量、顏色，不是旁邊放一張裝飾圖

## 視覺風格

- 細線 1–2px、無粗黑外框；以面積、色塊、留白區分層次
- 主色藍 + 輔色橘 + 中性灰（trendlink-design token）；語意色只用於狀態（完成、警示）
- 文字標籤清楚對齊；有數值標數值與單位；有軸畫刻度與格線
- **底要乾淨**：整塊背景白底 `#ffffff` + 1px `#e1e6ee` 細框；SVG 背景 rect 寫 `x="0.5" y="0.5"`、寬高各減 1
- 不用 `#f6f8fb` 等灰底整塊墊底；物件底下不墊淺色橢圓或大色塊

## 元件實作

- 檔案 `.notecraft/components/<id>.tsx`：default export、無 required props、根元素不自帶卡片外框（外框由 frame 提供）
- import 白名單：`react`、`react-dom`、`motion`、`recharts`、`d3`、`lucide-react`、`clsx`、`tailwind-merge`、`three`
- 3D（`three`）只在空間關係是重點、或作者明確要求時用；寫法依 `content-visualize` SKILL.md「3D 元件（three）」，HTML 部分仍照本檔用 inline style
- **不從別的生成元件 import**；圖直接寫在檔內（SVG JSX，拆成檔內小函式元件）
- **顏色用檔內常數**對應 trendlink-design token 值，以 inline style／SVG 屬性套用（生成元件的 Tailwind class 不會被編譯）
- SVG 要有 `viewBox`、`width="100%"`、`role="img"` 與描述畫面的 `aria-label`
- 禁止 emoji；尊重 `useReducedMotion()`（關閉動畫時直接呈現終態）
- 按鈕列、選項不用 `<ul>`／`<ol>`（prose 樣式會加編號或圓點），改 `<div role="group">`

### 滿版

- 根元素 `width: "100%"`，不設 `maxWidth` + `margin: auto`
- 橫向延展的圖（時間軸、甘特圖、並排面板）用 ResizeObserver 量 SVG 實際寬度，讓 `viewBox` 寬 ＝ 像素寬
  （設最小設計寬度，窄螢幕才等比縮小），座標依寬度計算；量測 hook 寫在該元件檔內

```tsx
function useMeasuredWidth(min: number) {
  const ref = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(min);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(min, entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [min]);
  return { ref, width };
}
```

## 獨立插圖（選用）

- 只在一張圖明顯幫助理解時才放（公認模型圖、架構圖）；緊接著已有互動元件表達同一件事就不放
- 路徑 `docs/assets/illustrations/<筆記slug>-<主題>.svg`，手寫 SVG，風格同上；插圖傳達概念，不是 logo 或情境漫畫
- 以相對路徑嵌入：`![描述性 alt](../assets/illustrations/xxx.svg)`
- **`<svg>` 的 `width`／`height` 設為 viewBox 的 2 倍**，`<img>` 才會縮到剛好滿版：
  ```xml
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 320" width="1520" height="640">
  ```
  不寫成與 viewBox 同寬（寬版兩側留白），也不用 `width="100%"`（`<img>` 內沒有固定內在尺寸）

## 驗證

生成或修改元件後在外層跑 `npm run notes:build`，或觀察開著的 `npm run notes:serve`。
