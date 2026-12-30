package app.slipledger.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.HelpOutline
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.outlined.AccountBalance
import androidx.compose.material.icons.outlined.AccountCircle
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material.icons.outlined.BatteryChargingFull
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.CardGiftcard
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.DirectionsCar
import androidx.compose.material.icons.outlined.FavoriteBorder
import androidx.compose.material.icons.outlined.FolderOpen
import androidx.compose.material.icons.outlined.Group
import androidx.compose.material.icons.outlined.NotificationsActive
import androidx.compose.material.icons.outlined.Payments
import androidx.compose.material.icons.outlined.PersonAdd
import androidx.compose.material.icons.outlined.Receipt
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.outlined.Sell
import androidx.compose.material.icons.outlined.ShoppingBag
import androidx.compose.material.icons.outlined.SystemUpdate
import androidx.compose.material.icons.outlined.Today
import androidx.compose.material.icons.outlined.Wallet
import androidx.compose.material.icons.outlined.WorkOutline
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.slipledger.android.BuildConfig
import app.slipledger.android.data.AppReleaseInfo
import app.slipledger.android.data.SyncLogEntry
import app.slipledger.android.data.WatchedFolderItem
import java.text.NumberFormat
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

data class AutoSyncUiState(
    val darkTheme: Boolean,
    val notificationPermissionGranted: Boolean,
    val postNotificationGranted: Boolean,
    val notificationEnabled: Boolean,
    val batteryOptimizedIgnored: Boolean,
    val watchedFolders: List<WatchedFolderItem>,
    val syncLogs: List<SyncLogEntry>,
    val isScanning: Boolean,
    val scanProgressText: String?,
    /** 0 to 1, or null while the number of slips is still unknown. */
    val scanProgress: Float?,
    val lastScanMs: Long,
    val signInRequired: Boolean,
    val pendingUploads: Int,
    val accountLabel: String? = null,
    val accountProvider: String? = null,
    val webAutoSave: Boolean = true,
    val isDeletingAll: Boolean = false,
    val availableUpdate: AppReleaseInfo? = null,
    val isCheckingUpdate: Boolean = false,
    val isDownloadingUpdate: Boolean = false,
    val updateDownloadProgress: Float = 0f
) {
    val readsBankAlerts: Boolean get() = notificationPermissionGranted && notificationEnabled
}

private val THAI_TIME_FORMAT = DateTimeFormatter.ofPattern("d MMM HH:mm", Locale("th", "TH"))
    .withZone(ZoneId.of("Asia/Bangkok"))

private fun formatTime(timestampMs: Long): String =
    THAI_TIME_FORMAT.format(Instant.ofEpochMilli(timestampMs))

private fun formatAmount(amount: Double): String =
    NumberFormat.getNumberInstance(Locale.US).apply {
        isGroupingUsed = true
        minimumFractionDigits = 2
        maximumFractionDigits = 2
    }.format(amount)

private fun formatCount(count: Int): String =
    NumberFormat.getIntegerInstance(Locale.US).format(count)

private val GroupShape = RoundedCornerShape(20.dp)
private val ControlShape = RoundedCornerShape(14.dp)

@Composable
fun AutoSyncScreen(
    state: AutoSyncUiState,
    /** Null while the native bottom bar is on screen, which already leads back. */
    onBack: (() -> Unit)?,
    onSelectTheme: (dark: Boolean) -> Unit,
    onOpenNotificationSettings: () -> Unit,
    onRequestPostNotification: () -> Unit,
    onToggleNotificationSync: (Boolean) -> Unit,
    onToggleWebAutoSave: (Boolean) -> Unit,
    onUpgradeGuestAccount: (username: String, password: String) -> Unit,
    onOpenLedger: () -> Unit,
    onPickFolder: () -> Unit,
    onRemoveFolder: (String) -> Unit,
    onCheckNewSlips: () -> Unit,
    onImportCurrentMonth: () -> Unit,
    onPinBudgetWidget: () -> Unit,
    onPinMonthlyWidget: () -> Unit,
    onDeleteAllData: () -> Unit,
    onLogout: () -> Unit,
    onSignIn: () -> Unit,
    onRequestIgnoreBattery: () -> Unit,
    onCheckAppUpdate: () -> Unit,
    onStartAppUpdate: () -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalDogColors.current
    var confirmDeleteAll by remember { mutableStateOf(false) }
    var upgradeDialogOpen by remember { mutableStateOf(false) }
    var upgradeUsername by remember { mutableStateOf("") }
    var upgradePassword by remember { mutableStateOf("") }
    var upgradeError by remember { mutableStateOf<String?>(null) }

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(colors.canvas)
    ) {
        TopBar(onBack = onBack)
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 32.dp),
            verticalArrangement = Arrangement.spacedBy(28.dp)
        ) {
            item { StatusPanel(state, onSignIn) }

            val missing = listOf(state.postNotificationGranted, state.batteryOptimizedIgnored).count { !it }
            if (missing > 0) {
                item {
                    SettingsGroup(title = "เปิดเพิ่มอีก $missing อย่าง") {
                        if (!state.postNotificationGranted) {
                            SettingRow(
                                icon = Icons.Outlined.NotificationsActive,
                                title = "แจ้งผลเมื่อจดเสร็จ",
                                detail = "เด้งบอกว่าจดยอดเท่าไร",
                                isWaiting = true
                            ) { RowAction("เปิด", onRequestPostNotification) }
                        }
                        if (missing == 2) GroupDivider()
                        if (!state.batteryOptimizedIgnored) {
                            SettingRow(
                                icon = Icons.Outlined.BatteryChargingFull,
                                title = "ทำงานต่อเมื่อปิดจอ",
                                detail = "กันระบบหยุดแอพตอนพักเครื่อง",
                                isWaiting = true
                            ) { RowAction("เปิด", onRequestIgnoreBattery) }
                        }
                    }
                }
            }

            item {
                SettingsGroup(title = "จดจากอะไร") {
                    BankAlertSource(state, onOpenNotificationSettings, onToggleNotificationSync)
                    GroupDivider()
                    SlipFolderSource(state, onPickFolder, onRemoveFolder, onCheckNewSlips, onImportCurrentMonth)
                    GroupDivider()
                    SettingRow(
                        icon = Icons.Outlined.AutoAwesome,
                        title = "อ่านสลิปแล้วบันทึกเลย",
                        detail = "ปิดไว้ถ้าอยากตรวจยอดเองก่อนบันทึกทุกใบ",
                        modifier = Modifier.toggleable(
                            value = state.webAutoSave,
                            role = Role.Switch,
                            onValueChange = onToggleWebAutoSave
                        )
                    ) {
                        Switch(
                            checked = state.webAutoSave,
                            onCheckedChange = null,
                            colors = SwitchDefaults.colors(
                                checkedThumbColor = Color.White,
                                checkedTrackColor = colors.accent,
                                uncheckedThumbColor = Color.White,
                                uncheckedTrackColor = colors.switchOff,
                                uncheckedBorderColor = Color.Transparent
                            )
                        )
                    }
                }
            }

            item { RecentLog(state.syncLogs, onOpenLedger) }

            item {
                SettingsGroup(title = "หน้าตา") {
                    ThemeRow(darkTheme = state.darkTheme, onSelectTheme = onSelectTheme)
                    GroupDivider()
                    SettingRow(
                        icon = Icons.Outlined.Today,
                        title = "วิดเจ็ตงบวันนี้",
                        detail = "วันนี้ใช้ได้อีกเท่าไร"
                    ) { RowAction("เพิ่ม", onPinBudgetWidget) }
                    GroupDivider()
                    SettingRow(
                        icon = Icons.Outlined.CalendarMonth,
                        title = "วิดเจ็ตสรุปเดือนนี้",
                        detail = "ยอดจ่าย รับ และเหลือ"
                    ) { RowAction("เพิ่ม", onPinMonthlyWidget) }
                }
            }

            item {
                SettingsGroup(title = "บัญชี") {
                    if (!state.signInRequired) {
                        if (!state.accountLabel.isNullOrBlank()) {
                            SettingRow(
                                icon = Icons.Outlined.AccountCircle,
                                title = state.accountLabel,
                                detail = if (state.accountProvider == "guest") {
                                    "สมุดบัญชีเฉพาะเครื่องนี้"
                                } else {
                                    "สมุดบัญชีที่กำลังซิงก์อยู่"
                                }
                            )
                            GroupDivider()
                        }
                        if (state.accountProvider == "guest") {
                            ActionRow(
                                icon = Icons.Outlined.PersonAdd,
                                label = "ตั้งชื่อผู้ใช้เพื่อซิงก์กับเครื่องอื่น",
                                color = colors.accentText,
                                onClick = {
                                    upgradeUsername = ""
                                    upgradePassword = ""
                                    upgradeError = null
                                    upgradeDialogOpen = true
                                }
                            )
                            GroupDivider()
                        }
                        ActionRow(
                            icon = Icons.AutoMirrored.Outlined.Logout,
                            label = "ออกจากระบบ",
                            color = colors.ink,
                            onClick = onLogout
                        )
                        GroupDivider()
                    }
                    ActionRow(
                        icon = Icons.Outlined.DeleteOutline,
                        label = if (state.isDeletingAll) "กำลังลบ" else "ลบข้อมูลทั้งหมด",
                        color = colors.danger,
                        enabled = !state.isDeletingAll && !state.isScanning,
                        onClick = { confirmDeleteAll = true }
                    )
                }
            }

            item {
                val update = state.availableUpdate
                SettingsGroup(title = "เวอร์ชันแอป") {
                    Column(modifier = Modifier.fillMaxWidth()) {
                        SettingRow(
                            icon = Icons.Outlined.SystemUpdate,
                            title = if (update != null) {
                                "มีเวอร์ชันใหม่ v${update.versionName}"
                            } else {
                                "DogSearch v${BuildConfig.VERSION_NAME}"
                            },
                            detail = when {
                                state.isDownloadingUpdate ->
                                    "กำลังดาวน์โหลด ${(state.updateDownloadProgress * 100).toInt()}%"
                                update != null && update.notes.isNotBlank() ->
                                    update.notes
                                update != null ->
                                    "แตะอัปเดตได้เลย ข้อมูลเดิมอยู่ครบ"
                                state.isCheckingUpdate ->
                                    "กำลังตรวจหาเวอร์ชันใหม่"
                                else ->
                                    "กดตรวจหาอัปเดตได้โดยไม่ต้องต่อสาย"
                            },
                            isWaiting = update != null
                        ) {
                            when {
                                state.isDownloadingUpdate -> Unit
                                update != null -> RowAction("อัปเดตเลย", onStartAppUpdate)
                                else -> RowAction(
                                    label = if (state.isCheckingUpdate) "กำลังเช็ก" else "เช็กอัปเดต",
                                    onClick = { if (!state.isCheckingUpdate) onCheckAppUpdate() }
                                )
                            }
                        }
                        if (state.isDownloadingUpdate) {
                            LinearProgressIndicator(
                                progress = { state.updateDownloadProgress.coerceIn(0f, 1f) },
                                color = colors.action,
                                trackColor = colors.hairline,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(start = 16.dp, end = 16.dp, bottom = 14.dp)
                                    .height(5.dp)
                                    .clip(RoundedCornerShape(999.dp))
                            )
                        }
                    }
                }
            }
        }
    }

    if (upgradeDialogOpen) {
        AlertDialog(
            onDismissRequest = { upgradeDialogOpen = false },
            containerColor = colors.surface,
            titleContentColor = colors.ink,
            textContentColor = colors.muted,
            title = { Text("ตั้งชื่อผู้ใช้เพื่อซิงก์ข้ามเครื่อง", style = MaterialTheme.typography.titleLarge) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        "รายการที่จดไว้ทั้งหมดจะอยู่ครบ และใช้ล็อกอินบนเครื่องอื่นได้ทันที",
                        fontSize = 14.sp,
                        lineHeight = 20.sp
                    )
                    OutlinedTextField(
                        value = upgradeUsername,
                        onValueChange = { upgradeUsername = it; upgradeError = null },
                        label = { Text("ชื่อผู้ใช้ (a-z, 0-9)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = upgradePassword,
                        onValueChange = { upgradePassword = it; upgradeError = null },
                        label = { Text("รหัสผ่าน (อย่างน้อย 4 ตัว)") },
                        singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                        modifier = Modifier.fillMaxWidth()
                    )
                    val err = upgradeError
                    if (err != null) {
                        Text(err, color = colors.danger, fontSize = 13.sp)
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    if (upgradeUsername.trim().length < 3 || upgradePassword.length < 4) {
                        upgradeError = "ชื่อผู้ใช้ต้องอย่างน้อย 3 ตัว และรหัสผ่านอย่างน้อย 4 ตัว"
                        return@TextButton
                    }
                    upgradeDialogOpen = false
                    onUpgradeGuestAccount(upgradeUsername.trim(), upgradePassword)
                }) { Text("บันทึกบัญชี", color = colors.accentText, fontWeight = FontWeight.SemiBold) }
            },
            dismissButton = {
                TextButton(onClick = { upgradeDialogOpen = false }) { Text("ยกเลิก", color = colors.muted) }
            }
        )
    }

    if (confirmDeleteAll) {
        AlertDialog(
            onDismissRequest = { confirmDeleteAll = false },
            containerColor = colors.surface,
            titleContentColor = colors.ink,
            textContentColor = colors.muted,
            title = { Text("ลบข้อมูลทั้งหมดไหม", style = MaterialTheme.typography.titleLarge) },
            text = {
                Text(
                    "รายการของทุกเดือนจะหายไปและกู้คืนไม่ได้ หลังจากนี้จะจดเฉพาะสลิปที่เข้ามาใหม่",
                    fontSize = 15.sp,
                    lineHeight = 23.sp
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    confirmDeleteAll = false
                    onDeleteAllData()
                }) { Text("ลบทั้งหมด", color = colors.danger, fontWeight = FontWeight.SemiBold) }
            },
            dismissButton = {
                TextButton(onClick = { confirmDeleteAll = false }) { Text("ยกเลิก", color = colors.muted) }
            }
        )
    }
}

@Composable
private fun TopBar(onBack: (() -> Unit)?) {
    val colors = LocalDogColors.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 60.dp)
            .padding(start = if (onBack != null) 6.dp else 20.dp, end = 16.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        if (onBack != null) {
            IconButton(onClick = onBack, modifier = Modifier.size(48.dp)) {
                Icon(
                    imageVector = Icons.AutoMirrored.Outlined.ArrowBack,
                    contentDescription = "กลับ",
                    tint = colors.ink
                )
            }
            Spacer(modifier = Modifier.width(4.dp))
        }
        Text(
            text = "ตั้งค่า",
            style = MaterialTheme.typography.titleLarge,
            modifier = Modifier.semantics { heading() }
        )
    }
}

/** Says in one glance whether the app is recording by itself right now. */
@Composable
private fun StatusPanel(state: AutoSyncUiState, onSignIn: () -> Unit) {
    val colors = LocalDogColors.current
    val watchesFolders = state.watchedFolders.isNotEmpty()
    val title: String
    val detail: String
    when {
        state.signInRequired -> {
            title = "เข้าสู่ระบบก่อน"
            detail = if (state.pendingUploads > 0) {
                "มี ${formatCount(state.pendingUploads)} รายการรออยู่ เข้าแล้วจะจดให้ทันที"
            } else {
                "แล้วจะจดจากสลิปและแจ้งเตือนธนาคารให้เอง"
            }
        }
        !state.readsBankAlerts && !watchesFolders -> {
            title = "ยังไม่ได้จดอัตโนมัติ"
            detail = "เปิดแจ้งเตือนธนาคารหรือเลือกโฟลเดอร์สลิปก่อน"
        }
        else -> {
            title = "กำลังจดให้อัตโนมัติ"
            detail = when {
                state.pendingUploads > 0 -> "รอส่งอีก ${formatCount(state.pendingUploads)} รายการเมื่อต่อเน็ตได้"
                state.readsBankAlerts && watchesFolders -> "จากแจ้งเตือนธนาคารและสลิปใหม่"
                watchesFolders -> "จากสลิปใหม่ในโฟลเดอร์"
                else -> "จากแจ้งเตือนธนาคาร"
            }
        }
    }

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(24.dp))
            .background(colors.hero)
    ) {
        Column(modifier = Modifier.padding(start = 20.dp, end = 112.dp, top = 20.dp, bottom = 20.dp)) {
            Text(
                text = title,
                fontSize = 20.sp,
                lineHeight = 28.sp,
                fontWeight = FontWeight.SemiBold,
                color = Color.White
            )
            Spacer(modifier = Modifier.height(2.dp))
            Text(text = detail, fontSize = 14.sp, lineHeight = 21.sp, color = colors.heroMuted)
            if (state.signInRequired) {
                Spacer(modifier = Modifier.height(14.dp))
                Button(
                    onClick = onSignIn,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = colors.action,
                        contentColor = colors.actionInk
                    ),
                    shape = ControlShape,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("เข้าสู่ระบบ", fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                }
            }
        }
        PeekingDogMascot(
            width = 80.dp,
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .padding(end = 20.dp)
        )
    }
}

@Composable
private fun BankAlertSource(
    state: AutoSyncUiState,
    onOpenNotificationSettings: () -> Unit,
    onToggleNotificationSync: (Boolean) -> Unit
) {
    val colors = LocalDogColors.current
    val detail = "แอพธนาคาร วอลเล็ต และ LINE ของธนาคาร ไม่อ่านแชตหรือรหัส OTP"
    if (state.notificationPermissionGranted) {
        SettingRow(
            icon = Icons.Outlined.AccountBalance,
            title = "แจ้งเตือนธนาคาร",
            detail = detail,
            modifier = Modifier.toggleable(
                value = state.notificationEnabled,
                role = Role.Switch,
                onValueChange = onToggleNotificationSync
            )
        ) {
            Switch(
                checked = state.notificationEnabled,
                onCheckedChange = null,
                colors = SwitchDefaults.colors(
                    checkedThumbColor = Color.White,
                    checkedTrackColor = colors.accent,
                    uncheckedThumbColor = Color.White,
                    uncheckedTrackColor = colors.switchOff,
                    uncheckedBorderColor = Color.Transparent
                )
            )
        }
    } else {
        SettingRow(icon = Icons.Outlined.AccountBalance, title = "แจ้งเตือนธนาคาร", detail = detail)
        PrimaryButton(
            label = "อนุญาตให้อ่านแจ้งเตือน",
            onClick = onOpenNotificationSettings,
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 16.dp, end = 16.dp, bottom = 16.dp)
        )
    }
}

@Composable
private fun SlipFolderSource(
    state: AutoSyncUiState,
    onPickFolder: () -> Unit,
    onRemoveFolder: (String) -> Unit,
    onCheckNewSlips: () -> Unit,
    onImportCurrentMonth: () -> Unit
) {
    val colors = LocalDogColors.current
    val hasFolders = state.watchedFolders.isNotEmpty()
    SettingRow(
        icon = Icons.Outlined.FolderOpen,
        title = "สลิปในโฟลเดอร์",
        detail = when {
            !hasFolders -> "เลือกโฟลเดอร์ที่แอพธนาคารเก็บสลิป ใบใหม่จะถูกจดเอง"
            state.lastScanMs > 0L -> "ตรวจล่าสุด ${formatTime(state.lastScanMs)}"
            else -> "จดให้เองเมื่อมีสลิปใหม่"
        }
    )

    if (!hasFolders) {
        PrimaryButton(
            label = "เลือกโฟลเดอร์",
            onClick = onPickFolder,
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 16.dp, end = 16.dp, bottom = 16.dp)
        )
        return
    }

    Column(modifier = Modifier.padding(start = 16.dp, end = 16.dp, bottom = 8.dp)) {
        for (folder in state.watchedFolders) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 8.dp)
                    .clip(ControlShape)
                    .background(colors.subtle)
                    .padding(start = 14.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = folder.displayName,
                    style = MaterialTheme.typography.bodyLarge,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f)
                )
                IconButton(
                    onClick = { onRemoveFolder(folder.uriString) },
                    modifier = Modifier.size(48.dp)
                ) {
                    Icon(
                        imageVector = Icons.Outlined.Close,
                        contentDescription = "เลิกดูโฟลเดอร์ ${folder.displayName}",
                        tint = colors.muted,
                        modifier = Modifier.size(20.dp)
                    )
                }
            }
        }

        if (state.isScanning) {
            ScanProgress(state)
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                QuietButton("เช็กรูปใหม่", onCheckNewSlips, Modifier.weight(1f))
                QuietButton("เพิ่มโฟลเดอร์", onPickFolder, Modifier.weight(1f))
            }
            TextButton(
                onClick = onImportCurrentMonth,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 4.dp)
                    .heightIn(min = 48.dp)
            ) {
                Text(
                    text = "อ่านสลิปทั้งหมดของเดือนนี้",
                    fontSize = 15.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = colors.accentText
                )
            }
        }
    }
}

@Composable
private fun ScanProgress(state: AutoSyncUiState) {
    val colors = LocalDogColors.current
    val barModifier = Modifier
        .fillMaxWidth()
        .height(8.dp)
        .clip(RoundedCornerShape(4.dp))
    Column(modifier = Modifier.padding(top = 4.dp)) {
        Text(
            text = state.scanProgressText ?: "กำลังหาสลิป",
            style = MaterialTheme.typography.bodyLarge
        )
        Spacer(modifier = Modifier.height(8.dp))
        val progress = state.scanProgress
        if (progress == null) {
            LinearProgressIndicator(color = colors.accentText, trackColor = colors.subtle, modifier = barModifier)
        } else {
            LinearProgressIndicator(
                progress = { progress },
                color = colors.accentText,
                trackColor = colors.subtle,
                modifier = barModifier
            )
        }
    }
}

@Composable
private fun RecentLog(entries: List<SyncLogEntry>, onOpenLedger: () -> Unit) {
    val colors = LocalDogColors.current
    SettingsGroup(title = "จดให้ล่าสุด") {
        if (entries.isEmpty()) {
            Text(
                text = "ยังไม่มี เมื่อมีเงินเข้าออกจะขึ้นตรงนี้",
                style = MaterialTheme.typography.bodyMedium,
                textAlign = TextAlign.Center,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 28.dp)
            )
        }
        entries.take(8).forEach { entry ->
            val isIncome = entry.type == "income"
            val isUncategorized = !isIncome && (entry.category == "ทั่วไป" || entry.category == "อื่นๆ" || entry.category.isBlank())
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable(role = Role.Button, onClick = onOpenLedger)
                    .padding(horizontal = 16.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                CategoryTile(entry.category, isIncome = isIncome, isUncategorized = isUncategorized)
                Spacer(modifier = Modifier.width(12.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = entry.note
                            .removePrefix("โอนให้ ")
                            .removePrefix("รับเงินจาก ")
                            .removePrefix("จ่ายให้ ")
                            .removePrefix("ชำระให้ ")
                            .ifBlank { entry.category },
                        style = MaterialTheme.typography.bodyLarge,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    val source = when (entry.source) {
                        "notification" -> "แจ้งเตือน"
                        "pending" -> "ส่งตามหลัง"
                        else -> "สลิป"
                    }
                    Text(
                        text = "$source · ${formatTime(entry.timestampMs)}",
                        style = MaterialTheme.typography.bodyMedium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                Spacer(modifier = Modifier.width(12.dp))
                Text(
                    text = (if (isIncome) "+" else "-") + formatAmount(entry.amount),
                    fontWeight = FontWeight.SemiBold,
                    fontSize = 16.sp,
                    color = if (isIncome) colors.income else colors.ink
                )
            }
        }
    }
}

@Composable
private fun ThemeRow(darkTheme: Boolean, onSelectTheme: (Boolean) -> Unit) {
    val colors = LocalDogColors.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(text = "สีหน้าจอ", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
        Row(
            modifier = Modifier
                .clip(ControlShape)
                .background(colors.subtle)
                .padding(4.dp)
                .selectableGroup()
        ) {
            for ((label, isDark) in listOf("สว่าง" to false, "มืด" to true)) {
                val selected = darkTheme == isDark
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .clip(RoundedCornerShape(10.dp))
                        .background(if (selected) colors.surface else Color.Transparent)
                        .selectable(selected = selected, role = Role.RadioButton) { onSelectTheme(isDark) }
                        .heightIn(min = 48.dp)
                        .padding(horizontal = 18.dp)
                ) {
                    Text(
                        text = label,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = if (selected) colors.ink else colors.muted
                    )
                }
            }
        }
    }
}

@Composable
private fun SettingsGroup(title: String, content: @Composable ColumnScope.() -> Unit) {
    val colors = LocalDogColors.current
    Column {
        Text(
            text = title,
            style = MaterialTheme.typography.titleMedium,
            modifier = Modifier
                .padding(start = 4.dp, bottom = 8.dp)
                .semantics { heading() }
        )
        Surface(shape = GroupShape, color = colors.surface, modifier = Modifier.fillMaxWidth()) {
            Column(content = content)
        }
    }
}

@Composable
private fun GroupDivider() {
    HorizontalDivider(color = LocalDogColors.current.hairline, modifier = Modifier.padding(start = 72.dp))
}

@Composable
private fun SettingRow(
    icon: ImageVector,
    title: String,
    detail: String,
    modifier: Modifier = Modifier,
    isWaiting: Boolean = false,
    trailing: (@Composable RowScope.() -> Unit)? = null
) {
    val colors = LocalDogColors.current
    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        IconTile(
            icon = icon,
            background = if (isWaiting) colors.warnTint else colors.accentTint,
            foreground = if (isWaiting) colors.warn else colors.accentInk
        )
        Spacer(modifier = Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f)) {
            Text(text = title, style = MaterialTheme.typography.bodyLarge)
            Text(text = detail, style = MaterialTheme.typography.bodyMedium)
        }
        if (trailing != null) {
            Spacer(modifier = Modifier.width(12.dp))
            trailing()
        }
    }
}

@Composable
private fun ActionRow(
    icon: ImageVector,
    label: String,
    color: Color,
    enabled: Boolean = true,
    onClick: () -> Unit
) {
    val tint = if (enabled) color else color.copy(alpha = 0.5f)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .heightIn(min = 56.dp)
            .padding(horizontal = 16.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(contentAlignment = Alignment.Center, modifier = Modifier.width(44.dp)) {
            Icon(imageVector = icon, contentDescription = null, tint = tint, modifier = Modifier.size(22.dp))
        }
        Spacer(modifier = Modifier.width(12.dp))
        Text(text = label, fontSize = 15.sp, fontWeight = FontWeight.Medium, color = tint)
    }
}

@Composable
private fun RowAction(label: String, onClick: () -> Unit) {
    val colors = LocalDogColors.current
    Button(
        onClick = onClick,
        colors = ButtonDefaults.buttonColors(containerColor = colors.subtle, contentColor = colors.ink),
        shape = ControlShape,
        contentPadding = PaddingValues(horizontal = 18.dp),
        modifier = Modifier.heightIn(min = 48.dp)
    ) {
        Text(label, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun PrimaryButton(label: String, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val colors = LocalDogColors.current
    Button(
        onClick = onClick,
        colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = Color.White),
        shape = ControlShape,
        modifier = modifier.heightIn(min = 50.dp)
    ) {
        Text(label, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun QuietButton(label: String, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val colors = LocalDogColors.current
    Button(
        onClick = onClick,
        colors = ButtonDefaults.buttonColors(containerColor = colors.subtle, contentColor = colors.ink),
        shape = ControlShape,
        contentPadding = PaddingValues(horizontal = 12.dp),
        modifier = modifier.heightIn(min = 48.dp)
    ) {
        Text(label, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
    }
}

@Composable
private fun IconTile(icon: ImageVector, background: Color, foreground: Color) {
    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .size(44.dp)
            .clip(ControlShape)
            .background(background)
    ) {
        Icon(imageVector = icon, contentDescription = null, tint = foreground, modifier = Modifier.size(22.dp))
    }
}

/** Same category colors and icon meanings as CategoryIconTile on the web. */
@Composable
private fun CategoryTile(category: String, isIncome: Boolean, isUncategorized: Boolean) {
    val colors = LocalDogColors.current
    when {
        isIncome -> when (category) {
            "เงินเดือน" -> IconTile(Icons.Outlined.Payments, colors.accentTint, colors.accentInk)
            "ฟรีแลนซ์" -> IconTile(Icons.Outlined.WorkOutline, colors.accentTint, colors.accentInk)
            "ครอบครัวโอน" -> IconTile(Icons.Outlined.Group, colors.accentTint, colors.accentInk)
            "โบนัส" -> IconTile(Icons.Outlined.CardGiftcard, colors.accentTint, colors.accentInk)
            else -> IconTile(Icons.Outlined.Wallet, colors.accentTint, colors.accentInk)
        }
        isUncategorized -> IconTile(Icons.AutoMirrored.Outlined.HelpOutline, colors.warnTint, colors.warn)
        category == "อาหาร" -> IconTile(Icons.Outlined.Restaurant, colors.foodBg, colors.foodFg)
        category == "เดินทาง" -> IconTile(Icons.Outlined.DirectionsCar, colors.travelBg, colors.travelFg)
        category == "ช้อปปิ้ง" -> IconTile(Icons.Outlined.ShoppingBag, colors.shopBg, colors.shopFg)
        category == "บิล" -> IconTile(Icons.Outlined.Receipt, colors.billBg, colors.billFg)
        category == "สุขภาพ" -> IconTile(Icons.Outlined.FavoriteBorder, colors.healthBg, colors.healthFg)
        else -> IconTile(Icons.Outlined.Sell, colors.generalBg, colors.generalFg)
    }
}
