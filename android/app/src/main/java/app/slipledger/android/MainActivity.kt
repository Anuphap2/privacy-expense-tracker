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
import android.database.ContentObserver
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.MediaStore
import android.provider.Settings
import android.webkit.CookieManager
import android.webkit.ValueCallback
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ReceiptLong
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.documentfile.provider.DocumentFile
import androidx.lifecycle.lifecycleScope
import androidx.work.WorkInfo
import androidx.work.WorkManager
import app.slipledger.android.data.DeleteAllResult
import app.slipledger.android.data.SlipLedgerApi
import app.slipledger.android.data.SyncStore
import app.slipledger.android.data.SyncUploadResult
import app.slipledger.android.data.TransactionUploader
import app.slipledger.android.data.WatchedFolderItem
import app.slipledger.android.ocr.OnDeviceSlipOcrSession
import app.slipledger.android.ocr.SlipTextParser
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
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MainActivity : ComponentActivity() {

    private lateinit var store: SyncStore

    private var selectedTab by mutableIntStateOf(0)
    private var webReloadToken by mutableIntStateOf(0)
    private var lastWebSyncMs by mutableStateOf(0L)
    private var toastMessage by mutableStateOf<String?>(null)
    private var newlyAddedFolderName by mutableStateOf<String?>(null)
    private var pendingWebFileCallback: ValueCallback<Array<Uri>>? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private val debouncedMediaCheck = Runnable {
        if (store.getWatchedFolders().isNotEmpty()) {
            SlipWorkScheduler.enqueueQuickNewCheck(this)
        }
    }
    private val mediaObserver = object : ContentObserver(mainHandler) {
        override fun onChange(selfChange: Boolean) {
            mainHandler.removeCallbacks(debouncedMediaCheck)
            mainHandler.postDelayed(debouncedMediaCheck, 1500L)
        }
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
            lastScanMs = 0L,
            signInRequired = false,
            pendingUploads = 0
        )
    )

    private val webBridge = WebAppBridge(
        isDarkTheme = { store.isDarkTheme() },
        onThemeChanged = { dark -> setDarkTheme(dark) },
        onSignedIn = { handleWebSignedIn() },
        onOpenAutoSync = {
            refreshUiState()
            selectedTab = 1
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
        store = SyncStore.getInstance(this)
        lastWebSyncMs = store.getLastSyncTimestampMs()
        SlipLedgerApi.syncSessionFromWebView(store)
        refreshUiState()
        ensurePostNotificationPermission()
        observeManualScanWork()
        handleIncomingShareIntent(intent)

        setContent {
            SlipLedgerTheme(darkTheme = uiState.darkTheme) {
                MainContent()
            }
        }
    }

    override fun onStart() {
        super.onStart()
        runCatching {
            contentResolver.registerContentObserver(
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                true,
                mediaObserver
            )
        }
    }

    override fun onStop() {
        mainHandler.removeCallbacks(debouncedMediaCheck)
        runCatching { contentResolver.unregisterContentObserver(mediaObserver) }
        super.onStop()
    }

    override fun onResume() {
        super.onResume()
        SlipLedgerApi.syncSessionFromWebView(store)
        refreshUiState()
        val latestSync = store.getLastSyncTimestampMs()
        if (latestSync > lastWebSyncMs) {
            lastWebSyncMs = latestSync
            webReloadToken++
        }
        if (store.getWatchedFolders().isNotEmpty()) {
            SlipWorkScheduler.scheduleBackgroundWatch(this)
            SlipWorkScheduler.enqueueQuickNewCheck(this)
        }
        WidgetUpdater.refreshAllAsync(this)
    }

    override fun onPause() {
        // Persist the session cookie to both CookieManager disk storage and SyncStore
        // so background NotificationListener & WorkManager keep working when the app is minimized.
        CookieManager.getInstance().flush()
        SlipLedgerApi.syncSessionFromWebView(store)
        super.onPause()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIncomingShareIntent(intent)
    }

    override fun onDestroy() {
        pendingWebFileCallback?.onReceiveValue(null)
        pendingWebFileCallback = null
        super.onDestroy()
    }

    @OptIn(ExperimentalLayoutApi::class)
    @Composable
    private fun MainContent() {
        val colors = LocalDogColors.current

        LaunchedEffect(uiState.darkTheme) {
            val transparent = android.graphics.Color.TRANSPARENT
            val barStyle = if (uiState.darkTheme) {
                SystemBarStyle.dark(transparent)
            } else {
                SystemBarStyle.light(transparent, transparent)
            }
            enableEdgeToEdge(statusBarStyle = barStyle, navigationBarStyle = barStyle)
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
                    webReloadToken++
                    showToast("บันทึกยอดใหม่จากเบื้องหลังแล้ว")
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
            // Shows behind the status bar: the web header is surface, the auto-sync tab is canvas
            containerColor = if (selectedTab == 0) colors.surface else colors.canvas,
            bottomBar = {
                Column(
                    modifier = Modifier
                        .background(colors.surface)
                        .navigationBarsPadding()
                ) {
                    HorizontalDivider(color = colors.border)
                    NavigationBar(
                        containerColor = colors.surface,
                        tonalElevation = 0.dp,
                        windowInsets = WindowInsets(0, 0, 0, 0),
                        modifier = Modifier.height(64.dp)
                    ) {
                        NavigationBarItem(
                            selected = selectedTab == 0,
                            onClick = { selectedTab = 0 },
                            icon = {
                                Icon(
                                    imageVector = Icons.Outlined.ReceiptLong,
                                    contentDescription = "รายการ"
                                )
                            },
                            label = {
                                Text(
                                    text = "รายการ",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold
                                )
                            },
                            colors = NavigationBarItemDefaults.colors(
                                selectedIconColor = colors.forestDark,
                                selectedTextColor = colors.forestDark,
                                indicatorColor = colors.forestTint,
                                unselectedIconColor = colors.inkSecondary,
                                unselectedTextColor = colors.inkSecondary
                            )
                        )
                        NavigationBarItem(
                            selected = selectedTab == 1,
                            onClick = {
                                refreshUiState()
                                selectedTab = 1
                            },
                            icon = {
                                Icon(
                                    imageVector = Icons.Outlined.Settings,
                                    contentDescription = "ตั้งค่า"
                                )
                            },
                            label = {
                                Text(
                                    text = "ตั้งค่า",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold
                                )
                            },
                            colors = NavigationBarItemDefaults.colors(
                                selectedIconColor = colors.forestDark,
                                selectedTextColor = colors.forestDark,
                                indicatorColor = colors.forestTint,
                                unselectedIconColor = colors.inkSecondary,
                                unselectedTextColor = colors.inkSecondary
                            )
                        )
                    }
                }
            }
        ) { innerPadding ->
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding)
                    .consumeWindowInsets(innerPadding)
                    .imePadding()
            ) {
                // Keep WebView alive across tab switches (saves battery & mobile data)
                WebLedgerScreen(
                    url = store.getApiBaseUrl(),
                    reloadToken = webReloadToken,
                    darkTheme = uiState.darkTheme,
                    bridge = webBridge,
                    onRequestFileChooser = { callback ->
                        pendingWebFileCallback?.onReceiveValue(null)
                        pendingWebFileCallback = callback
                        webFileChooserLauncher.launch("image/*")
                    },
                    modifier = Modifier.fillMaxSize()
                )

                if (selectedTab == 1) {
                    Surface(
                        color = colors.canvas,
                        modifier = Modifier.fillMaxSize()
                    ) {
                        AutoSyncScreen(
                            state = uiState,
                            onToggleTheme = {
                                setDarkTheme(!uiState.darkTheme)
                            },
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
                            showToast("เริ่มเฝ้าดูโฟลเดอร์ $addedFolder แล้ว (อ่านเฉพาะรูปใหม่)")
                        },
                        containerColor = colors.surface,
                        titleContentColor = colors.inkPrimary,
                        textContentColor = colors.inkSecondary,
                        title = {
                            Text(
                                "อ่านสลิปของเดือนนี้เลยไหม?",
                                fontSize = 16.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                        },
                        text = {
                            Text(
                                "เพิ่มโฟลเดอร์ \"$addedFolder\" เรียบร้อยแล้ว ต้องการให้อ่านสลิปที่มีอยู่แล้วของเดือนนี้เลยไหม (ระบบจะข้ามใบซ้ำให้เอง)",
                                fontSize = 14.sp,
                                lineHeight = 20.sp
                            )
                        },
                        confirmButton = {
                            TextButton(onClick = {
                                newlyAddedFolderName = null
                                triggerManualScan(importCurrentMonth = true)
                            }) {
                                Text(
                                    "อ่านเดือนนี้เลย",
                                    color = colors.forestText,
                                    fontWeight = FontWeight.SemiBold
                                )
                            }
                        },
                        dismissButton = {
                            TextButton(onClick = {
                                newlyAddedFolderName = null
                                showToast("เริ่มเฝ้าดูโฟลเดอร์ $addedFolder แล้ว (อ่านเฉพาะรูปใหม่)")
                            }) {
                                Text("เฉพาะรูปใหม่", color = colors.inkSecondary)
                            }
                        }
                    )
                }

                // Non-blocking compact top pill toast (never covers bottom nav or buttons)
                val currentToast = toastMessage
                if (currentToast != null) {
                    Surface(
                        onClick = { toastMessage = null },
                        shape = RoundedCornerShape(999.dp),
                        color = Color(0xFF1C231F).copy(alpha = 0.95f),
                        border = BorderStroke(1.dp, Color(0xFF404B50)),
                        shadowElevation = 4.dp,
                        modifier = Modifier
                            .align(Alignment.TopCenter)
                            .padding(top = 10.dp, start = 16.dp, end = 16.dp)
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.Center
                        ) {
                            Text(
                                text = currentToast,
                                color = Color.White,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                    }
                }
            }
        }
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
                                "ลบข้อมูลทั้งหมดแล้ว ${result.count} รายการ"
                            } else {
                                "ล้างข้อมูลและแคชเรียบร้อยแล้ว"
                            }
                        )
                    }
                    DeleteAllResult.AuthRequired -> {
                        showToast("กรุณาเข้าสู่ระบบในแท็บรายการก่อน")
                        selectedTab = 0
                    }
                    is DeleteAllResult.Failure -> {
                        showToast("ลบข้อมูลไม่สำเร็จ: ${result.message}")
                    }
                }
            }
        }
    }

    private fun handleLogout() {
        lifecycleScope.launch(Dispatchers.IO) {
            SlipLedgerApi.logout(store)
            withContext(Dispatchers.Main) {
                CookieManager.getInstance().removeAllCookies {
                    CookieManager.getInstance().flush()
                    refreshUiState()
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
                    webReloadToken++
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
        if (store.getPendingUploads().isEmpty()) return
        lifecycleScope.launch(Dispatchers.IO) {
            val created = TransactionUploader.flushPending(applicationContext, store)
            withContext(Dispatchers.Main) {
                refreshUiState()
                if (created > 0) {
                    lastWebSyncMs = store.getLastSyncTimestampMs()
                    webReloadToken++
                    showToast("บันทึกรายการที่ค้างไว้แล้ว $created รายการ")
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
            pendingUploads = store.getPendingUploads().size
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
            scanProgressText = if (importCurrentMonth) {
                "กำลังค้นหาสลิปของเดือนนี้..."
            } else {
                "กำลังตรวจหารูปสลิปใหม่..."
            }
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
                        val progressText = if (total > 0) {
                            "กำลังอ่านสลิปใบที่ $cur/$total..."
                        } else {
                            "กำลังตรวจหาสลิปใหม่..."
                        }
                        uiState = uiState.copy(isScanning = true, scanProgressText = progressText)
                    }
                    WorkInfo.State.SUCCEEDED -> {
                        val created = info.outputData.getInt(SlipFolderScanWorker.OUT_CREATED, 0)
                        val dupes = info.outputData.getInt(SlipFolderScanWorker.OUT_DUPLICATES, 0)
                        val wasScanning = uiState.isScanning
                        uiState = uiState.copy(isScanning = false, scanProgressText = null)
                        refreshUiState()
                        if (wasScanning) {
                            if (info.outputData.getBoolean(SlipFolderScanWorker.OUT_AUTH_REQUIRED, false)) {
                                showToast("เข้าสู่ระบบในแท็บรายการก่อน แล้วสแกนใหม่")
                            } else if (created > 0) {
                                webReloadToken++
                                showToast("บันทึกสลิปใหม่แล้ว $created ใบ")
                            } else if (dupes > 0) {
                                showToast("สลิปใหม่ทั้งหมดเคยบันทึกแล้ว")
                            } else {
                                showToast("ยังไม่มีรูปสลิปใหม่ในโฟลเดอร์")
                            }
                        }
                    }
                    WorkInfo.State.FAILED, WorkInfo.State.CANCELLED -> {
                        uiState = uiState.copy(isScanning = false, scanProgressText = null)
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

        showToast("กำลังอ่านสลิปที่แชร์มา ${uris.size} ใบ...")
        lifecycleScope.launch(Dispatchers.IO) {
            var saved = 0
            var duplicates = 0
            var queuedForLogin = 0
            var queuedOffline = 0
            var rejected = 0

            OnDeviceSlipOcrSession.open(applicationContext)?.use { session ->
                for (uri in uris) {
                    val text = session.readTextFromUri(applicationContext, uri) ?: continue
                    val parsed = SlipTextParser.parseSlipText(text, System.currentTimeMillis()) ?: continue
                    val result = TransactionUploader.upload(
                        applicationContext,
                        store,
                        parsed,
                        TransactionUploader.SOURCE_SLIP,
                        queueIfUnsent = true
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
                if (saved > 0) {
                    webReloadToken++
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
        showToast("กดค้างที่หน้าจอโฮม → วิดเจ็ต → เลือก DogSearch ($label)")
    }

    private fun showToast(message: String) {
        toastMessage = message
    }
}
