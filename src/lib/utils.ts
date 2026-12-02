import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// 步跡自訂的字級（text-11、text-num-44…）要告訴 tailwind-merge，
// 不然它會把 text-13 當成文字顏色，和 text-navy 互相覆蓋。
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [
        { text: ["11", "12", "13", "15", "18", "20", "22", "num-13", "num-20", "num-44"] },
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
