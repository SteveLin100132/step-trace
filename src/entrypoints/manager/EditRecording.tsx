import { useEffect, useMemo, useState } from "react";
import { EditRecordingDialog, type EditRecordingValue } from "@/components/steptrace";
import {
  recordingRoleSources,
  startHostOf,
  startRoleOf,
  type eventWithTime,
  type RecordingMeta,
} from "@/lib/recording";
import { readEvents, updateRecording } from "@/lib/storage";
import { useHostRoles } from "@/lib/ui/hooks";
import { formatLength, formatMonthDay, formatTimeOfDay } from "./recordings/model";

/**
 * 編輯錄製（任務 18）：全部錄製每列的鉛筆、回放頁標題旁的鉛筆共用。
 * 讀事件算出開始時角色、起始網域（記住的角色從這裡來）與「錄製中出現的角色」，事件讀好才打開對話框，
 * 儲存呼叫 `updateRecording`（同一個 transaction 改寫，完成後廣播，清單自己會重新讀）。
 * 回放頁已經有事件，直接傳 `events`，不用再讀一次。
 */
export function EditRecording({
  meta,
  events: givenEvents,
  open,
  onOpenChange,
  onSaved,
}: {
  meta: RecordingMeta;
  events?: eventWithTime[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: (meta: RecordingMeta) => void;
}) {
  const [loaded, setLoaded] = useState<{ id: string; events: eventWithTime[] } | null>(null);

  useEffect(() => {
    if (!open || givenEvents) return;
    let active = true;
    readEvents(meta.id).then(
      (events) => active && setLoaded({ id: meta.id, events }),
      (error: unknown) => {
        if (!active) return;
        console.warn("[StepTrace] 無法讀取錄製內容", error);
        onOpenChange(false);
      },
    );
    return () => {
      active = false;
    };
    // 每次打開都重讀（可能在別的視窗改過）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, meta.id, givenEvents]);

  const events = givenEvents ?? (loaded?.id === meta.id ? loaded.events : undefined);
  const host = useMemo(() => (events ? startHostOf(events) : ""), [events]);
  const { roles, removeRole } = useHostRoles(host || undefined);
  const roleSources = useMemo(() => (events ? recordingRoleSources(events) : undefined), [events]);
  const initial = useMemo<EditRecordingValue>(
    () => ({ name: meta.name, role: (events && startRoleOf(events)) ?? "" }),
    [meta.name, events],
  );

  return (
    <EditRecordingDialog
      open={open && !!events}
      onOpenChange={(next) => {
        if (!next) setLoaded(null);
        onOpenChange(next);
      }}
      number={meta.number}
      project={meta.project}
      startedLabel={`${formatMonthDay(meta.startedAt)} ${formatTimeOfDay(meta.startedAt)} 開始`}
      lengthLabel={formatLength(meta.durationMs)}
      initial={initial}
      roleSources={roleSources}
      rememberedRoles={roles}
      onRemoveRole={removeRole}
      onSave={async (value) => {
        const next = await updateRecording(meta.id, value);
        onSaved?.(next);
      }}
    />
  );
}
