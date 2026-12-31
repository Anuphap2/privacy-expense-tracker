import { beforeEach, describe, expect, it } from "vitest";
import {
  clearRememberedCategories,
  lookupRememberedCategory,
  normalizeRecipientKey,
  rememberRecipientCategory,
} from "./categoryMemory";

const store = new Map<string, string>();
const mockWindow = {
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, val: string) => {
      store.set(key, val);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  },
};

Object.defineProperty(globalThis, "window", {
  value: mockWindow,
  configurable: true,
});

describe("categoryMemory", () => {
  beforeEach(() => {
    store.clear();
  });

  it("normalizes Thai transfer prefixes and skips generic bank-only slip notes", () => {
    expect(normalizeRecipientKey("โอนให้ ร้านก๋วยเตี๋ยวเรือป้าณี")).toBe("ร้านก๋วยเตี๋ยวเรือป้าณี");
    expect(normalizeRecipientKey("รับเงินจาก พ่อ")).toBe("พ่อ");
    expect(normalizeRecipientKey("สลิป Krungthai NEXT")).toBeNull();
    expect(normalizeRecipientKey("สลิปโอนเงิน")).toBeNull();
  });

  it("remembers and recalls category by recipient name across variants", () => {
    expect(rememberRecipientCategory("โอนให้ ร้านกาแฟลุงดำ", "อาหาร")).toBe(true);
    expect(lookupRememberedCategory("ร้านกาแฟลุงดำ")).toBe("อาหาร");
    expect(lookupRememberedCategory("โอนให้ ร้านกาแฟลุงดำ")).toBe("อาหาร");
    // "ทั่วไป" is a real choice when the user picks it
    expect(rememberRecipientCategory("โอนให้ ร้านใหม่", "ทั่วไป")).toBe(true);
    expect(lookupRememberedCategory("ร้านใหม่")).toBe("ทั่วไป");

    clearRememberedCategories();
    expect(lookupRememberedCategory("ร้านกาแฟลุงดำ")).toBeNull();
  });
});
