package app.slipledger.android

import android.Manifest
import android.annotation.SuppressLint
import android.appwidget.AppWidgetManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.webkit.CookieManager
import android.webkit.ValueCallback
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imeAnimationTarget
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ReceiptLong
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.SystemUpdate
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.documentfile.provider.DocumentFile
import androidx.lifecycle.lifecycleScope
import androidx.work.WorkInfo
import androidx.work.WorkManager
import app.slipledger.android.data.AppUpdater
import app.slipledger.android.data.DeleteAllResult
import app.slipledger.android.data.SlipLedgerApi
import app.slipledger.android.data.SyncStore
import app.slipledger.android.data.SyncUploadResult
import app.slipledger.android.data.TransactionUploader
import app.slipledger.android.data.UpdateCheckResult
import app.slipledger.android.data.UpdateDownloadResult
import app.slipledger.android.data.WatchedFolderItem
import app.slipledger.android.ocr.OnDeviceSlipOcrSession
import app.slipledger.android.ocr.SlipReadResult
import app.slipledger.android.service.BankNotificationListenerService
import app.slipledger.android.ui.AutoSyncScreen
import app.slipledger.android.ui.AutoSyncUiState
import app.slipledger.android.ui.LocalDogColors
import app.slipledger.android.ui.SlipLedgerTheme
import app.slipledger.android.ui.WebAppBridge
import app.slipledger.android.ui.WebLedgerScreen
import app.slipledger.android.widget.BudgetWidgetProvider
import app.slipledger.android.widget.MonthlySummaryWidgetProvider
import app.slipledger.android.widget.WidgetUpdater
import app.slipledger.android.worker.SlipFolderScanWorker
import app.slipledger.android.worker.SlipWorkScheduler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.text.NumberFormat
import java.util.Locale

class MainActivity : ComponentActivity() {

    private lateinit var store: SyncStore

    private var selectedTab by mutableIntStateOf(0)
    private var webReloadToken by mutableIntStateOf(0)
    private var webRefreshToken by mutableIntStateOf(0)
    private var webHasError by mutableStateOf(false)

    /** The web page draws the bottom bar. False only with an older web version, which needs the native one. */
    private var webHasNavigation by mutableStateOf(true)
    private var navigationSeenOnThisPage = false
    private var lastWebSyncMs by mutableStateOf(0L)
    private var toastMessage by mutableStateOf<String?>(null)
    private var newlyAddedFolderName by mutableStateOf<String?>(null)
    private var updateBannerDismissed by mutableStateOf(false)
    private var lastUpdateCheckMs = 0L
    private var lastResumeQuickCheckMs = 0L
    private var backgroundWatchArmed = false
    private var pendingInstallApk: File? = null
    private var pendingWebFileCallback: ValueCallback<Array<Uri>>? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private val checkWebNavigation = Runnable {
        if (!navigationSeenOnThisPage && !webHasError) setWebNavigation(false)
    }

    private var uiState by mutableStateOf(
        AutoSyncUiState(
            darkTheme = false,
            notificationPermissionGranted = false,
            postNotificationGranted = true,
            notificationEnabled = true,
            batteryOptimizedIgnored = true,
            watchedFolders = emptyList(),
            syncLogs = emptyList(),
            isScanning = false,
            scanProgressText = null,
            scanProgress = null,
            lastScanMs = 0L,
            signInRequired = false,
            pendingUploads = 0,
            accountLabel = null,
            accountProvider = null,
            webAutoSave = true
        )
    )

    private val webBridge = WebAppBridge(
        isDarkTheme = { store.isDarkTheme() },
        onThemeChanged = { dark -> setDarkTheme(dark) },
        onSignedIn = { handleWebSignedIn() },
        onOpenAutoSync = {
            openSettings()
        },
        onClearLocalSyncCache = {
            store.clearAllLocalSyncState()
            refreshUiState()
        },
        onRefreshSync = {
            handleManualRefreshSync()
        },
        onDataChanged = {
            WidgetUpdater.refreshAllAsync(this)
        },
        onWebNavReady = {
            navigationSeenOnThisPage = true
            setWebNavigation(true)
        },
        onOpenExternalAuth = { url ->
            val target = runCatching { Uri.parse(url) }.getOrNull()
            val base = runCatching { Uri.parse(store.getApiBaseUrl()) }.getOrNull()
            if (target != null && base != null &&
                target.scheme == "https" &&
                target.authority.equals(base.authority, ignoreCase = true)
            ) {
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, target)) }
                    .onFailure { showToast("เปิดเบราว์เซอร์เพื่อเข้าสู่ระบบไม่ได้") }
            }
        },
        isAutoSaveEnabled = { store.isWebAutoSaveEnabled() },
        onAutoSaveChanged = { enabled ->
            store.setWebAutoSaveEnabled(enabled)
            refreshUiState()
        }
    )

    private val postNotificationPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) {
            refreshUiState()
        }

    private val webFileChooserLauncher =
        registerForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris ->
            pendingWebFileCallback?.onReceiveValue(uris.toTypedArray())
            pendingWebFileCallback = null
        }

    private val mediaPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) {
            // Re-arm ContentUriTrigger cleanly after permission response
            if (store.getWatchedFolders().isNotEmpty()) {
                SlipWorkScheduler.scheduleBackgroundWatch(this)
            }
        }

    private val pickFolderLauncher =
        registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { treeUri ->
            if (treeUri == null) return@registerForActivityResult
            try {
                contentResolver.takePersistableUriPermission(
                    treeUri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION
                )
            } catch (_: SecurityException) {
                // Continue gracefully if provider grants implicit read
            }

            val displayName = DocumentFile.fromTreeUri(this, treeUri)?.name
                ?.takeIf { it.isNotBlank() }
                ?: treeUri.lastPathSegment?.substringAfterLast('/')
                ?: "โฟลเดอร์สลิป"

            store.addWatchedFolder(
                WatchedFolderItem(
                    uriString = treeUri.toString(),
                    displayName = displayName,
                    addedAtMs = System.currentTimeMillis()
                )
            )
            store.setFolderWatchEnabled(true)
            ensureMediaReadPermissionForContentTrigger()
            SlipWorkScheduler.scheduleBackgroundWatch(this)
            refreshUiState()
            newlyAddedFolderName = displayName
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState != null) {
            selectedTab = savedInstanceState.getInt(KEY_SELECTED_TAB, 0)
        }
        store = SyncStore.getInstance(this)
        lastWebSyncMs = store.getLastSyncTimestampMs()
        webHasNavigation = store.hasWebNavigation()
        SlipLedgerApi.syncSessionFromWebView(store)
        refreshUiState()
        ensurePostNotificationPermission()
        observeManualScanWork()
        // Not again after a rotation, when Android hands over the same share once more
        if (savedInstanceState == null) {
            handleIncomingAuthCallback(intent)
            handleIncomingShareIntent(intent)
        }

        setContent {
            SlipLedgerTheme(darkTheme = uiState.darkTheme) {
                MainContent()
            }
        }
    }

    override fun onResume() {
        super.onResume()
        SlipLedgerApi.syncSessionFromWebView(store)
        refreshUiState()
        val latestSync = store.getLastSyncTimestampMs()
        if (latestSync > lastWebSyncMs) {
            lastWebSyncMs = latestSync
            webRefreshToken++
        }
        val now = System.currentTimeMillis()
        if (store.getWatchedFolders().isNotEmpty()) {
            if (!backgroundWatchArmed) {
                SlipWorkScheduler.scheduleBackgroundWatch(this)
                backgroundWatchArmed = true
            }
            if (now - lastResumeQuickCheckMs >= RESUME_SCAN_COOLDOWN_MS) {
                lastResumeQuickCheckMs = now
                SlipWorkScheduler.enqueueQuickNewCheck(this)
            }
        } else {
            backgroundWatchArmed = false
        }
        WidgetUpdater.refreshAllAsync(this, force = false)

        // If the user just returned from granting "Install unknown apps", resume installing right away
        val pendingApk = pendingInstallApk
        if (pendingApk != null && pendingApk.exists() && AppUpdater.canRequestPackageInstalls(this)) {
            pendingInstallApk = null
            runCatching { AppUpdater.launchInstaller(this, pendingApk) }
                .onFailure { showToast("เปิดหน้าติดตั้งไม่สำเร็จ") }
        } else if (now - lastUpdateCheckMs >= UPDATE_CHECK_INTERVAL_MS) {
            checkForAppUpdate(silent = true)
        }
    }

    override fun onPause() {
        // Persist the session cookie to both CookieManager disk storage and SyncStore
        // so background NotificationListener & WorkManager keep working when the app is minimized.
        CookieManager.getInstance().flush()
        SlipLedgerApi.syncSessionFromWebView(store)
        super.onPause()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        outState.putInt(KEY_SELECTED_TAB, selectedTab)
        super.onSaveInstanceState(outState)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIncomingAuthCallback(intent)
        handleIncomingShareIntent(intent)
    }

    override fun onDestroy() {
        pendingWebFileCallback?.onReceiveValue(null)
        pendingWebFileCallback = null
        mainHandler.removeCallbacks(checkWebNavigation)
        super.onDestroy()
    }

    @OptIn(ExperimentalLayoutApi::class)
    @Composable
    private fun MainContent() {
        val colors = LocalDogColors.current

        // The web header is green, so the status bar above it is green too, with light icons
        val greenStatusBar = selectedTab == 0 && webHasNavigation && !webHasError

        LaunchedEffect(uiState.darkTheme, greenStatusBar) {
            val transparent = android.graphics.Color.TRANSPARENT
            val lightIcons = SystemBarStyle.dark(transparent)
            val darkIcons = SystemBarStyle.light(transparent, transparent)
            enableEdgeToEdge(
                statusBarStyle = if (uiState.darkTheme || greenStatusBar) lightIcons else darkIcons,
                navigationBarStyle = if (uiState.darkTheme) lightIcons else darkIcons
            )
        }

        BackHandler(enabled = selectedTab == 1) {
            selectedTab = 0
        }

        // Listen for background sync events cleanly and unregister on dispose
        DisposableEffect(Unit) {
            val receiver = object : BroadcastReceiver() {
                override fun onReceive(ctx: Context?, intent: Intent?) {
                    refreshUiState()
                    lastWebSyncMs = store.getLastSyncTimestampMs()
                    webRefreshToken++
                }
            }
            val filter = IntentFilter(SlipLedgerApp.ACTION_TRANSACTION_SYNCED)
            ContextCompat.registerReceiver(
                this@MainActivity,
                receiver,
                filter,
                ContextCompat.RECEIVER_NOT_EXPORTED
            )
            onDispose {
                runCatching { unregisterReceiver(receiver) }
            }
        }

        // Auto-hide compact top toast cleanly
        LaunchedEffect(toastMessage) {
            if (toastMessage != null) {
                delay(2600L)
                toastMessage = null
            }
        }

        Scaffold(
            containerColor = if (greenStatusBar) colors.hero else colors.canvas,
            bottomBar = {
                if (webHasNavigation) {
                    // Only the strip behind the system gesture bar; the page has its own buttons
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(if (greenStatusBar) colors.surface else colors.canvas)
                            .navigationBarsPadding()
                    )
                } else {
                    NativeBottomBar()
                }
            }
        ) { innerPadding ->
            // Snap WebView height ONCE to the final IME height instead of resizing it on every
            // keyboard animation frame (per-frame WebView resize causes 150-300ms jank on Android).
            val density = LocalDensity.current
            val imeTargetBottomPx = WindowInsets.imeAnimationTarget.getBottom(density)
            val navBottomPx = WindowInsets.navigationBars.getBottom(density)
            val imeExtraBottomDp = with(density) {
                (imeTargetBottomPx - navBottomPx).coerceAtLeast(0).toDp()
            }
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding)
                    .consumeWindowInsets(innerPadding)
                    .padding(bottom = imeExtraBottomDp)
            ) {
                // Keep WebView alive across tab switches (saves battery & mobile data)
                WebLedgerScreen(
                    url = store.getApiBaseUrl(),
                    reloadToken = webReloadToken,
                    refreshToken = webRefreshToken,
                    darkTheme = uiState.darkTheme,
                    autoSave = uiState.webAutoSave,
                    isInFront = selectedTab == 0,
                    bridge = webBridge,
                    hasError = webHasError,
                    onErrorChange = { webHasError = it },
                    onPageStarted = {
                        navigationSeenOnThisPage = false
                        mainHandler.removeCallbacks(checkWebNavigation)
                    },
                    onPageLoaded = {
                        mainHandler.removeCallbacks(checkWebNavigation)
                        mainHandler.postDelayed(checkWebNavigation, WEB_NAVIGATION_WAIT_MS)
                    },
                    onOpenSettings = { openSettings() },
                    onRequestFileChooser = { callback ->
                        pendingWebFileCallback?.onReceiveValue(null)
                        pendingWebFileCallback = callback
                        webFileChooserLauncher.launch("image/*")
                    },
                    modifier = Modifier.fillMaxSize()
                )

                AnimatedVisibility(
                    visible = selectedTab == 1,
                    enter = fadeIn(tween(160)) + slideInHorizontally(tween(220)) { it / 8 },
                    exit = fadeOut(tween(120)) + slideOutHorizontally(tween(160)) { it / 8 }
                ) {
                    Surface(
                        color = colors.canvas,
                        modifier = Modifier.fillMaxSize()
                    ) {
                        AutoSyncScreen(
                            state = uiState,
                            onBack = if (webHasNavigation) ({ selectedTab = 0 }) else null,
                            onSelectTheme = { dark -> setDarkTheme(dark) },
                            onOpenNotificationSettings = {
                                runCatching {
                                    startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
                                }
                            },
                            onRequestPostNotification = {
                                requestPostNotificationPermissionOrOpenSettings()
                            },
                            onToggleNotificationSync = { enabled ->
                                store.setNotificationAutoSyncEnabled(enabled)
                                refreshUiState()
                            },
                            onToggleWebAutoSave = { enabled ->
                                store.setWebAutoSaveEnabled(enabled)
                                refreshUiState()
                            },
                            onUpgradeGuestAccount = { username, password ->
                                handleUpgradeGuestAccount(username, password)
                            },
                            onOpenLedger = {
                                selectedTab = 0
                            },
                            onPickFolder = {
                                pickFolderLauncher.launch(null)
                            },
                            onRemoveFolder = { uriStr ->
                                store.removeWatchedFolder(uriStr)
                                if (store.getWatchedFolders().isEmpty()) {
                                    SlipWorkScheduler.cancelBackgroundWatch(this@MainActivity)
                                }
                                refreshUiState()
                                showToast("เอาโฟลเดอร์ออกแล้ว")
                            },
                            onCheckNewSlips = {
                                triggerManualScan(importCurrentMonth = false)
                            },
                            onImportCurrentMonth = {
                                triggerManualScan(importCurrentMonth = true)
                            },
                            onPinBudgetWidget = {
                                requestPinWidget(BudgetWidgetProvider::class.java, "งบวันนี้")
                            },
                            onPinMonthlyWidget = {
                                requestPinWidget(MonthlySummaryWidgetProvider::class.java, "สรุปเดือนนี้")
                            },
                            onDeleteAllData = {
                                handleDeleteAllData()
                            },
                            onLogout = {
                                handleLogout()
                            },
                            onSignIn = { selectedTab = 0 },
                            onRequestIgnoreBattery = {
                                requestBatteryOptimizationExemption()
                            },
                            onCheckAppUpdate = {
                                checkForAppUpdate(silent = false)
                            },
                            onStartAppUpdate = {
                                downloadAndInstallUpdate()
                            }
                        )
                    }
                }

                // Prompt right after adding a folder: import this month's existing slips or watch new only
                val addedFolder = newlyAddedFolderName
                if (addedFolder != null) {
                    AlertDialog(
                        onDismissRequest = {
                            newlyAddedFolderName = null
                            showToast("จะจดเฉพาะสลิปใหม่")
                        },
                        containerColor = colors.surface,
                        titleContentColor = colors.ink,
                        textContentColor = colors.muted,
                        title = {
                            Text("อ่านสลิปของเดือนนี้เลยไหม", fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
                        },
                        text = {
                            Text(
                                "เพิ่มโฟลเดอร์ $addedFolder แล้ว ใบที่เคยจดไว้จะไม่ถูกจดซ้ำ",
                                fontSize = 15.sp,
                                lineHeight = 23.sp
                            )
                        },
                        confirmButton = {
                            TextButton(onClick = {
                                newlyAddedFolderName = null
                                triggerManualScan(importCurrentMonth = true)
                            }) {
                                Text("อ่านเลย", color = colors.accentText, fontWeight = FontWeight.SemiBold)
                            }
                        },
                        dismissButton = {
                            TextButton(onClick = {
                                newlyAddedFolderName = null
                                showToast("จะจดเฉพาะสลิปใหม่")
                            }) {
                                Text("เฉพาะใบใหม่", color = colors.muted)
                            }
                        }
                    )
                }

                val availableUpdate = uiState.availableUpdate
                if (availableUpdate != null && (!updateBannerDismissed || uiState.isDownloadingUpdate)) {
                    Surface(
                        shape = RoundedCornerShape(18.dp),
                        color = colors.surface,
                        contentColor = colors.ink,
                        border = BorderStroke(1.dp, colors.hairline),
                        shadowElevation = 8.dp,
                        modifier = Modifier
                            .align(Alignment.TopCenter)
                            .fillMaxWidth()
                            .padding(top = 10.dp, start = 14.dp, end = 14.dp)
                    ) {
                        Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Surface(
                                    shape = RoundedCornerShape(12.dp),
                                    color = colors.accentTint,
                                    contentColor = colors.accentInk,
                                    modifier = Modifier.size(38.dp)
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(
                                            imageVector = Icons.Outlined.SystemUpdate,
                                            contentDescription = null,
                                            modifier = Modifier.size(20.dp)
                                        )
                                    }
                                }
                                Spacer(modifier = Modifier.width(12.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = "มีอัปเดต DogSearch v${availableUpdate.versionName}",
                                        fontSize = 15.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = colors.ink
                                    )
                                    val subtitle = when {
                                        uiState.isDownloadingUpdate ->
                                            "กำลังดาวน์โหลด ${(uiState.updateDownloadProgress * 100).toInt()}%"
                                        availableUpdate.notes.isNotBlank() ->
                                            availableUpdate.notes
                                        else ->
                                            "กดอัปเดตผ่านแอปได้เลย ไม่ต้องต่อสาย"
                                    }
                                    Text(
                                        text = subtitle,
                                        fontSize = 13.sp,
                                        color = colors.muted
                                    )
                                }
                                Spacer(modifier = Modifier.width(8.dp))
                                if (!uiState.isDownloadingUpdate) {
                                    TextButton(onClick = { updateBannerDismissed = true }) {
                                        Text("ภายหลัง", color = colors.muted, fontSize = 13.sp)
                                    }
                                    Button(
                                        onClick = { downloadAndInstallUpdate() },
                                        shape = RoundedCornerShape(12.dp),
                                        colors = ButtonDefaults.buttonColors(
                                            containerColor = colors.action,
                                            contentColor = colors.actionInk
                                        )
                                    ) {
                                        Text("อัปเดต", fontSize = 13.sp, fontWeight = FontWeight.Bold)
                                    }
                                }
                            }
                            if (uiState.isDownloadingUpdate) {
                                LinearProgressIndicator(
                                    progress = { uiState.updateDownloadProgress.coerceIn(0f, 1f) },
                                    color = colors.action,
                                    trackColor = colors.hairline,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(top = 10.dp)
                                        .height(5.dp)
                                )
                            }
                        }
                    }
                }

                val currentToast = toastMessage
                AnimatedVisibility(
                    visible = currentToast != null,
                    enter = fadeIn(tween(150)) + slideInVertically(tween(180)) { -it / 2 },
                    exit = fadeOut(tween(130)) + slideOutVertically(tween(150)) { -it / 2 },
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .padding(top = 10.dp, start = 16.dp, end = 16.dp)
                ) {
                    val msg = currentToast.orEmpty()
                    val isErrorToast = msg.contains("ไม่สำเร็จ") || msg.contains("ไม่ได้") || msg.contains("หมดอายุ")
                    val isSuccessToast = msg.contains("แล้ว") && !isErrorToast
                    val toastIcon = when {
                        isErrorToast -> Icons.Outlined.ErrorOutline
                        isSuccessToast -> Icons.Outlined.CheckCircle
                        else -> Icons.Outlined.Info
                    }
                    val toastIconTint = when {
                        isErrorToast -> androidx.compose.ui.graphics.Color(0xFFFF9C8A)
                        isSuccessToast -> androidx.compose.ui.graphics.Color(0xFF6FCF9F)
                        else -> androidx.compose.ui.graphics.Color(0xFFF7BD85)
                    }
                    Surface(
                        onClick = { toastMessage = null },
                        shape = RoundedCornerShape(16.dp),
                        color = colors.toastBg,
                        contentColor = colors.toastFg,
                        border = BorderStroke(1.dp, colors.toastBorder),
                        shadowElevation = 10.dp
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.padding(start = 14.dp, top = 11.dp, end = 12.dp, bottom = 11.dp)
                        ) {
                            Icon(
                                imageVector = toastIcon,
                                contentDescription = null,
                                tint = toastIconTint,
                                modifier = Modifier.size(20.dp)
                            )
                            Spacer(modifier = Modifier.width(10.dp))
                            Text(
                                text = msg,
                                fontSize = 14.5.sp,
                                lineHeight = 20.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = colors.toastFg,
                                modifier = Modifier.weight(1f, fill = false)
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            Icon(
                                imageVector = Icons.Outlined.Close,
                                contentDescription = "ปิด",
                                tint = colors.toastFg.copy(alpha = 0.65f),
                                modifier = Modifier.size(16.dp)
                            )
                        }
                    }
                }
            }
        }
    }

    /** Only for older web versions that do not draw their own bottom bar. */
    @Composable
    private fun NativeBottomBar() {
        val colors = LocalDogColors.current
        val itemColors = NavigationBarItemDefaults.colors(
            selectedIconColor = colors.accentInk,
            selectedTextColor = colors.accentInk,
            indicatorColor = colors.accentTint,
            unselectedIconColor = colors.muted,
            unselectedTextColor = colors.muted
        )
        Column(modifier = Modifier.background(colors.surface).navigationBarsPadding()) {
            HorizontalDivider(color = colors.hairline)
            NavigationBar(
                containerColor = colors.surface,
                tonalElevation = 0.dp,
                windowInsets = WindowInsets(0, 0, 0, 0),
                modifier = Modifier.height(64.dp)
            ) {
                NavigationBarItem(
                    selected = selectedTab == 0,
                    onClick = { selectedTab = 0 },
                    icon = { Icon(Icons.AutoMirrored.Outlined.ReceiptLong, contentDescription = null) },
                    label = { Text("รายการ", fontSize = 12.sp, fontWeight = FontWeight.SemiBold) },
                    colors = itemColors
                )
                NavigationBarItem(
                    selected = selectedTab == 1,
                    onClick = { openSettings() },
                    icon = { Icon(Icons.Outlined.Settings, contentDescription = null) },
                    label = { Text("ตั้งค่า", fontSize = 12.sp, fontWeight = FontWeight.SemiBold) },
                    colors = itemColors
                )
            }
        }
    }

    private fun openSettings() {
        refreshUiState()
        selectedTab = 1
    }

    private fun setWebNavigation(present: Boolean) {
        webHasNavigation = present
        if (store.hasWebNavigation() != present) store.setWebNavigation(present)
    }

    private fun setDarkTheme(dark: Boolean) {
        if (store.isDarkTheme() != dark) {
            store.setDarkTheme(dark)
        }
        refreshUiState()
    }

    private fun handleDeleteAllData() {
        if (uiState.isDeletingAll) return
        uiState = uiState.copy(isDeletingAll = true)
        lifecycleScope.launch(Dispatchers.IO) {
            val result = SlipLedgerApi.deleteAllTransactions(store)
            if (result is DeleteAllResult.Deleted) {
                store.clearAllLocalSyncState()
            }
            withContext(Dispatchers.Main) {
                uiState = uiState.copy(isDeletingAll = false)
                refreshUiState()
                when (result) {
                    is DeleteAllResult.Deleted -> {
                        lastWebSyncMs = store.getLastSyncTimestampMs()
                        webReloadToken++
                        WidgetUpdater.refreshAllAsync(this@MainActivity)
                        showToast(
                            if (result.count > 0) {
                                "ลบข้อมูลทั้งหมดแล้ว ${formatCount(result.count)} รายการ"
                            } else {
                                "ไม่มีรายการให้ลบ"
                            }
                        )
                    }
                    DeleteAllResult.AuthRequired -> {
                        showToast("เข้าสู่ระบบก่อน แล้วลบใหม่")
                        selectedTab = 0
                    }
                    is DeleteAllResult.Failure -> {
                        showToast("ลบไม่สำเร็จ ลองใหม่อีกครั้ง")
                    }
                }
            }
        }
    }

    private fun handleUpgradeGuestAccount(username: String, password: String) {
        lifecycleScope.launch(Dispatchers.IO) {
            val (ok, detail) = SlipLedgerApi.upgradeGuestAccount(store, username, password)
            withContext(Dispatchers.Main) {
                if (ok) {
                    val baseUrl = store.getApiBaseUrl()
                    val cookieManager = CookieManager.getInstance()
                    cookieManager.setCookie(baseUrl, "$detail; Path=/; Secure; HttpOnly; SameSite=Lax")
                    cookieManager.flush()
                    webReloadToken++
                    refreshUiState()
                    showToast("ตั้งชื่อผู้ใช้ @${username.trim().lowercase()} แล้ว")
                } else {
                    showToast(detail)
                }
            }
        }
    }

    private fun handleLogout() {
        lifecycleScope.launch(Dispatchers.IO) {
            SlipLedgerApi.logout(store)
            store.clearAllLocalSyncState()
            store.clearWidgetSummary()
            withContext(Dispatchers.Main) {
                CookieManager.getInstance().removeAllCookies {
                    CookieManager.getInstance().flush()
                    refreshUiState()
                    WidgetUpdater.refreshAllAsync(this@MainActivity)
                    webReloadToken++
                    selectedTab = 0
                    showToast("ออกจากระบบแล้ว")
                }
            }
        }
    }

    private fun handleManualRefreshSync() {
        CookieManager.getInstance().flush()
        SlipLedgerApi.syncSessionFromWebView(store)
        WidgetUpdater.refreshAllAsync(this)
        if (store.getWatchedFolders().isNotEmpty()) {
            SlipWorkScheduler.enqueueQuickNewCheck(this)
        }
        lifecycleScope.launch(Dispatchers.IO) {
            val created = TransactionUploader.flushPending(applicationContext, store)
            withContext(Dispatchers.Main) {
                refreshUiState()
                if (created > 0) {
                    lastWebSyncMs = store.getLastSyncTimestampMs()
                    webRefreshToken++
                    showToast("บันทึกยอดที่ค้างไว้แล้ว $created รายการ")
                }
            }
        }
    }

    private fun handleWebSignedIn() {
        CookieManager.getInstance().flush()
        SlipLedgerApi.syncSessionFromWebView(store)
        refreshUiState()
        WidgetUpdater.refreshAllAsync(this)
        lifecycleScope.launch(Dispatchers.IO) {
            SlipLedgerApi.fetchAccountLabel(store)
            val created = if (store.getPendingUploads().isNotEmpty()) {
                TransactionUploader.flushPending(applicationContext, store)
            } else {
                0
            }
            withContext(Dispatchers.Main) {
                refreshUiState()
                if (created > 0) {
                    lastWebSyncMs = store.getLastSyncTimestampMs()
                    webRefreshToken++
                    showToast("บันทึกรายการที่ค้างไว้แล้ว ${formatCount(created)} รายการ")
                }
            }
        }
    }

    private fun handleIncomingAuthCallback(intent: Intent?) {
        val data = intent?.data ?: return
        if (data.scheme != "dogsearch" || data.host != "auth-callback") return

        val oauthError = data.getQueryParameter("error")
        if (!oauthError.isNullOrBlank()) {
            showToast("เข้าสู่ระบบด้วย Google ไม่สำเร็จ ลองใหม่อีกครั้ง")
            return
        }
        val code = data.getQueryParameter("code")?.takeIf { it.isNotBlank() } ?: return
        intent.data = null

        showToast("กำลังเชื่อมต่อบัญชี Google")
        lifecycleScope.launch(Dispatchers.IO) {
            val sessionCookie = SlipLedgerApi.exchangeAndroidAuthCode(store, code)
            withContext(Dispatchers.Main) {
                if (sessionCookie != null) {
                    val baseUrl = store.getApiBaseUrl()
                    val cookieManager = CookieManager.getInstance()
                    cookieManager.setCookie(baseUrl, "$sessionCookie; Path=/; Secure; HttpOnly; SameSite=Lax")
                    cookieManager.flush()
                    selectedTab = 0
                    webReloadToken++
                    refreshUiState()
                    WidgetUpdater.refreshAllAsync(this@MainActivity)
                    showToast("เข้าสู่ระบบด้วย Google แล้ว")
                    handleWebSignedIn()
                } else {
                    showToast("ลิงก์เข้าสู่ระบบหมดอายุ ลองใหม่อีกครั้ง")
                }
            }
        }
    }

    private fun refreshUiState() {
        uiState = uiState.copy(
            darkTheme = store.isDarkTheme(),
            notificationPermissionGranted = isNotificationListenerEnabled(),
            postNotificationGranted = isPostNotificationGranted(),
            notificationEnabled = store.isNotificationAutoSyncEnabled(),
            batteryOptimizedIgnored = isIgnoringBatteryOptimizations(),
            watchedFolders = store.getWatchedFolders(),
            syncLogs = store.getSyncLogs(),
            lastScanMs = store.getLastScanTimestampMs(),
            signInRequired = !SlipLedgerApi.hasSession(store),
            pendingUploads = store.getPendingUploads().size,
            accountLabel = store.getAccountLabel(),
            accountProvider = store.getAccountProvider(),
            webAutoSave = store.isWebAutoSaveEnabled()
        )
    }

    private fun isPostNotificationGranted(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
        return ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
    }

    private fun ensurePostNotificationPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !isPostNotificationGranted()) {
            postNotificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    private fun requestPostNotificationPermissionOrOpenSettings() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !isPostNotificationGranted()) {
            if (shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) {
                postNotificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            } else {
                val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                    putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
                }
                runCatching { startActivity(intent) }.onFailure {
                    postNotificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                }
            }
        }
    }

    private fun isNotificationListenerEnabled(): Boolean {
        val enabledListeners = Settings.Secure.getString(
            contentResolver,
            "enabled_notification_listeners"
        ).orEmpty()
        val expectedComponent = ComponentName(this, BankNotificationListenerService::class.java)
            .flattenToString()
        return enabledListeners.contains(expectedComponent) ||
            enabledListeners.contains(packageName)
    }

    private fun isIgnoringBatteryOptimizations(): Boolean {
        val pm = getSystemService(PowerManager::class.java) ?: return true
        return pm.isIgnoringBatteryOptimizations(packageName)
    }

    @SuppressLint("BatteryLife")
    private fun requestBatteryOptimizationExemption() {
        val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
            data = Uri.parse("package:$packageName")
        }
        runCatching { startActivity(intent) }.onFailure {
            runCatching { startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) }
        }
    }

    private fun ensureMediaReadPermissionForContentTrigger() {
        val perm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Manifest.permission.READ_MEDIA_IMAGES
        } else {
            Manifest.permission.READ_EXTERNAL_STORAGE
        }
        if (ContextCompat.checkSelfPermission(this, perm) != PackageManager.PERMISSION_GRANTED) {
            mediaPermissionLauncher.launch(perm)
        }
    }

    private fun triggerManualScan(importCurrentMonth: Boolean = false) {
        SlipWorkScheduler.enqueueManualScan(this, importCurrentMonth = importCurrentMonth)
        uiState = uiState.copy(
            isScanning = true,
            scanProgressText = "กำลังหาสลิป",
            scanProgress = null
        )
    }

    private fun observeManualScanWork() {
        WorkManager.getInstance(applicationContext)
            .getWorkInfosForUniqueWorkLiveData(SlipWorkScheduler.UNIQUE_MANUAL_SCAN_WORK)
            .observe(this) { infos ->
                val info = infos?.firstOrNull() ?: return@observe
                when (info.state) {
                    WorkInfo.State.RUNNING, WorkInfo.State.ENQUEUED -> {
                        val cur = info.progress.getInt(SlipFolderScanWorker.PROGRESS_CURRENT, 0)
                        val total = info.progress.getInt(SlipFolderScanWorker.PROGRESS_TOTAL, 0)
                        uiState = uiState.copy(
                            isScanning = true,
                            scanProgressText = if (total > 0) "กำลังอ่านใบที่ $cur จาก $total" else "กำลังหาสลิป",
                            scanProgress = if (total > 0) (cur - 1).coerceAtLeast(0).toFloat() / total else null
                        )
                    }
                    WorkInfo.State.SUCCEEDED -> {
                        val created = info.outputData.getInt(SlipFolderScanWorker.OUT_CREATED, 0)
                        val dupes = info.outputData.getInt(SlipFolderScanWorker.OUT_DUPLICATES, 0)
                        val wasScanning = uiState.isScanning
                        uiState = uiState.copy(isScanning = false, scanProgressText = null, scanProgress = null)
                        refreshUiState()
                        if (wasScanning) {
                            if (info.outputData.getBoolean(SlipFolderScanWorker.OUT_AUTH_REQUIRED, false)) {
                                showToast("เข้าสู่ระบบก่อน แล้วเช็กสลิปใหม่")
                            } else if (created > 0) {
                                webRefreshToken++
                                showToast("บันทึกสลิปใหม่แล้ว $created ใบ")
                            } else if (dupes > 0) {
                                showToast("สลิปใหม่ทั้งหมดเคยบันทึกแล้ว")
                            } else {
                                showToast("ยังไม่มีรูปสลิปใหม่ในโฟลเดอร์")
                            }
                        }
                    }
                    WorkInfo.State.FAILED, WorkInfo.State.CANCELLED -> {
                        uiState = uiState.copy(isScanning = false, scanProgressText = null, scanProgress = null)
                        refreshUiState()
                    }
                    else -> Unit
                }
            }
    }

    private fun handleIncomingShareIntent(intent: Intent?) {
        if (intent == null) return
        val uris = mutableListOf<Uri>()
        when (intent.action) {
            Intent.ACTION_SEND -> {
                @Suppress("DEPRECATION")
                val uri = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
                } else {
                    intent.getParcelableExtra(Intent.EXTRA_STREAM)
                }
                if (uri != null) uris.add(uri)
            }
            Intent.ACTION_SEND_MULTIPLE -> {
                @Suppress("DEPRECATION")
                val list = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
                } else {
                    intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM)
                }
                if (!list.isNullOrEmpty()) uris.addAll(list)
            }
        }
        if (uris.isEmpty()) return

        showToast("กำลังอ่านสลิป ${uris.size} ใบ")
        // Outlives the screen, so a slip is still saved when the user goes straight back to the bank app
        shareScope.launch {
            var saved = 0
            var duplicates = 0
            var queuedForLogin = 0
            var queuedOffline = 0
            var rejected = 0

            OnDeviceSlipOcrSession.open(applicationContext)?.use { session ->
                for (uri in uris) {
                    val read = session.readSlip(
                        applicationContext,
                        uri,
                        fallbackTimestampMs = System.currentTimeMillis(),
                        retryAlways = true
                    )
                    if (read !is SlipReadResult.Read) continue
                    val result = TransactionUploader.upload(
                        applicationContext,
                        store,
                        read.payload,
                        TransactionUploader.SOURCE_SLIP,
                        announce = isFinishing || isDestroyed
                    )
                    when (result) {
                        is SyncUploadResult.Created -> saved++
                        SyncUploadResult.Duplicate -> duplicates++
                        SyncUploadResult.AuthRequired -> queuedForLogin++
                        is SyncUploadResult.Failure -> if (result.retryable) queuedOffline++ else rejected++
                    }
                }
            }

            withContext(Dispatchers.Main) {
                refreshUiState()
                lastWebSyncMs = store.getLastSyncTimestampMs()
                if (saved > 0) {
                    WidgetUpdater.refreshAllAsync(this@MainActivity)
                    webRefreshToken++
                    showToast("บันทึกสลิปแล้ว $saved ใบ")
                } else if (queuedForLogin > 0) {
                    showToast("เข้าสู่ระบบก่อน แล้วจะบันทึกสลิปให้เอง")
                } else if (queuedOffline > 0) {
                    showToast("ส่งไม่สำเร็จ เก็บไว้ส่งใหม่แล้ว")
                } else if (duplicates > 0) {
                    showToast("สลิปนี้เคยบันทึกไปแล้ว")
                } else if (rejected > 0) {
                    showToast("บันทึกสลิปไม่สำเร็จ")
                } else {
                    showToast("อ่านยอดเงินจากสลิปไม่ได้")
                }
            }
        }
    }

    private fun requestPinWidget(providerClass: Class<*>, label: String) {
        val mgr = AppWidgetManager.getInstance(this)
        if (mgr.isRequestPinAppWidgetSupported) {
            val provider = ComponentName(this, providerClass)
            val requested = runCatching { mgr.requestPinAppWidget(provider, null, null) }.getOrDefault(false)
            if (requested) {
                WidgetUpdater.refreshAllAsync(this)
                return
            }
        }
        showToast("กดค้างที่หน้าจอโฮม เลือกวิดเจ็ต แล้วหา DogSearch $label")
    }

    private fun formatCount(count: Int): String =
        NumberFormat.getIntegerInstance(Locale.US).format(count)

    private fun checkForAppUpdate(silent: Boolean) {
        if (uiState.isCheckingUpdate || uiState.isDownloadingUpdate) return
        lastUpdateCheckMs = System.currentTimeMillis()
        uiState = uiState.copy(isCheckingUpdate = true)
        lifecycleScope.launch(Dispatchers.IO) {
            val result = AppUpdater.checkForUpdate(
                baseUrl = store.getApiBaseUrl(),
                currentVersionCode = BuildConfig.VERSION_CODE,
                currentVersionName = BuildConfig.VERSION_NAME
            )
            withContext(Dispatchers.Main) {
                uiState = uiState.copy(isCheckingUpdate = false)
                when (result) {
                    is UpdateCheckResult.Available -> {
                        updateBannerDismissed = false
                        uiState = uiState.copy(availableUpdate = result.release)
                        if (!silent) {
                            showToast("พบเวอร์ชันใหม่ v${result.release.versionName}")
                        }
                    }
                    is UpdateCheckResult.UpToDate -> {
                        uiState = uiState.copy(availableUpdate = null)
                        if (!silent) {
                            showToast("ใช้เวอร์ชันล่าสุดแล้ว (v${result.currentVersionName})")
                        }
                    }
                    is UpdateCheckResult.Failed -> {
                        if (!silent) {
                            showToast(result.message)
                        }
                    }
                }
            }
        }
    }

    private fun downloadAndInstallUpdate() {
        val release = uiState.availableUpdate ?: return
        if (uiState.isDownloadingUpdate) return
        uiState = uiState.copy(isDownloadingUpdate = true, updateDownloadProgress = 0f)
        lifecycleScope.launch(Dispatchers.IO) {
            val result = AppUpdater.downloadApk(
                context = applicationContext,
                release = release,
                onProgress = { progress ->
                    mainHandler.post {
                        uiState = uiState.copy(updateDownloadProgress = progress)
                    }
                }
            )
            withContext(Dispatchers.Main) {
                uiState = uiState.copy(isDownloadingUpdate = false)
                when (result) {
                    is UpdateDownloadResult.Downloaded -> {
                        val launched = runCatching {
                            AppUpdater.launchInstaller(this@MainActivity, result.file)
                        }.getOrElse {
                            showToast("เปิดหน้าติดตั้งไม่สำเร็จ")
                            return@withContext
                        }
                        if (!launched) {
                            pendingInstallApk = result.file
                            showToast("เปิด \"อนุญาตจากแหล่งนี้\" ครั้งเดียว แล้วกลับมากดอัปเดต")
                        }
                    }
                    is UpdateDownloadResult.Failed -> {
                        showToast(result.message)
                    }
                }
            }
        }
    }

    private fun showToast(message: String) {
        toastMessage = message
    }

    private companion object {
        const val KEY_SELECTED_TAB = "selected_tab"
        const val WEB_NAVIGATION_WAIT_MS = 8_000L
        const val RESUME_SCAN_COOLDOWN_MS = 30_000L
        const val UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000L
        val shareScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    }
}
