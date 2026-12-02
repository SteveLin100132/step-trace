import * as React from "react";
import { ChevronDown, CircleHelp, Plus, X } from "lucide-react";
import { SimpleTooltip, TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { EMPTY_ROLES_HELP, moveActive, ROLE_FIELD_HINT, newRoleLabel, roleOptionsOf, visibleTagsOf, type RoleOption } from "./role-model";

type RoleComboboxProps = {
  /** 輸入框的 id（給外面的 <label htmlFor>） */
  id?: string;
  value: string;
  onValueChange: (value: string) => void;
  /** 這個網域記住的角色，最近用的在前 */
  roles: readonly string[];
  placeholder?: string;
  disabled?: boolean;
  /** 欄位說明的 id */
  "aria-describedby"?: string;
  inputRef?: React.Ref<HTMLInputElement>;
  /** 精簡版（工具列小選單）：輸入框 30px 高 */
  compact?: boolean;
  className?: string;
};

/**
 * 角色下拉選單（可輸入也可選擇的 combobox，ARIA 1.2 combobox＋listbox 樣式）。
 * - 選單列出記住的角色並依輸入篩選；輸入的值不在清單裡時多一個「使用『…』（新角色）」。
 * - 沒有記住任何角色時，選單只顯示說明。
 * - 上下鍵移動、Enter 帶入、Esc 關閉；選單開著時 Enter 不會送出表單。
 * 只吃 props，記住和刪除角色由外面處理。
 */
export function RoleCombobox({
  id,
  value,
  onValueChange,
  roles,
  placeholder,
  disabled,
  "aria-describedby": describedBy,
  inputRef,
  compact,
  className,
}: RoleComboboxProps) {
  const autoId = React.useId();
  const inputId = id ?? `${autoId}-input`;
  const listId = `${autoId}-list`;
  const helpId = `${autoId}-help`;
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(-1);
  const options = roleOptionsOf(roles, value);
  const empty = roles.length === 0;
  const activeIndex = active < options.length ? active : -1;
  const optionId = (index: number) => `${autoId}-opt-${index}`;
  const listRef = React.useRef<HTMLUListElement>(null);

  // 目前選項捲到看得到的地方
  React.useEffect(() => {
    if (!open || activeIndex < 0) return;
    listRef.current?.querySelector(`[data-index="${activeIndex}"]`)?.scrollIntoView?.({ block: "nearest" });
  }, [open, activeIndex]);

  function close() {
    setOpen(false);
    setActive(-1);
  }

  function choose(option: RoleOption) {
    onValueChange(option.value);
    close();
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        event.preventDefault();
        const direction = event.key === "ArrowDown" ? 1 : -1;
        if (!open) {
          setOpen(true);
          setActive(moveActive(-1, options.length, direction));
        } else {
          setActive(moveActive(activeIndex, options.length, direction));
        }
        return;
      }
      case "Enter":
        if (!open) return; // 選單關著：交給表單（開始錄製）
        event.preventDefault();
        if (activeIndex >= 0) choose(options[activeIndex]!);
        else close();
        return;
      case "Escape":
        if (!open) return;
        event.preventDefault();
        event.stopPropagation();
        close();
        return;
      case "Tab":
        close();
        return;
    }
  }

  const describedByIds = [describedBy, open && empty ? helpId : undefined].filter(Boolean).join(" ") || undefined;

  return (
    <div className={cn("relative", className)}>
      <input
        ref={inputRef}
        id={inputId}
        type="text"
        role="combobox"
        name="role"
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && activeIndex >= 0 ? optionId(activeIndex) : undefined}
        aria-describedby={describedByIds}
        className={cn(
          "w-full min-w-0 rounded-control border border-line-strong bg-paper pr-9 pl-s3 text-13 text-text caret-navy",
          compact ? "h-[30px]" : "h-control-lg",
          "placeholder:text-placeholder",
          "focus-visible:border-focus focus-visible:shadow-[0_0_0_3px_var(--st-focus-glow)] focus-visible:outline-none",
          "disabled:cursor-not-allowed disabled:opacity-50",
        )}
        onChange={(event) => {
          onValueChange(event.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onClick={() => !disabled && setOpen(true)}
        onKeyDown={onKeyDown}
        onBlur={close}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-hidden
        disabled={disabled}
        className={cn(
          "absolute top-0 right-0 inline-flex w-9 cursor-pointer items-center justify-center border-0 bg-transparent text-text-3 disabled:cursor-not-allowed",
          compact ? "h-[30px]" : "h-control-lg",
        )}
        onMouseDown={(event) => {
          // 保持輸入框聚焦
          event.preventDefault();
          if (disabled) return;
          document.getElementById(inputId)?.focus();
          if (open) close();
          else setOpen(true);
        }}
      >
        <ChevronDown className={cn("size-4 stroke-[1.75] transition-transform duration-(--st-dur-fast)", open && "rotate-180")} />
      </button>
      <div
        hidden={!open}
        data-slot="role-popover"
        className="absolute top-[calc(100%+4px)] right-0 left-0 z-20 overflow-hidden rounded-control border border-line bg-paper shadow-(--st-shadow-pop)"
      >
        {empty ? (
          <p id={helpId} className="m-0 px-s3 py-s2 text-12 leading-relaxed text-text-3">
            {EMPTY_ROLES_HELP}
          </p>
        ) : null}
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label="記住的角色"
          className={cn("m-0 max-h-56 list-none overflow-y-auto p-1", empty && "hidden")}
        >
          {options.map((option, index) => (
            <li
              key={`${option.kind}:${option.value}`}
              id={optionId(index)}
              data-index={index}
              role="option"
              aria-selected={index === activeIndex}
              className={cn(
                "flex cursor-pointer items-center gap-s2 rounded-[4px] px-s2 py-1.5 text-13 text-text",
                index === activeIndex ? "bg-navy-soft text-navy" : "hover:bg-paper-sunken",
                option.kind === "new" && "border-t border-line text-text-2",
              )}
              onMouseDown={(event) => event.preventDefault()}
              onMouseMove={() => index !== activeIndex && setActive(index)}
              onClick={() => choose(option)}
            >
              {option.kind === "new" ? <Plus className="size-3.5 shrink-0 stroke-[1.75]" aria-hidden /> : null}
              <span className="min-w-0 truncate">{option.kind === "new" ? newRoleLabel(option.value) : option.value}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

type RoleTagsProps = {
  /** 記住的角色，最近用的在前 */
  roles: readonly string[];
  /** 點標籤：帶入欄位 */
  onPick: (role: string) => void;
  /** 點 ×：刪除這個記住的角色（不需要確認） */
  onRemove: (role: string) => void;
  /** 最多顯示幾個，其餘收成 +N（預設 3） */
  max?: number;
  /** 精簡版（工具列小選單）：外觀不變，點擊範圍用透明外框擴到 28px */
  compact?: boolean;
  className?: string;
};

/** 記住的角色標籤列：最多顯示 max 個，其餘收成「+N」，展開後可「收合」；每個標籤可帶入或刪除。沒有角色時不顯示。 */
export function RoleTags({ roles, onPick, onRemove, max, compact, className }: RoleTagsProps) {
  /** 24px 的按鈕往外擴 2px，點擊範圍 28px（不影響版面） */
  const hit = compact ? "relative before:absolute before:-inset-0.5 before:content-['']" : undefined;
  const [expanded, setExpanded] = React.useState(false);
  const { visible, hiddenCount, collapsible } = visibleTagsOf(roles, expanded, max);
  const groupRef = React.useRef<HTMLDivElement>(null);
  /** 刪除後要聚焦的標籤位置（避免焦點掉到 body）；角色清單更新後處理 */
  const focusAfterRemove = React.useRef<number | null>(null);

  React.useEffect(() => {
    const index = focusAfterRemove.current;
    if (index === null) return;
    focusAfterRemove.current = null;
    const group = groupRef.current;
    const buttons = group?.querySelectorAll<HTMLButtonElement>("[data-role-remove]");
    const target = buttons && buttons.length ? buttons[Math.min(index, buttons.length - 1)] : undefined;
    (target ?? group?.parentElement?.querySelector<HTMLInputElement>("[role=combobox]"))?.focus();
  }, [roles]);

  // 沒有角色時保留空的容器（刪掉最後一個後，焦點要移回角色欄位）
  return (
    <div
      ref={groupRef}
      role={roles.length ? "group" : undefined}
      aria-label={roles.length ? "記住的角色" : undefined}
      hidden={roles.length === 0}
      className={cn("flex flex-wrap items-center gap-1.5", className)}
    >
      {visible.map((role, index) => (
        <span
          key={role}
          className="inline-flex h-6 max-w-full min-w-0 items-center rounded-chip bg-paper-sunken text-11 text-text-2 shadow-[inset_0_0_0_1px_var(--st-line)]"
        >
          <button
            type="button"
            className={cn(
              "min-w-0 cursor-pointer truncate border-0 bg-transparent py-0 pr-0.5 pl-[7px] text-inherit hover:text-navy",
              compact && "relative h-6 before:absolute before:-inset-y-0.5 before:inset-x-0 before:content-['']",
            )}
            title={role}
            aria-label={`帶入角色「${role}」`}
            onClick={() => onPick(role)}
          >
            {role}
          </button>
          <button
            type="button"
            data-role-remove
            className={cn(
              "inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-chip border-0 bg-transparent p-0 text-text-3 hover:bg-ink-hover hover:text-danger-ink",
              hit,
            )}
            aria-label={`刪除記住的角色「${role}」`}
            onClick={() => {
              focusAfterRemove.current = index;
              onRemove(role);
            }}
          >
            <X className="size-3 stroke-2" aria-hidden />
          </button>
        </span>
      ))}
      {hiddenCount > 0 ? (
        <button
          type="button"
          className={cn(
            "inline-flex h-6 cursor-pointer items-center rounded-chip border-0 bg-transparent px-1.5 text-11 font-medium text-link hover:bg-ink-hover",
            hit,
          )}
          aria-expanded={false}
          aria-label={`還有 ${hiddenCount} 個角色，展開全部`}
          onClick={() => setExpanded(true)}
        >
          +{hiddenCount}
        </button>
      ) : null}
      {collapsible ? (
        <button
          type="button"
          className={cn(
            "inline-flex h-6 cursor-pointer items-center rounded-chip border-0 bg-transparent px-1.5 text-11 font-medium text-link hover:bg-ink-hover",
            hit,
          )}
          aria-expanded
          onClick={() => setExpanded(false)}
        >
          收合
        </button>
      ) : null}
    </div>
  );
}

type RoleFieldProps = {
  value: string;
  onValueChange: (value: string) => void;
  roles: readonly string[];
  onRemoveRole: (role: string) => void;
  disabled?: boolean;
  /** 說明文字；預設是「錄到的每一頁都會標上這個角色…」 */
  hint?: React.ReactNode;
  /** 欄位標籤，預設「角色」（後面固定加「（選填）」） */
  label?: React.ReactNode;
  /**
   * 精簡版（工具列小選單）：說明收進標籤旁的「?」（hover 或聚焦時用 Tooltip 顯示，
   * 文字仍以視覺隱藏的方式留在 aria-describedby），輸入框 30px，點擊範圍 ≥ 28px。
   */
  compact?: boolean;
  className?: string;
};

/** 角色欄位：標籤「角色（選填）」、下拉選單、說明、記住的角色標籤列。side panel 和小選單共用。 */
export function RoleField({
  value,
  onValueChange,
  roles,
  onRemoveRole,
  disabled,
  hint = ROLE_FIELD_HINT,
  label = "角色",
  compact,
  className,
}: RoleFieldProps) {
  const id = React.useId();
  const hintId = `${id}-hint`;
  const inputRef = React.useRef<HTMLInputElement>(null);
  return (
    <div data-slot="role-field" className={cn("grid", compact ? "gap-1" : "gap-1.5", className)}>
      {compact ? (
        <div className="flex h-[18px] items-center gap-0.5">
          <label htmlFor={`${id}-input`} className="text-12 font-medium text-text-2">
            {label}<span className="font-normal text-text-3">（選填）</span>
          </label>
          <TooltipProvider>
            <SimpleTooltip content={hint} side="bottom">
              <button
                type="button"
                aria-label="角色說明"
                aria-describedby={hintId}
                className="-my-[5px] inline-flex size-7 shrink-0 cursor-help items-center justify-center rounded-control border-0 bg-transparent p-0 text-text-3 hover:text-text-2"
              >
                <CircleHelp className="size-3.5 stroke-[1.75]" aria-hidden />
              </button>
            </SimpleTooltip>
          </TooltipProvider>
        </div>
      ) : (
        <label htmlFor={`${id}-input`} className="text-12 font-medium text-text-2">
          {label}<span className="font-normal text-text-3">（選填）</span>
        </label>
      )}
      <RoleCombobox
        id={`${id}-input`}
        inputRef={inputRef}
        value={value}
        onValueChange={onValueChange}
        roles={roles}
        disabled={disabled}
        placeholder="例如：員工、主管、人資"
        aria-describedby={hintId}
        compact={compact}
      />
      <RoleTags
        compact={compact}
        roles={roles}
        onPick={(role) => {
          onValueChange(role);
          inputRef.current?.focus();
        }}
        onRemove={onRemoveRole}
      />
      <small id={hintId} className={compact ? "sr-only" : "text-11 text-text-3"}>
        {hint}
      </small>
    </div>
  );
}
