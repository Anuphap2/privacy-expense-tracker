import { describe, expect, it } from "vitest";
import { isUncategorizedExpense } from "./types";

describe("isUncategorizedExpense", () => {
  it("queues an automatic ทั่วไป but not one the user chose", () => {
    expect(isUncategorizedExpense({ type: "expense", category: "ทั่วไป" })).toBe(true);
    expect(
      isUncategorizedExpense({ type: "expense", category: "ทั่วไป", category_confirmed: 0 })
    ).toBe(true);
    expect(
      isUncategorizedExpense({ type: "expense", category: "ทั่วไป", category_confirmed: 1 })
    ).toBe(false);
    expect(isUncategorizedExpense({ type: "income", category: "ทั่วไป" })).toBe(false);
  });
});
