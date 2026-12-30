package app.slipledger.android.ui

import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface

/**
 * Exposed to the web dashboard as `window.DogSearchApp` (see src/lib/nativeApp.ts).
 * JavaScript calls arrive on a WebView thread, so callbacks are moved to the main thread.
 */
class WebAppBridge(
    private val isDarkTheme: () -> Boolean,
    private val onThemeChanged: (Boolean) -> Unit,
    private val onSignedIn: () -> Unit,
    private val onOpenAutoSync: () -> Unit,
    private val onClearLocalSyncCache: () -> Unit,
    private val onRefreshSync: () -> Unit,
    private val onDataChanged: () -> Unit,
    private val onWebNavReady: () -> Unit,
    private val onOpenExternalAuth: (String) -> Unit,
    private val isAutoSaveEnabled: () -> Boolean,
    private val onAutoSaveChanged: (Boolean) -> Unit
) {
    private val mainHandler = Handler(Looper.getMainLooper())

    @JavascriptInterface
    fun getTheme(): String = if (isDarkTheme()) "dark" else "light"

    @JavascriptInterface
    fun setTheme(theme: String) {
        if (theme != "dark" && theme != "light") return
        mainHandler.post { onThemeChanged(theme == "dark") }
    }

    @JavascriptInterface
    fun signedIn() {
        mainHandler.post { onSignedIn() }
    }

    @JavascriptInterface
    fun openAutoSync() {
        mainHandler.post { onOpenAutoSync() }
    }

    @JavascriptInterface
    fun clearLocalSyncCache() {
        mainHandler.post { onClearLocalSyncCache() }
    }

    @JavascriptInterface
    fun refreshSync() {
        mainHandler.post { onRefreshSync() }
    }

    @JavascriptInterface
    fun notifyDataChanged() {
        mainHandler.post { onDataChanged() }
    }

    /** The page draws the bottom bar itself, so the native one can hide. */
    @JavascriptInterface
    fun webNavReady() {
        mainHandler.post { onWebNavReady() }
    }

    /** Launches Google OAuth in the system browser because Google blocks embedded WebViews. */
    @JavascriptInterface
    fun openExternalAuth(url: String) {
        if (url.startsWith("https://")) {
            mainHandler.post { onOpenExternalAuth(url) }
        }
    }

    @JavascriptInterface
    fun getAutoSave(): Boolean = isAutoSaveEnabled()

    @JavascriptInterface
    fun setAutoSave(enabled: Boolean) {
        mainHandler.post { onAutoSaveChanged(enabled) }
    }

    companion object {
        const val JS_NAME = "DogSearchApp"

        /**
         * Loads new transactions into the open page. An older web version is reloaded instead, but never
         * while it is still loading, because that would cancel the first load.
         */
        const val REFRESH_SCRIPT =
            "if(window.__dogsearchRefresh){window.__dogsearchRefresh()}" +
                "else if(document.readyState==='complete'&&location.protocol!=='about:'){location.reload()}"

        fun themeScript(dark: Boolean): String =
            "window.dispatchEvent(new CustomEvent('dogsearch:theme',{detail:'${if (dark) "dark" else "light"}'}))"

        fun autoSaveScript(enabled: Boolean): String =
            "window.dispatchEvent(new CustomEvent('dogsearch:autosave',{detail:$enabled}))"
    }
}
