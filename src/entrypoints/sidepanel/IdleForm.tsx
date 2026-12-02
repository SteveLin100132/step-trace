import * as React from "react";
import { Check, RotateCw } from "lucide-react";
import { browser } from "wxt/browser";
import { Bib, Notice, RoleField, StartButton } from "@/components/steptrace";
import { CheckboxField } from "@/components/ui/checkbox";
import { Field, Input } from "@/components/ui/input";
import { RecorderError, startRecording } from "@/lib/background/client";
import { recordabilityOf } from "@/lib/ui/sidepanel";
import type { ActiveTab } from "@/lib/ui/hooks";
import { NAME_FLASH_CLASS, useHostProject, useHostRoles, useNameGate, usePref } from "@/lib/ui/hooks";
import { cn } from "@/lib/utils";

/** 待命：號碼布表單（操作情境名稱、角色、專案、遮罩所有輸入、開始錄製） */
export function IdleForm({ tab }: { tab: ActiveTab | null | undefined }) {
  const nextNumber = usePref("nextNumber");
  const savedMask = usePref("maskInputs");
  const recordability = recordabilityOf(tab?.url);
  const host = recordability.host;

  const [name, setName] = React.useState("");
  const [role, setRole] = React.useState("");
  const { roles, removeRole } = useHostRoles(host);
  const gate = useNameGate(name);
  const hostProject = useHostProject(host);
  /** 正在編輯的專案名稱；undefined 時顯示偏好裡的值（小選單改了會即時同步） */
  const [projectDraft, setProjectDraft] = React.useState<string>();
  const [mask, setMask] = React.useState<boolean>();
  const [startError, setStartError] = React.useState<RecorderError | null>(null);
  const [starting, setStarting] = React.useState(false);
  const nameRef = React.useRef<HTMLInputElement>(null);
  const projectId = React.useId();
  const projectHintId = React.useId();

  // 換分頁時收起上一次開始失敗的訊息
  const [errorTabId, setErrorTabId] = React.useState(tab?.id);
  if (errorTabId !== tab?.id) {
    setErrorTabId(tab?.id);
    setStartError(null);
  }

  // 換到別的網域時，丟掉還沒儲存的專案名稱，改顯示這個網域記住的值（沒存過就是網域）
  const [draftHost, setDraftHost] = React.useState(host);
  if (draftHost !== host) {
    setDraftHost(host);
    setProjectDraft(undefined);
  }
  const project = projectDraft ?? hostProject.project ?? host ?? "";

  /** 單獨儲存專案名稱（離開欄位或按 Enter）；清空＝恢復成網域 */
  async function commitProject() {
    if (projectDraft === undefined) return;
    const value = projectDraft;
    if (value.trim() === (hostProject.project ?? "")) {
      setProjectDraft(undefined);
      return;
    }
    await hostProject.save(value).catch((error: unknown) => console.warn("[StepTrace] 無法儲存專案名稱", error));
    setProjectDraft(undefined);
  }

  const maskInputs = mask ?? savedMask ?? true;
  const disabled = !recordability.ok || !tab || starting;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!gate.ready) {
      gate.block(nameRef.current);
      return;
    }
    if (disabled || !tab) return;
    setStarting(true);
    setStartError(null);
    try {
      const trimmedRole = role.trim();
      await startRecording({
        name: name.trim(),
        project: project.trim() || host || "",
        maskInputs,
        tabId: tab.id,
        ...(trimmedRole ? { role: trimmedRole } : {}),
      });
      setName("");
      setRole("");
      setMask(undefined);
    } catch (error) {
      setStartError(error instanceof RecorderError ? error : new RecorderError("internal", String(error)));
    } finally {
      setStarting(false);
    }
  }

  return (
    <Bib band="新的一段" number={nextNumber}>
      <form className="grid gap-s3 px-s4 pt-s3 pb-s4" onSubmit={submit} aria-label="開始新的錄製" noValidate>
        <Field label="操作情境名稱">
          <Input
            ref={nameRef}
            name="name"
            value={name}
            autoComplete="off"
            required
            aria-required
            placeholder="員工申請請假後主管核准"
            data-flash={gate.flash || undefined}
            className={cn(gate.flash && NAME_FLASH_CLASS)}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <RoleField value={role} onValueChange={setRole} roles={roles} onRemoveRole={removeRole} />
        <div data-slot="project-field" className="grid gap-1.5">
          <div className="flex items-baseline justify-between gap-s2">
            <label htmlFor={projectId} className="text-12 font-medium text-text-2">
              專案
            </label>
            <span aria-live="polite" className="inline-flex items-center gap-1 text-11 text-success-ink">
              {hostProject.saved ? (
                <>
                  <Check className="size-3 stroke-[2.25]" aria-hidden />
                  已儲存
                </>
              ) : null}
            </span>
          </div>
          <Input
            id={projectId}
            name="project"
            value={project}
            autoComplete="off"
            placeholder={host}
            aria-describedby={projectHintId}
            onChange={(e) => setProjectDraft(e.target.value)}
            onBlur={() => void commitProject()}
            onKeyDown={(e) => {
              // Enter 只儲存專案名稱，不開始錄製
              if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
              e.preventDefault();
              void commitProject();
            }}
          />
          <small id={projectHintId} className="text-11 text-text-3">
            {host ? `預設是網域，改了就記在 ${host}，之後的錄製都用這個名稱。` : "預設是網域，改了就記在這個網域。"}
            {hostProject.custom && projectDraft === undefined ? (
              <>
                {" "}
                <button
                  type="button"
                  className="cursor-pointer border-0 bg-transparent p-0 font-medium text-link hover:underline"
                  onClick={() => {
                    setProjectDraft(undefined);
                    void hostProject.save("");
                  }}
                >
                  恢復成網域
                </button>
              </>
            ) : null}
          </small>
        </div>
        <CheckboxField
          label="遮罩所有輸入"
          description="密碼一律遮罩。在測試站錄假資料時可以取消。"
          checked={maskInputs}
          onCheckedChange={(v) => setMask(v === true)}
        />
        {tab !== undefined && !recordability.ok ? (
          <Notice tone="warn">
            {recordability.reason}
          </Notice>
        ) : null}
        {startError ? (
          <Notice tone="error">
            {startError.message}
            {startError.code === "tab-unavailable" && tab ? (
              <>
                {" "}
                <button
                  type="button"
                  className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 font-medium text-inherit underline underline-offset-3"
                  onClick={() => {
                    setStartError(null);
                    void browser.tabs.reload(tab.id);
                  }}
                >
                  <RotateCw className="size-3" aria-hidden />
                  重新整理分頁
                </button>
              </>
            ) : null}
          </Notice>
        ) : null}
        <StartButton ready={gate.ready} busy={starting} disabled={disabled} />
      </form>
    </Bib>
  );
}
