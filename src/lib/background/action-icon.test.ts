import { beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import type { CurrentRecording } from "@/lib/recording";
import { clearCurrentRecording, setCurrentRecording, updateCurrentRecording } from "@/lib/storage";
import {
  ACTION_ICON_PATHS,
  ACTION_TITLES,
  ActionIcon,
  actionIconStateOf,
  setupActionIcon,
  type ActionIconDeps,
} from "./action-icon";

function recording(extra: Partial<CurrentRecording> = {}): CurrentRecording {
  return {
    id: "rec-1",
    name: "員工請假",
    project: "example.com",
    startedAt: "2026-12-01T09:00:00.000Z",
    tabId: 7,
    maskInputs: true,
    number: 1,
    paused: false,
    ...extra,
  };
}

/** 記下每次 setIcon／setTitle 的假 deps */
function fakeDeps() {
  const calls: Array<{ icon: Record<string, string>; title?: string }> = [];
  const deps: ActionIconDeps = {
    setIcon: async (path) => void calls.push({ icon: path }),
    setTitle: async (title) => {
      const last = calls.at(-1);
      if (last) last.title = title;
    },
  };
  return { calls, deps };
}

/** storage.onChanged 在 fake browser 裡是非同步觸發的，等它跑完 */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  fakeBrowser.reset();
});

describe("actionIconStateOf", () => {
  it("沒在錄製是待命、錄製中、回放時暫停", () => {
    expect(actionIconStateOf(null)).toBe("idle");
    expect(actionIconStateOf(recording())).toBe("recording");
    expect(actionIconStateOf(recording({ paused: true }))).toBe("paused");
  });
});

describe("ActionIcon", () => {
  it("錄製中換成錄製圖示，暫停和待命用一般圖示，提示文字也跟著換", async () => {
    const { calls, deps } = fakeDeps();
    const icon = new ActionIcon(deps);
    await icon.apply("recording");
    await icon.apply("paused");
    await icon.apply("idle");
    expect(calls).toEqual([
      { icon: ACTION_ICON_PATHS.recording, title: ACTION_TITLES.recording },
      { icon: ACTION_ICON_PATHS.idle, title: ACTION_TITLES.paused },
      { icon: ACTION_ICON_PATHS.idle, title: ACTION_TITLES.idle },
    ]);
  });

  it("同一個狀態不重複設定", async () => {
    const { calls, deps } = fakeDeps();
    const icon = new ActionIcon(deps);
    await icon.apply("recording");
    await icon.apply("recording");
    expect(calls).toHaveLength(1);
  });

  it("設定失敗時不拋錯，下次同一個狀態會再試", async () => {
    let fail = true;
    const set: string[] = [];
    const icon = new ActionIcon({
      setIcon: async () => {
        if (fail) throw new Error("no action");
      },
      setTitle: async (title) => void set.push(title),
    });
    await icon.apply("recording");
    fail = false;
    await icon.apply("recording");
    expect(set).toEqual([ACTION_TITLES.recording]);
  });

  it("圖示路徑對應 public/icon 與 public/icon-recording 的四個尺寸", () => {
    expect(ACTION_ICON_PATHS.idle).toEqual({ 16: "/icon/16.png", 32: "/icon/32.png", 48: "/icon/48.png", 128: "/icon/128.png" });
    expect(ACTION_ICON_PATHS.recording["16"]).toBe("/icon-recording/16.png");
  });
});

describe("setupActionIcon", () => {
  it("啟動時依目前的錄製狀態設定（service worker 被喚醒時）", async () => {
    await setCurrentRecording(recording());
    const { calls, deps } = fakeDeps();
    await setupActionIcon(deps).ready;
    expect(calls.at(-1)).toEqual({ icon: ACTION_ICON_PATHS.recording, title: ACTION_TITLES.recording });
  });

  it("跟著開始、暫停、繼續、停止切換", async () => {
    const { calls, deps } = fakeDeps();
    await setupActionIcon(deps).ready;
    expect(calls.at(-1)?.title).toBe(ACTION_TITLES.idle);

    await setCurrentRecording(recording());
    await flush();
    expect(calls.at(-1)).toEqual({ icon: ACTION_ICON_PATHS.recording, title: ACTION_TITLES.recording });

    await updateCurrentRecording({ paused: true });
    await flush();
    expect(calls.at(-1)).toEqual({ icon: ACTION_ICON_PATHS.idle, title: ACTION_TITLES.paused });

    await updateCurrentRecording({ paused: false });
    await flush();
    expect(calls.at(-1)?.title).toBe(ACTION_TITLES.recording);

    await clearCurrentRecording();
    await flush();
    expect(calls.at(-1)).toEqual({ icon: ACTION_ICON_PATHS.idle, title: ACTION_TITLES.idle });
  });
});
