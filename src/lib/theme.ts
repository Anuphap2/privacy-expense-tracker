import { getNativeApp } from "./nativeApp";

export type ThemeMode = "light" | "dark";

const THEME_STORAGE_KEY = "dogsearch-theme-v1";

export function loadInitialTheme(): ThemeMode {
  const nativeTheme = getNativeApp()?.getTheme();
  if (nativeTheme === "light" || nativeTheme === "dark") {
    return nativeTheme;
  }
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark") {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  if (typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }
  return "light";
}

export function applyTheme(theme: ThemeMode): void {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-theme", theme);
  getNativeApp()?.setTheme(theme);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute("content", theme === "dark" ? "#0F3B2B" : "#114B36");
  }
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // ignore storage errors
  }
}
