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
    private val onDataChanged: () -> Unit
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

    companion object {
        const val JS_NAME = "DogSearchApp"

        fun themeScript(dark: Boolean): String =
            "window.dispatchEvent(new CustomEvent('dogsearch:theme',{detail:'${if (dark) "dark" else "light"}'}))"
    }
}
