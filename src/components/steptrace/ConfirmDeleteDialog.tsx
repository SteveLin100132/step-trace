import * as React from "react";
import { Trash2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

type ConfirmDeleteDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 例如「刪除「員工申請請假後主管核准」？」 */
  title: React.ReactNode;
  description?: React.ReactNode;
  /** 確認鈕文字，預設「刪除」；批次時用「刪除 3 段」 */
  confirmLabel?: string;
  onConfirm: () => void;
  /** 取消與確認之間的額外動作，例如「先匯出」 */
  secondary?: { label: string; icon?: React.ReactNode; onClick: () => void };
  /** 對話框關閉後要把焦點放到哪裡（預設回到打開它的按鈕）；呼叫 event.preventDefault() 後自己移焦點 */
  onCloseAutoFocus?: (event: Event) => void;
};

/** 刪除確認：取消（預設焦點）、可選的額外動作、紅色刪除鈕。 */
export function ConfirmDeleteDialog({
  open,
  onOpenChange,
  title,
  description = "刪除後無法復原。如果之後還需要，請先下載。",
  confirmLabel = "刪除",
  onConfirm,
  secondary,
  onCloseAutoFocus,
}: ConfirmDeleteDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{description}</AlertDialogDescription>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          {secondary ? (
            <Button
              onClick={() => {
                secondary.onClick();
                onOpenChange(false);
              }}
            >
              {secondary.icon}
              {secondary.label}
            </Button>
          ) : null}
          <AlertDialogAction onClick={onConfirm}>
            <Trash2 aria-hidden />
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
