import { browser } from "wxt/browser";
import { Replayer } from "rrweb";
import rrwebCss from "rrweb/dist/style.css?inline";
import { formatClock, formatSpoken } from "@/components/steptrace/format";
import type { CheckpointItem } from "@/components/steptrace/types";
import type { eventWithTime } from "@/lib/recording";
import { compressPauses } from "@/lib/recording/pauses";
import { isPlayable, normalizeSpeed, percentOf, REPLAY_STYLE_RULES, SPEED_OPTIONS, type ReplaySpeed } from "@/lib/replay/player";
import { REPLAY_PAGE_PORT, type ReplayPageSession } from "@/lib/replay/page-transfer";
import { pushToast, TOAST_DURATION_MS, toastOf, type ReplayToast } from "@/lib/replay/toasts";
import { checkpointsOf } from "@/lib/ui/checkpoints";
import overlayCss from "./replay-overlay.css?inline";
import { OverlayLink, type LinkPort } from "./replay-overlay-link";
import {
  checkpointIndexAt,
  clampTime,
  fitStage,
  nextFocusIndex,
  overlayKeyAction,
  BarCollapse,
  type FocusRole,
} from "./replay-overlay-model";
import { setReplayOverlayActive } from "./replay-presence";
import { getPref, setPref } from "@/lib/storage/prefs";

/**
 * 網頁上回放覆蓋層（任務 17）。由 service worker 用 scripting.executeScript 按需注入目前分頁的頂層 frame
 * （`src/entrypoints/replay-overlay.ts`），平常的網頁不會載入這支程式和 rrweb 的 replayer。
 *
 * - 宿主 `<steptrace-replay class="rr-block" popover="manual">` 掛在 <html> 最後並放進 top layer，
 *   closed Shadow DOM 裡放 rrweb Replayer；錄製中也不會被錄進去（rr-block），網頁的樣式和腳本碰不到。
 * - 錄到的畫面 1:1 蓋滿視窗，比較大時等比縮小置中（fitStage）。
 * - 擋住網頁：宿主蓋滿視窗吃掉滑鼠；滾輪 preventDefault；鍵盤事件不冒泡出 Shadow DOM；焦點限制在控制列。
 * - 離開（Esc、離開回放）時移掉宿主、把焦點還給原本的元素，網頁的 DOM 和捲動位置不變。
 * - 播放器建好後檢查樣式真的套上了、回放畫面沒有被網頁的 CSP 擋掉；有問題就請 service worker 改用小視窗。
 */

const HOST_TAG = "steptrace-replay";
const INSTANCE_KEY = "__steptraceReplayOverlay";
const FONT_FAMILY = "StepTrace Barlow";
const FONT_PATH = "/fonts/barlow-semi-condensed-700-latin.woff2";
/** 提示和錄到的畫面邊緣的距離；上方再讓出「步跡回放中」標籤 */
const TOAST_INSET = 12;
const TOAST_TOP = 40;
/** 播放器建好後多久檢查一次（樣式、CSP 違規） */
const CSP_WATCH_MS = 1500;
/** 控制列墨色（檢查樣式有沒有套上） */
const BAR_BACKGROUND = "rgb(22, 28, 40)";

// ─── 小工具（原生 DOM；不用 innerHTML，網頁可能開了 Trusted Types） ────────────────

type IconPart = [tag: string, attrs: Record<string, string | number>];
const ICONS = {
  play: [["polygon", { points: "6 3 20 12 6 21 6 3" }]],
  pause: [
    ["rect", { x: 14, y: 4, width: 4, height: 16, rx: 1 }],
    ["rect", { x: 6, y: 4, width: 4, height: 16, rx: 1 }],
  ],
  list: [
    ["path", { d: "M3 12h.01" }],
    ["path", { d: "M3 18h.01" }],
    ["path", { d: "M3 6h.01" }],
    ["path", { d: "M8 12h13" }],
    ["path", { d: "M8 18h13" }],
    ["path", { d: "M8 6h13" }],
  ],
  window: [
    ["rect", { x: 2, y: 4, width: 20, height: 16, rx: 2 }],
    ["path", { d: "M10 4v4" }],
    ["path", { d: "M2 8h20" }],
    ["path", { d: "M6 4v4" }],
  ],
  x: [
    ["path", { d: "M18 6 6 18" }],
    ["path", { d: "m6 6 12 12" }],
  ],
  chevronDown: [["path", { d: "m6 9 6 6 6-6" }]],
  chevronUp: [["path", { d: "m18 15-6-6-6 6" }]],
  pin: [
    ["path", { d: "M12 17v5" }],
    [
      "path",
      {
        d: "M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z",
      },
    ],
  ],
} satisfies Record<string, IconPart[]>;

const SVG_NS = "http://www.w3.org/2000/svg";

function icon(parts: IconPart[]): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  for (const [tag, attrs] of parts) {
    const child = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attrs)) child.setAttribute(name, String(value));
    svg.append(child);
  }
  return svg;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: { className?: string; text?: string; attrs?: Record<string, string> } = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.className) node.className = props.className;
  if (props.text !== undefined) node.textContent = props.text;
  for (const [name, value] of Object.entries(props.attrs ?? {})) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

let fontLoading: Promise<void> | null = null;
/** 和膠囊相同：fetch 打包的 Barlow 建 FontFace，不受網頁 CSP 的 font-src 限制 */
function loadFont(): Promise<void> {
  fontLoading ??= (async () => {
    try {
      for (const face of document.fonts) if (face.family.replace(/"/g, "") === FONT_FAMILY) return;
      const response = await fetch(browser.runtime.getURL(FONT_PATH));
      const face = new FontFace(FONT_FAMILY, await response.arrayBuffer(), { weight: "700", style: "normal" });
      await face.load();
      document.fonts.add(face);
    } catch (error) {
      console.warn("[StepTrace] 回放字型載入失敗，改用系統字型", error);
    }
  })();
  return fontLoading;
}

// ─── 覆蓋層 ──────────────────────────────────────────────────────────

type Phase = "loading" | "playing" | "error";

export class ReplayOverlay {
  private readonly host: HTMLElement;
  private readonly shadow: ShadowRoot;
  private readonly root: HTMLDivElement;
  private readonly stage: HTMLDivElement;
  private readonly fit: HTMLDivElement;
  private readonly status: HTMLDivElement;
  private readonly toastBox: HTMLDivElement;
  private readonly bar: HTMLDivElement;
  private readonly playButton: HTMLButtonElement;
  private readonly timeText: HTMLSpanElement;
  private readonly track: HTMLDivElement;
  private readonly done: HTMLSpanElement;
  private readonly knob: HTMLSpanElement;
  private readonly speedGroup: HTMLSpanElement;
  private readonly speedButtons: HTMLButtonElement[];
  private readonly cpButton: HTMLButtonElement;
  private readonly windowButton: HTMLButtonElement;
  private readonly exitButton: HTMLButtonElement;
  private readonly collapseButton: HTMLButtonElement;
  private readonly pinButton: HTMLButtonElement;
  /** 收起後底部中間的海軍藍標籤（時間＋小進度條），點了展開 */
  private readonly barTab: HTMLButtonElement;
  private readonly barTabTime: HTMLSpanElement;
  private readonly barTabFill: HTMLSpanElement;
  private readonly collapse: BarCollapse;
  private pinned = false;
  private lastTabClock = "";
  private readonly cpPanel: HTMLDivElement;
  private readonly cpList: HTMLOListElement;
  private readonly cpCount: HTMLSpanElement;
  private readonly live: HTMLDivElement;

  private readonly link: OverlayLink;
  private replayer: Replayer | null = null;
  private session: ReplayPageSession | null = null;
  private phase: Phase = "loading";
  private playing = false;
  /** 播放速度；跳轉、暫停後繼續都維持，切換模式時帶過去 */
  private speed: ReplaySpeed = 1;
  private time = 0;
  private total = 0;
  private dragTime: number | null = null;
  private checkpoints: CheckpointItem[] = [];
  private currentCheckpoint = -1;
  private toasts: ReplayToast[] = [];
  private toastSeq = 0;
  private readonly toastTimers = new Set<number>();
  private frameRequest = 0;
  private tick = 0;
  private recorded = { width: 0, height: 0 };
  private cspViolations: string[] = [];
  private cspTimer = 0;
  private verified = false;
  private readonly previousFocus: Element | null;
  private readonly cleanups: Array<() => void> = [];
  private closed = false;
  private shown = false;

  constructor(connect: () => LinkPort = () => browser.runtime.connect({ name: REPLAY_PAGE_PORT }) as unknown as LinkPort) {
    this.previousFocus = document.activeElement;

    this.host = document.createElement(HOST_TAG);
    this.host.className = "rr-block";
    this.host.setAttribute("popover", "manual");
    this.host.dataset.hidden = "";
    this.shadow = this.host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = `${rrwebCss}\n${overlayCss}`;

    this.root = el("div", { className: "st-root", attrs: { role: "dialog", "aria-modal": "true", "aria-label": "StepTrace 回放" } });
    this.fit = el("div", { className: "st-fit" });
    this.stage = el("div", { className: "st-stage" }, this.fit);
    // 回放畫面不能點、不能聚焦（焦點跑進回放的 iframe 後，鍵盤就到不了控制列）
    this.stage.inert = true;
    this.status = el("div", { className: "st-status" }, el("p", { text: "正在讀取錄製…", attrs: { role: "status" } }));
    this.toastBox = el("div", { className: "st-toasts", attrs: { "aria-live": "polite" } });
    const frame = el("div", { className: "st-frame", attrs: { "aria-hidden": "true" } });
    const label = el(
      "div",
      { className: "st-label" },
      el("span", { className: "dot", attrs: { "aria-hidden": "true" } }),
      "StepTrace 回放中 · 不能操作這個畫面",
    );

    this.playButton = el("button", { className: "st-play", attrs: { type: "button", "aria-label": "播放" } }, icon(ICONS.play));
    this.timeText = el("span", { className: "st-time num" });
    this.done = el("span", { className: "st-done" });
    this.knob = el("span", { className: "st-knob" });
    this.track = el(
      "div",
      {
        className: "st-track",
        attrs: { role: "slider", tabindex: "0", "aria-label": "播放進度", "aria-valuemin": "0", "aria-valuemax": "0", "aria-valuenow": "0" },
      },
      this.done,
      this.knob,
    );
    // 播放速度：分段按鈕，整組一個 Tab 停留點（選中的那格），左右鍵切換；任何地方按 > ／ < 加快／放慢
    this.speedButtons = SPEED_OPTIONS.map((value) =>
      el("button", { className: "num", text: `${value}×`, attrs: { type: "button", "data-speed": String(value), "aria-pressed": "false" } }),
    );
    this.speedGroup = el(
      "span",
      { className: "st-speed", attrs: { role: "group", "aria-label": "播放速度", title: "播放速度（> 加快、< 放慢）" } },
      ...this.speedButtons,
    );
    // 窄視窗時文字收起來只剩圖示（aria-label 保留名稱）
    this.cpButton = el(
      "button",
      {
        className: "st-btn",
        attrs: { type: "button", "aria-label": "計時點", "aria-expanded": "false", "aria-controls": "st-cps", "aria-haspopup": "dialog" },
      },
      icon(ICONS.list),
      el("span", { className: "lbl", text: "計時點" }),
    );
    this.windowButton = el(
      "button",
      { className: "st-btn st-btn-window", attrs: { type: "button", "aria-label": "改用小視窗" } },
      icon(ICONS.window),
      el("span", { className: "lbl", text: "改用小視窗" }),
    );
    this.exitButton = el(
      "button",
      { className: "st-btn", attrs: { type: "button", "aria-label": "離開回放", "aria-keyshortcuts": "Escape" } },
      icon(ICONS.x),
      el("span", { className: "lbl", text: "離開回放" }),
      el("kbd", { text: "Esc" }),
    );
    this.pinButton = el(
      "button",
      { className: "st-btn st-btn-pin", attrs: { type: "button", "aria-label": "固定控制列", "aria-pressed": "false", title: "固定：播放時不自動收起" } },
      icon(ICONS.pin),
      el("span", { className: "lbl", text: "固定" }),
    );
    this.collapseButton = el(
      "button",
      {
        className: "st-btn",
        attrs: { type: "button", "aria-label": "收起控制列", "aria-controls": "st-bar", "aria-expanded": "true", "aria-keyshortcuts": "H", title: "收起（H）" },
      },
      icon(ICONS.chevronDown),
      el("span", { className: "lbl", text: "收起" }),
    );
    this.barTabTime = el("span", { className: "num" });
    this.barTabFill = el("span", { className: "fill" });
    this.barTab = el(
      "button",
      {
        className: "st-bartab",
        attrs: { type: "button", "aria-controls": "st-bar", "aria-expanded": "true", "aria-keyshortcuts": "H", tabindex: "-1" },
      },
      icon(ICONS.chevronUp),
      this.barTabTime,
      el("span", { className: "mini", attrs: { "aria-hidden": "true" } }, this.barTabFill),
      el("span", { text: "控制列" }),
    );
    this.bar = el(
      "div",
      { className: "st-bar", attrs: { id: "st-bar", role: "toolbar", "aria-label": "回放控制" } },
      this.playButton,
      this.timeText,
      this.track,
      this.speedGroup,
      this.cpButton,
      el("span", { className: "st-sep", attrs: { "aria-hidden": "true" } }),
      this.windowButton,
      this.pinButton,
      this.collapseButton,
      this.exitButton,
    );
    this.cpCount = el("span", { className: "num" });
    this.cpList = el("ol");
    this.cpPanel = el(
      "div",
      { className: "st-cps", attrs: { id: "st-cps", role: "dialog", "aria-label": "計時點" } },
      el("h2", {}, "計時點", this.cpCount),
      this.cpList,
      el("p", { className: "tip", text: "點一下就跳到那個時間。" }),
    );
    this.cpPanel.hidden = true;
    this.live = el("div", { className: "st-sr", attrs: { role: "status" } });

    this.root.append(this.stage, this.toastBox, frame, label, this.status, this.bar, this.barTab, this.cpPanel, this.live);
    this.root.dataset.bar = "open";
    this.collapse = new BarCollapse((collapsed) => this.applyCollapsed(collapsed));
    this.shadow.append(style, this.root);
    this.setControlsEnabled(false);
    this.renderSpeed();
    this.renderTime();

    this.link = new OverlayLink(connect, {
      onStart: (session) => this.handleStart(session),
      onProgress: (received, total) => this.setStatus(`正在讀取錄製…（${received} / ${total}）`),
      onEvents: (session, events) => this.handleEvents(session, events),
      onError: (message) => this.showError(message),
      onClose: () => this.close(),
    });
    this.wire();
  }

  start(): void {
    void loadFont();
    // 「固定」是偏好：讀回來之前當作不固定
    getPref("replayBarPinned").then(
      (value) => this.setPinned(value === true, false),
      () => undefined,
    );
    this.link.start();
  }

  // ─── 顯示與關閉 ───

  /** service worker 送 start 後才掛上去（錄製已經暫停，覆蓋層不會被錄進去） */
  private show(): void {
    if (this.shown || this.closed) return;
    this.shown = true;
    (document.documentElement ?? document.body).append(this.host);
    delete this.host.dataset.hidden;
    try {
      this.host.showPopover();
    } catch {
      // 不支援 popover 時靠 z-index
    }
    setReplayOverlayActive(true);
    // 讀取中播放鈕還不能用，焦點先放在「離開回放」，播放器建好後移到播放鈕
    this.exitButton.focus({ preventScroll: true });
  }

  /** 離開回放：斷線（service worker 收到後繼續錄製）、移掉宿主、焦點還給網頁 */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.link.dispose();
    this.collapse.dispose();
    this.destroyReplayer();
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    this.toastTimers.forEach((timer) => window.clearTimeout(timer));
    window.clearTimeout(this.cspTimer);
    try {
      if (this.host.matches(":popover-open")) this.host.hidePopover();
    } catch {
      // 忽略
    }
    this.host.remove();
    setReplayOverlayActive(false);
    const previous = this.previousFocus as HTMLElement | null;
    if (previous && previous.isConnected && typeof previous.focus === "function") {
      try {
        previous.focus({ preventScroll: true });
      } catch {
        // 忽略
      }
    }
    const scope = globalThis as unknown as Record<string, ReplayOverlay | undefined>;
    if (scope[INSTANCE_KEY] === this) delete scope[INSTANCE_KEY];
  }

  // ─── 讀取與播放 ───

  private handleStart(session: ReplayPageSession): void {
    this.session = session;
    this.destroyReplayer();
    this.phase = "loading";
    this.root.setAttribute("aria-label", session.name ? `StepTrace 回放：${session.name}` : "StepTrace 回放");
    this.setControlsEnabled(false);
    this.setStatus("正在讀取錄製…");
    this.show();
  }

  private handleEvents(session: ReplayPageSession, raw: eventWithTime[]): void {
    // 任務 21：跳過暫停區間（計時點用同一個時間軸）
    const events = compressPauses(raw);
    if (!isPlayable(events)) {
      this.showError("這段錄製沒有內容可以播放。");
      return;
    }
    const first = events[0]!;
    // 從小視窗切過來時帶著速度；沒帶就維持目前的（同一個覆蓋層換一段時）
    if (session.speed !== undefined) this.speed = normalizeSpeed(session.speed);
    this.renderSpeed();
    try {
      this.cspViolations = [];
      this.verified = false;
      const replayer = new Replayer(events, {
        root: this.fit,
        skipInactive: true,
        speed: this.speed,
        insertStyleRules: REPLAY_STYLE_RULES,
        showWarning: false,
        mouseTail: true,
        // 不把焦點移到回放畫面裡的元素（焦點要留在控制列）
        triggerFocus: false,
      });
      this.replayer = replayer;
      this.useInlineCursor(replayer);
      this.watchReplayCsp(replayer);
      this.total = replayer.getMetaData().totalTime;
      this.checkpoints = checkpointsOf(events).items;
      this.renderMarks();
      this.renderCheckpoints();

      replayer.on("event-cast", (event) => {
        const toast = toastOf(event as eventWithTime, first.timestamp, replayer.getCurrentTime());
        if (toast) this.showToast(toast);
      });
      replayer.on("resize", (dimension) => {
        const { width, height } = dimension as { width: number; height: number };
        this.recorded = { width, height };
        this.layout();
      });
      replayer.on("fullsnapshot-rebuilded", () => this.layout());
      replayer.on("finish", () => {
        this.playing = false;
        this.time = this.total;
        this.renderPlaying();
        this.renderTime();
      });

      this.phase = "playing";
      this.status.hidden = true;
      this.setControlsEnabled(true);
      const active = this.shadow.activeElement;
      if (!active || active === this.exitButton) this.playButton.focus({ preventScroll: true });
      const startAt = clampTime(session.t ?? 0, this.total);
      this.seek(startAt, true);
      this.layout();
      window.setTimeout(() => this.verify(), CSP_WATCH_MS);
    } catch (error) {
      console.error("[StepTrace] 網頁上回放的播放器載入失敗", error);
      // CSP 的 sandbox 會讓網頁變成不透明來源（origin 是 "null"），rrweb 建不出回放用的 iframe
      const reason =
        window.origin === "null"
          ? "這個網頁的安全性設定（CSP sandbox）不允許在上面播放"
          : `播放器在這個網頁上載入失敗（${error instanceof Error ? error.message : String(error)}）`;
      this.link.failed(reason, session.t ?? 0, this.speed);
    }
  }

  /**
   * rrweb 的游標是 CSS 的 data: 圖片，CSP 限制 img-src 的網頁會擋掉。改成直接放一個 SVG 元素
   * （和畫面稿相同的白色箭頭），任何網頁都看得到。
   */
  private useInlineCursor(replayer: Replayer): void {
    const mouse = replayer.wrapper.querySelector<HTMLElement>(".replayer-mouse");
    if (!mouse) return;
    mouse.classList.add("st-cursor");
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 20 20");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", "M3 2l12 7-5.2 1.3L7.5 16z");
    svg.append(path);
    mouse.append(svg);
  }

  /**
   * 回放畫面（rrweb 的 iframe 繼承網頁的 CSP）裡的圖片、字型、樣式被網頁的 CSP 擋掉時，畫面會不完整：
   * 記下來，由 verify 改用小視窗。只算回放畫面和覆蓋層自己造成的（網頁本身的違規不算）。
   * rrweb 每次重建完整快照都可能換掉 iframe 的 document，所以每次重建後重新接上。
   */
  private watchReplayCsp(replayer: Replayer): void {
    const attach = () => {
      const doc = replayer.iframe.contentDocument;
      if (!doc) return;
      const record = (event: Event) => this.recordCsp(event as SecurityPolicyViolationEvent);
      doc.addEventListener("securitypolicyviolation", record, { capture: true });
    };
    attach();
    replayer.on("fullsnapshot-rebuilded", attach);
  }

  private recordCsp(event: SecurityPolicyViolationEvent): void {
    if (this.closed) return;
    this.cspViolations.push(event.effectiveDirective || event.violatedDirective);
    // 播放中才遇到（例如播到換頁）：等一下一起判斷，不要每個違規都觸發一次
    if (this.phase === "playing" && this.verified) {
      window.clearTimeout(this.cspTimer);
      this.cspTimer = window.setTimeout(() => this.verify(), 300);
    }
  }

  /** 播放器建好後的檢查：樣式有套上、回放畫面沒有被網頁的 CSP 擋掉 */
  private verify(): void {
    if (this.closed || this.phase !== "playing") return;
    const background = getComputedStyle(this.bar).backgroundColor;
    if (background !== BAR_BACKGROUND) {
      this.link.failed("這個網頁擋住了 StepTrace 回放畫面的樣式", this.time, this.speed);
      return;
    }
    if (this.cspViolations.length) {
      console.warn("[StepTrace] 回放畫面被網頁的 CSP 擋掉", this.cspViolations);
      this.link.failed("這個網頁的安全性設定（CSP）擋住了回放畫面的圖片、字型或樣式", this.time, this.speed);
      return;
    }
    if (!this.verified) {
      this.verified = true;
      this.link.ready();
    }
  }

  private destroyReplayer(): void {
    cancelAnimationFrame(this.tick);
    cancelAnimationFrame(this.frameRequest);
    if (this.replayer) {
      try {
        this.replayer.pause();
        this.replayer.destroy();
      } catch (error) {
        console.warn("[StepTrace] 關閉播放器時出錯", error);
      }
      this.replayer = null;
    }
    this.fit.replaceChildren();
    this.playing = false;
    this.collapse.update({ playing: false });
    this.time = 0;
    this.total = 0;
    this.clearToasts();
    this.closeCheckpoints(false);
  }

  private showError(message: string): void {
    this.phase = "error";
    this.show();
    this.destroyReplayer();
    this.setControlsEnabled(false);
    this.status.hidden = false;
    this.status.dataset.tone = "error";
    const p = el("p", { text: message, attrs: { role: "alert" } });
    this.status.replaceChildren(p);
    this.exitButton.focus({ preventScroll: true });
  }

  private setStatus(text: string): void {
    if (this.phase === "error") return;
    this.status.hidden = false;
    delete this.status.dataset.tone;
    this.status.replaceChildren(el("p", { text, attrs: { role: "status" } }));
  }

  // ─── 控制 ───

  private toggle(): void {
    const replayer = this.replayer;
    if (!replayer) return;
    if (this.playing) {
      replayer.pause();
      this.playing = false;
    } else {
      const from = this.time >= this.total ? 0 : this.time;
      replayer.play(from);
      this.playing = true;
      this.startTicking();
    }
    this.renderPlaying();
  }

  /** 跳到某個時間；`play` 省略時維持目前的播放／暫停 */
  private seek(ms: number, play = this.playing): void {
    const replayer = this.replayer;
    if (!replayer) return;
    this.clearToasts();
    this.time = clampTime(ms, this.total);
    if (play) {
      replayer.play(this.time);
      this.playing = true;
      this.startTicking();
    } else {
      replayer.pause(this.time);
      this.playing = false;
    }
    this.renderPlaying();
    this.renderTime();
  }

  private startTicking(): void {
    cancelAnimationFrame(this.tick);
    const step = () => {
      if (!this.replayer || !this.playing) return;
      this.time = clampTime(this.replayer.getCurrentTime(), this.total);
      this.renderTime();
      this.tick = requestAnimationFrame(step);
    };
    this.tick = requestAnimationFrame(step);
  }

  private switchToWindow(): void {
    this.windowButton.disabled = true;
    this.replayer?.pause();
    this.playing = false;
    this.renderPlaying();
    this.link.switchToWindow(this.time, this.speed);
  }

  /** 換播放速度（rrweb 的 setConfig；之後的 play／pause 都沿用這個速度） */
  private setSpeed(speed: ReplaySpeed, focus = false): void {
    if (speed !== this.speed) {
      this.speed = speed;
      this.replayer?.setConfig({ speed });
      this.live.textContent = `播放速度 ${speed} 倍`;
    }
    this.renderSpeed();
    if (focus) this.speedButtons[SPEED_OPTIONS.indexOf(speed)]?.focus({ preventScroll: true });
  }

  private renderSpeed(): void {
    this.speedButtons.forEach((button, index) => {
      const pressed = SPEED_OPTIONS[index] === this.speed;
      button.setAttribute("aria-pressed", String(pressed));
      // 整組只有選中的那格在 Tab 順序裡
      button.tabIndex = pressed ? 0 : -1;
    });
  }

  // ─── 畫面 ───

  private setControlsEnabled(enabled: boolean): void {
    this.playButton.disabled = !enabled;
    this.cpButton.disabled = !enabled;
    for (const button of this.speedButtons) button.disabled = !enabled;
    this.track.setAttribute("aria-disabled", String(!enabled));
    this.track.tabIndex = enabled ? 0 : -1;
    this.windowButton.disabled = this.session === null;
  }

  private renderPlaying(): void {
    this.playButton.replaceChildren(icon(this.playing ? ICONS.pause : ICONS.play));
    this.playButton.setAttribute("aria-label", this.playing ? "暫停" : "播放");
    this.collapse.update({ playing: this.playing });
  }

  // ─── 控制列收起與固定 ───

  /** BarCollapse 決定收起／展開後更新畫面；收起時焦點在控制列裡就移到標籤，展開時從標籤移回控制列 */
  private applyCollapsed(collapsed: boolean): void {
    const hadFocus = this.focusInside(this.bar) || this.focusInside(this.cpPanel);
    const tabHadFocus = this.shadow.activeElement === this.barTab;
    if (collapsed) this.closeCheckpoints(false);
    this.root.dataset.bar = collapsed ? "collapsed" : "open";
    this.bar.inert = collapsed;
    this.barTab.tabIndex = collapsed ? 0 : -1;
    this.barTab.setAttribute("aria-expanded", String(!collapsed));
    this.collapseButton.setAttribute("aria-expanded", String(!collapsed));
    this.live.textContent = collapsed ? "控制列已收起，按 H 或底部的標籤展開" : "控制列已展開";
    if (collapsed && hadFocus) this.barTab.focus({ preventScroll: true });
    if (!collapsed && tabHadFocus) this.focusFirst();
    this.renderTab(true);
  }

  private setPinned(pinned: boolean, save = true): void {
    this.pinned = pinned;
    this.pinButton.setAttribute("aria-pressed", String(pinned));
    this.collapse.update({ pinned });
    if (save) setPref("replayBarPinned", pinned).catch((error: unknown) => console.warn("[StepTrace] 無法記住控制列的固定設定", error));
  }

  private focusInside(container: HTMLElement): boolean {
    const active = this.shadow.activeElement;
    return !!active && container.contains(active);
  }

  /** 收起後的標籤：時間與小進度條隨播放更新；aria-label 只在顯示的秒數改變時更新，免得一直念 */
  private renderTab(force = false): void {
    const shown = clampTime(this.dragTime ?? this.time, this.total);
    const clock = formatClock(shown);
    this.barTabFill.style.width = `${percentOf(shown, this.total)}%`;
    if (!force && clock === this.lastTabClock) return;
    this.lastTabClock = clock;
    this.barTabTime.textContent = clock;
    this.barTab.setAttribute("aria-label", `展開控制列，目前 ${formatSpoken(shown)}，共 ${formatSpoken(this.total)}`);
  }

  private renderTime(): void {
    const shown = clampTime(this.dragTime ?? this.time, this.total);
    this.timeText.replaceChildren(`${formatClock(shown)} `, el("span", { text: `/ ${formatClock(this.total)}` }));
    const percent = percentOf(shown, this.total);
    this.done.style.width = `${percent}%`;
    this.knob.style.left = `${percent}%`;
    this.track.setAttribute("aria-valuemax", String(Math.round(this.total / 1000)));
    this.track.setAttribute("aria-valuenow", String(Math.round(shown / 1000)));
    this.track.setAttribute("aria-valuetext", formatSpoken(shown));
    this.renderTab();
    const index = checkpointIndexAt(this.checkpoints, shown);
    if (index !== this.currentCheckpoint) {
      this.currentCheckpoint = index;
      this.cpList.querySelectorAll<HTMLButtonElement>(".st-cp").forEach((button, i) => {
        if (i === index) button.setAttribute("aria-current", "true");
        else button.removeAttribute("aria-current");
      });
    }
  }

  private renderMarks(): void {
    this.track.querySelectorAll(".st-dot").forEach((dot) => dot.remove());
    for (const mark of this.checkpoints) {
      const dot = el("i", { className: "st-dot mark", attrs: { "aria-hidden": "true", "data-level": String(mark.level) } });
      dot.style.left = `${percentOf(mark.offset, this.total)}%`;
      this.track.insertBefore(dot, this.knob);
    }
  }

  private renderCheckpoints(): void {
    this.cpCount.textContent = this.checkpoints.length ? `${this.checkpoints.length} 個` : "";
    if (!this.checkpoints.length) {
      this.cpList.replaceChildren(el("li", { className: "empty", text: "這段錄製沒有計時點。" }));
      return;
    }
    this.currentCheckpoint = -2;
    this.cpList.replaceChildren(
      ...this.checkpoints.map((item, index) => {
        const label = el("span", { className: "lab" }, item.label);
        if (item.detail) label.append(el("small", { text: item.detail }));
        const button = el(
          "button",
          { className: "st-cp", attrs: { type: "button", "data-index": String(index), tabindex: "-1" } },
          el("span", { className: "at num", text: formatClock(item.offset) }),
          el("span", { className: "mk" }, el("i", { className: "mark", attrs: { "aria-hidden": "true", "data-level": String(item.level) } })),
          label,
        );
        button.addEventListener("click", () => {
          this.seek(item.offset);
          this.live.textContent = `跳到 ${formatSpoken(item.offset)}：${item.label}`;
        });
        return el("li", {}, button);
      }),
    );
    this.renderTime();
  }

  private openCheckpoints(): void {
    if (!this.cpPanel.hidden) return;
    this.cpPanel.hidden = false;
    this.cpButton.setAttribute("aria-expanded", "true");
    this.collapse.update({ checkpointsOpen: true });
    const buttons = this.checkpointButtons();
    const target = buttons[Math.max(0, this.currentCheckpoint)] ?? buttons[0];
    target?.focus({ preventScroll: false });
  }

  private closeCheckpoints(focusButton = true): void {
    if (this.cpPanel.hidden) return;
    this.cpPanel.hidden = true;
    this.cpButton.setAttribute("aria-expanded", "false");
    this.collapse.update({ checkpointsOpen: false });
    if (focusButton) this.cpButton.focus({ preventScroll: true });
  }

  private checkpointButtons(): HTMLButtonElement[] {
    return Array.from(this.cpList.querySelectorAll<HTMLButtonElement>(".st-cp"));
  }

  /** 錄到的畫面 1:1（或等比縮小）置中；提示放在錄到的畫面右上角 */
  private layout(): void {
    cancelAnimationFrame(this.frameRequest);
    this.frameRequest = requestAnimationFrame(() => {
      const iframe = this.replayer?.iframe;
      if (!iframe) return;
      const width = this.recorded.width || Number(iframe.getAttribute("width")) || iframe.offsetWidth;
      const height = this.recorded.height || Number(iframe.getAttribute("height")) || iframe.offsetHeight;
      const viewport = { width: this.stage.clientWidth, height: this.stage.clientHeight };
      const { scale, left, top } = fitStage(viewport, { width, height });
      this.fit.style.width = `${width}px`;
      this.fit.style.height = `${height}px`;
      this.fit.style.transform = `translate(${left}px, ${top}px) scale(${scale})`;
      const frameWidth = width * scale;
      this.toastBox.style.top = `${Math.max(top, 0) + TOAST_TOP}px`;
      this.toastBox.style.left = `${Math.min(viewport.width, left + frameWidth) - TOAST_INSET}px`;
      this.toastBox.style.maxWidth = `${Math.max(120, Math.min(300, frameWidth - TOAST_INSET * 2))}px`;
      this.host.dataset.scale = scale.toFixed(3);
    });
  }

  private showToast(toast: Omit<ReplayToast, "id">): void {
    const id = ++this.toastSeq;
    this.toasts = pushToast(this.toasts, { ...toast, id });
    const timer = window.setTimeout(() => {
      this.toastTimers.delete(timer);
      this.toasts = this.toasts.filter((t) => t.id !== id);
      this.renderToasts();
    }, TOAST_DURATION_MS);
    this.toastTimers.add(timer);
    this.renderToasts();
  }

  private clearToasts(): void {
    this.toasts = [];
    this.renderToasts();
  }

  private renderToasts(): void {
    this.toastBox.replaceChildren(
      ...this.toasts.map((toast) =>
        el(
          "div",
          { className: "st-toast", attrs: { "data-testid": "replay-toast" } },
          el("i", { className: "mark", attrs: { "aria-hidden": "true", "data-level": String(toast.level) } }),
          el("span", { className: "txt", text: toast.text }),
          el("span", { className: "num", text: formatClock(toast.offset) }),
        ),
      ),
    );
  }

  // ─── 事件接線 ───

  private listen<T extends Event>(target: EventTarget, type: string, handler: (event: T) => void, options?: AddEventListenerOptions): void {
    const listener = handler as EventListener;
    target.addEventListener(type, listener, options);
    this.cleanups.push(() => target.removeEventListener(type, listener, options));
  }

  private wire(): void {
    this.playButton.addEventListener("click", () => this.toggle());
    this.cpButton.addEventListener("click", () => (this.cpPanel.hidden ? this.openCheckpoints() : this.closeCheckpoints()));
    this.windowButton.addEventListener("click", () => this.switchToWindow());
    this.exitButton.addEventListener("click", () => this.close());
    this.collapseButton.addEventListener("click", () => this.collapse.collapse());
    this.pinButton.addEventListener("click", () => this.setPinned(!this.pinned));
    this.barTab.addEventListener("click", () => {
      this.collapse.expand();
      this.focusFirst();
    });
    // 滑鼠移到標籤上就展開；在控制列（或計時點清單）上時不收
    this.barTab.addEventListener("pointerenter", (event) => {
      if (event.pointerType === "mouse") this.collapse.expand();
    });
    for (const target of [this.bar, this.cpPanel]) {
      target.addEventListener("pointerenter", () => this.collapse.update({ hovering: true }));
      target.addEventListener("pointerleave", () => this.collapse.update({ hovering: false }));
    }
    // 鍵盤在控制列裡操作時不收；改用滑鼠（在回放畫面上移動、點擊）就不算
    this.root.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") this.collapse.update({ keyboardInBar: this.focusInside(this.bar) || this.focusInside(this.cpPanel) });
    });
    this.root.addEventListener("pointerdown", () => {
      this.root.dataset.input = "mouse";
      this.collapse.update({ keyboardInBar: false });
    });
    this.root.addEventListener("keydown", () => (this.root.dataset.input = "keyboard"), { capture: true });
    // 點回放畫面的空白處不能讓焦點掉到網頁的 body（之後的按鍵就會跑到網頁上）：
    // 不是按鈕、進度條的地方擋掉 mousedown 的預設動作；焦點還是離開了就拉回覆蓋層
    this.root.addEventListener("mousedown", (event) => {
      const target = event.composedPath()[0];
      if (target instanceof Element && target.closest("button, [role='slider']")) return;
      event.preventDefault();
    });
    this.root.addEventListener("focusout", (event) => {
      const next = (event as FocusEvent).relatedTarget as Node | null;
      if (next && this.root.contains(next)) return;
      queueMicrotask(() => {
        if (!this.shown || this.closed) return;
        if (document.activeElement !== this.host || !this.shadow.activeElement) this.focusFirst();
      });
    });
    this.root.addEventListener("focusout", () => {
      queueMicrotask(() => {
        if (!this.focusInside(this.bar) && !this.focusInside(this.cpPanel)) this.collapse.update({ keyboardInBar: false });
      });
    });
    this.speedButtons.forEach((button, index) => {
      button.addEventListener("click", () => this.setSpeed(SPEED_OPTIONS[index]!));
    });

    // 進度條：拖動只移動把手，放開才跳轉（和回放頁相同）
    const timeAt = (clientX: number) => {
      const rect = this.track.getBoundingClientRect();
      if (!rect.width) return 0;
      return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) * this.total;
    };
    this.track.addEventListener("pointerdown", (event) => {
      if (!this.replayer || event.button !== 0) return;
      this.track.setPointerCapture(event.pointerId);
      this.track.focus({ preventScroll: true });
      this.collapse.update({ dragging: true });
      this.dragTime = timeAt(event.clientX);
      this.renderTime();
    });
    this.track.addEventListener("pointermove", (event) => {
      if (this.dragTime === null) return;
      this.dragTime = timeAt(event.clientX);
      this.renderTime();
    });
    const endDrag = (event: PointerEvent, commit: boolean) => {
      if (this.dragTime === null) return;
      const target = timeAt(event.clientX);
      this.dragTime = null;
      this.collapse.update({ dragging: false });
      if (commit) this.seek(target);
      else this.renderTime();
    };
    this.track.addEventListener("pointerup", (event) => endDrag(event, true));
    this.track.addEventListener("pointercancel", (event) => endDrag(event, false));

    // 鍵盤：在 Shadow DOM 裡處理。鍵盤、滑鼠、觸控事件都不再往網頁冒泡（網頁 document 上的 click 等處理不會被觸發）
    this.root.addEventListener("keydown", (event) => this.onKeyDown(event));
    for (const type of [
      "keydown", "keyup", "keypress", "input", "beforeinput", "paste", "copy", "cut",
      "click", "dblclick", "auxclick", "mousedown", "mouseup", "mousemove", "mouseover", "mouseout",
      "pointerdown", "pointerup", "pointermove", "pointerover", "pointerout", "touchstart", "touchend", "touchmove",
      "focusin", "focusout",
    ]) {
      this.root.addEventListener(type, (event) => event.stopPropagation());
    }
    // 滾輪、觸控不能捲到後面的網頁
    this.listen<WheelEvent>(this.host, "wheel", (event) => event.preventDefault(), { passive: false });
    this.listen<TouchEvent>(this.host, "touchmove", (event) => event.preventDefault(), { passive: false });
    this.listen<MouseEvent>(this.host, "contextmenu", (event) => event.preventDefault());

    // 焦點跑到網頁上（網頁自己呼叫 focus）時拉回控制列
    this.listen<FocusEvent>(
      document,
      "focusin",
      (event) => {
        if (!this.shown || this.closed) return;
        if (event.target === this.host) return;
        this.focusFirst();
      },
      { capture: true },
    );
    this.listen<KeyboardEvent>(
      window,
      "keydown",
      (event) => {
        // 焦點不在覆蓋層裡（例如還在網頁的 iframe）時，Esc 也能離開
        if (!this.shown || this.closed || event.composedPath().includes(this.host)) return;
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopImmediatePropagation();
          this.close();
        }
      },
      { capture: true },
    );
    this.listen(window, "resize", () => this.layout());
    // 覆蓋層自己（Shadow DOM 裡）的違規：在 document 上看到的 target 是宿主；網頁本身的違規不算
    this.listen<SecurityPolicyViolationEvent>(
      document,
      "securitypolicyviolation",
      (event) => {
        if (event.target === this.host) this.recordCsp(event);
      },
      { capture: true },
    );
    this.listen(window, "pagehide", () => this.close());
  }

  private focusables(): HTMLElement[] {
    // 收起時 Tab 只在底部標籤上
    if (this.collapse.collapsed) return [this.barTab];
    const speedButton = this.speedButtons[SPEED_OPTIONS.indexOf(this.speed)]!;
    // 窄視窗時收起來（display: none）的不算
    const list: HTMLElement[] = [
      this.playButton,
      this.track,
      speedButton,
      this.cpButton,
      this.windowButton,
      this.pinButton,
      this.collapseButton,
      this.exitButton,
    ].filter(
      (node) => !(node as HTMLButtonElement).disabled && node.tabIndex >= 0 && node.getClientRects().length > 0,
    );
    if (!this.cpPanel.hidden) {
      const buttons = this.checkpointButtons();
      const current = buttons[Math.max(0, this.currentCheckpoint)] ?? buttons[0];
      // 計時點清單在「計時點」按鈕後面
      if (current) list.splice(list.indexOf(this.cpButton) + 1, 0, current);
    }
    return list;
  }

  private focusFirst(): void {
    (this.focusables()[0] ?? this.exitButton).focus({ preventScroll: true });
  }

  private onKeyDown(event: KeyboardEvent): void {
    const active = this.shadow.activeElement as HTMLElement | null;
    if (event.key === "Tab") {
      event.preventDefault();
      const list = this.focusables();
      const index = active ? list.indexOf(active) : -1;
      list[nextFocusIndex(list.length, index, event.shiftKey)]?.focus({ preventScroll: true });
      return;
    }
    const buttons = this.checkpointButtons();
    const focus: FocusRole =
      active === this.track
        ? "track"
        : active?.classList.contains("st-cp")
          ? "checkpoint"
          : active && this.speedButtons.includes(active as HTMLButtonElement)
            ? "speed"
            : "other";
    const action = overlayKeyAction({
      key: event.key,
      focus,
      checkpointsOpen: !this.cpPanel.hidden,
      time: this.time,
      total: this.total,
      checkpointIndex: focus === "checkpoint" && active ? buttons.indexOf(active as HTMLButtonElement) : undefined,
      checkpointCount: buttons.length,
      speed: this.speed,
    });
    switch (action.kind) {
      case "exit":
        event.preventDefault();
        this.close();
        return;
      case "close-checkpoints":
        event.preventDefault();
        this.closeCheckpoints();
        return;
      case "toggle":
        if (this.phase !== "playing") return;
        event.preventDefault();
        this.toggle();
        return;
      case "seek":
        event.preventDefault();
        this.seek(action.ms);
        return;
      case "toggle-bar":
        if (this.phase !== "playing") return;
        event.preventDefault();
        this.collapse.toggle();
        return;
      case "speed":
        if (this.phase !== "playing") return;
        event.preventDefault();
        this.setSpeed(action.speed, action.focus);
        return;
      case "move-checkpoint":
        event.preventDefault();
        buttons[action.index]?.focus();
        return;
      case "none":
        return;
    }
  }
}

/**
 * 注入時執行：已經有覆蓋層就不重建（service worker 會用原本的長連線換一段播放），沒有就建立並連線。
 */
export function startReplayOverlay(): void {
  if (window.top !== window) return;
  const scope = globalThis as unknown as Record<string, ReplayOverlay | undefined>;
  if (scope[INSTANCE_KEY]) return;
  const overlay = new ReplayOverlay();
  scope[INSTANCE_KEY] = overlay;
  overlay.start();
}
