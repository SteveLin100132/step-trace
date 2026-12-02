import * as React from "react";
import { RotateCw } from "lucide-react";
import { browser } from "wxt/browser";
import { Bib, Notice, ProjectBand, RoleField, StartButton } from "@/components/steptrace";
import { CheckboxField } from "@/components/ui/checkbox";
import { Field, Input } from "@/components/ui/input";
import { RecorderError, startRecording } from "@/lib/background/client";
import { NAME_FLASH_CLASS, useHostProject, useHostRoles, useNameGate, usePref, type ActiveTab } from "@/lib/ui/hooks";
import { cn } from "@/lib/utils";

/**
 * 待命：號碼布色帶寫專案（點了可以直接改，存到這個網域）、操作情境名稱、角色、遮罩所有輸入、開始錄製。
 * 開始後關閉小選單。
 * Chrome 的 popup 最高 600px，這裡用精簡版元件（compact），待命和錄製中都控制在約 560px 以內。
 */
export function PopupIdle({ tab, host }: { tab: ActiveTab; host: string }) {
  const nextNumber = usePref("nextNumber");
  const savedMask = usePref("maskInputs");
  const hostProject = useHostProject(host);
  const project = hostProject.project;
  const [editingProject, setEditingProject] = React.useState(false);
  const [name, setName] = React.useState("");
  const [role, setRole] = React.useState("");
  const { roles, removeRole } = useHostRoles(host);
  const gate = useNameGate(name);
  const [mask, setMask] = React.useState<boolean>();
  const [startError, setStartError] = React.useState<RecorderError | null>(null);
  const [starting, setStarting] = React.useState(false);
  const nameRef = React.useRef<HTMLInputElement>(null);

  const maskInputs = mask ?? savedMask ?? true;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!gate.ready) {
      gate.block(nameRef.current);
      return;
    }
    if (starting) return;
    setStarting(true);
    setStartError(null);
    try {
      const trimmedRole = role.trim();
      await startRecording({
        name: name.trim(),
        project: project?.trim() || host,
        maskInputs,
        tabId: tab.id,
        ...(trimmedRole ? { role: trimmedRole } : {}),
      });
      window.close();
    } catch (error) {
      setStartError(error instanceof RecorderError ? error : new RecorderError("internal", String(error)));
      setStarting(false);
    }
  }

  return (
    <Bib
      compact
      bandClassName={editingProject ? "flex flex-1 overflow-visible" : "flex"}
      band={
        project === undefined ? (
          <span>專案：…</span>
        ) : (
          <ProjectBand
            project={project}
            host={host}
            editing={editingProject}
            onEditingChange={setEditingProject}
            saved={hostProject.saved}
            onSave={async (value) => (await hostProject.save(value)).ok}
          />
        )
      }
      // 編輯專案名稱時編號暫時收起，讓輸入框有空間
      number={editingProject ? null : nextNumber}
    >
      <form className="grid gap-s2 px-s3 pt-s2 pb-s3" onSubmit={submit} aria-label="開始新的錄製" noValidate>
        <Field label="操作情境名稱">
          <Input
            ref={nameRef}
            name="name"
            value={name}
            autoFocus
            autoComplete="off"
            required
            aria-required
            placeholder="員工申請請假後主管核准"
            data-flash={gate.flash || undefined}
            className={cn("h-[30px]", gate.flash && NAME_FLASH_CLASS)}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <RoleField compact value={role} onValueChange={setRole} roles={roles} onRemoveRole={removeRole} />
        <CheckboxField
          label={
            <>
              遮罩所有輸入<span className="font-normal text-text-3">（密碼一律遮罩）</span>
            </>
          }
          className="items-center"
          labelClassName="flex min-h-7 flex-1 items-center text-12"
          checked={maskInputs}
          onCheckedChange={(v) => setMask(v === true)}
        />
        {startError ? (
          <Notice tone="error">
            {startError.message}
            {startError.code === "tab-unavailable" ? (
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
        <StartButton compact ready={gate.ready} busy={starting} />
      </form>
    </Bib>
  );
}
