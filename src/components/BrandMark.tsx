// StepTrace logo（v2）：三個角括號框住一條時間軸，第四個角由滑鼠游標取代。
// 畫在 16px 格線上（1px = 16），16px 也清楚。幾何來自 docs/brand/logo/final/symbol.svg
// （產生腳本 docs/brand/logo/final/build-logo.py，使用規範 docs/brand/logo/final/README.md）。
// 游標平常用 navy-mid；金橘只在錄製中使用（DESIGN.md），這個元件不處理錄製狀態。
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 256 256" aria-hidden="true" className={className}>
      <g fill="var(--st-navy)">
        {/* 左上、右上、左下三個角 */}
        <rect x="16" y="16" width="64" height="32" rx="16" />
        <rect x="16" y="16" width="32" height="64" rx="16" />
        <rect x="176" y="16" width="64" height="32" rx="16" />
        <rect x="208" y="16" width="32" height="64" rx="16" />
        <rect x="16" y="208" width="64" height="32" rx="16" />
        <rect x="16" y="176" width="32" height="64" rx="16" />
        {/* 時間軸：已播放（粗）與未播放（細） */}
        <rect x="64" y="64" width="80" height="48" rx="24" />
        <rect x="128" y="80" width="64" height="16" rx="8" />
      </g>
      {/* 取代右下角的游標 */}
      <path
        fill="var(--st-navy-mid)"
        d="M140.43 99.57A4 4 0 0 0 133.6 102.4V226.24A4 4 0 0 0 140.43 229.07L164.02 205.47L182.18 241.79A4 4 0 0 0 187.36 243.66L209.38 234.03A4 4 0 0 0 211.4 228.68L194.79 193.09H224.29A4 4 0 0 0 227.12 186.26Z"
      />
    </svg>
  );
}
