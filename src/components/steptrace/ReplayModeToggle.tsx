import { AppWindow, MonitorPlay } from "lucide-react";
import { SegmentedControl } from "@/components/ui/segmented-control";

export type ReplayModeValue = "window" | "page";

const OPTIONS = [
  { value: "window", label: "小視窗", icon: <AppWindow aria-hidden /> },
  { value: "page", label: "網頁上", icon: <MonitorPlay aria-hidden /> },
] as const;

/**
 * 回放模式切換鈕「小視窗 | 網頁上」（任務 17）。side panel「最近的錄製」標題列右側、全部錄製小視窗頂部。
 * 只吃 props；讀寫偏好用 `useReplayMode()`（`@/lib/ui/hooks`）。
 */
export function ReplayModeToggle({
  value,
  onValueChange,
  className,
}: {
  value: ReplayModeValue;
  onValueChange: (value: ReplayModeValue) => void;
  className?: string;
}) {
  return (
    <SegmentedControl
      aria-label="回放模式"
      options={OPTIONS}
      value={value}
      onValueChange={onValueChange}
      className={className}
    />
  );
}
