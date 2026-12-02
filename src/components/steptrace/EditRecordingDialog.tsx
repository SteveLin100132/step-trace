import * as React from "react";
import { ArrowRight, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { BibTag } from "./Bib";
import { Chip } from "./Chip";
import { Notice } from "./Notice";
import { RoleField } from "./RoleCombobox";
import { NOT_READY_BUTTON_CLASS } from "./StartButton";
import {
  EDIT_ROLE_HINT,
  EDIT_SAVE_HINT_NOT_READY,
  RENAME_DUPLICATE_NOTICE,
  roleRowsOf,
  type EditRoleSource,
} from "./edit-model";

/** 名稱欄位短暫紅框（同開始錄製，見 `@/lib/ui/hooks` 的 NAME_FLASH_CLASS） */
const NAME_FLASH_CLASS = "border-danger! shadow-[0_0_0_3px_var(--st-danger-soft)]!";
const NAME_FLASH_MS = 1200;

export type EditRecordingValue = { name: string; role: string };

type EditRecordingDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 號碼牌；匯入的錄製沒有 */
  number?: number | null;
  project: string;
  /** 已排好的開始時間文字，例如「12/1 14:03」 */
  startedLabel: string;
  /** 已排好的長度文字，例如「2 分 05 秒」 */
  lengthLabel: string;
  /** 目前的名稱與開始時角色（沒填是空字串）；每次打開對話框時帶入 */
  initial: EditRecordingValue;
  /** 錄製中出現的角色與來源；還在讀時是 undefined */
  roleSources?: readonly EditRoleSource[];
  /** 起始網域記住的角色（最近用的在前） */
  rememberedRoles: readonly string[];
  onRemoveRole: (role: string) => void;
  /** 儲存；拋錯時對話框保持開著並顯示錯誤 */
  onSave: (value: EditRecordingValue) => Promise<void>;
};

/**
 * 編輯錄製（任務 18）：號碼牌與基本資訊、操作情境名稱（必填）、開始錄製時的角色（RoleField）、
 * 「錄製中出現的角色」說明區、改名稱時的重複判斷提醒、取消／儲存。只吃 props。
 * 名稱空白時「儲存」用 aria-disabled（同開始錄製按鈕）：點了不會儲存，焦點回到名稱欄位並短暫紅框。
 */
export function EditRecordingDialog({
  open,
  onOpenChange,
  number,
  project,
  startedLabel,
  lengthLabel,
  initial,
  roleSources,
  rememberedRoles,
  onRemoveRole,
  onSave,
}: EditRecordingDialogProps) {
  const [name, setName] = React.useState(initial.name);
  const [role, setRole] = React.useState(initial.role);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [flash, setFlash] = React.useState(false);
  const nameRef = React.useRef<HTMLInputElement>(null);
  const flashTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const hintId = React.useId();

  // 每次打開時帶入目前的值
  const [openedWith, setOpenedWith] = React.useState<EditRecordingValue | null>(null);
  if (open && openedWith !== initial) {
    setOpenedWith(initial);
    setName(initial.name);
    setRole(initial.role);
    setError(null);
    setSaving(false);
  }
  if (!open && openedWith) setOpenedWith(null);

  React.useEffect(
    () => () => {
      if (flashTimer.current) clearTimeout(flashTimer.current);
    },
    [],
  );

  const ready = name.trim() !== "";
  if (ready && flash) setFlash(false);
  const renamed = ready && name.trim() !== initial.name.trim();
  const rows = roleSources ? roleRowsOf(roleSources, role) : undefined;

  function block() {
    nameRef.current?.focus();
    setFlash(true);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(false), NAME_FLASH_MS);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!ready) {
      block();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave({ name: name.trim(), role: role.trim() });
      onOpenChange(false);
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : "儲存失敗，錄製沒有改變。請再試一次。");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent
        className="flex max-h-[calc(100vh-32px)] w-[min(480px,calc(100%-32px))] flex-col p-0!"
        onEscapeKeyDown={(event) => {
          // 角色選單開著時 Esc 只關選單
          const target = event.target as HTMLElement | null;
          if (target?.getAttribute?.("aria-expanded") === "true") event.preventDefault();
        }}
        data-testid="edit-recording-dialog"
      >
        <form onSubmit={submit} noValidate className="flex min-h-0 flex-col">
          <div className="px-s5 pt-s5">
            <DialogTitle className="mb-s2">編輯錄製</DialogTitle>
            <DialogDescription asChild>
              <div className="flex min-w-0 items-center gap-s2 text-12 text-text-2">
                <BibTag number={number} />
                <span className="min-w-0 truncate" title={project}>
                  {project}
                </span>
                <span aria-hidden className="text-text-3">
                  ·
                </span>
                <span className="num shrink-0">{startedLabel}</span>
                <span aria-hidden className="text-text-3">
                  ·
                </span>
                <span className="num shrink-0">{lengthLabel}</span>
              </div>
            </DialogDescription>
          </div>

          <ScrollArea className="mt-s4 min-h-0" fadeColor="var(--st-paper)" viewportClassName="px-s5">
            <div className="grid gap-s4 pb-s2">
              <Field label="操作情境名稱">
                <Input
                  ref={nameRef}
                  name="name"
                  value={name}
                  autoComplete="off"
                  required
                  aria-required
                  data-flash={flash || undefined}
                  className={cn(flash && NAME_FLASH_CLASS)}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>

              <RoleField
                label="開始錄製時的角色"
                value={role}
                onValueChange={setRole}
                roles={rememberedRoles}
                onRemoveRole={onRemoveRole}
                hint={EDIT_ROLE_HINT}
              />

              <section aria-labelledby={`${hintId}-roles`} className="grid gap-s2 rounded-control bg-paper-sunken p-s3">
                <h3 id={`${hintId}-roles`} className="m-0 text-12 font-medium text-text-2">
                  錄製中出現的角色
                </h3>
                {rows === undefined ? (
                  <p className="m-0 text-12 text-text-3">讀取中…</p>
                ) : rows.length === 0 ? (
                  <p className="m-0 text-12 text-text-3">這段錄製沒有記錄角色。</p>
                ) : (
                  <ul className="m-0 grid list-none gap-1.5 p-0" data-testid="edit-role-sources">
                    {rows.map((row) => (
                      <li key={row.role} className="flex min-w-0 flex-wrap items-center gap-1.5 text-12">
                        <b className="min-w-0 truncate font-medium" title={row.role}>
                          {row.role}
                        </b>
                        {row.next !== undefined ? (
                          <>
                            <ArrowRight className="size-3.5 shrink-0 text-text-3" strokeWidth={1.75} aria-label="改成" />
                            <b className="min-w-0 truncate font-medium text-navy" title={row.next}>
                              {row.next}
                            </b>
                          </>
                        ) : null}
                        {row.fromStart ? <Chip tone="import">開始時填的 · 會跟著改</Chip> : null}
                        {row.fromPage ? <Chip>網頁送的 · 不會改</Chip> : null}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {renamed ? <Notice tone="warn">{RENAME_DUPLICATE_NOTICE}</Notice> : null}
              {error ? <Notice tone="error">{error}</Notice> : null}
            </div>
          </ScrollArea>

          <DialogFooter className="mt-0 items-center border-t border-line px-s5 py-s4">
            <p id={hintId} aria-live="polite" className="m-0 mr-auto text-11 text-text-3">
              {ready ? "" : EDIT_SAVE_HINT_NOT_READY}
            </p>
            <Button type="button" onClick={() => onOpenChange(false)} disabled={saving}>
              取消
            </Button>
            <Button
              type="submit"
              variant="primary"
              aria-disabled={!ready || undefined}
              aria-busy={saving || undefined}
              aria-describedby={hintId}
              className={cn(!ready && NOT_READY_BUTTON_CLASS)}
            >
              <Check aria-hidden />
              {saving ? "儲存中…" : "儲存"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
