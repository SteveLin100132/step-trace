import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * 步跡的捲動區域（DESIGN.md「捲軸」，2026-12-01 確認）。小選單、side panel、全部錄製、回放計時點清單共用。
 *
 * - 捲軸：可見約 4px、點擊範圍 10px、圓角、透明軌道、上下各留 6px（樣式在 steptrace.css 的 `.st-scroll`）。
 * - 平常隱藏；滑鼠移入、捲動、鍵盤聚焦時出現（`data-scroll-active`），停止約 1 秒後淡出。
 * - 上方／下方還有內容時顯示 16px 漸層提示（顏色用所在區域的底色），捲到頂或底就消失。
 * - `scrollbar-gutter: stable`，捲軸出現時內容不左右移動。
 *
 * 版面：外層是 `flex-col` 的定位容器，捲動的 viewport 會撐滿它（`flex-auto min-h-0`）。
 * 外層要有高度上限（例如 `h-screen`、`h-full`，或放在有 max-height 的 flex 欄裡加 `min-h-0`）。
 */

/** 停止捲動或滑鼠離開後，捲軸再顯示多久才淡出 */
export const SCROLL_IDLE_MS = 1000;

type ScrollAreaProps = Omit<React.ComponentProps<"div">, "ref"> & {
  /** 捲動的元素（例如記住捲動位置用） */
  viewportRef?: React.Ref<HTMLDivElement>;
  viewportClassName?: string;
  /** 漸層提示的顏色，用所在區域的底色（預設冷灰藍底） */
  fadeColor?: string;
  /** 上方漸層離頂端的距離（px），讓它貼在固定的表頭下面 */
  fadeTopOffset?: number;
  /** 不顯示上方漸層（例如有會固定到頂端的表頭，表頭本身就是提示） */
  hideTopFade?: boolean;
};

export function ScrollArea({
  viewportRef,
  viewportClassName,
  fadeColor = "var(--st-ground)",
  fadeTopOffset = 0,
  hideTopFade = false,
  className,
  children,
  ...props
}: ScrollAreaProps) {
  const innerRef = React.useRef<HTMLDivElement>(null);
  React.useImperativeHandle(viewportRef, () => innerRef.current as HTMLDivElement, []);
  const edges = useScrollEdges(innerRef);
  useScrollActivity(innerRef);

  return (
    <div data-slot="scroll-area" className={cn("relative flex min-h-0 flex-col", className)} {...props}>
      <div ref={innerRef} data-slot="scroll-viewport" className={cn("st-scroll min-h-0 flex-auto", viewportClassName)}>
        <div className="st-scroll-content">{children}</div>
      </div>
      {!hideTopFade && (
        <div
          aria-hidden
          data-slot="scroll-fade-top"
          data-visible={edges.above || undefined}
          className="st-scroll-fade"
          style={{ top: fadeTopOffset, background: `linear-gradient(to bottom, ${fadeColor}, transparent)` }}
        />
      )}
      <div
        aria-hidden
        data-slot="scroll-fade-bottom"
        data-visible={edges.below || undefined}
        className="st-scroll-fade"
        style={{ bottom: 0, background: `linear-gradient(to top, ${fadeColor}, transparent)` }}
      />
    </div>
  );
}

/** 上方／下方是不是還有內容（捲動、大小改變、內容改變時更新） */
export function useScrollEdges(ref: React.RefObject<HTMLElement | null>): { above: boolean; below: boolean } {
  const [edges, setEdges] = React.useState({ above: false, below: false });
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const above = el.scrollTop > 1;
      const below = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
      setEdges((prev) => (prev.above === above && prev.below === below ? prev : { above, below }));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    el.addEventListener("scroll", schedule, { passive: true });
    const resize = new ResizeObserver(schedule);
    resize.observe(el);
    if (el.firstElementChild) resize.observe(el.firstElementChild);
    const mutation = new MutationObserver(schedule);
    mutation.observe(el, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["hidden", "class", "style"] });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      el.removeEventListener("scroll", schedule);
      resize.disconnect();
      mutation.disconnect();
    };
  }, [ref]);
  return edges;
}

/**
 * 捲軸何時出現：滑鼠在裡面、鍵盤聚焦在裡面、正在捲動。
 * 都停止後 SCROLL_IDLE_MS 才拿掉 `data-scroll-active`（CSS 再淡出；減少動態時不淡）。
 * 直接改 DOM 屬性，不觸發 React 重新渲染。
 */
/** 最近一次操作是不是鍵盤（自動聚焦、滑鼠點擊造成的聚焦不讓捲軸出現） */
let lastInputWasKeyboard = false;
let inputTracking = false;
function trackInputModality(): void {
  if (inputTracking || typeof document === "undefined") return;
  inputTracking = true;
  document.addEventListener("keydown", () => (lastInputWasKeyboard = true), true);
  document.addEventListener("pointerdown", () => (lastInputWasKeyboard = false), true);
}

export function useScrollActivity(ref: React.RefObject<HTMLElement | null>): void {
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    trackInputModality();
    let hovered = false;
    let focused = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = () => {
      if (timer) clearTimeout(timer);
      timer = undefined;
      el.setAttribute("data-scroll-active", "");
    };
    const hideLater = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        if (!hovered && !focused) el.removeAttribute("data-scroll-active");
      }, SCROLL_IDLE_MS);
    };
    const onEnter = () => {
      hovered = true;
      show();
    };
    const onLeave = () => {
      hovered = false;
      hideLater();
    };
    const onScroll = () => {
      show();
      hideLater();
    };
    const onFocusIn = () => {
      // 只在鍵盤聚焦時出現；打開頁面時的自動聚焦、滑鼠點輸入框不算
      focused = lastInputWasKeyboard;
      if (focused) show();
    };
    const onFocusOut = (event: FocusEvent) => {
      if (event.relatedTarget instanceof Node && el.contains(event.relatedTarget)) return;
      focused = false;
      hideLater();
    };
    el.addEventListener("pointerenter", onEnter);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("focusin", onFocusIn);
    el.addEventListener("focusout", onFocusOut);
    return () => {
      if (timer) clearTimeout(timer);
      el.removeEventListener("pointerenter", onEnter);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("focusin", onFocusIn);
      el.removeEventListener("focusout", onFocusOut);
    };
  }, [ref]);
}
