import { describe, expect, it } from "vitest";
import {
  formatAmountInput,
  formatBaht,
  formatBahtShort,
  formatCount,
  formatNumberInputFromValue,
  parseAmountInput,
} from "./format";

describe("comma number formatting helpers", () => {
  it("formats live user input with thousands commas and up to 2 decimals", () => {
    expect(formatAmountInput("")).toBe("");
    expect(formatAmountInput("500")).toBe("500");
    expect(formatAmountInput("1500")).toBe("1,500");
    expect(formatAmountInput("12500.5")).toBe("12,500.5");
    expect(formatAmountInput("12500.567")).toBe("12,500.56");
    expect(formatAmountInput("1000000.")).toBe("1,000,000.");
    expect(formatAmountInput("001250")).toBe("1,250");
    expect(formatAmountInput(".5")).toBe("0.5");
    expect(formatAmountInput("1,234,567.89")).toBe("1,234,567.89");
    expect(formatAmountInput("฿12,500abc")).toBe("12,500");
  });

  it("formats initial stored numbers cleanly with commas and parses them back", () => {
    expect(formatNumberInputFromValue(1500)).toBe("1,500");
    expect(formatNumberInputFromValue(12500.5)).toBe("12,500.50");
    expect(formatNumberInputFromValue(1000000)).toBe("1,000,000");
    expect(parseAmountInput("12,500.50")).toBe(12500.5);
    expect(parseAmountInput("1,000")).toBe(1000);
    expect(formatBaht(12500.5)).toBe("฿12,500.50");
    expect(formatBahtShort(35000)).toBe("฿35,000");
    expect(formatBahtShort(6970.75)).toBe("฿6,970.75");
    expect(formatCount(3450)).toBe("3,450");
  });
});
