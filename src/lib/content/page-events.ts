import { browser } from "wxt/browser";
import { NOT_RECORDED, type PagePayload } from "@/lib/recording";

/**
 * 自動寫入的 `page` 事件：
 * - payload 為 `url`、`title`、`page`（標題，沒有標題用路徑）、`feature`、`role`。
 * - `feature`、`role` 沿用同網域裡網頁最後一次透過橋接送來的值（任務 06 呼叫 PageContextStore.update），
 *   沒有就填網域和開始錄製時使用者填的角色（沒填才是「未記錄」）。
 * - SPA 換頁（pushState／replaceState／popstate）、hashchange、標題改變時再寫一筆；網址和標題都沒變就不寫。
 */

export interface PageSnapshot {
  url: string;
  title: string;
}

/** 網頁透過橋接提供的功能代號和角色 */
export interface PageContext {
  feature?: string;
  role?: string;
}

/** 網址的網域（含 port）；不是合法網址時回傳空字串 */
export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

function pathOf(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.pathname + parsed.search + parsed.hash;
  } catch {
    return url;
  }
}

/**
 * 組自動寫入的 page payload。
 * `defaultRole` 是使用者開始錄製前填的角色：網頁沒在這個網域送過角色時用它，沒填才是「未記錄」。
 */
export function pagePayloadOf(
  snapshot: PageSnapshot,
  context: PageContext | undefined,
  defaultRole?: string,
): Required<
  Pick<PagePayload, "url" | "title" | "page" | "feature" | "role">
> {
  const title = snapshot.title.trim();
  const host = hostOf(snapshot.url);
  return {
    url: snapshot.url,
    title,
    page: title || pathOf(snapshot.url),
    feature: context?.feature || host || NOT_RECORDED,
    role: context?.role || defaultRole?.trim() || NOT_RECORDED,
  };
}

export function samePage(a: PageSnapshot | null, b: PageSnapshot): boolean {
  return !!a && a.url === b.url && a.title.trim() === b.title.trim();
}

// ─── 同網域的 feature／role ──────────────────────────────────────

/** storage 的最小介面（測試可以換成假的；預設是 chrome.storage.session） */
export interface StorageAreaLike {
  get(keys: string | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

export function sessionStorageArea(): StorageAreaLike {
  return browser.storage.session as unknown as StorageAreaLike;
}

/** 存在 storage.session，換頁後下一個頁面還讀得到；只對同一段錄製有效 */
export const PAGE_CONTEXT_KEY = "steptrace:page-context";

interface StoredPageContext {
  recordingId: string;
  hosts: Record<string, PageContext>;
}

/**
 * 各網域最後一次由網頁送來的 feature／role。
 * 讀取是同步的（寫 page 事件時不用等），所以開始錄製前要先 `load(recordingId)`。
 */
export class PageContextStore {
  private recordingId: string | null = null;
  private hosts: Record<string, PageContext> = {};

  constructor(private readonly area: StorageAreaLike = sessionStorageArea()) {}

  /** 讀回這段錄製存過的值；存的是別段錄製的就丟掉 */
  async load(recordingId: string): Promise<void> {
    if (this.recordingId === recordingId) return;
    this.recordingId = recordingId;
    this.hosts = {};
    try {
      const stored = (await this.area.get(PAGE_CONTEXT_KEY))[PAGE_CONTEXT_KEY] as StoredPageContext | undefined;
      if (this.recordingId !== recordingId) return;
      if (stored?.recordingId === recordingId && stored.hosts && typeof stored.hosts === "object") {
        this.hosts = { ...stored.hosts };
      }
    } catch (error) {
      console.warn("[StepTrace] 無法讀取頁面資訊", error);
    }
  }

  /** 網址所在網域的值；沒有就是 undefined（page 事件改用預設值） */
  get(url: string): PageContext | undefined {
    return this.hosts[hostOf(url)];
  }

  /**
   * 網頁透過橋接送 `page`（feature、role）或 `role`（to）時呼叫（任務 06）。
   * 只更新有給的欄位；空字串當成沒給。
   */
  async update(url: string, patch: PageContext): Promise<void> {
    const host = hostOf(url);
    if (!host || !this.recordingId) return;
    const next: PageContext = { ...this.hosts[host] };
    if (typeof patch.feature === "string" && patch.feature) next.feature = patch.feature;
    if (typeof patch.role === "string" && patch.role) next.role = patch.role;
    this.hosts = { ...this.hosts, [host]: next };
    const stored: StoredPageContext = { recordingId: this.recordingId, hosts: this.hosts };
    try {
      await this.area.set({ [PAGE_CONTEXT_KEY]: stored });
    } catch (error) {
      console.warn("[StepTrace] 無法儲存頁面資訊", error);
    }
  }

  /** 錄製結束時清掉 */
  async clear(): Promise<void> {
    this.recordingId = null;
    this.hosts = {};
    try {
      await this.area.remove(PAGE_CONTEXT_KEY);
    } catch {
      // 不影響錄製
    }
  }
}

// ─── SPA 換頁與標題改變的偵測 ────────────────────────────────────

/**
 * 「可能換頁了」的訊號來源：呼叫 onSignal 後由 PageWatcher 比對網址和標題。回傳取消訂閱函式。
 *
 * content script 在 ISOLATED world，改寫 `history.pushState` 攔不到網頁的呼叫（兩邊是不同的 JavaScript 物件），
 * 所以改用 DOM 事件（同一個 DOM，兩邊都收得到）：
 * - Navigation API 的 `currententrychange`（Chrome 102+，pushState／replaceState 也會觸發）
 * - `popstate`、`hashchange`
 * - `<head>` 的 MutationObserver（`<title>` 改變）
 * - 每秒比對一次網址，當作保險（Navigation API 不存在或網頁做了奇怪的事時）
 */
export type PageSignalSource = (onSignal: () => void) => () => void;

export function browserPageSignals(win: Window = window, pollMs = 1000): PageSignalSource {
  return (onSignal) => {
    const cleanups: Array<() => void> = [];
    const listen = (target: EventTarget, type: string) => {
      target.addEventListener(type, onSignal);
      cleanups.push(() => target.removeEventListener(type, onSignal));
    };
    listen(win, "popstate");
    listen(win, "hashchange");
    const navigation = (win as Window & { navigation?: EventTarget }).navigation;
    if (navigation && typeof navigation.addEventListener === "function") listen(navigation, "currententrychange");

    const doc = win.document;
    const observer = new MutationObserver(onSignal);
    const head = doc.head ?? doc.documentElement;
    if (head) observer.observe(head, { childList: true, subtree: true, characterData: true });
    cleanups.push(() => observer.disconnect());

    let lastUrl = win.location.href;
    const timer = win.setInterval(() => {
      if (win.location.href === lastUrl) return;
      lastUrl = win.location.href;
      onSignal();
    }, pollMs);
    cleanups.push(() => win.clearInterval(timer));

    return () => cleanups.forEach((cleanup) => cleanup());
  };
}

export function browserPageSnapshot(win: Window = window): PageSnapshot {
  return { url: win.location.href, title: win.document.title };
}

/**
 * 監看網址和標題，變了就呼叫 onChange（等一小段時間再比對：SPA 常常先改網址、過一下才改標題，合成一筆）。
 * onChange 的第二個參數是這次改變第一個訊號的時間（任務 06 用來和網頁送的 page 合併）。
 */
export class PageWatcher {
  private last: PageSnapshot | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private unsubscribe: (() => void) | null = null;
  /** 還沒比對的改變，第一個訊號的時間 */
  private pendingSince: number | null = null;

  constructor(
    private readonly snapshot: () => PageSnapshot,
    private readonly signals: PageSignalSource,
    private readonly onChange: (snapshot: PageSnapshot, detectedAt: number) => void,
    private readonly debounceMs = 300,
  ) {}

  get watching(): boolean {
    return this.unsubscribe !== null;
  }

  /** 開始監看；`written` 是剛寫進錄製的那一頁 */
  start(written: PageSnapshot): void {
    this.stop();
    this.last = written;
    this.unsubscribe = this.signals(() => this.schedule());
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.pendingSince = null;
  }

  /** 不等延遲，馬上比對一次（例如暫停或停止前，把最後的換頁寫進去） */
  checkNow(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    const detectedAt = this.pendingSince ?? Date.now();
    this.pendingSince = null;
    if (!this.watching) return;
    const current = this.snapshot();
    if (samePage(this.last, current)) return;
    this.last = current;
    this.onChange(current, detectedAt);
  }

  private schedule(): void {
    this.pendingSince ??= Date.now();
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.checkNow();
    }, this.debounceMs);
  }
}
