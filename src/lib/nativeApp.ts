import type { ThemeMode } from "./theme";

/** Added by the Android app (WebAppBridge.kt). Missing in a normal browser. */
interface DogSearchAppBridge {
  getTheme(): string;
  setTheme(theme: ThemeMode): void;
  signedIn(): void;
  openAutoSync(): void;
  clearLocalSyncCache?: () => void;
  refreshSync?: () => void;
  notifyDataChanged?: () => void;
  /** Tells the app that this page draws the bottom bar itself, so the native one can hide. */
  webNavReady?: () => void;
  /** Opens Google OAuth in the external browser so Google does not block embedded WebView sign-in. */
  openExternalAuth?: (url: string) => void;
  /** Syncs the web "auto-save slips" toggle with Android native settings. */
  getAutoSave?: () => boolean;
  setAutoSave?: (enabled: boolean) => void;
}

declare global {
  interface Window {
    DogSearchApp?: DogSearchAppBridge;
    /** Called by the Android app after it saved something in the background. */
    __dogsearchRefresh?: () => void;
  }
}

export function getNativeApp(): DogSearchAppBridge | undefined {
  return typeof window === "undefined" ? undefined : window.DogSearchApp;
}

/** Runs when the user switches theme on the native tab. Returns an unsubscribe function. */
export function onNativeThemeChange(handler: (theme: ThemeMode) => void): () => void {
  const listener = (event: Event) => {
    const theme = (event as CustomEvent<unknown>).detail;
    if (theme === "light" || theme === "dark") {
      handler(theme);
    }
  };
  window.addEventListener("dogsearch:theme", listener);
  return () => window.removeEventListener("dogsearch:theme", listener);
}
