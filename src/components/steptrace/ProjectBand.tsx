import * as React from "react";
import { Check, Pencil, X } from "lucide-react";
import { cn } from "@/lib/utils";

type ProjectBandProps = {
  /** 目前的專案名稱（沒存過就是網域） */
  project: string;
  /** 目前分頁的網域：留空時用它（placeholder 也顯示它） */
  host: string;
  /** 是否在編輯（由外面控制，編輯時外面把編號藏起來） */
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
  /** 儲存；回傳 false 表示沒有存（例如錄製中），編輯框保持開著 */
  onSave: (value: string) => Promise<boolean>;
  /** 剛儲存（顯示「✓ 已儲存」約 1.5 秒） */
  saved?: boolean;
};

/** 24px 的按鈕往外擴 2px，點擊範圍 28px（不影響版面） */
const HIT = "relative before:absolute before:-inset-0.5 before:content-['']";

/**
 * 小選單號碼布色帶左邊的「專案：…」（2026-12-01 追加：不用開始錄製就能改專案名稱）。
 * - 平常是按鈕，滑過時淡白底＋鉛筆圖示；點了在色帶內變成輸入框。
 * - 輸入框：半透明白底、白字白游標；Enter 儲存、Esc 取消（真的小選單裡 Esc 可能直接關掉小選單，以 ✕ 為準）。
 * - 儲存、取消後焦點回到「專案」按鈕。
 * 只吃 props，儲存由外面處理（`saveProjectForHost`）。
 */
export function ProjectBand({ project, host, editing, onEditingChange, onSave, saved }: ProjectBandProps) {
  const [value, setValue] = React.useState(project);
  const [busy, setBusy] = React.useState(false);
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  /** 關掉編輯框後要把焦點還給「專案」按鈕 */
  const returnFocus = React.useRef(false);

  React.useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    } else if (returnFocus.current) {
      returnFocus.current = false;
      buttonRef.current?.focus();
    }
  }, [editing]);

  function open() {
    setValue(project);
    onEditingChange(true);
  }

  function close() {
    returnFocus.current = true;
    onEditingChange(false);
  }

  async function save() {
    if (busy) return;
    setBusy(true);
    try {
      if (await onSave(value)) close();
    } finally {
      setBusy(false);
    }
  }

  if (!editing) {
    return (
      <span className="flex min-w-0 items-center gap-1.5">
        <button
          ref={buttonRef}
          type="button"
          aria-label={`編輯專案名稱，目前 ${project}`}
          title={project}
          className={cn(
            "group -mx-1.5 -my-1 inline-flex min-w-0 cursor-pointer items-center gap-1 rounded-chip border-0 bg-transparent px-1.5 py-1 text-left text-inherit",
            "transition-colors duration-(--st-dur-fast) hover:bg-white/10 focus-visible:bg-white/10",
            HIT,
          )}
          onClick={open}
        >
          <span className="min-w-0 truncate">專案：{project}</span>
          <Pencil
            aria-hidden
            className="size-3 shrink-0 stroke-2 opacity-0 transition-opacity duration-(--st-dur-fast) group-hover:opacity-90 group-focus-visible:opacity-90"
          />
        </button>
        <span aria-live="polite" className="inline-flex shrink-0 items-center gap-0.5 text-11 text-white">
          {saved ? (
            <>
              <Check className="size-3 stroke-[2.5]" aria-hidden />
              已儲存
            </>
          ) : null}
        </span>
      </span>
    );
  }

  return (
    <span role="group" aria-label="編輯專案名稱" className="flex min-w-0 flex-1 items-center gap-1.5">
      <input
        ref={inputRef}
        name="project"
        value={value}
        autoComplete="off"
        aria-label="專案名稱"
        placeholder={`${host}（留空會用網域）`}
        className={cn(
          "h-6 min-w-0 flex-1 rounded-chip border border-white/40 bg-white/14 px-1.5 text-12 tracking-normal text-white caret-white",
          "placeholder:text-white/95 placeholder:opacity-100",
          "focus:border-white/85 focus:bg-white/20 focus:shadow-[0_0_0_3px_rgba(120,180,240,0.45)] focus:outline-none",
        )}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter") {
            e.preventDefault();
            void save();
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            close();
          }
        }}
      />
      <button
        type="button"
        aria-label="儲存專案名稱"
        disabled={busy}
        className={cn(
          "inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-chip border-0 bg-white p-0 text-navy hover:bg-white/90 disabled:cursor-wait",
          HIT,
        )}
        onClick={() => void save()}
      >
        <Check className="size-3.5 stroke-[2.5]" aria-hidden />
      </button>
      <button
        type="button"
        aria-label="取消編輯專案名稱"
        className={cn(
          "inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-chip border border-white/40 bg-transparent p-0 text-white hover:bg-white/10",
          HIT,
        )}
        onClick={close}
      >
        <X className="size-3.5 stroke-2" aria-hidden />
      </button>
    </span>
  );
}
