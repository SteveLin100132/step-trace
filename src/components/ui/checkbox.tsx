import * as React from "react";
import { Checkbox as CheckboxPrimitive } from "radix-ui";
import { Check, Minus } from "lucide-react";
import { cn } from "@/lib/utils";

// 勾選框：16px，選中是海軍藍實心加白勾（對應畫面稿 accent-color: navy）。
function Checkbox({ className, ...props }: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "peer inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-[3px] border border-line-hover bg-paper text-white",
        "transition-[background-color,border-color] duration-(--st-dur-fast) ease-st",
        "hover:border-navy data-[state=checked]:border-navy data-[state=checked]:bg-navy data-[state=indeterminate]:border-navy data-[state=indeterminate]:bg-navy",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator data-slot="checkbox-indicator" className="flex items-center justify-center">
        {props.checked === "indeterminate" ? (
          <Minus className="size-3" strokeWidth={3} />
        ) : (
          <Check className="size-3" strokeWidth={3} />
        )}
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

type CheckboxFieldProps = React.ComponentProps<typeof CheckboxPrimitive.Root> & {
  /** 粗體標題，500 字重 */
  label: React.ReactNode;
  /** 說明，11px／text-3 */
  description?: React.ReactNode;
  labelClassName?: string;
};

/** 勾選框加標題與說明，例如「遮罩所有輸入」。對應 .check。 */
function CheckboxField({ label, description, labelClassName, className, id, ...props }: CheckboxFieldProps) {
  const autoId = React.useId();
  const checkboxId = id ?? autoId;
  return (
    <div data-slot="checkbox-field" className={cn("flex items-start gap-s2", className)}>
      <Checkbox id={checkboxId} className="mt-0.5" {...props} />
      <label htmlFor={checkboxId} className={cn("min-w-0 cursor-pointer", labelClassName)}>
        <b className="block font-medium">{label}</b>
        {description ? <small className="block text-11 text-text-3">{description}</small> : null}
      </label>
    </div>
  );
}

export { Checkbox, CheckboxField };
