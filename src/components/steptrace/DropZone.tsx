import * as React from "react";
import { FileUp } from "lucide-react";
import { cn } from "@/lib/utils";

type DropZoneProps = {
  /** 拖進來或選好的檔案 */
  onFiles: (files: File[]) => void;
  title?: React.ReactNode;
  hint?: React.ReactNode;
  /** input 的 accept，預設 JSON 與 zip */
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
  /** 強制顯示「拖曳中」樣式（元件展示頁用） */
  forceOver?: boolean;
  className?: string;
};

/**
 * 匯入區：line-strong 虛線框、海軍藍圖示。拖進來時邊框換海軍藍、底換海軍淺底。
 * 整塊是 <label>，點一下或用鍵盤（Tab 到隱藏的檔案輸入後按空白鍵）都能選檔。
 */
export function DropZone({
  onFiles,
  title = "拖曳 JSON 或 zip 檔到這裡",
  hint = "也可以點這裡選擇檔案，一次可以選多個。",
  accept = ".json,.zip,application/json,application/zip",
  multiple = true,
  disabled = false,
  forceOver = false,
  className,
}: DropZoneProps) {
  const [dragging, setOver] = React.useState(false);
  const over = dragging || forceOver;
  const depth = React.useRef(0);

  function reset() {
    depth.current = 0;
    setOver(false);
  }

  return (
    <label
      data-over={over || undefined}
      aria-disabled={disabled || undefined}
      onDragEnter={(e) => {
        if (disabled) return;
        e.preventDefault();
        depth.current += 1;
        setOver(true);
      }}
      onDragOver={(e) => {
        if (disabled) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setOver(false);
      }}
      onDrop={(e) => {
        if (disabled) return;
        e.preventDefault();
        reset();
        const files = Array.from(e.dataTransfer.files);
        if (files.length) onFiles(multiple ? files : files.slice(0, 1));
      }}
      className={cn(
        "flex cursor-pointer items-center gap-s3 rounded-card border border-dashed border-line-strong bg-transparent p-s3 text-text-2",
        "transition-[background-color,border-color] duration-(--st-dur-fast) ease-st hover:border-navy",
        "has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-focus",
        "data-[over]:border-navy data-[over]:bg-navy-soft",
        disabled && "pointer-events-none opacity-50",
        className,
      )}
    >
      <FileUp className="size-5 shrink-0 text-navy" strokeWidth={1.75} aria-hidden />
      <span className="min-w-0">
        <b className="block font-medium text-text">{over ? "放開就匯入" : title}</b>
        <small className="text-11 text-text-3">{hint}</small>
      </span>
      <input
        type="file"
        className="sr-only"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length) onFiles(files);
          e.target.value = "";
        }}
      />
    </label>
  );
}
