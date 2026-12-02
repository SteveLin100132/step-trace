import { describe, expect, it } from "vitest";
import { cn } from "./utils";

describe("cn", () => {
  it("後面的 utility 蓋掉前面的", () => {
    expect(cn("p-2", undefined, "p-4")).toBe("p-4");
  });

  it("StepTrace 字級和文字顏色不會互相覆蓋", () => {
    expect(cn("text-13 text-navy")).toBe("text-13 text-navy");
    expect(cn("text-13", "text-num-44")).toBe("text-num-44");
  });
});
