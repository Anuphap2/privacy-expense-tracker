package app.slipledger.android.ui

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.view.ViewGroup
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView

/**
 * Leak-free embedded WebView displaying the live DogSearch web dashboard.
 * Properly destroys WebView and detaches callbacks on disposal.
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun WebLedgerScreen(
    url: String,
    /** Increase to load the page from scratch, e.g. after signing out. */
    reloadToken: Int,
    /** Increase to show new transactions without losing the scroll position. */
    refreshToken: Int,
    darkTheme: Boolean,
    autoSave: Boolean,
    /** False while the settings screen covers the page, so Back closes that first. */
    isInFront: Boolean,
    bridge: WebAppBridge,
    hasError: Boolean,
    onErrorChange: (Boolean) -> Unit,
    onPageStarted: () -> Unit,
    onPageLoaded: () -> Unit,
    onOpenSettings: () -> Unit,
    onRequestFileChooser: (ValueCallback<Array<Uri>>) -> Unit,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val colors = LocalDogColors.current
    var loadProgress by remember { mutableIntStateOf(0) }
    val currentOnErrorChange by rememberUpdatedState(onErrorChange)
    val currentOnPageStarted by rememberUpdatedState(onPageStarted)
    val currentOnPageLoaded by rememberUpdatedState(onPageLoaded)

    val webView = remember(context) {
        WebView(context).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                allowFileAccess = false
                allowContentAccess = true
                cacheMode = WebSettings.LOAD_DEFAULT
                useWideViewPort = true
                loadWithOverviewMode = true
            }
            addJavascriptInterface(bridge, WebAppBridge.JS_NAME)
            webViewClient = object : WebViewClient() {
                // Only the dashboard itself may load here, because pages in this WebView can call the bridge
                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: WebResourceRequest?
                ): Boolean {
                    val target = request?.url ?: return false
                    val home = Uri.parse(url)
                    if (target.scheme == home.scheme && target.authority == home.authority) return false
                    if (request.isForMainFrame && (target.scheme == "https" || target.scheme == "http")) {
                        runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, target)) }
                    }
                    return true
                }

                override fun onPageStarted(view: WebView?, startedUrl: String?, favicon: Bitmap?) {
                    currentOnPageStarted()
                }

                override fun onPageFinished(view: WebView?, loadedUrl: String?) {
                    loadProgress = 100
                    currentOnPageLoaded()
                }

                override fun onReceivedError(
                    view: WebView?,
                    request: WebResourceRequest?,
                    error: WebResourceError?
                ) {
                    if (request?.isForMainFrame == true) {
                        val desc = error?.description?.toString().orEmpty()
                        if (desc.contains("ERR_ABORTED", ignoreCase = true)) return
                        currentOnErrorChange(true)
                    }
                }
            }
            webChromeClient = object : WebChromeClient() {
                override fun onProgressChanged(view: WebView?, newProgress: Int) {
                    loadProgress = newProgress
                }

                override fun onShowFileChooser(
                    webView: WebView?,
                    filePathCallback: ValueCallback<Array<Uri>>?,
                    fileChooserParams: FileChooserParams?
                ): Boolean {
                    if (filePathCallback == null) return false
                    onRequestFileChooser(filePathCallback)
                    return true
                }
            }
            loadUrl(url)
        }
    }

    LaunchedEffect(reloadToken, url) {
        if (reloadToken > 0) {
            onErrorChange(false)
            if (webView.url == null || !webView.url!!.startsWith(url)) {
                webView.loadUrl(url)
            } else {
                webView.reload()
            }
        }
    }

    LaunchedEffect(refreshToken) {
        if (refreshToken > 0) {
            if (hasError) {
                onErrorChange(false)
                webView.loadUrl(url)
            } else {
                webView.evaluateJavascript(WebAppBridge.REFRESH_SCRIPT, null)
            }
        }
    }

    // Open sheets on the page add a history entry, so Back closes a sheet before it leaves the app
    BackHandler(enabled = isInFront) {
        val activity = context as? Activity
        when {
            webView.canGoBack() -> webView.goBack()
            activity?.isTaskRoot == true -> activity.moveTaskToBack(true)
            else -> activity?.finish()
        }
    }

    LaunchedEffect(darkTheme) {
        webView.setBackgroundColor(colors.canvas.toArgb())
        webView.evaluateJavascript(WebAppBridge.themeScript(darkTheme), null)
    }

    LaunchedEffect(autoSave) {
        webView.evaluateJavascript(WebAppBridge.autoSaveScript(autoSave), null)
    }

    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner, webView) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> webView.onResume()
                Lifecycle.Event.ON_PAUSE -> webView.onPause()
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
        }
    }

    DisposableEffect(webView) {
        onDispose {
            webView.stopLoading()
            webView.removeJavascriptInterface(WebAppBridge.JS_NAME)
            webView.webChromeClient = null
            webView.webViewClient = WebViewClient()
            webView.removeAllViews()
            webView.destroy()
        }
    }

    Box(
        modifier = modifier
            .fillMaxSize()
            .background(colors.canvas)
    ) {
        if (hasError) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(24.dp),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                DogMascotBadge(size = 88.dp)
                Spacer(modifier = Modifier.height(20.dp))
                Text(text = "เปิดรายการไม่ได้", style = MaterialTheme.typography.titleLarge)
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = "เช็กอินเทอร์เน็ตแล้วลองอีกครั้ง สลิปใหม่จะเก็บไว้จดให้ทีหลัง",
                    fontSize = 15.sp,
                    lineHeight = 23.sp,
                    textAlign = TextAlign.Center,
                    color = colors.muted
                )
                Spacer(modifier = Modifier.height(20.dp))
                Button(
                    onClick = {
                        onErrorChange(false)
                        webView.loadUrl(url)
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = colors.accent,
                        contentColor = Color.White
                    ),
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.heightIn(min = 50.dp)
                ) {
                    Text("ลองใหม่", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                }
                TextButton(onClick = onOpenSettings, modifier = Modifier.heightIn(min = 48.dp)) {
                    Text("ตั้งค่า", fontSize = 15.sp, color = colors.accentText)
                }
            }
        } else {
            AndroidView(
                factory = {
                    // Coming back from the error screen, the view may still sit in its previous holder
                    (webView.parent as? ViewGroup)?.removeView(webView)
                    webView
                },
                modifier = Modifier.fillMaxSize()
            )
            if (loadProgress in 1..99) {
                LinearProgressIndicator(
                    progress = { loadProgress / 100f },
                    color = colors.action,
                    trackColor = Color.Transparent,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(3.dp)
                        .align(Alignment.TopCenter)
                )
            }
        }
    }
}
