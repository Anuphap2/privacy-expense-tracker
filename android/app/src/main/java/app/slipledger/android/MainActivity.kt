package app.slipledger.android

import android.Manifest
import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.webkit.ValueCallback
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material.icons.outlined.ReceiptLong
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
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
import androidx.core.view.WindowCompat
import androidx.documentfile.provider.DocumentFile
import androidx.lifecycle.lifecycleScope
import androidx.work.WorkInfo
import androidx.work.WorkManager
import app.slipledger.android.data.SlipLedgerApi
import app.slipledger.android.data.SyncLogEntry
import app.slipledger.android.data.SyncStore
import app.slipledger.android.data.SyncUploadResult
import app.slipledger.android.data.WatchedFolderItem
import app.slipledger.android.ocr.OnDeviceSlipOcrSession
import app.slipledger.android.ocr.SlipTextParser
import app.slipledger.android.service.BankNotificationListenerService
import app.slipledger.android.ui.AutoSyncScreen
import app.slipledger.android.ui.AutoSyncUiState
import app.slipledger.android.ui.LocalDogColors
import app.slipledger.android.ui.SlipLedgerTheme
import app.slipledger.android.ui.WebLedgerScreen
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
    private var toastMessage by mutableStateOf<String?>(null)
    private var pendingWebFileCallback: ValueCallback<Array<Uri>>? = null

    private var uiState by mutableStateOf(
        AutoSyncUiState(
            darkTheme = false,
            notificationPermissionGranted = false,
            notificationEnabled = true,
            folderWatchEnabled = true,
            batteryOptimizedIgnored = true,
            sinceMonth = SyncStore.currentBangkokMonth(),
            watchedFolders = emptyList(),
            syncLogs = emptyList(),
            isScanning = false,
            scanProgressText = null,
            lastScanMs = 0L
        )
    )

    private val webFileChooserLauncher =
        registerForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris ->
            pendingWebFileCallback?.onReceiveValue(uris.toTypedArray())
            pendingWebFileCallback = null
        }

    private val mediaPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) {
            // Re-arm ContentUriTrigger cleanly after permission response
            if (store.isFolderWatchEnabled() && store.getWatchedFolders().isNotEmpty()) {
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
            triggerManualScan()
            refreshUiState()
            showToast("เพิ่มโฟลเดอร์ $displayName แล้ว กำลังสแกน...")
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = SyncStore.getInstance(this)
        refreshUiState()
        observeManualScanWork()
        handleIncomingShareIntent(intent)

        setContent {
            SlipLedgerTheme(darkTheme = uiState.darkTheme) {
                MainContent()
            }
        }
    }

    override fun onResume() {
        super.onResume()
        refreshUiState()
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

    @Composable
    private fun MainContent() {
        val colors = LocalDogColors.current

        LaunchedEffect(uiState.darkTheme) {
            @Suppress("DEPRECATION")
            window.statusBarColor = if (uiState.darkTheme) {
                android.graphics.Color.parseColor("#151412")
            } else {
                android.graphics.Color.parseColor("#F8F6F1")
            }
            @Suppress("DEPRECATION")
            window.navigationBarColor = if (uiState.darkTheme) {
                android.graphics.Color.parseColor("#1F1D1A")
            } else {
                android.graphics.Color.parseColor("#FFFFFF")
            }
            WindowCompat.getInsetsController(window, window.decorView)
                .isAppearanceLightStatusBars = !uiState.darkTheme
        }

        // Listen for background sync events cleanly and unregister on dispose
        DisposableEffect(Unit) {
            val receiver = object : BroadcastReceiver() {
                override fun onReceive(ctx: Context?, intent: Intent?) {
                    refreshUiState()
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
            containerColor = colors.canvas,
            bottomBar = {
                Column {
                    HorizontalDivider(color = colors.border)
                    NavigationBar(
                        containerColor = colors.surface,
                        tonalElevation = 0.dp,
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
                                    imageVector = Icons.Outlined.AutoAwesome,
                                    contentDescription = "อัตโนมัติ"
                                )
                            },
                            label = {
                                Text(
                                    text = "อัตโนมัติ",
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
            ) {
                // Keep WebView alive across tab switches (saves battery & mobile data)
                WebLedgerScreen(
                    url = store.getApiBaseUrl(),
                    reloadToken = webReloadToken,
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
                                val nextDark = !uiState.darkTheme
                                store.setDarkTheme(nextDark)
                                refreshUiState()
                            },
                            onOpenNotificationSettings = {
                                runCatching {
                                    startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
                                }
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
                            onToggleFolderWatch = { enabled ->
                                store.setFolderWatchEnabled(enabled)
                                if (enabled && store.getWatchedFolders().isNotEmpty()) {
                                    SlipWorkScheduler.scheduleBackgroundWatch(this@MainActivity)
                                } else {
                                    SlipWorkScheduler.cancelBackgroundWatch(this@MainActivity)
                                }
                                refreshUiState()
                            },
                            onChangeSinceMonth = { nextMonth ->
                                store.setSinceMonth(nextMonth)
                                refreshUiState()
                            },
                            onScanNow = {
                                triggerManualScan()
                            },
                            onRequestIgnoreBattery = {
                                requestBatteryOptimizationExemption()
                            }
                        )
                    }
                }

                // Non-blocking compact top pill toast (never covers bottom nav or buttons)
                val currentToast = toastMessage
                if (currentToast != null) {
                    Surface(
                        onClick = { toastMessage = null },
                        shape = RoundedCornerShape(999.dp),
                        color = Color(0xFF1C1917).copy(alpha = 0.95f),
                        border = BorderStroke(1.dp, Color(0xFF332F2A)),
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

    private fun refreshUiState() {
        uiState = uiState.copy(
            darkTheme = store.isDarkTheme(),
            notificationPermissionGranted = isNotificationListenerEnabled(),
            notificationEnabled = store.isNotificationAutoSyncEnabled(),
            folderWatchEnabled = store.isFolderWatchEnabled(),
            batteryOptimizedIgnored = isIgnoringBatteryOptimizations(),
            sinceMonth = store.getSinceMonth(),
            watchedFolders = store.getWatchedFolders(),
            syncLogs = store.getSyncLogs(),
            lastScanMs = store.getLastScanTimestampMs()
        )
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

    private fun triggerManualScan() {
        SlipWorkScheduler.enqueueManualScan(this)
        uiState = uiState.copy(isScanning = true, scanProgressText = "กำลังคัดรายชื่อสลิป...")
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
                            if (created > 0) {
                                webReloadToken++
                                showToast("บันทึกสลิปใหม่แล้ว $created ใบ")
                            } else if (dupes > 0) {
                                showToast("สลิปทั้งหมดเคยบันทึกแล้ว")
                            } else {
                                showToast("ยังไม่มีสลิปใหม่ในช่วงเดือนที่เลือก")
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
            val baseUrl = store.getApiBaseUrl()

            OnDeviceSlipOcrSession.open(applicationContext)?.use { session ->
                for (uri in uris) {
                    val text = session.readTextFromUri(applicationContext, uri) ?: continue
                    val parsed = SlipTextParser.parseSlipText(text, System.currentTimeMillis()) ?: continue
                    when (val res = SlipLedgerApi.postTransaction(baseUrl, parsed)) {
                        is SyncUploadResult.Created -> {
                            saved++
                            store.recordSyncedTransfer(parsed.type, parsed.amount, parsed.eventTimestampMs, parsed.slipHash)
                            store.appendSyncLog(
                                SyncLogEntry(
                                    id = res.id,
                                    source = "slip",
                                    type = parsed.type,
                                    amount = parsed.amount,
                                    note = parsed.note,
                                    category = parsed.category,
                                    timestampMs = parsed.eventTimestampMs
                                )
                            )
                        }
                        SyncUploadResult.Duplicate -> duplicates++
                        is SyncUploadResult.Failure -> Unit
                    }
                }
            }

            withContext(Dispatchers.Main) {
                refreshUiState()
                if (saved > 0) {
                    webReloadToken++
                    showToast("บันทึกสลิปแล้ว $saved ใบ")
                } else if (duplicates > 0) {
                    showToast("สลิปนี้เคยบันทึกไปแล้ว")
                } else {
                    showToast("อ่านยอดเงินจากสลิปไม่ได้")
                }
            }
        }
    }

    private fun showToast(message: String) {
        toastMessage = message
    }
}
