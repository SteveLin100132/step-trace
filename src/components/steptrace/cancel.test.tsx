import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CancelRecording } from "./CancelRecording";

/** 任務 20：side panel 與小選單的「取消錄製（不存檔）」。按下後的確認區在 Chrome 裡的 e2e 驗證（見 docs/acceptance.md） */
describe("取消錄製（side panel、小選單）", () => {
  const discard = async () => undefined;

  it("平常是低調的文字按鈕「取消錄製（不存檔）」，不是紅色按鈕", () => {
    const html = renderToStaticMarkup(<CancelRecording elapsedMs={195000} onDiscard={discard} />);
    expect(html).toContain("取消錄製（不存檔）");
    expect(html).toContain('type="button"');
    expect(html).not.toContain("bg-danger");
    expect(html).not.toContain("捨棄這段錄製");
  });

  it("停止存檔中停用", () => {
    const html = renderToStaticMarkup(<CancelRecording elapsedMs={0} onDiscard={discard} disabled />);
    expect(html).toContain("disabled");
  });
});
