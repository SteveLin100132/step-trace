import { browser } from "wxt/browser";
import type { CurrentRecording } from "@/lib/recording";
import { getCurrentRecording, onCurrentRecordingChanged } from "@/lib/storage";

/**
 * 工具列圖示跟著錄製狀態切換：錄製中換成游標金橘的圖示（docs/brand/logo/final/extension-icons/icon-recording-*），
 * 待命和暫停（回放錄製中的那一段）用一般圖示。金橘只代表「正在錄製」（DESIGN.md「機場指標」），
 * 所以暫停時不顯示金橘。狀態不只靠顏色：同時把工具列的提示文字換成「錄製中」「錄製已暫停」。
 *
 * 錄製狀態存在 storage.session（CURRENT_RECORDING_KEY），開始、暫停、繼續、停止都會寫入，
 * service worker 被喚醒時也讀得回來，所以這裡只訂閱它，不用改 Recorder 的流程。
 */

export type ActionIconState = "idle" | "recording" | "paused";

const SIZES = [16, 32, 48, 128] as const;
const iconPaths = (dir: string): Record<string, string> =>
  Object.fromEntries(SIZES.map((size) => [String(size), `/${dir}/${size}.png`]));

/** public/icon/（manifest 的預設圖示）與 public/icon-recording/ */
export const ACTION_ICON_PATHS: Record<"idle" | "recording", Record<string, string>> = {
  idle: iconPaths("icon"),
  recording: iconPaths("icon-recording"),
};

export const ACTION_TITLES: Record<ActionIconState, string> = {
  idle: "StepTrace",
  recording: "StepTrace：錄製中",
  paused: "StepTrace：錄製已暫停",
};

export function actionIconStateOf(current: CurrentRecording | null): ActionIconState {
  if (!current) return "idle";
  return current.paused ? "paused" : "recording";
}

export interface ActionIconDeps {
  setIcon(path: Record<string, string>): Promise<void>;
  setTitle(title: string): Promise<void>;
}

export const browserActionIconDeps: ActionIconDeps = {
  setIcon: (path) => browser.action.setIcon({ path }),
  setTitle: (title) => browser.action.setTitle({ title }),
};

/** 把工具列圖示和提示文字設成某個狀態；同一個狀態不重複設定 */
export class ActionIcon {
  private applied: ActionIconState | null = null;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly deps: ActionIconDeps) {}

  /** 依序套用（storage 事件可能連續來好幾個），回傳這次套用完成的 Promise */
  apply(state: ActionIconState): Promise<void> {
    this.queue = this.queue.then(async () => {
      if (state === this.applied) return;
      try {
        await this.deps.setIcon(ACTION_ICON_PATHS[state === "recording" ? "recording" : "idle"]);
        await this.deps.setTitle(ACTION_TITLES[state]);
        this.applied = state;
      } catch (error) {
        console.warn("[StepTrace] 無法更新工具列圖示", error);
      }
    });
    return this.queue;
  }
}

/**
 * service worker 啟動時呼叫：先依目前的錄製狀態設定一次，之後跟著 storage.session 的變化更新。
 * 監聽在呼叫當下同步註冊。回傳 ActionIcon 與第一次套用完成的 Promise（測試用）。
 */
export function setupActionIcon(deps: ActionIconDeps = browserActionIconDeps): {
  icon: ActionIcon;
  ready: Promise<void>;
} {
  const icon = new ActionIcon(deps);
  // 啟動時讀到的狀態可能比之後收到的變動舊：收過變動就不再套用啟動時讀到的值
  let changed = false;
  onCurrentRecordingChanged((current) => {
    changed = true;
    void icon.apply(actionIconStateOf(current));
  });
  const ready = getCurrentRecording()
    .then((current) => (changed ? undefined : icon.apply(actionIconStateOf(current))))
    .catch((error: unknown) => console.warn("[StepTrace] 無法讀取錄製狀態來設定工具列圖示", error));
  return { icon, ready };
}
