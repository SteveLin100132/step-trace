import { customDataOf, describeEvent, type eventWithTime } from "@/lib/recording";
import type { LastAction } from "./messages";

/**
 * 從 rrweb 事件推出「最後一筆」說明（點擊某個元素、輸入某個欄位、換頁、網頁送來的自訂事件）。
 *
 * service worker 沒有 DOM，只能從完整快照和 DOM 變動事件建一份精簡的節點索引（標籤、幾個屬性、文字、父節點），
 * 點擊和輸入事件只有節點 id，用這份索引找出元素的名稱。
 * 索引只在記憶體：service worker 重啟後要等下一次完整快照（下一次載入頁面）才認得元素，在那之前用「點擊畫面」「輸入欄位」。
 *
 * 這裡只用數字代表 rrweb 的列舉，不 import rrweb 本體，service worker 不用打包 rrweb。
 */

// rrweb EventType
const FULL_SNAPSHOT = 2;
const INCREMENTAL_SNAPSHOT = 3;
const META = 4;
const CUSTOM = 5;
// rrweb IncrementalSource
const SOURCE_MUTATION = 0;
const SOURCE_MOUSE_INTERACTION = 2;
const SOURCE_INPUT = 5;
// rrweb MouseInteractions
const CLICK = 2;
const DBL_CLICK = 4;
// rrweb-snapshot NodeType
const NODE_DOCUMENT = 0;
const NODE_ELEMENT = 2;
const NODE_TEXT = 3;

const TEXT_LIMIT = 30;
const VALUE_LIMIT = 30;
/** 點到沒有名稱的元素（例如按鈕裡的 svg）時，往上找幾層 */
const ANCESTOR_LOOKUP = 4;

interface SerializedNode {
  type: number;
  id: number;
  tagName?: string;
  attributes?: Record<string, unknown>;
  childNodes?: SerializedNode[];
  textContent?: string;
}

interface IndexedElement {
  tag: string;
  attrs: Record<string, string>;
  text: string;
  parentId?: number;
}

/** 記下的屬性：用來說明元素名稱和種類 */
const KEPT_ATTRIBUTES = ["id", "name", "type", "role", "aria-label", "title", "alt", "placeholder", "value", "for"];

const collapse = (text: string) => text.replace(/\s+/g, " ").trim();

function truncate(text: string, limit: number): string {
  const chars = [...text];
  return chars.length > limit ? `${chars.slice(0, limit).join("")}…` : text;
}

export class LastActionTracker {
  private nodes = new Map<number, IndexedElement>();
  /** label[for] → 文字 */
  private labelsFor = new Map<string, string>();
  private last: LastAction | null;

  constructor(
    /** 是否遮罩所有輸入：遮罩時只寫欄位，不寫內容 */
    private readonly maskInputs: boolean,
    initial: LastAction | null = null,
  ) {
    this.last = initial;
  }

  get lastAction(): LastAction | null {
    return this.last;
  }

  /** 依序餵事件；有新的說明時回傳 true */
  push(events: readonly eventWithTime[]): boolean {
    let changed = false;
    for (const event of events) {
      const action = this.handle(event);
      if (action) {
        this.last = action;
        changed = true;
      }
    }
    return changed;
  }

  private handle(event: eventWithTime): LastAction | null {
    const { timestamp } = event;
    switch (event.type) {
      case FULL_SNAPSHOT: {
        this.nodes.clear();
        this.labelsFor.clear();
        const data = event.data as { node?: SerializedNode };
        if (data.node) this.index(data.node, undefined);
        return null;
      }
      case META: {
        const href = (event.data as { href?: unknown }).href;
        if (typeof href !== "string") return null;
        return { kind: "navigate", text: `前往 ${shortUrl(href)}`, timestamp };
      }
      case CUSTOM: {
        const data = customDataOf(event);
        if (!data) return null;
        // 開始、接續、停止錄製不算「最後一筆」，接續後的換頁由 Meta／page 事件說明
        if (data.tag === "recording-stop") return null;
        if (data.tag === "recording-start" && data.payload?.resumed) return null;
        const text = describeEvent(data);
        return text ? { kind: data.tag === "page" ? "navigate" : "event", text, timestamp } : null;
      }
      case INCREMENTAL_SNAPSHOT:
        return this.handleIncremental(event.data as { source?: number } & Record<string, unknown>, timestamp);
      default:
        return null;
    }
  }

  private handleIncremental(data: { source?: number } & Record<string, unknown>, timestamp: number): LastAction | null {
    switch (data.source) {
      case SOURCE_MUTATION: {
        const adds = data.adds as Array<{ parentId: number; node: SerializedNode }> | undefined;
        for (const add of adds ?? []) this.index(add.node, add.parentId);
        return null;
      }
      case SOURCE_MOUSE_INTERACTION: {
        if (data.type !== CLICK && data.type !== DBL_CLICK) return null;
        return { kind: "click", text: this.describeClick(data.id as number), timestamp };
      }
      case SOURCE_INPUT:
        return { kind: "input", text: this.describeInput(data.id as number, data.text, data.isChecked), timestamp };
      default:
        return null;
    }
  }

  /** 把序列化的節點樹放進索引，回傳它的文字（給父元素組文字用） */
  private index(node: SerializedNode, parentId: number | undefined): string {
    if (node.type === NODE_TEXT) return node.textContent ?? "";
    const isElement = node.type === NODE_ELEMENT;
    const childParent = isElement ? node.id : node.type === NODE_DOCUMENT ? undefined : parentId;
    let text = "";
    for (const child of node.childNodes ?? []) {
      const childText = this.index(child, childParent);
      // 只留夠用的長度
      if (text.length < TEXT_LIMIT * 3) text += ` ${childText}`;
    }
    if (!isElement) return text;
    const tag = (node.tagName ?? "").toLowerCase();
    if (tag === "script" || tag === "style" || tag === "noscript") return "";
    const attrs: Record<string, string> = {};
    for (const key of KEPT_ATTRIBUTES) {
      const value = node.attributes?.[key];
      if (typeof value === "string" || typeof value === "number") attrs[key] = String(value);
    }
    const collapsed = collapse(text);
    this.nodes.set(node.id, { tag, attrs, text: collapsed, parentId });
    if (tag === "label" && attrs.for && collapsed) this.labelsFor.set(attrs.for, collapsed);
    return text;
  }

  private describeClick(id: number): string {
    let element = this.nodes.get(id);
    for (let depth = 0; element && depth <= ANCESTOR_LOOKUP; depth++) {
      const noun = nounOf(element);
      // 往上找時只看按鈕、連結這類有意義的元素，不拿外層容器的一大段文字當名稱
      const name = depth === 0 || noun || element.attrs["aria-label"] ? clickNameOf(element) : undefined;
      if (name) return `點擊「${truncate(name, TEXT_LIMIT)}」${noun}`;
      if (noun) return `點擊${noun}`;
      element = element.parentId === undefined ? undefined : this.nodes.get(element.parentId);
    }
    return "點擊畫面";
  }

  private describeInput(id: number, text: unknown, isChecked: unknown): string {
    const element = this.nodes.get(id);
    const field = element ? this.fieldNameOf(id, element) : undefined;
    const label = field ? `「${truncate(field, TEXT_LIMIT)}」` : "欄位";
    const type = element?.attrs.type?.toLowerCase();
    if (type === "checkbox") return `${isChecked ? "勾選" : "取消勾選"}${label}`;
    if (type === "radio") return `選擇${label}`;
    const verb = element?.tag === "select" ? "選擇" : "輸入";
    const value = typeof text === "string" ? collapse(text) : "";
    // 遮罩時（或內容被 rrweb 換成 *，例如密碼）只寫欄位
    if (this.maskInputs || !value || /^\*+$/.test(value)) return `${verb}${label}`;
    return `${verb}${label}：${truncate(value, VALUE_LIMIT)}`;
  }

  private fieldNameOf(id: number, element: IndexedElement): string | undefined {
    const { attrs } = element;
    if (attrs["aria-label"]) return attrs["aria-label"];
    if (attrs.id && this.labelsFor.has(attrs.id)) return this.labelsFor.get(attrs.id);
    // 包在 label 裡的欄位
    let parent = element.parentId === undefined ? undefined : this.nodes.get(element.parentId);
    for (let depth = 0; parent && depth < ANCESTOR_LOOKUP; depth++) {
      if (parent.tag === "label" && parent.text) return parent.text;
      parent = parent.parentId === undefined ? undefined : this.nodes.get(parent.parentId);
    }
    return attrs.placeholder || attrs.title || attrs.name || attrs.id || undefined;
  }
}

function isButton(element: IndexedElement): boolean {
  const type = element.attrs.type?.toLowerCase();
  return (
    element.tag === "button" ||
    element.attrs.role === "button" ||
    (element.tag === "input" && (type === "button" || type === "submit" || type === "reset"))
  );
}

function nounOf(element: IndexedElement): string {
  if (isButton(element)) return "按鈕";
  if (element.tag === "a" || element.attrs.role === "link") return "連結";
  if (element.tag === "input" || element.tag === "textarea" || element.tag === "select") return "欄位";
  if (element.tag === "img") return "圖片";
  return "";
}

function clickNameOf(element: IndexedElement): string | undefined {
  const { attrs } = element;
  const isTextInput = (element.tag === "input" && !isButton(element)) || element.tag === "textarea";
  // 文字欄位的 value 是使用者輸入的內容，不拿來當名稱
  // 一般元素（不是按鈕、連結）的文字太長時多半是容器，不當名稱
  const text = nounOf(element) || [...element.text].length <= TEXT_LIMIT ? element.text : "";
  return (
    attrs["aria-label"] ||
    text ||
    (isButton(element) ? attrs.value : undefined) ||
    attrs.title ||
    attrs.alt ||
    (isTextInput ? attrs.placeholder || attrs.name : undefined) ||
    undefined
  );
}

/** 網址顯示成「網域/路徑」 */
export function shortUrl(href: string): string {
  try {
    const url = new URL(href);
    if (url.protocol !== "http:" && url.protocol !== "https:") return href;
    const path = url.pathname === "/" ? "" : url.pathname;
    return truncate(`${url.host}${path}`, 60);
  } catch {
    return href;
  }
}
