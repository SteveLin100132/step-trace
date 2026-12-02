import { browser } from "wxt/browser";
import type { ContentScriptContext } from "wxt/utils/content-script-context";
import { createShadowRootUi, type ShadowRootContentScriptUi } from "wxt/utils/content-script-ui/shadow-root";
import {
  cancelRecording,
  getRecorderState,
  openManager,
  pauseRecordingManually,
  resumeRecordingManually,
  stopRecording,
} from "@/lib/background/client";
import { formatClock, formatSpoken } from "@/components/steptrace/format";
import type { CurrentRecording } from "@/lib/recording";
import { CURRENT_RECORDING_KEY } from "@/lib/storage/state";
import {
  CAPSULE_PREFS_KEY,
  DEFAULT_CAPSULE_PREFS,
  DISCARD_CONFIRM_MS,
  DISCARDED_NOTICE_MS,
  elapsedSince,
  nearestCorner,
  normalizeCapsulePrefs,
  SAVED_NOTICE_MS,
  savedView,
  viewOf,
  type CapsulePrefs,
  type CapsuleView,
} from "./capsule-model";
import type { ContentRecorder, ContentRecorderState, SavedNotice } from "./controller";
import capsuleCss from "./capsule.css?inline";
import { isReplayOverlayActive, onReplayOverlayChange } from "./replay-presence";

/**
 * 網頁浮動錄製膠囊（任務 07）：只在頂層 frame、只在起始分頁錄製中（或剛存檔的 3 秒）出現。
 *
 * - WXT `createShadowRootUi`：樣式和網頁隔開；宿主元素加 `rr-block`，rrweb 只會錄到一個 0×0 的空元素
 *   （blocked 元素在回放時會被塗成 currentColor，所以宿主一定要是 0×0，回放才不會出現黑色色塊）。
 * - 原生 DOM，不載入 React／Tailwind；也不用 innerHTML（網頁可能開了 Trusted Types）。
 * - 位置（四個角落之一）和收合狀態存在 chrome.storage.local。
 * - 暫停（任務 21）：「錄製中 時間 ｜ 暫停 停止 收合 ｜ 垃圾桶 拖曳把手」；手動暫停時狀態與時間灰色「已暫停」，
 *   暫停鈕換成淺藍底的播放圖示（繼續錄製）。收合時不顯示暫停鈕。
 * - 取消錄製（任務 20）：「錄製中 時間 ｜ 暫停 停止 收合 ｜ 垃圾桶 拖曳把手」，垃圾桶按下後原地確認
 *   「● 捨棄這段錄製？ 03:15 ［捨棄］［返回］」，焦點在返回；Esc 或 5 秒沒有動作就返回，確認時錄製不中斷。
 */

const FONT_FAMILY = "StepTrace Barlow";
/** 時間只用 700 粗細的數字和冒號，latin 子集就夠 */
const FONT_PATH = "/fonts/barlow-semi-condensed-700-latin.woff2";

// ─── 圖示（lucide，24×24 viewBox） ────────────────────────────────

type IconPart = [tag: string, attrs: Record<string, string | number>];

const ICONS = {
  square: [["rect", { x: 3, y: 3, width: 18, height: 18, rx: 2 }]],
  // lucide pause、play
  pause: [
    ["rect", { x: 14, y: 4, width: 4, height: 16, rx: 1 }],
    ["rect", { x: 6, y: 4, width: 4, height: 16, rx: 1 }],
  ],
  play: [["polygon", { points: "6 3 20 12 6 21 6 3" }]],
  minus: [["path", { d: "M5 12h14" }]],
  chevronLeft: [["path", { d: "m15 18-6-6 6-6" }]],
  grip: [
    ["circle", { cx: 9, cy: 12, r: 1 }],
    ["circle", { cx: 9, cy: 5, r: 1 }],
    ["circle", { cx: 9, cy: 19, r: 1 }],
    ["circle", { cx: 15, cy: 12, r: 1 }],
    ["circle", { cx: 15, cy: 5, r: 1 }],
    ["circle", { cx: 15, cy: 19, r: 1 }],
  ],
  circleCheck: [
    ["circle", { cx: 12, cy: 12, r: 10 }],
    ["path", { d: "m9 12 2 2 4-4" }],
  ],
  circleAlert: [
    ["circle", { cx: 12, cy: 12, r: 10 }],
    ["line", { x1: 12, x2: 12, y1: 8, y2: 12 }],
    ["line", { x1: 12, x2: 12.01, y1: 16, y2: 16 }],
  ],
  arrowRight: [
    ["path", { d: "M5 12h14" }],
    ["path", { d: "m12 5 7 7-7 7" }],
  ],
  // lucide trash-2
  trash: [
    ["path", { d: "M3 6h18" }],
    ["path", { d: "M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" }],
    ["path", { d: "M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" }],
    ["line", { x1: 10, x2: 10, y1: 11, y2: 17 }],
    ["line", { x1: 14, x2: 14, y1: 11, y2: 17 }],
  ],
} satisfies Record<string, IconPart[]>;

const SVG_NS = "http://www.w3.org/2000/svg";

function icon(parts: IconPart[], className?: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  if (className) svg.setAttribute("class", className);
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
  ...children: Node[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.className) node.className = props.className;
  if (props.text !== undefined) node.textContent = props.text;
  for (const [name, value] of Object.entries(props.attrs ?? {})) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

// ─── 字型 ─────────────────────────────────────────────────────────

let fontLoading: Promise<void> | null = null;

/**
 * 用 FontFace API 把打包的 Barlow 加進網頁的 document.fonts（Shadow DOM 裡的 @font-face 不會生效）。
 * 先 fetch 成二進位再建 FontFace，不受網頁 CSP 的 font-src 限制，也不會在網頁 DOM 留下 <style>。
 */
function loadFont(): Promise<void> {
  fontLoading ??= (async () => {
    try {
      const response = await fetch(browser.runtime.getURL(FONT_PATH));
      const face = new FontFace(FONT_FAMILY, await response.arrayBuffer(), { weight: "700", style: "normal" });
      await face.load();
      document.fonts.add(face);
    } catch (error) {
      console.warn("[StepTrace] 膠囊字型載入失敗，改用系統字型", error);
    }
  })();
  return fontLoading;
}

// ─── 偏好 ─────────────────────────────────────────────────────────

async function readPrefs(): Promise<CapsulePrefs> {
  try {
    const result = await browser.storage.local.get(CAPSULE_PREFS_KEY);
    return normalizeCapsulePrefs(result[CAPSULE_PREFS_KEY]);
  } catch {
    return { ...DEFAULT_CAPSULE_PREFS };
  }
}

function writePrefs(prefs: CapsulePrefs): void {
  browser.storage.local.set({ [CAPSULE_PREFS_KEY]: prefs }).catch((error: unknown) => {
    console.warn("[StepTrace] 無法記住膠囊位置", error);
  });
}

/**
 * 這段錄製的狀態（開始時間、暫停的時間、是不是手動暫停）：先讀 storage.session（不叫醒 service worker），
 * 讀不到再問 service worker。之後的變化由 setupCapsule 訂閱 storage.session 送進來。
 */
async function readCurrent(recordingId: string): Promise<CurrentRecording | null> {
  try {
    const result = await browser.storage.session.get(CURRENT_RECORDING_KEY);
    const current = result[CURRENT_RECORDING_KEY] as CurrentRecording | undefined;
    if (current?.id === recordingId) return current;
  } catch {
    // 存取層級還沒開放：改問 service worker
  }
  try {
    const state = await getRecorderState();
    if (state.recording?.id === recordingId) return state.recording;
  } catch (error) {
    console.warn("[StepTrace] 無法取得錄製狀態", error);
  }
  return null;
}

// ─── 膠囊 ─────────────────────────────────────────────────────────

type FocusTarget = "stop" | "pause" | "collapse" | "expand" | "open" | "discard" | "back" | null;

class Capsule {
  private ui: ShadowRootContentScriptUi<void> | null = null;
  private creating: Promise<void> | null = null;
  private root: HTMLElement | null = null;
  private capsule: HTMLElement | null = null;
  private timeEl: HTMLElement | null = null;
  private statusEl: HTMLElement | null = null;

  private prefs: CapsulePrefs = { ...DEFAULT_CAPSULE_PREFS };
  private prefsLoaded: Promise<void>;
  private state: ContentRecorderState = { status: "idle", session: null };
  private view: CapsuleView = { kind: "hidden" };
  private renderedKey = "";
  /** 錄製中那一段的狀態（storage.session）；算已錄時間、判斷手動暫停 */
  private recording: CurrentRecording | null = null;
  private startedFor: string | null = null;
  private pauseBusy = false;
  private stoppingAt: number | null = null;
  private stopBusy = false;
  private fullscreen = false;
  /** 這個分頁正在網頁上回放（任務 17）：暫時隱藏，離開回放後恢復 */
  private replaying = isReplayOverlayActive();
  /** 正在問「捨棄這段錄製？」（busy＝已按捨棄、等背景處理） */
  private confirming: { busy: boolean } | null = null;
  private confirmTimer: ReturnType<typeof setTimeout> | null = null;
  /** 已存檔／已捨棄通知的計時 */
  private savedTimer: ReturnType<typeof setTimeout> | null = null;
  private savedExpired = false;
  private tick: ReturnType<typeof setInterval> | null = null;
  private focusAfterRender: FocusTarget = null;
  private disposed = false;

  constructor(private readonly ctx: ContentScriptContext) {
    this.prefsLoaded = readPrefs().then((prefs) => {
      this.prefs = prefs;
      this.render();
    });
  }

  // ─── 錄製狀態 ───────────────────────────────────────────────

  onState(state: ContentRecorderState): void {
    const prevStatus = this.state.status;
    this.state = state;
    if (state.status === "stopping" && prevStatus !== "stopping") this.stoppingAt = Date.now();
    if (state.status === "recording" || state.status === "paused") {
      this.stoppingAt = null;
      this.stopBusy = false;
    }
    if (state.session && state.session.id !== this.startedFor) {
      const id = state.session.id;
      this.startedFor = id;
      this.recording = null;
      void readCurrent(id).then((current) => {
        if (this.startedFor !== id || !current) return;
        this.applyCurrent(current);
      });
    }
    // 回放造成的暫停、存檔中、待命時不再問要不要捨棄
    if (state.status === "stopping" || state.status === "idle" || (state.status === "paused" && !this.manualPause)) {
      this.clearConfirm();
    }
    if (state.status === "idle") {
      // 已存檔／已捨棄的通知（onSaved／onDiscarded）會在 idle 前後馬上來；一般的 idle 就直接隱藏
      if (this.view.kind !== "saved" && this.view.kind !== "discarded") this.setView({ kind: "hidden" });
      return;
    }
    this.clearSaved();
    this.setView(this.currentView());
  }

  /** 錄製狀態（storage.session）變了：暫停、繼續、手動暫停的旗標（任務 21） */
  applyCurrent(current: CurrentRecording | null): void {
    if (!current || current.id !== this.startedFor) return;
    this.recording = current;
    if (this.state.status === "paused" && !this.manualPause) this.clearConfirm();
    if (this.view.kind === "recording" || this.view.kind === "confirm-discard" || this.view.kind === "paused") {
      this.setView(this.currentView());
    } else this.updateTime();
  }

  /** 手動暫停中（content script 已停、錄製狀態是手動暫停） */
  private get manualPause(): boolean {
    return this.state.status === "paused" && !!this.recording?.paused && !!this.recording.manualPause;
  }

  private currentView(): CapsuleView {
    return viewOf(this.state, this.prefs.collapsedFor, this.confirming, this.manualPause);
  }

  onSaved(notice: SavedNotice): void {
    const end = this.stoppingAt ?? Date.now();
    const durationMs = elapsedSince(this.recording, end);
    this.startedFor = null;
    this.recording = null;
    this.pauseBusy = false;
    this.stoppingAt = null;
    this.stopBusy = false;
    this.clearSaved();
    this.savedExpired = false;
    this.savedTimer = setTimeout(() => {
      this.savedTimer = null;
      this.savedExpired = true;
      this.hideSavedIfDone();
    }, SAVED_NOTICE_MS);
    this.setView(savedView(notice, durationMs));
  }

  /** 取消錄製完成（任務 20）：「已捨棄，這段沒有存檔」3 秒 */
  onDiscarded(): void {
    this.clearConfirm();
    this.startedFor = null;
    this.recording = null;
    this.pauseBusy = false;
    this.stoppingAt = null;
    this.stopBusy = false;
    this.clearSaved();
    this.savedExpired = false;
    this.savedTimer = setTimeout(() => {
      this.savedTimer = null;
      this.savedExpired = true;
      this.hideSavedIfDone();
    }, DISCARDED_NOTICE_MS);
    this.setView({ kind: "discarded" });
  }

  private clearSaved(): void {
    if (this.savedTimer !== null) clearTimeout(this.savedTimer);
    this.savedTimer = null;
    this.savedExpired = false;
  }

  /** 3 秒到了：滑鼠還在膠囊上或焦點還在「開啟步跡」上就等離開再收 */
  private hideSavedIfDone(): void {
    if ((this.view.kind !== "saved" && this.view.kind !== "discarded") || !this.savedExpired) return;
    if (this.capsule?.matches(":hover") || this.hasFocus()) return;
    this.savedExpired = false;
    this.setView({ kind: "hidden" });
  }

  private hasFocus(): boolean {
    return !!this.ui?.shadow.activeElement;
  }

  private setView(view: CapsuleView): void {
    this.view = view;
    if (view.kind !== "hidden") void this.ensureUi();
    this.render();
  }

  // ─── 建立 UI ────────────────────────────────────────────────

  private ensureUi(): Promise<void> {
    this.creating ??= (async () => {
      void loadFont();
      const ui = await createShadowRootUi<void>(this.ctx, {
        name: "steptrace-capsule",
        position: "inline",
        anchor: () => document.body ?? document.documentElement,
        append: "last",
        css: capsuleCss,
        // 宿主的重設寫在 capsule.css 的 :host（WXT 預設的 all:initial 會蓋掉 display／position）
        inheritStyles: true,
        isolateEvents: true,
        onMount: (container, _shadow, host) => {
          host.classList.add("rr-block");
          container.className = "st-root";
          this.root = container;
        },
      });
      if (this.disposed) return;
      ui.mount();
      this.ui = ui;
      this.ctx.addEventListener(document, "fullscreenchange", () => this.updateFullscreen());
      this.ctx.addEventListener(document, "webkitfullscreenchange" as "fullscreenchange", () => this.updateFullscreen());
      this.updateFullscreen();
      this.render();
    })().catch((error: unknown) => {
      console.warn("[StepTrace] 無法顯示浮動膠囊", error);
    });
    return this.creating;
  }

  /** 網頁上回放開始／結束 */
  setReplaying(replaying: boolean): void {
    this.replaying = replaying;
    this.applyVisibility();
  }

  private updateFullscreen(): void {
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    this.fullscreen = !!(document.fullscreenElement ?? doc.webkitFullscreenElement);
    this.applyVisibility();
  }

  private applyVisibility(): void {
    if (!this.ui || !this.root) return;
    const host = this.ui.shadowHost;
    const visible = this.view.kind !== "hidden" && !this.fullscreen && !this.replaying;
    // 網頁可能把 body 整個換掉：重新掛回去
    if (visible && !host.isConnected) (document.body ?? document.documentElement).append(host);
    host.toggleAttribute("data-hidden", !visible);
    this.root.hidden = !visible;
  }

  // ─── 畫面 ───────────────────────────────────────────────────

  private render(): void {
    if (this.disposed) return;
    this.updateTick();
    if (!this.root) return;
    this.applyVisibility();
    const key = this.renderKey(this.prefs.corner);
    if (key === this.renderedKey) {
      this.updateTime();
      return;
    }
    this.renderedKey = key;
    this.root.replaceChildren();
    this.capsule = this.timeEl = this.statusEl = null;
    if (this.view.kind === "hidden") return;

    const capsule = this.buildCapsule(this.view);
    capsule.dataset.corner = this.prefs.corner;
    capsule.addEventListener("pointerleave", () => this.hideSavedIfDone());
    capsule.addEventListener("focusout", () => setTimeout(() => this.hideSavedIfDone(), 0));
    this.capsule = capsule;
    this.root.append(capsule);
    this.updateTime();

    if (this.focusAfterRender) {
      capsule.querySelector<HTMLElement>(`[data-focus="${this.focusAfterRender}"]`)?.focus();
      this.focusAfterRender = null;
    }
  }

  private renderKey(corner: string): string {
    return JSON.stringify(this.view) + corner + String(this.stopBusy) + String(this.pauseBusy);
  }

  private buildCapsule(view: Exclude<CapsuleView, { kind: "hidden" }>): HTMLElement {
    const status = el("span", { className: "sr", attrs: { role: "status" } });
    this.statusEl = status;

    if (view.kind === "saved") {
      const text = view.saved
        ? `已存檔${view.durationMs !== null ? ` · ${formatSpoken(view.durationMs)}` : ""}`
        : "沒有錄到畫面，這次沒有存檔";
      status.textContent = view.saved ? `StepTrace ${text}` : `StepTrace：${text}`;
      const children: Node[] = [
        icon(view.saved ? ICONS.circleCheck : ICONS.circleAlert),
        el("span", { text, attrs: { "aria-hidden": "true" } }),
      ];
      if (view.saved) {
        // 方案 D（2026-12-01）：海軍藍文字＋右箭頭的膠囊形連結
        const open = el(
          "button",
          { className: "link", attrs: { type: "button", "data-focus": "open" } },
          el("span", { text: "開啟 StepTrace" }),
          icon(ICONS.arrowRight, "icon-sm arrow"),
        );
        open.addEventListener("click", () => {
          // 任務 19：全部錄製的網域篩選帶入這一頁的網域
          openManager({ name: "recordings", host: location.host }).catch((error: unknown) =>
            console.warn("[StepTrace] 無法開啟 StepTrace", error),
          );
          this.clearSaved();
          this.setView({ kind: "hidden" });
        });
        children.push(open);
      }
      return el("div", { className: `st-capsule is-saved${view.saved ? "" : " is-unsaved"}` }, status, ...children);
    }

    if (view.kind === "discarded") {
      const text = "已捨棄，這段沒有存檔";
      status.textContent = `StepTrace：${text}`;
      return el(
        "div",
        { className: "st-capsule is-saved is-unsaved is-discarded" },
        status,
        icon(ICONS.trash),
        el("span", { text, attrs: { "aria-hidden": "true" } }),
      );
    }

    const time = el("span", { className: "t", text: "00:00", attrs: { "aria-hidden": "true" } });
    this.timeEl = time;

    if (view.kind === "confirm-discard") return this.buildConfirm(view, status, time);

    if (view.kind === "paused") {
      status.textContent = "StepTrace：回放中，暫停錄製";
      return el(
        "div",
        { className: "st-capsule is-paused" },
        status,
        el("span", { className: "pause-dot", attrs: { "aria-hidden": "true" } }),
        el("span", { text: "回放中，暫停錄製", attrs: { "aria-hidden": "true" } }),
        time,
      );
    }

    status.textContent = view.stopping ? "StepTrace：正在存檔" : view.paused ? "StepTrace：已暫停錄製" : "StepTrace 錄製中";
    const groupLabel = view.paused ? "StepTrace 已暫停" : "StepTrace 錄製中";
    const pausedClass = view.paused ? " is-held" : "";

    if (view.collapsed) {
      // 收合時沒有暫停鈕（任務 21）；暫停中的點是灰色方塊
      const expand = this.button(ICONS.chevronLeft, "展開 StepTrace 錄製膠囊", "expand", () => this.setCollapsed(false, "collapse"));
      return el(
        "div",
        { className: `st-capsule is-min${pausedClass}`, attrs: { role: "group", "aria-label": groupLabel } },
        status,
        el("span", { className: view.paused ? "pause-dot" : "live-dot", attrs: { "aria-hidden": "true" } }),
        time,
        expand,
      );
    }

    // 暫停鈕（任務 21）：暫停中換成淺藍底的播放圖示「繼續錄製」
    const pause = view.paused
      ? this.button(ICONS.play, "繼續錄製", "pause", () => this.togglePause(false))
      : this.button(ICONS.pause, "暫停錄製", "pause", () => this.togglePause(true));
    if (view.paused) pause.classList.add("resume");
    pause.disabled = view.stopping || this.stopBusy || this.pauseBusy;
    const state = view.paused
      ? el("span", { className: "held", attrs: { "aria-hidden": "true" } }, icon(ICONS.pause, "icon-xs"), document.createTextNode("已暫停"))
      : el("span", { className: "live", attrs: { "aria-hidden": "true" } }, el("span", { className: "live-dot" }), document.createTextNode("錄製中"));
    const stop = this.button(ICONS.square, "停止並存檔", "stop", () => this.stop());
    stop.disabled = view.stopping || this.stopBusy;
    const collapse = this.button(ICONS.minus, "收合", "collapse", () => this.setCollapsed(true, "expand"));
    // 垃圾桶放在離停止最遠的位置，用分隔線隔開；不用 ×，免得被當成「關閉膠囊」
    const discard = this.button(ICONS.trash, "取消錄製（不存檔）", "discard", () => this.openConfirm());
    discard.classList.add("discard");
    discard.disabled = view.stopping || this.stopBusy;
    const grip = el("span", { className: "grip", attrs: { "aria-hidden": "true", title: "拖到其他角落" } }, icon(ICONS.grip, "icon-sm"));
    this.makeDraggable(grip);
    return el(
      "div",
      { className: `st-capsule${pausedClass}`, attrs: { role: "group", "aria-label": groupLabel } },
      status,
      state,
      time,
      el("span", { className: "div", attrs: { "aria-hidden": "true" } }),
      pause,
      stop,
      collapse,
      el("span", { className: "div", attrs: { "aria-hidden": "true" } }),
      discard,
      grip,
    );
  }

  /** 「● 捨棄這段錄製？ 03:15 ［捨棄］［返回］」 */
  private buildConfirm(view: { busy: boolean; paused: boolean }, status: HTMLElement, time: HTMLElement): HTMLElement {
    status.textContent = "StepTrace：捨棄這段錄製？內容不會存檔，也無法復原。";
    const confirm = el("button", {
      className: "text-btn danger",
      text: view.busy ? "捨棄中…" : "捨棄",
      attrs: { type: "button", "data-focus": "confirm" },
    });
    confirm.disabled = view.busy;
    confirm.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.confirmDiscard();
    });
    const back = el("button", { className: "text-btn", text: "返回", attrs: { type: "button", "data-focus": "back" } });
    back.disabled = view.busy;
    back.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.closeConfirm("discard");
    });
    const capsule = el(
      "div",
      { className: `st-capsule is-confirm${view.paused ? " is-held" : ""}`, attrs: { role: "group" } },
      status,
      el("span", { className: view.paused ? "pause-dot" : "live-dot", attrs: { "aria-hidden": "true" } }),
      el("span", { className: "q", text: "捨棄這段錄製？", attrs: { "aria-hidden": "true" } }),
      time,
      confirm,
      back,
    );
    capsule.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || this.confirming?.busy) return;
      event.preventDefault();
      event.stopPropagation();
      this.closeConfirm("discard");
    });
    // 有動作就重新計時（5 秒沒有動作才自動返回）
    for (const type of ["pointermove", "pointerdown", "keydown", "focusin"] as const) {
      capsule.addEventListener(type, () => this.armConfirmTimer());
    }
    return capsule;
  }

  private button(parts: IconPart[], label: string, focus: Exclude<FocusTarget, null>, onClick: () => void): HTMLButtonElement {
    const button = el("button", { attrs: { type: "button", "aria-label": label, title: label, "data-focus": focus } }, icon(parts));
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      onClick();
    });
    return button;
  }

  private updateTime(): void {
    if (!this.timeEl) return;
    const elapsed = elapsedSince(this.recording, Date.now()) ?? 0;
    this.timeEl.textContent = formatClock(elapsed);
    const spoken = formatSpoken(elapsed);
    this.capsule?.setAttribute(
      "aria-label",
      this.view.kind === "paused"
        ? `StepTrace 回放中，暫停錄製，已錄 ${spoken}`
        : this.view.kind === "confirm-discard"
          ? `捨棄這段錄製？已錄 ${spoken} 的內容不會存檔，也無法復原。`
          : this.view.kind === "recording" && this.view.paused
            ? `StepTrace 已暫停，已錄 ${spoken}`
            : `StepTrace 錄製中，已錄 ${spoken}`,
    );
  }

  /** 錄製中／暫停中／確認捨棄時每秒更新時間 */
  private updateTick(): void {
    const needs =
      (this.view.kind === "recording" || this.view.kind === "paused" || this.view.kind === "confirm-discard") &&
      !this.disposed;
    if (needs && this.tick === null) {
      this.tick = setInterval(() => {
        this.applyVisibility();
        this.updateTime();
      }, 1000);
    } else if (!needs && this.tick !== null) {
      clearInterval(this.tick);
      this.tick = null;
    }
  }

  // ─── 動作 ───────────────────────────────────────────────────

  /** 手動暫停／繼續（任務 21）；完成後由錄製狀態的變化重畫 */
  private togglePause(pause: boolean): void {
    if (this.pauseBusy) return;
    this.pauseBusy = true;
    this.focusAfterRender = this.hasFocus() ? "pause" : null;
    this.render();
    (pause ? pauseRecordingManually() : resumeRecordingManually())
      .catch((error: unknown) => console.warn(`[StepTrace] ${pause ? "暫停" : "繼續"}錄製失敗`, error))
      .finally(() => {
        this.pauseBusy = false;
        if (this.hasFocus() || this.focusAfterRender) this.focusAfterRender = "pause";
        this.render();
      });
  }

  private stop(): void {
    if (this.stopBusy) return;
    this.stopBusy = true;
    this.render();
    stopRecording().catch((error: unknown) => {
      console.warn("[StepTrace] 停止錄製失敗", error);
      this.stopBusy = false;
      this.focusAfterRender = "stop";
      this.render();
    });
  }

  // ─── 取消錄製（任務 20） ─────────────────────────────────────

  private openConfirm(): void {
    if (this.view.kind !== "recording" || this.view.collapsed || this.view.stopping || this.stopBusy) return;
    // 暫停中也可以取消（任務 21）
    this.confirming = { busy: false };
    this.focusAfterRender = "back";
    this.armConfirmTimer();
    this.setView(this.currentView());
  }

  /** 返回平常狀態（返回鈕、Esc、逾時）；錄製不受影響 */
  private closeConfirm(focus: FocusTarget): void {
    if (!this.confirming) return;
    this.clearConfirm();
    this.focusAfterRender = focus;
    this.setView(this.currentView());
  }

  private clearConfirm(): void {
    this.confirming = null;
    if (this.confirmTimer !== null) clearTimeout(this.confirmTimer);
    this.confirmTimer = null;
  }

  /** 5 秒沒有動作就返回；滑鼠還停在膠囊上就再等 */
  private armConfirmTimer(): void {
    if (!this.confirming || this.confirming.busy) return;
    if (this.confirmTimer !== null) clearTimeout(this.confirmTimer);
    this.confirmTimer = setTimeout(() => {
      this.confirmTimer = null;
      if (!this.confirming || this.confirming.busy) return;
      if (this.capsule?.matches(":hover")) {
        this.armConfirmTimer();
        return;
      }
      // 焦點在膠囊裡才把焦點移回垃圾桶，不然不搶網頁的焦點
      this.closeConfirm(this.hasFocus() ? "discard" : null);
    }, DISCARD_CONFIRM_MS);
  }

  private confirmDiscard(): void {
    if (!this.confirming || this.confirming.busy) return;
    this.confirming = { busy: true };
    if (this.confirmTimer !== null) clearTimeout(this.confirmTimer);
    this.confirmTimer = null;
    this.setView(this.currentView());
    cancelRecording().then(
      () => {
        // 通常 service worker 已經送來 discarded；沒連著時（例如剛重新連線）由這裡顯示
        if (this.view.kind !== "discarded") this.onDiscarded();
      },
      (error: unknown) => {
        console.warn("[StepTrace] 取消錄製失敗", error);
        this.clearConfirm();
        this.focusAfterRender = "discard";
        this.setView(this.state.status === "idle" ? { kind: "hidden" } : this.currentView());
      },
    );
  }

  private setCollapsed(collapsed: boolean, focus: FocusTarget): void {
    const id = this.state.session?.id ?? null;
    this.prefs = { ...this.prefs, collapsedFor: collapsed ? id : null };
    writePrefs(this.prefs);
    this.focusAfterRender = focus;
    if (this.view.kind === "recording") this.setView({ ...this.view, collapsed });
  }

  private makeDraggable(handle: HTMLElement): void {
    handle.addEventListener("pointerdown", (down) => {
      const capsule = this.capsule;
      if (!capsule || down.button !== 0) return;
      down.preventDefault();
      const rect = capsule.getBoundingClientRect();
      const dx = down.clientX - rect.left;
      const dy = down.clientY - rect.top;
      handle.setPointerCapture(down.pointerId);
      capsule.classList.add("is-dragging");

      const move = (event: PointerEvent) => {
        const maxX = window.innerWidth - rect.width;
        const maxY = window.innerHeight - rect.height;
        capsule.style.left = `${Math.min(Math.max(0, event.clientX - dx), Math.max(0, maxX))}px`;
        capsule.style.top = `${Math.min(Math.max(0, event.clientY - dy), Math.max(0, maxY))}px`;
        capsule.style.right = capsule.style.bottom = "auto";
      };
      const end = () => {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", end);
        handle.removeEventListener("pointercancel", end);
        const now = capsule.getBoundingClientRect();
        const corner = nearestCorner(now.left + now.width / 2, now.top + now.height / 2, window.innerWidth, window.innerHeight);
        capsule.classList.remove("is-dragging");
        capsule.style.removeProperty("left");
        capsule.style.removeProperty("top");
        capsule.style.removeProperty("right");
        capsule.style.removeProperty("bottom");
        capsule.dataset.corner = corner;
        if (corner !== this.prefs.corner) {
          this.prefs = { ...this.prefs, corner };
          this.renderedKey = this.renderKey(corner);
          writePrefs(this.prefs);
        }
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", end);
      handle.addEventListener("pointercancel", end);
    });
  }

  /** 別的分頁拖過或收合時同步（同一段錄製只會有一個起始分頁，主要是重新整理後讀回） */
  applyStoredPrefs(prefs: CapsulePrefs): void {
    this.prefs = prefs;
    if (this.view.kind === "recording" || this.view.kind === "confirm-discard") {
      this.view = this.currentView();
    }
    this.render();
  }

  ready(): Promise<void> {
    return this.prefsLoaded;
  }

  dispose(): void {
    this.disposed = true;
    this.clearSaved();
    this.clearConfirm();
    this.updateTick();
    if (this.tick !== null) clearInterval(this.tick);
    this.tick = null;
    this.ui?.remove();
    this.ui = null;
    this.root = null;
  }
}

/**
 * 在頂層 frame 接上浮動膠囊。content.ts 的頂層 frame 呼叫一次。
 */
export function setupCapsule(ctx: ContentScriptContext, recorder: ContentRecorder): void {
  if (window.top !== window) return;
  const capsule = new Capsule(ctx);
  // 先讀回位置與收合，再開始顯示，免得膠囊先出現在右下角再跳到別的角落
  void capsule.ready().then(() => {
    if (ctx.isInvalid) return;
    const unsubscribe = recorder.subscribe({
      onState: (state) => capsule.onState(state),
      onSaved: (notice) => capsule.onSaved(notice),
      onDiscarded: () => capsule.onDiscarded(),
    });
    const onPrefsChanged = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (area === "local" && CAPSULE_PREFS_KEY in changes) {
        capsule.applyStoredPrefs(normalizeCapsulePrefs(changes[CAPSULE_PREFS_KEY]?.newValue));
      }
      // 任務 21：暫停、繼續、手動暫停的旗標、暫停的時間
      if (area === "session" && CURRENT_RECORDING_KEY in changes) {
        capsule.applyCurrent((changes[CURRENT_RECORDING_KEY]?.newValue as CurrentRecording | undefined) ?? null);
      }
    };
    browser.storage.onChanged.addListener(onPrefsChanged);
    const offReplay = onReplayOverlayChange((active) => capsule.setReplaying(active));
    ctx.onInvalidated(() => {
      unsubscribe();
      offReplay();
      browser.storage.onChanged.removeListener(onPrefsChanged);
      capsule.dispose();
    });
  });
}
