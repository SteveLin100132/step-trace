import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useReducedMotion } from "motion/react";
import { Box, Minus, Pause, Play, Plus, RotateCcw, SkipBack, SkipForward } from "lucide-react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

/* ───────────── 顏色：WebGL 與 canvas 讀不到 CSS 變數，集中成檔內常數並註明 trendlink-design token ───────────── */
const C = {
  navy: 0x1b4f9c, // --blue-700
  blue600: 0x1f5aa6, // --blue-600
  blue500: 0x2c6ebb, // --blue-500
  blue300: 0x7ba6da, // --blue-300
  blue100: 0xd6e4f5, // --blue-100
  orange: 0xed9b26, // --orange-400
  ink: 0x161c28, // --neutral-900
  n200: 0xe1e6ee, // --neutral-200
  n300: 0xcbd3df, // --neutral-300
  n400: 0x9aa6b8, // --neutral-400
  white: 0xffffff, // --neutral-0
} as const;

// 同一組色票給 canvas 畫 UI 線框與 HTML 面板用（字串版）
const S = {
  navy: "#1b4f9c", // --blue-700
  navyDeep: "#163f7d", // --blue-800
  blue600: "#1f5aa6", // --blue-600
  blue500: "#2c6ebb", // --blue-500
  blue300: "#7ba6da", // --blue-300
  blue100: "#d6e4f5", // --blue-100
  blue50: "#eef4fb", // --blue-50
  orange: "#ed9b26", // --orange-400
  orange50: "#fdf4e6", // --orange-50
  ink: "#161c28", // --neutral-900
  ink2: "#262e3d", // --neutral-800
  n700: "#3a4456", // --neutral-700
  n600: "#4f5b6e", // --neutral-600
  n500: "#6c798e", // --neutral-500
  n400: "#9aa6b8", // --neutral-400
  n300: "#cbd3df", // --neutral-300
  n200: "#e1e6ee", // --neutral-200
  n100: "#eef1f6", // --neutral-100
  n50: "#f6f8fb", // --neutral-50
  white: "#ffffff", // --neutral-0
  paused: "#c3cbd8", // --st-paused
  success: "#2e9e6b", // --success-500
} as const;

const H = 480; // 高度固定，SSR 就佔好位置
const FRUSTUM = 14; // 正交相機可視高度（世界單位）
const FOV = 34;
const BURST_DEPTH = 1.8; // 爆炸時沿深度方向拉開的倍數：層與層之間要留得夠開，斜角看時才分得清楚
const ZOOM = { min: 0.6, max: 2.2, step: 0.2 };
const FONT = '-apple-system, "PingFang TC", "Microsoft JhengHei", "Noto Sans TC", sans-serif';

type LayerId = "storage" | "window" | "page" | "rrweb" | "panel" | "capsule" | "popup";
type Phase = "empty" | "idle" | "recording" | "saved" | "replay";
type V3 = [number, number, number];

type Layer = {
  id: LayerId;
  label: string;
  desc: string;
  size: [number, number]; // 寬、高（世界單位）；storage 另外畫
  base: V3; // 合起來（真的畫面）時的位置
  burst: V3; // 爆炸程度 = 1 時多出的位移
  anchor: V3; // 資料流動的起訖點（相對層中心）
};

const LAYERS: Layer[] = [
  {
    id: "storage",
    label: "背景：service worker＋本機儲存",
    desc: "擴充功能的背景程式收下錄製層送來的事件，每 1 秒批次寫進瀏覽器裡的 IndexedDB。錄製只存在這台電腦，匯出才會變成檔案。",
    size: [4, 1.6],
    base: [2.2, -1.6, -0.9],
    burst: [0, -1.4, -4.2],
    anchor: [0, 0.4, 0],
  },
  {
    id: "window",
    label: "獨立小視窗：全部錄製／回放",
    desc: "全部錄製與回放共用的小視窗，沒有分頁列和網址列，不在被錄的分頁裡，所以不會被錄進去。",
    size: [6.4, 4.2],
    base: [-5.6, -2.3, -0.35],
    burst: [-2.4, -0.4, -2.5],
    anchor: [0, 0, 0.05],
  },
  {
    id: "page",
    label: "網頁本體",
    desc: "你正在操作的網頁，上面是 Chrome 的分頁列與工具列。工具列右側的 StepTrace 圖示錄製中會變成金橘色。",
    size: [12, 7.5],
    base: [0, 0, 0],
    burst: [0, 0, 0],
    anchor: [-1.5, -0.3, 0.05],
  },
  {
    id: "rrweb",
    label: "rrweb 錄製層（content script）",
    desc: "StepTrace 放進網頁的錄製程式，看不見，負責記下畫面的每個變化、滑鼠和輸入。只在開始錄製的分頁、錄製中才啟動；換頁後自動重新接上。",
    size: [9, 6.9],
    base: [-1.5, -0.3, 0.04],
    burst: [0, 0, 1.9],
    anchor: [0, 0, 0],
  },
  {
    id: "panel",
    label: "side panel",
    desc: "固定在瀏覽器右側，換頁也不會關。錄製控制、計時點、最近的錄製、匯入都在這裡。",
    size: [3, 6.9],
    base: [4.5, -0.3, 0.06],
    burst: [1.6, 0, 2.6],
    anchor: [0, 0, 0.05],
  },
  {
    id: "capsule",
    label: "浮動膠囊",
    desc: "錄製中出現在網頁角落，可以暫停、停止、取消。和網頁的樣式隔開，不會被錄進錄製檔。",
    size: [2.6, 0.56],
    base: [1.4, -3.15, 0.1],
    burst: [0, 0.6, 3.8],
    anchor: [0, 0, 0.05],
  },
  {
    id: "popup",
    label: "工具列小選單",
    desc: "點工具列的 StepTrace 圖示出現，最快開始與停止錄製；點網頁其他地方就會關掉。",
    size: [2.6, 4.4],
    base: [4.3, 0.95, 0.14],
    burst: [0, 0.9, 5.2],
    anchor: [0, -1.2, 0.05],
  },
];

type Step = {
  title: string;
  desc: string;
  active: LayerId[];
  flows: [LayerId, LayerId][];
  phase: Phase;
  explode: number;
  offset: V3; // 相機相對目標的位置（透視時）
};

const STEPS: Step[] = [
  {
    title: "開小選單",
    desc: "在要錄的分頁點工具列的 StepTrace 圖示，小選單從圖示下方展開。",
    active: ["page", "popup"],
    flows: [],
    phase: "empty",
    explode: 0.35,
    offset: [4, 3, 17],
  },
  {
    title: "填情境與角色",
    desc: "輸入操作情境名稱（必填），角色選填，確認「遮罩所有輸入」。名稱沒填時「開始錄製」不能按。",
    active: ["popup"],
    flows: [],
    phase: "idle",
    explode: 0.5,
    offset: [3, 1.5, 9],
  },
  {
    title: "開始錄製",
    desc: "按「開始錄製」，小選單通知背景程式，背景程式在這個分頁啟動 rrweb 錄製層，建立一段新的錄製。",
    active: ["popup", "storage", "rrweb"],
    flows: [
      ["popup", "storage"],
      ["storage", "rrweb"],
    ],
    phase: "recording",
    explode: 0.85,
    offset: [11, 6, 15],
  },
  {
    title: "在網頁操作",
    desc: "照平常的方式操作。錄製層把每個畫面變化變成事件，送到背景程式，每 1 秒批次寫進本機儲存。換頁時錄製層重新接上，事件接在同一段。",
    active: ["page", "rrweb", "storage"],
    flows: [
      ["page", "rrweb"],
      ["rrweb", "storage"],
    ],
    phase: "recording",
    explode: 1,
    offset: [17, 5, 9],
  },
  {
    title: "膠囊顯示錄製中",
    desc: "網頁角落出現浮動膠囊，side panel 顯示計時板和計時點。膠囊在錄製層之外，不會被錄進去。",
    active: ["capsule", "panel"],
    flows: [],
    phase: "recording",
    explode: 0.45,
    offset: [3, 2, 14],
  },
  {
    title: "停止並存檔",
    desc: "按膠囊的停止鈕，或 side panel、小選單的「停止並存檔」，背景程式把這段收尾存好，膠囊顯示「已存檔」。",
    active: ["capsule", "storage"],
    flows: [["capsule", "storage"]],
    phase: "saved",
    explode: 0.75,
    offset: [13, 5, 13],
  },
  {
    title: "出現在最近的錄製",
    desc: "side panel 的「最近的錄製」最上面多一列，可以回放、下載、刪除。",
    active: ["panel", "storage"],
    flows: [["storage", "panel"]],
    phase: "saved",
    explode: 0.6,
    offset: [8, 3, 12],
  },
  {
    title: "回放",
    desc: "按回放，獨立小視窗從本機儲存讀出事件、重建當時的畫面；回放方式選「網頁上」時，則直接蓋在目前分頁上播放。",
    active: ["window", "storage"],
    flows: [["storage", "window"]],
    phase: "replay",
    explode: 0.85,
    offset: [-8, 4, 16],
  },
];

/* ───────────── canvas 上的簡化 UI 線框 ───────────── */

type Pen = {
  rect: (x: number, y: number, w: number, h: number, fill: string, r?: number, stroke?: string) => void;
  text: (s: string, x: number, y: number, size: number, color: string, weight?: number, align?: CanvasTextAlign) => void;
  circle: (x: number, y: number, r: number, fill: string) => void;
  ctx: CanvasRenderingContext2D;
  k: number;
};

function makePen(ctx: CanvasRenderingContext2D, k: number): Pen {
  return {
    ctx,
    k,
    rect(x, y, w, h, fill, r = 0, stroke) {
      ctx.beginPath();
      ctx.roundRect(x * k, y * k, w * k, h * k, r * k);
      if (fill !== "none") {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      if (stroke) {
        ctx.lineWidth = Math.max(1, 0.02 * k);
        ctx.strokeStyle = stroke;
        ctx.stroke();
      }
    },
    text(s, x, y, size, color, weight = 400, align = "left") {
      ctx.font = `${weight} ${size * k}px ${FONT}`;
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.textBaseline = "middle";
      ctx.fillText(s, x * k, y * k);
    },
    circle(x, y, r, fill) {
      ctx.beginPath();
      ctx.arc(x * k, y * k, r * k, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
    },
  };
}

const recording = (p: Phase) => p === "recording";

function drawPage(p: Pen, phase: Phase) {
  // 瀏覽器分頁列與工具列
  p.rect(0, 0, 12, 7.5, S.white);
  p.rect(0, 0, 12, 0.62, S.n100);
  p.rect(0.25, 0.1, 2.7, 0.52, S.white, 0.12);
  p.text("人資系統 · 請假", 0.45, 0.36, 0.2, S.n700);
  p.rect(3.2, 0.14, 6.6, 0.36, S.white, 0.18, S.n200);
  p.text("hr.example.com/leave", 3.45, 0.32, 0.19, S.n500);
  // 工具列上的 StepTrace 圖示（錄製中金橘）
  p.rect(11.25, 0.13, 0.38, 0.38, recording(phase) ? S.orange : S.navy, 0.08);
  p.text("S", 11.44, 0.33, 0.24, S.white, 700, "center");
  // 網頁內容
  p.rect(0, 0.62, 9, 0.5, S.navy);
  p.text("請假申請", 0.35, 0.87, 0.24, S.white, 600);
  p.text("新增請假單", 0.5, 1.65, 0.34, S.ink, 700);
  p.rect(0.5, 2.05, 5.2, 0.12, S.n200, 0.06);
  p.rect(0.5, 2.3, 3.8, 0.12, S.n200, 0.06);
  const fields = ["假別", "開始日期", "結束日期", "事由"];
  fields.forEach((f, i) => {
    const y = 2.8 + i * 0.85;
    p.text(f, 0.5, y, 0.2, S.n600, 600);
    p.rect(0.5, y + 0.18, i === 3 ? 7.6 : 3.6, 0.44, S.white, 0.08, S.n300);
  });
  p.rect(0.5, 6.55, 1.7, 0.5, S.navy, 0.1);
  p.text("送出申請", 1.35, 6.8, 0.22, S.white, 600, "center");
  p.rect(2.4, 6.55, 1.3, 0.5, S.white, 0.1, S.n300);
  p.text("取消", 3.05, 6.8, 0.22, S.n700, 500, "center");
  // side panel 的位置
  p.rect(9, 0.62, 3, 6.88, S.n50);
  p.ctx.setLineDash([0.12 * p.k, 0.1 * p.k]);
  p.rect(9.15, 0.78, 2.7, 6.56, "none", 0.1, S.n300);
  p.ctx.setLineDash([]);
  p.text("side panel 位置", 10.5, 4.05, 0.18, S.n400, 500, "center");
}

function drawRrweb(p: Pen) {
  const { ctx, k } = p;
  ctx.clearRect(0, 0, 9 * k, 6.9 * k);
  for (let x = 0.3; x < 9; x += 0.4)
    for (let y = 0.3; y < 6.9; y += 0.4) p.circle(x, y, 0.025, "rgba(44,110,187,0.55)"); // --blue-500
  ctx.setLineDash([0.1 * k, 0.08 * k]);
  p.rect(0.04, 0.04, 8.92, 6.82, "none", 0.1, S.blue500);
  // 對應網頁 DOM 的節點框
  [
    [0, 0, 9, 0.5],
    [0.5, 0.75, 3, 0.4],
    [0.5, 2.36, 3.6, 0.44],
    [0.5, 3.21, 3.6, 0.44],
    [0.5, 4.06, 3.6, 0.44],
    [0.5, 4.91, 7.6, 0.44],
    [0.5, 5.93, 1.7, 0.5],
  ].forEach(([x, y, w, h]) => p.rect(x, y, w, h, "rgba(214,228,245,0.35)", 0.06, S.blue300));
  ctx.setLineDash([]);
  p.rect(5.4, 6.25, 3.4, 0.45, "rgba(255,255,255,0.85)", 0.1);
  p.text("記錄 DOM 變化、滑鼠、輸入", 7.1, 6.48, 0.2, S.blue600, 600, "center");
}

function drawCapsule(p: Pen, phase: Phase) {
  if (phase === "saved") {
    p.rect(0, 0, 2.6, 0.56, S.white, 0.28, S.n300);
    p.text("已存檔 · 84 秒", 0.2, 0.28, 0.17, S.n700, 600);
    p.text("開啟 StepTrace →", 2.45, 0.28, 0.16, S.navy, 600, "right");
    return;
  }
  p.rect(0, 0, 2.6, 0.56, S.ink, 0.28);
  p.circle(0.26, 0.28, 0.07, S.orange);
  p.text("錄製中", 0.42, 0.28, 0.16, S.white, 600);
  p.text("01:24", 1.0, 0.28, 0.19, S.orange, 700);
  // 暫停、停止、收合 ｜ 垃圾桶、把手
  p.rect(1.6, 0.2, 0.04, 0.16, S.white);
  p.rect(1.68, 0.2, 0.04, 0.16, S.white);
  p.rect(1.84, 0.2, 0.16, 0.16, S.white, 0.02);
  p.rect(2.08, 0.27, 0.12, 0.03, S.white);
  p.rect(2.26, 0.14, 0.01, 0.28, S.n500);
  p.rect(2.33, 0.2, 0.1, 0.16, S.n400, 0.02);
  p.circle(2.5, 0.22, 0.02, S.n400);
  p.circle(2.5, 0.34, 0.02, S.n400);
}

function drawPopup(p: Pen, phase: Phase) {
  p.rect(0, 0, 2.6, 4.4, S.white, 0.12, S.n300);
  p.rect(0.15, 0.14, 0.26, 0.26, S.navy, 0.06);
  p.text("StepTrace", 0.5, 0.27, 0.17, S.ink, 700);
  p.text("hr.example.com", 2.45, 0.27, 0.12, S.n500, 400, "right");
  p.rect(0, 0.52, 2.6, 0.34, S.navy);
  p.text("專案：hr.example.com", 0.15, 0.69, 0.13, S.white, 500);
  if (recording(phase)) {
    p.text("員工申請請假後主管核准", 0.15, 1.08, 0.15, S.ink, 700);
    p.rect(0.15, 1.28, 2.3, 0.75, S.ink, 0.1);
    p.circle(0.33, 1.5, 0.05, S.orange);
    p.text("錄製中", 0.45, 1.5, 0.12, S.n300);
    p.text("01:24", 0.33, 1.8, 0.3, S.orange, 700);
    p.rect(0.15, 2.18, 1.55, 0.38, S.navy, 0.08);
    p.text("停止並存檔", 0.92, 2.37, 0.14, S.white, 600, "center");
    p.rect(1.78, 2.18, 0.67, 0.38, S.white, 0.08, S.n300);
    p.text("暫停", 2.11, 2.37, 0.13, S.n700, 500, "center");
    p.text("取消錄製（不存檔）", 1.3, 2.75, 0.12, S.n500, 400, "center");
    ["打開 StepTrace", "回放目前錄到的內容", "管理全部錄製"].forEach((m, i) => {
      p.rect(0.1, 3.0 + i * 0.42, 2.4, 0.38, i === 0 ? S.n50 : S.white, 0.06);
      p.text(m, 0.25, 3.19 + i * 0.42, 0.13, S.n700, 500);
    });
    return;
  }
  const filled = phase === "idle";
  p.text("操作情境名稱", 0.15, 1.05, 0.12, S.n600, 600);
  p.rect(0.15, 1.17, 2.3, 0.34, S.white, 0.06, filled ? S.blue500 : S.n300);
  p.text(filled ? "員工申請請假後主管核准" : "員工申請請假後主管核准", 0.25, 1.34, 0.12, filled ? S.ink : S.n400);
  p.text("角色（選填）", 0.15, 1.68, 0.12, S.n600, 600);
  p.rect(0.15, 1.8, 2.3, 0.34, S.white, 0.06, S.n300);
  if (filled) p.text("主管", 0.25, 1.97, 0.12, S.ink);
  p.rect(0.15, 2.28, 0.14, 0.14, S.navy, 0.02);
  p.text("遮罩所有輸入（密碼一律遮罩）", 0.36, 2.35, 0.11, S.n700);
  p.rect(0.15, 2.55, 2.3, 0.38, filled ? S.navy : S.n300, 0.08);
  p.text("開始錄製", 1.3, 2.74, 0.14, S.white, 600, "center");
  ["打開 StepTrace", "管理全部錄製", "匯入錄製檔"].forEach((m, i) => {
    p.text(m, 0.25, 3.18 + i * 0.32, 0.12, S.n700, 500);
  });
  p.rect(0, 4.05, 2.6, 0.01, S.n200);
  p.text("這個網域最近：…", 0.15, 4.23, 0.1, S.n500);
}

function drawPanel(p: Pen, phase: Phase) {
  p.rect(0, 0, 3, 6.9, S.n100);
  p.rect(0, 0, 3, 0.38, S.white);
  const rec = recording(phase);
  p.circle(0.18, 0.19, 0.05, rec ? S.orange : S.success); // 綠點「目前分頁」
  p.text(rec ? "正在錄製 hr.example.com" : "目前分頁 hr.example.com", 0.3, 0.19, 0.12, S.n700, 500);
  if (rec) {
    p.rect(0.15, 0.55, 2.7, 1.9, S.white, 0.1);
    p.rect(0.15, 0.55, 2.7, 0.32, S.navy, 0.1);
    p.text("hr.example.com · #12", 0.28, 0.71, 0.12, S.white, 500);
    p.text("員工申請請假後主管核准", 0.28, 1.05, 0.14, S.ink, 700);
    p.rect(0.28, 1.22, 2.44, 0.7, S.ink, 0.08);
    p.text("01:24", 0.45, 1.6, 0.3, S.orange, 700);
    p.rect(0.28, 2.02, 1.6, 0.32, S.navy, 0.06);
    p.text("停止並存檔", 1.08, 2.18, 0.12, S.white, 600, "center");
    p.rect(1.95, 2.02, 0.77, 0.32, S.white, 0.06, S.n300);
    p.text("暫停", 2.33, 2.18, 0.12, S.n700, 500, "center");
    p.text("計時點", 0.2, 2.75, 0.14, S.ink, 700);
    ["開始錄製", "頁面：請假申請", "頁面：新增請假單", "頁面：送出結果"].forEach((s, i) => {
      const y = 3.15 + i * 0.5;
      if (i < 3) p.rect(0.36, y, 0.03, 0.5, S.blue300);
      p.circle(0.375, y, 0.07, i === 3 ? S.orange : S.navy);
      p.text(s, 0.6, y, 0.12, S.n700);
      p.text(`00:${String(i * 21).padStart(2, "0")}`, 2.8, y, 0.11, S.n500, 400, "right");
    });
    return;
  }
  // 待命：表單＋最近的錄製
  p.rect(0.15, 0.55, 2.7, 2.15, S.white, 0.1);
  p.text("開始新的錄製", 0.3, 0.8, 0.14, S.ink, 700);
  ["操作情境名稱", "角色（選填）", "專案"].forEach((f, i) => {
    p.text(f, 0.3, 1.1 + i * 0.42, 0.1, S.n600, 600);
    p.rect(0.3, 1.18 + i * 0.42, 2.4, 0.22, S.n50, 0.04, S.n200);
  });
  p.rect(0.3, 2.35, 2.4, 0.26, S.n300, 0.06);
  p.text("開始錄製", 1.5, 2.48, 0.11, S.white, 600, "center");
  p.text("最近的錄製", 0.2, 3.0, 0.14, S.ink, 700);
  p.text("小視窗 | 網頁上", 2.85, 3.0, 0.1, S.n500, 400, "right");
  p.text("這個網域 3", 0.2, 3.3, 0.1, S.navy, 600);
  p.rect(0.2, 3.38, 0.6, 0.02, S.navy);
  p.text("全部 5", 1.0, 3.3, 0.1, S.n500);
  const rows =
    phase === "saved" || phase === "replay"
      ? ["員工申請請假後主管核准", "主管退回請假單", "員工查詢假別餘額"]
      : ["主管退回請假單", "員工查詢假別餘額", "人資匯出請假紀錄"];
  rows.forEach((r, i) => {
    const y = 3.55 + i * 0.62;
    const fresh = i === 0 && (phase === "saved" || phase === "replay");
    p.rect(0.15, y, 2.7, 0.54, fresh ? S.blue50 : S.white, 0.06, fresh ? S.blue500 : undefined);
    p.text(r, 0.28, y + 0.19, 0.11, S.ink, 600);
    p.text(fresh ? "今天 14:32 · 1:24" : "昨天 · 2:10", 0.28, y + 0.4, 0.09, S.n500);
    p.circle(2.45, y + 0.27, 0.07, S.blue100);
    p.circle(2.68, y + 0.27, 0.07, S.n100);
  });
  p.rect(0.15, 5.5, 2.7, 0.3, S.white, 0.06, S.n300);
  p.text("管理全部錄製（5）", 1.5, 5.65, 0.1, S.navy, 600, "center");
  p.ctx.setLineDash([0.06 * p.k, 0.05 * p.k]);
  p.rect(0.15, 5.95, 2.7, 0.75, "none", 0.08, S.n300);
  p.ctx.setLineDash([]);
  p.text("拖曳 JSON 或 zip 檔到這裡", 1.5, 6.32, 0.1, S.n500, 400, "center");
}

function drawWindow(p: Pen, phase: Phase) {
  p.rect(0, 0, 6.4, 4.2, S.white, 0.1, S.n300);
  p.rect(0, 0, 6.4, 0.32, S.n100, 0.1);
  [0.2, 0.38, 0.56].forEach((x) => p.circle(x, 0.16, 0.055, S.n300));
  p.text(phase === "replay" ? "StepTrace · 回放" : "StepTrace · 全部錄製", 3.2, 0.16, 0.13, S.n600, 500, "center");
  if (phase === "replay") {
    p.text("← 全部錄製", 0.2, 0.55, 0.12, S.navy, 600);
    p.text("員工申請請假後主管核准", 1.25, 0.55, 0.14, S.ink, 700);
    p.rect(0.2, 0.75, 4.4, 2.8, S.ink, 0.06);
    p.rect(0.45, 0.95, 3.9, 2.25, S.white, 0.04);
    p.rect(0.45, 0.95, 3.9, 0.22, S.navy);
    [1.45, 1.85, 2.25].forEach((y) => p.rect(0.65, y, 1.8, 0.2, S.white, 0.03, S.n300));
    p.circle(2.2, 2.35, 0.12, "rgba(44,110,187,0.35)");
    p.circle(2.2, 2.35, 0.05, S.blue500);
    p.rect(0.45, 3.32, 3.9, 0.05, S.ink2);
    p.rect(0.45, 3.32, 1.9, 0.05, S.blue300);
    [0.8, 1.6, 2.9].forEach((x) => p.circle(0.45 + x, 3.345, 0.05, S.navy));
    p.text("計時點", 4.8, 0.95, 0.13, S.ink, 700);
    ["開始錄製", "頁面：請假申請", "頁面：新增請假單", "頁面：送出結果"].forEach((s, i) => {
      const y = 1.3 + i * 0.42;
      p.rect(4.75, y - 0.17, 1.5, 0.34, i === 1 ? S.blue50 : S.white, 0.05);
      p.text(s, 4.85, y, 0.1, S.n700, i === 1 ? 600 : 400);
    });
    p.rect(0.2, 3.7, 4.4, 0.36, S.ink, 0.06);
    p.text("00:31 / 01:24     1×  2×  4×", 0.4, 3.88, 0.12, S.white, 500);
    return;
  }
  p.text("全部錄製", 0.2, 0.6, 0.17, S.ink, 700);
  p.rect(0.2, 0.82, 6.0, 0.72, S.navy, 0.08);
  ["5 段", "9 分", "3.2 MB"].forEach((t, i) => p.text(t, 0.4 + i * 1.3, 1.18, 0.2, S.white, 700));
  [2, 0, 1, 3, 0, 1, 2, 0, 0, 1, 3, 1, 0, 2].forEach((v, i) =>
    p.rect(4.3 + i * 0.13, 1.42 - Math.max(0.03, v * 0.15), 0.08, Math.max(0.03, v * 0.15), i === 13 ? S.white : S.blue300),
  );
  p.rect(0.2, 1.7, 2.2, 0.3, S.n50, 0.05, S.n200);
  p.text("搜尋操作情境", 0.3, 1.85, 0.1, S.n400);
  p.rect(2.5, 1.7, 1.2, 0.3, S.navy, 0.05);
  p.text("網域：hr…", 2.6, 1.85, 0.1, S.white, 500);
  p.text("今天", 0.2, 2.22, 0.11, S.n500, 600);
  ["員工申請請假後主管核准", "主管退回請假單", "員工查詢假別餘額", "人資匯出請假紀錄"].forEach((r, i) => {
    const y = 2.38 + i * 0.42;
    p.rect(0.2, y, 6.0, 0.38, i % 2 ? S.white : S.n50, 0.04);
    p.rect(0.3, y + 0.12, 0.14, 0.14, S.white, 0.02, S.n300);
    p.text(r, 0.55, y + 0.19, 0.11, S.ink, 600);
    p.text("hr.example.com", 2.95, y + 0.19, 0.1, S.blue600);
    p.text("主管", 4.3, y + 0.19, 0.1, S.n600);
    p.text("1:24", 5.2, y + 0.19, 0.1, S.n600);
  });
}

const DRAW: Partial<Record<LayerId, (p: Pen, phase: Phase) => void>> = {
  page: drawPage,
  rrweb: (p) => drawRrweb(p),
  capsule: drawCapsule,
  popup: drawPopup,
  panel: drawPanel,
  window: drawWindow,
};

/* ───────────── three 場景 ───────────── */

type LayerObj = {
  def: Layer;
  group: THREE.Group;
  faces: { mat: THREE.Material & { opacity: number }; base: number }[];
  edges: THREE.LineBasicMaterial[];
  canvas?: HTMLCanvasElement;
  tex?: THREE.CanvasTexture;
  k: number;
};

type Api = {
  goStep: (i: number) => void;
  setExplode: (v: number) => void;
  focusLayer: (id: LayerId | null) => void;
  zoom: (d: number) => void;
  reset: () => void;
  setProjection: (iso: boolean) => void;
};

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

export default function ManualExplodedView() {
  const hostRef = useRef<HTMLDivElement>(null);
  const glRef = useRef<HTMLDivElement>(null);
  const labelRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const api = useRef<Api | null>(null);
  const stepRef = useRef(0);
  const explodeCb = useRef<(v: number) => void>(() => undefined);
  const pickCb = useRef<(id: LayerId) => void>(() => undefined);

  const [step, setStep] = useState(0);
  const [explode, setExplode] = useState(STEPS[0].explode);
  const [playing, setPlaying] = useState(false);
  const [iso, setIso] = useState(false);
  const [focus, setFocus] = useState<LayerId | null>(null);
  const [webgl, setWebgl] = useState(true);
  const reduce = useReducedMotion();

  explodeCb.current = (v) => setExplode(v);
  pickCb.current = (id) => setFocus((f) => (f === id ? null : id));

  useEffect(() => {
    const host = hostRef.current;
    const gl = glRef.current;
    if (!host || !gl) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
    } catch {
      setWebgl(false);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);
    gl.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const persp = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200);
    const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    let camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = persp;
    let isoMode = false;
    let aspect = 1.6; // 版面窄時把相機拉遠，畫面才放得下

    scene.add(new THREE.HemisphereLight(0xffffff, C.n200, 2.4));
    const sun = new THREE.DirectionalLight(0xffffff, 0.9);
    sun.position.set(6, 12, 10);
    scene.add(sun);

    /* 建立各層 */
    const THICK = 0.08;
    const objs: LayerObj[] = LAYERS.map((def) => {
      const group = new THREE.Group();
      const faces: LayerObj["faces"] = [];
      const edges: THREE.LineBasicMaterial[] = [];
      const obj: LayerObj = { def, group, faces, edges, k: 0 };
      const edge = (geo: THREE.BufferGeometry, parent: THREE.Object3D) => {
        const m = new THREE.LineBasicMaterial({ color: C.blue300, transparent: true });
        edges.push(m);
        parent.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), m));
      };

      if (def.id === "storage") {
        const swGeo = new THREE.BoxGeometry(1.5, 1.0, 1.2);
        const swMat = new THREE.MeshLambertMaterial({ color: C.blue500, transparent: true });
        const sw = new THREE.Mesh(swGeo, swMat);
        sw.position.set(-0.9, 0, 0);
        edge(swGeo, sw);
        const dbGeo = new THREE.CylinderGeometry(0.62, 0.62, 1.15, 40);
        const dbMat = new THREE.MeshLambertMaterial({ color: C.blue300, transparent: true });
        const db = new THREE.Mesh(dbGeo, dbMat);
        db.position.set(1.0, 0.075, 0);
        edge(dbGeo, db);
        const linkGeo = new THREE.BoxGeometry(0.45, 0.08, 0.08);
        const linkMat = new THREE.MeshLambertMaterial({ color: C.n300, transparent: true });
        const link = new THREE.Mesh(linkGeo, linkMat);
        link.position.set(0.1, 0, 0);
        [sw, db].forEach((m) => (m.userData.layer = def.id));
        group.add(sw, db, link);
        faces.push({ mat: swMat, base: 1 }, { mat: dbMat, base: 1 }, { mat: linkMat, base: 1 });
      } else {
        const [w, h] = def.size;
        const k = w < 4 ? 200 : 128; // 小介面用較高解析度，字才清楚
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(w * k);
        canvas.height = Math.round(h * k);
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        const see = def.id === "rrweb";
        const front = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: !see });
        const sideColor = def.id === "capsule" ? C.ink : def.id === "page" ? C.n200 : C.white;
        const side = new THREE.MeshLambertMaterial({ color: sideColor, transparent: true, opacity: see ? 0 : 1 });
        const geo = new THREE.BoxGeometry(w, h, see ? 0.01 : THICK);
        const mesh = new THREE.Mesh(geo, [side, side, side, side, front, side]);
        mesh.userData.layer = def.id;
        if (see) mesh.renderOrder = 5;
        edge(geo, mesh);
        group.add(mesh);
        faces.push({ mat: front, base: 1 }, { mat: side, base: see ? 0 : 1 });
        Object.assign(obj, { canvas, tex, k });
      }
      scene.add(group);
      return obj;
    });
    const pickables: THREE.Object3D[] = [];
    objs.forEach((o) => o.group.traverse((c) => c instanceof THREE.Mesh && c.userData.layer && pickables.push(c)));

    const paint = (phase: Phase) => {
      objs.forEach((o) => {
        const draw = DRAW[o.def.id];
        if (!draw || !o.canvas || !o.tex) return;
        const ctx = o.canvas.getContext("2d");
        if (!ctx) return;
        ctx.clearRect(0, 0, o.canvas.width, o.canvas.height);
        draw(makePen(ctx, o.k), phase);
        o.tex.needsUpdate = true;
      });
      const cap = objs.find((o) => o.def.id === "capsule");
      if (cap) cap.group.visible = phase === "recording" || phase === "saved";
    };

    /* 資料流動：最多 2 條路徑，每條一條曲線＋6 顆粒子 */
    const FLOW_SLOTS = 2;
    const PER = 6;
    const SEG = 24;
    const flowLines = Array.from({ length: FLOW_SLOTS }, () => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array((SEG + 1) * 3), 3));
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: C.orange, transparent: true, opacity: 0.75 }));
      line.renderOrder = 10;
      scene.add(line);
      return line;
    });
    const dotGeo = new THREE.SphereGeometry(0.11, 12, 8);
    const dotMat = new THREE.MeshBasicMaterial({ color: C.orange });
    const dots = Array.from({ length: FLOW_SLOTS * PER }, () => {
      const m = new THREE.Mesh(dotGeo, dotMat);
      m.renderOrder = 11;
      scene.add(m);
      return m;
    });

    /* 狀態 */
    let explodeV = STEPS[0].explode;
    let active: LayerId[] = STEPS[0].active;
    let focused: LayerId | null = null;
    let flows: [LayerId, LayerId][] = [];
    let tween: { from: number; to: number; t0: number; cFrom: THREE.Vector3; cTo: THREE.Vector3; tFrom: THREE.Vector3; tTo: THREE.Vector3 } | null = null;

    const layerPos = (o: LayerObj, e: number) =>
      new THREE.Vector3(o.def.base[0] + o.def.burst[0] * e, o.def.base[1] + o.def.burst[1] * e, o.def.base[2] + o.def.burst[2] * e * BURST_DEPTH);
    const byId = (id: LayerId) => objs.find((o) => o.def.id === id) as LayerObj;

    const applyExplode = () => objs.forEach((o) => o.group.position.copy(layerPos(o, explodeV)));

    const applyHighlight = () => {
      const lit = focused ? [focused] : active;
      objs.forEach((o) => {
        const on = lit.includes(o.def.id);
        o.faces.forEach((f) => (f.mat.opacity = f.base * (on ? 1 : 0.22)));
        o.edges.forEach((m) => {
          m.color.setHex(on ? C.orange : C.blue300);
          m.opacity = on ? 1 : 0.4;
        });
      });
    };

    const bezier = (a: THREE.Vector3, b: THREE.Vector3, t: number, out: THREE.Vector3) => {
      const c = a.clone().add(b).multiplyScalar(0.5);
      c.y += 1.4;
      const u = 1 - t;
      return out.set(
        u * u * a.x + 2 * u * t * c.x + t * t * b.x,
        u * u * a.y + 2 * u * t * c.y + t * t * b.y,
        u * u * a.z + 2 * u * t * c.z + t * t * b.z,
      );
    };
    const tmp = new THREE.Vector3();
    const updateFlows = (now: number) => {
      flowLines.forEach((line, i) => {
        const f = flows[i];
        line.visible = !!f;
        dots.slice(i * PER, (i + 1) * PER).forEach((d) => (d.visible = !!f));
        if (!f) return;
        const A = byId(f[0]);
        const B = byId(f[1]);
        const a = A.group.position.clone().add(new THREE.Vector3(...A.def.anchor));
        const b = B.group.position.clone().add(new THREE.Vector3(...B.def.anchor));
        const pos = line.geometry.getAttribute("position") as THREE.BufferAttribute;
        for (let s = 0; s <= SEG; s++) {
          bezier(a, b, s / SEG, tmp);
          pos.setXYZ(s, tmp.x, tmp.y, tmp.z);
        }
        pos.needsUpdate = true;
        line.geometry.computeBoundingSphere();
        for (let j = 0; j < PER; j++) {
          const phase = reduce ? j / PER : (now / 1800 + j / PER + i * 0.5) % 1;
          bezier(a, b, phase, dots[i * PER + j].position);
        }
      });
    };

    /* 相機與控制器 */
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.enableZoom = false; // 滾輪留給頁面捲動；縮放走按鈕
    controls.minPolarAngle = THREE.MathUtils.degToRad(20);
    controls.maxPolarAngle = THREE.MathUtils.degToRad(100);
    controls.enableDamping = !reduce;

    const targetFor = (i: number, e: number) => {
      const s = STEPS[i];
      const c = new THREE.Vector3();
      s.active.forEach((id) => c.add(layerPos(byId(id), e)));
      return c.multiplyScalar(1 / s.active.length).lerp(new THREE.Vector3(0, 0, 0), 0.35);
    };
    const camFor = (i: number, target: THREE.Vector3) => {
      const off = new THREE.Vector3(...STEPS[i].offset);
      if (isoMode) off.set(1, 0.9, 1).normalize().multiplyScalar(30);
      else off.multiplyScalar(Math.max(1, 1.6 / aspect));
      return target.clone().add(off);
    };

    let raf = 0;
    let visible = true;
    const v = new THREE.Vector3();
    const frame = (now: number) => {
      raf = 0;
      let keep = false;
      if (tween) {
        const k = Math.min(1, (now - tween.t0) / 750);
        const e = easeInOut(k);
        explodeV = tween.from + (tween.to - tween.from) * e;
        camera.position.lerpVectors(tween.cFrom, tween.cTo, e);
        controls.target.lerpVectors(tween.tFrom, tween.tTo, e);
        applyExplode();
        explodeCb.current(Math.round(explodeV * 100) / 100);
        if (k >= 1) tween = null;
        else keep = true;
      }
      const moving = controls.update();
      updateFlows(now);
      renderer.render(scene, camera);
      const w = host.clientWidth;
      objs.forEach((o, i) => {
        const el = labelRefs.current[i];
        if (!el) return;
        const [lw, lh] = o.def.size;
        v.copy(o.group.position);
        if (o.def.id === "storage") v.y += 1.0;
        else v.add(tmp.set(-lw / 2, lh / 2, 0.05));
        v.project(camera);
        const lx = Math.min(Math.max(((v.x + 1) / 2) * w, 0), Math.max(0, w - el.offsetWidth)); // 不超出左右邊
        const ly = Math.max(((1 - v.y) / 2) * H, el.offsetHeight + 2);
        el.style.transform = `translate(${lx}px, ${ly}px) translate(0, -110%)`;
        el.style.opacity = o.group.visible && v.z < 1 ? (el.dataset.lit === "1" ? "1" : "0.7") : "0";
      });
      if ((moving && !reduce) || (flows.length && !reduce)) keep = true;
      if (keep) invalidate();
    };
    const invalidate = () => {
      if (!raf && visible) raf = requestAnimationFrame(frame);
    };
    controls.addEventListener("change", invalidate);

    const resize = () => {
      const w = host.clientWidth;
      aspect = w / H;
      const fr = Math.max(FRUSTUM, 22 / aspect);
      renderer.setSize(w, H);
      persp.aspect = aspect;
      persp.updateProjectionMatrix();
      ortho.left = (-fr * aspect) / 2;
      ortho.right = (fr * aspect) / 2;
      ortho.top = fr / 2;
      ortho.bottom = -fr / 2;
      ortho.updateProjectionMatrix();
      invalidate();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();

    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) invalidate();
    });
    io.observe(host);

    // 初始：第一步的視角
    applyExplode();
    paint(STEPS[0].phase);
    controls.target.copy(targetFor(0, explodeV));
    camera.position.copy(camFor(0, controls.target));
    controls.update();
    controls.saveState();
    applyHighlight();

    const goCamera = (i: number, toExplode: number) => {
      const tTo = targetFor(i, toExplode);
      const cTo = camFor(i, tTo);
      if (reduce) {
        explodeV = toExplode;
        applyExplode();
        explodeCb.current(toExplode);
        controls.target.copy(tTo);
        camera.position.copy(cTo);
        controls.update();
      } else {
        tween = {
          from: explodeV,
          to: toExplode,
          t0: performance.now(),
          cFrom: camera.position.clone(),
          cTo,
          tFrom: controls.target.clone(),
          tTo,
        };
      }
      invalidate();
    };

    /* 點選：pointerdown→up 位移小於 4px 才算點；座標以 getBoundingClientRect 換算 */
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
      const r = renderer.domElement.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const hit = ray.intersectObjects(pickables, false).find((h) => h.object.visible && h.object.parent?.visible !== false);
      if (hit) pickCb.current(hit.object.userData.layer as LayerId);
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);

    api.current = {
      goStep: (i) => {
        const s = STEPS[i];
        active = s.active;
        flows = s.flows;
        paint(s.phase);
        applyHighlight();
        goCamera(i, s.explode);
      },
      setExplode: (e) => {
        tween = null;
        explodeV = e;
        applyExplode();
        invalidate();
      },
      focusLayer: (id) => {
        focused = id;
        applyHighlight();
        invalidate();
      },
      zoom: (d) => {
        camera.zoom = THREE.MathUtils.clamp(camera.zoom + d, ZOOM.min, ZOOM.max);
        camera.updateProjectionMatrix();
        invalidate();
      },
      reset: () => {
        tween = null;
        camera.zoom = 1;
        camera.updateProjectionMatrix();
        goCamera(stepRef.current, STEPS[stepRef.current].explode);
      },
      setProjection: (nextIso) => {
        if (nextIso === isoMode) return;
        isoMode = nextIso;
        const next = nextIso ? ortho : persp;
        next.zoom = camera.zoom;
        next.updateProjectionMatrix();
        camera = next;
        controls.object = camera;
        tween = null;
        controls.target.copy(targetFor(stepRef.current, explodeV));
        camera.position.copy(camFor(stepRef.current, controls.target));
        controls.update();
        invalidate();
      },
    };
    api.current.goStep(stepRef.current);

    return () => {
      api.current = null;
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      controls.removeEventListener("change", invalidate);
      controls.dispose();
      scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh || o instanceof THREE.LineSegments || o instanceof THREE.Line)) return;
        o.geometry.dispose();
        const mats: THREE.Material[] = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => {
          Object.values(m).forEach((val) => val instanceof THREE.Texture && val.dispose());
          m.dispose();
        });
      });
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, [reduce]);

  useEffect(() => {
    stepRef.current = step;
    api.current?.goStep(step);
  }, [step]);

  useEffect(() => {
    api.current?.focusLayer(focus);
  }, [focus]);

  useEffect(() => {
    api.current?.setProjection(iso);
  }, [iso]);

  useEffect(() => {
    if (!playing) return;
    const t = window.setInterval(() => {
      setStep((i) => {
        if (i >= STEPS.length - 1) {
          setPlaying(false);
          return i;
        }
        return i + 1;
      });
    }, 3200);
    return () => window.clearInterval(t);
  }, [playing]);

  const go = (d: number) => {
    setPlaying(false);
    setFocus(null);
    setStep((i) => Math.min(STEPS.length - 1, Math.max(0, i + d)));
  };
  const togglePlay = () => {
    setFocus(null);
    if (!playing && step === STEPS.length - 1) setStep(0);
    setPlaying((p) => !p);
  };

  const s = STEPS[step];
  const focusLayer = focus ? LAYERS.find((l) => l.id === focus) : null;

  const iconBtn: CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: 32,
    height: 32,
    borderRadius: 6,
    border: `1px solid ${S.n200}`,
    background: S.white,
    color: S.n700,
    cursor: "pointer",
  };
  const chip = (on: boolean, lit: boolean): CSSProperties => ({
    fontSize: 12,
    lineHeight: "16px",
    padding: "4px 9px",
    borderRadius: 999,
    border: `1px solid ${on ? S.navy : lit ? S.orange : S.n200}`,
    background: on ? S.navy : lit ? S.orange50 : S.white,
    color: on ? S.white : S.n700,
    cursor: "pointer",
    fontWeight: on || lit ? 600 : 400,
  });

  return (
    <div className="not-prose mev-root" style={{ width: "100%", display: "flex", flexDirection: "column", gap: 12 }}>
      <style>{`
        .mev-root button:focus-visible, .mev-root input:focus-visible { outline: 2px solid ${S.blue500}; outline-offset: 2px; }
        .mev-root .mev-icon:hover { background: ${S.n50}; }
        .mev-root input[type=range] { accent-color: ${S.navy}; }
      `}</style>
      <div
        ref={hostRef}
        role="img"
        aria-label={`StepTrace 的介面拆成七層的立體圖。由後往前：背景的 service worker 與本機儲存、全部錄製與回放的獨立小視窗、網頁本體（含瀏覽器工具列）、看不見的 rrweb 錄製層、右側的 side panel、網頁角落的浮動膠囊、工具列小選單。目前第 ${step + 1} 步「${s.title}」，相關的層是：${s.active
          .map((id) => LAYERS.find((l) => l.id === id)?.label)
          .join("、")}。`}
        style={{ position: "relative", width: "100%", height: H, overflow: "hidden" }}
      >
        <div ref={glRef} aria-hidden="true" style={{ position: "absolute", inset: 0, cursor: "grab" }} />
        {LAYERS.map((l, i) => {
          const lit = focus ? focus === l.id : s.active.includes(l.id);
          return (
            <span
              key={l.id}
              ref={(el) => {
                labelRefs.current[i] = el;
              }}
              aria-hidden="true"
              data-lit={lit ? "1" : "0"}
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                zIndex: lit ? 2 : 1,
                pointerEvents: "none",
                whiteSpace: "nowrap",
                fontSize: 12,
                fontWeight: 600,
                padding: "2px 7px",
                borderRadius: 4,
                opacity: 0,
                background: lit ? S.navy : "rgba(255,255,255,0.92)",
                color: lit ? S.white : S.n600,
                border: `1px solid ${lit ? S.navy : S.n200}`,
                transition: "background 200ms, color 200ms",
              }}
            >
              {l.label}
            </span>
          );
        })}
        {!webgl && (
          <p style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", margin: 0, fontSize: 14, color: S.n500 }}>
            這個瀏覽器無法顯示 3D，可以用下方按鈕逐步看每一層與每個步驟的說明。
          </p>
        )}
      </div>

      {/* 步驟說明 */}
      <div aria-live="polite" style={{ minHeight: 76, borderLeft: `3px solid ${S.orange}`, paddingLeft: 12 }}>
        <div style={{ fontSize: 12, color: S.n500, fontWeight: 600, letterSpacing: 0.3 }}>
          步驟 {step + 1}／{STEPS.length}
        </div>
        <div style={{ fontSize: 16, fontWeight: 700, color: S.ink, margin: "2px 0 4px" }}>{focusLayer ? focusLayer.label : s.title}</div>
        <div style={{ fontSize: 14, lineHeight: 1.6, color: S.n700 }}>{focusLayer ? focusLayer.desc : s.desc}</div>
      </div>

      {/* 步驟控制 */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
        <div role="group" aria-label="步驟控制" style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <button type="button" className="mev-icon" style={iconBtn} aria-label="上一步" onClick={() => go(-1)} disabled={step === 0}>
            <SkipBack size={16} />
          </button>
          <button type="button" className="mev-icon" style={{ ...iconBtn, background: S.navy, color: S.white, borderColor: S.navy }} aria-label={playing ? "暫停逐步播放" : "逐步播放"} onClick={togglePlay}>
            {playing ? <Pause size={16} /> : <Play size={16} />}
          </button>
          <button type="button" className="mev-icon" style={iconBtn} aria-label="下一步" onClick={() => go(1)} disabled={step === STEPS.length - 1}>
            <SkipForward size={16} />
          </button>
        </div>
        <div role="group" aria-label="跳到步驟" style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          {STEPS.map((st, i) => (
            <button
              key={st.title}
              type="button"
              aria-label={`第 ${i + 1} 步：${st.title}`}
              aria-current={i === step ? "step" : undefined}
              onClick={() => {
                setPlaying(false);
                setFocus(null);
                setStep(i);
              }}
              style={{
                fontSize: 12,
                padding: "4px 8px",
                borderRadius: 6,
                border: `1px solid ${i === step ? S.navy : S.n200}`,
                background: i === step ? S.blue50 : S.white,
                color: i === step ? S.navy : i < step ? S.n700 : S.n500,
                fontWeight: i === step ? 700 : 500,
                cursor: "pointer",
              }}
            >
              {i + 1}. {st.title}
            </button>
          ))}
        </div>
      </div>

      {/* 檢視控制 */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 16 }}>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: S.n700, flex: "1 1 220px" }}>
          <span style={{ whiteSpace: "nowrap", fontWeight: 600 }}>爆炸程度</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={explode}
            aria-valuetext={explode < 0.05 ? "合起來，像真的畫面" : `拉開 ${Math.round(explode * 100)}%`}
            onChange={(e) => {
              const val = Number(e.target.value);
              setPlaying(false);
              setExplode(val);
              api.current?.setExplode(val);
            }}
            style={{ flex: 1, minWidth: 120 }}
          />
          <span style={{ width: 40, textAlign: "right", fontVariantNumeric: "tabular-nums", color: S.n500 }}>{Math.round(explode * 100)}%</span>
        </label>
        <div role="group" aria-label="投影方式" style={{ display: "inline-flex", border: `1px solid ${S.n200}`, borderRadius: 6, overflow: "hidden" }}>
          {[
            { v: false, t: "透視" },
            { v: true, t: "等角" },
          ].map((o) => (
            <button
              key={o.t}
              type="button"
              aria-pressed={iso === o.v}
              onClick={() => setIso(o.v)}
              style={{
                fontSize: 12,
                padding: "6px 12px",
                border: "none",
                background: iso === o.v ? S.navy : S.white,
                color: iso === o.v ? S.white : S.n700,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {o.t}
            </button>
          ))}
        </div>
        <div role="group" aria-label="視角控制" style={{ display: "flex", gap: 4 }}>
          <button type="button" className="mev-icon" style={iconBtn} aria-label="縮小" onClick={() => api.current?.zoom(-ZOOM.step)}>
            <Minus size={16} />
          </button>
          <button type="button" className="mev-icon" style={iconBtn} aria-label="放大" onClick={() => api.current?.zoom(ZOOM.step)}>
            <Plus size={16} />
          </button>
          <button type="button" className="mev-icon" style={iconBtn} aria-label="重設視角" onClick={() => api.current?.reset()}>
            <RotateCcw size={16} />
          </button>
        </div>
      </div>

      {/* 各層：點了看說明（和點 3D 物件一樣） */}
      <div role="group" aria-label="各層說明" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: S.n500, marginRight: 2 }}>
          <Box size={14} aria-hidden="true" /> 看某一層：
        </span>
        {LAYERS.map((l) => (
          <button
            key={l.id}
            type="button"
            aria-pressed={focus === l.id}
            onClick={() => {
              setPlaying(false);
              setFocus((f) => (f === l.id ? null : l.id));
            }}
            style={chip(focus === l.id, !focus && s.active.includes(l.id))}
          >
            {l.label}
          </button>
        ))}
      </div>
    </div>
  );
}
