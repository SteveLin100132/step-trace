import type { eventWithTime } from "@/lib/recording";
import { RECORDING_PORT, type BackgroundToContent, type ContentCommand } from "./messages";
import type { PortLike, RecorderDeps } from "./recorder";

/** 測試用：模擬 chrome.runtime.Port（content script 那一端由測試操作） */
export class FakePort implements PortLike {
  name = RECORDING_PORT;
  sent: BackgroundToContent[] = [];
  /** service worker 呼叫了 disconnect() */
  disconnected = false;
  /** service worker 送訊息時呼叫（模擬 content script 的反應） */
  onPost?: (message: BackgroundToContent) => void;
  private messageListeners: Array<(message: unknown) => void> = [];
  private disconnectListeners: Array<() => void> = [];

  constructor(public sender: { tab?: { id?: number }; frameId?: number }) {}

  postMessage(message: BackgroundToContent): void {
    if (this.disconnected) throw new Error("Attempting to use a disconnected port object");
    this.sent.push(message);
    this.onPost?.(message);
  }

  disconnect(): void {
    this.disconnected = true;
  }

  onMessage = { addListener: (callback: (message: unknown) => void) => void this.messageListeners.push(callback) };
  onDisconnect = { addListener: (callback: () => void) => void this.disconnectListeners.push(callback) };

  /** content script 送訊息 */
  emit(message: unknown): void {
    for (const listener of this.messageListeners) listener(message);
  }

  /** content script 那一端斷線（換頁、service worker 以外的原因） */
  drop(): void {
    this.disconnected = true;
    for (const listener of this.disconnectListeners) listener();
  }

  last(): BackgroundToContent | undefined {
    return this.sent[this.sent.length - 1];
  }
}

export interface FakeTabs {
  /** tabId → 網址；有 content script 的分頁才回應 sendToTab */
  tabs: Map<number, { url: string; hasContentScript: boolean }>;
  commands: Array<{ tabId: number; message: ContentCommand }>;
  activeTabId?: number;
}

export function fakeDeps(state: FakeTabs, extra: Partial<RecorderDeps> = {}): RecorderDeps {
  let seq = 0;
  return {
    sendToTab: async (tabId, message) => {
      const tab = state.tabs.get(tabId);
      if (!tab?.hasContentScript) throw new Error("Could not establish connection. Receiving end does not exist.");
      state.commands.push({ tabId, message });
      return { ok: true };
    },
    getTab: async (tabId) => {
      const tab = state.tabs.get(tabId);
      return tab ? { id: tabId, url: tab.url } : undefined;
    },
    activeTabId: async () => state.activeTabId,
    now: () => Date.now(),
    randomId: () => `id-${++seq}`,
    flushIntervalMs: 20,
    ackTimeoutMs: 80,
    ...extra,
  };
}

let clock = 1_700_000_000_000;

/** 依序產生時間遞增的 rrweb 事件 */
export const ev = {
  start(name: string, resumed: boolean): eventWithTime {
    return custom("recording-start", { name, project: "hr.example.com", resumed, rrwebVersion: "2.2.2", maskInputs: true });
  },
  stop(name: string): eventWithTime {
    return custom("recording-stop", { name });
  },
  page(url: string, title: string): eventWithTime {
    return custom("page", { url, title, page: title, feature: new URL(url).host, role: "未記錄" });
  },
  action(label: string): eventWithTime {
    return custom("action", { label });
  },
  meta(href: string): eventWithTime {
    return { type: 4, timestamp: ++clock, data: { href, width: 1280, height: 720 } } as eventWithTime;
  },
  snapshot(node: unknown = { type: 0, id: 1, childNodes: [] }): eventWithTime {
    return { type: 2, timestamp: ++clock, data: { node, initialOffset: { top: 0, left: 0 } } } as eventWithTime;
  },
  click(id: number): eventWithTime {
    return { type: 3, timestamp: ++clock, data: { source: 2, type: 2, id, x: 1, y: 1 } } as eventWithTime;
  },
  input(id: number, text: string, isChecked = false): eventWithTime {
    return { type: 3, timestamp: ++clock, data: { source: 5, id, text, isChecked } } as eventWithTime;
  },
  mutationAdd(parentId: number, node: unknown): eventWithTime {
    return {
      type: 3,
      timestamp: ++clock,
      data: { source: 0, texts: [], attributes: [], removes: [], adds: [{ parentId, nextId: null, node }] },
    } as eventWithTime;
  },
  mouseMove(): eventWithTime {
    return { type: 3, timestamp: ++clock, data: { source: 1, positions: [] } } as eventWithTime;
  },
};

function custom(tag: string, payload: Record<string, unknown>): eventWithTime {
  return { type: 5, timestamp: ++clock, data: { tag, payload } } as eventWithTime;
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
