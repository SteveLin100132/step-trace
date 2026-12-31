import * as React from "react";
import { DropdownMenu as DropdownMenuPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

// 動作選單：外觀和下拉選單（select）相同，白紙加彈出陰影；每一項可以有圖示和一行小字說明。

const DropdownMenu = DropdownMenuPrimitive.Root;
const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger;

function DropdownMenuContent({ className, ...props }: React.ComponentProps<typeof DropdownMenuPrimitive.Content>) {
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        data-slot="dropdown-menu-content"
        sideOffset={4}
        align="end"
        className={cn(
          "z-50 min-w-56 rounded-card border border-line bg-paper p-1 text-text shadow-pop",
          "data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0",
          className,
        )}
        {...props}
      />
    </DropdownMenuPrimitive.Portal>
  );
}

function DropdownMenuItem({
  className,
  icon,
  description,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Item> & { icon?: React.ReactNode; description?: string }) {
  return (
    <DropdownMenuPrimitive.Item
      data-slot="dropdown-menu-item"
      className={cn(
        "flex cursor-pointer items-start gap-s2 rounded-chip px-s2 py-s2 text-13 outline-none select-none",
        "data-[highlighted]:bg-paper-sunken data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
        "[&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:stroke-[1.75] [&>svg]:text-text-2",
        className,
      )}
      {...props}
    >
      {icon}
      <span className="grid">
        <span>{children}</span>
        {description ? <span className="text-11 text-text-3">{description}</span> : null}
      </span>
    </DropdownMenuPrimitive.Item>
  );
}

export { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger };
