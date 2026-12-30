package app.slipledger.android.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.BatteryChargingFull
import androidx.compose.material.icons.outlined.CreateNewFolder
import androidx.compose.material.icons.outlined.DarkMode
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.DirectionsCar
import androidx.compose.material.icons.outlined.FavoriteBorder
import androidx.compose.material.icons.outlined.FolderOpen
import androidx.compose.material.icons.outlined.HelpOutline
import androidx.compose.material.icons.outlined.LightMode
import androidx.compose.material.icons.outlined.Logout
import androidx.compose.material.icons.outlined.NotificationsActive
import androidx.compose.material.icons.outlined.Payments
import androidx.compose.material.icons.outlined.Receipt
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.outlined.Sell
import androidx.compose.material.icons.outlined.ShoppingBag
import androidx.compose.material.icons.outlined.Widgets
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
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
    val lastScanMs: Long,
    val signInRequired: Boolean,
    val pendingUploads: Int,
    val isDeletingAll: Boolean = false
)

private val BANGKOK_ZONE = ZoneId.of("Asia/Bangkok")
private val THAI_LOCALE = Locale("th", "TH")
private val THAI_TIME_FMT = DateTimeFormatter.ofPattern("d MMM HH:mm", THAI_LOCALE).withZone(BANGKOK_ZONE)

private fun formatAmount(amount: Double): String {
    val nf = NumberFormat.getNumberInstance(Locale.US).apply {
        minimumFractionDigits = 2
        maximumFractionDigits = 2
    }
    return nf.format(amount)
}

@Composable
fun AutoSyncScreen(
    state: AutoSyncUiState,
    onToggleTheme: () -> Unit,
    onOpenNotificationSettings: () -> Unit,
    onRequestPostNotification: () -> Unit,
    onToggleNotificationSync: (Boolean) -> Unit,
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
    modifier: Modifier = Modifier
) {
    val colors = LocalDogColors.current
    val isAnyBackgroundActive = !state.signInRequired && (
        (state.notificationPermissionGranted && state.notificationEnabled) ||
            state.watchedFolders.isNotEmpty()
        )
    var confirmDeleteAll by remember { mutableStateOf(false) }

    LazyColumn(
        modifier = modifier
            .fillMaxSize()
            .background(colors.canvas),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // 1. Unified Settings Header + Light/Dark theme toggle
        item {
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = colors.surface,
                border = BorderStroke(1.dp, colors.border),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.weight(1f)
                    ) {
                        DogMascotBadge(size = 42.dp)
                        Spacer(modifier = Modifier.width(12.dp))
                        Column {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(
                                    text = "ตั้งค่า DogSearch",
                                    fontSize = 15.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = colors.inkPrimary
                                )
                                Spacer(modifier = Modifier.width(8.dp))
                                Box(
                                    modifier = Modifier
                                        .size(8.dp)
                                        .clip(CircleShape)
                                        .background(
                                            if (isAnyBackgroundActive) colors.forestText else colors.inkSecondary
                                        )
                                )
                            }
                            Text(
                                text = if (isAnyBackgroundActive) {
                                    "เฝ้าดูสลิปใหม่และแจ้งเตือนธนาคารอัตโนมัติอยู่"
                                } else if (state.signInRequired) {
                                    "หยุดพักอยู่ รอเข้าสู่ระบบ"
                                } else {
                                    "เลือกโฟลเดอร์หรือเปิดแจ้งเตือนด้านล่าง"
                                },
                                fontSize = 12.sp,
                                color = colors.inkSecondary
                            )
                        }
                    }

                    IconButton(
                        onClick = onToggleTheme,
                        modifier = Modifier.size(44.dp)
                    ) {
                        Icon(
                            imageVector = if (state.darkTheme) {
                                Icons.Outlined.LightMode
                            } else {
                                Icons.Outlined.DarkMode
                            },
                            contentDescription = if (state.darkTheme) "สลับเป็นธีมสว่าง" else "สลับเป็นธีมมืด",
                            tint = colors.inkPrimary
                        )
                    }
                }
            }
        }

        // Sign-in prompt if session missing
        if (state.signInRequired) {
            item {
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = colors.warningTint,
                    border = BorderStroke(1.dp, colors.warningBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(16.dp)) {
                        Text(
                            text = "เข้าสู่ระบบก่อนจึงจะบันทึกอัตโนมัติได้",
                            fontSize = 14.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = colors.warningAmber
                        )
                        Text(
                            text = if (state.pendingUploads > 0) {
                                "มี ${state.pendingUploads} รายการรออยู่ จะบันทึกให้ทันทีหลังเข้าสู่ระบบ"
                            } else {
                                "ใช้รหัสผ่านเดียวกับหน้าเว็บ ในแท็บรายการ"
                            },
                            fontSize = 12.sp,
                            lineHeight = 17.sp,
                            color = colors.warningAmber
                        )
                        Spacer(modifier = Modifier.height(12.dp))
                        Button(
                            onClick = onSignIn,
                            colors = ButtonDefaults.buttonColors(
                                containerColor = colors.forest,
                                contentColor = Color.White
                            ),
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(48.dp)
                        ) {
                            Text("ไปหน้าเข้าสู่ระบบ", fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                        }
                    }
                }
            }
        }

        // 2. Always-on Slip Folder Watcher (New images only)
        item {
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = colors.surface,
                border = BorderStroke(1.dp, colors.border),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.FolderOpen,
                            contentDescription = null,
                            tint = colors.forestText,
                            modifier = Modifier.size(20.dp)
                        )
                        Spacer(modifier = Modifier.width(10.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "โฟลเดอร์สลิป (สแกนอัตโนมัติตลอด)",
                                fontSize = 15.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = colors.inkPrimary
                            )
                            Text(
                                text = "อ่านเฉพาะรูปใหม่ที่เข้ามาในโฟลเดอร์เท่านั้น (ไม่อ่านรูปเก่า)",
                                fontSize = 12.sp,
                                color = colors.inkSecondary
                            )
                        }
                    }

                    if (state.watchedFolders.isNotEmpty()) {
                        Spacer(modifier = Modifier.height(10.dp))
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = colors.forestTint
                        ) {
                            Text(
                                text = "กำลังเฝ้าดูรูปใหม่อัตโนมัติอยู่ (${state.watchedFolders.size} โฟลเดอร์)",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Medium,
                                color = colors.forestDark,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                            )
                        }
                    }

                    Spacer(modifier = Modifier.height(12.dp))

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Button(
                            onClick = onPickFolder,
                            colors = ButtonDefaults.buttonColors(
                                containerColor = colors.forest,
                                contentColor = Color.White
                            ),
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier
                                .weight(1f)
                                .height(48.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.CreateNewFolder,
                                contentDescription = null,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(
                                text = "เพิ่มโฟลเดอร์",
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 13.sp,
                                maxLines = 1
                            )
                        }

                        if (state.watchedFolders.isNotEmpty()) {
                            OutlinedButton(
                                enabled = !state.isScanning,
                                onClick = onCheckNewSlips,
                                border = BorderStroke(1.dp, colors.border),
                                shape = RoundedCornerShape(12.dp),
                                colors = ButtonDefaults.outlinedButtonColors(
                                    contentColor = colors.inkPrimary
                                ),
                                modifier = Modifier.height(48.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Outlined.Refresh,
                                    contentDescription = null,
                                    modifier = Modifier.size(16.dp)
                                )
                                Spacer(modifier = Modifier.width(6.dp))
                                Text(
                                    text = if (state.isScanning) "กำลังอ่าน..." else "เช็กรูปใหม่",
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 13.sp
                                )
                            }
                        }
                    }

                    if (state.watchedFolders.isNotEmpty() && !state.isScanning) {
                        Spacer(modifier = Modifier.height(6.dp))
                        TextButton(
                            onClick = onImportCurrentMonth,
                            modifier = Modifier.height(44.dp)
                        ) {
                            Text(
                                text = "นำเข้าสลิปที่มีอยู่แล้วของเดือนนี้",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = colors.forestText
                            )
                        }
                    }

                    if (state.isScanning) {
                        Spacer(modifier = Modifier.height(10.dp))
                        LinearProgressIndicator(
                            color = colors.forestText,
                            trackColor = colors.borderSubtle,
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(4.dp)
                                .clip(RoundedCornerShape(2.dp))
                        )
                        if (!state.scanProgressText.isNullOrBlank()) {
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(
                                text = state.scanProgressText,
                                fontSize = 12.sp,
                                color = colors.forestText
                            )
                        }
                    }

                    if (state.watchedFolders.isNotEmpty()) {
                        Spacer(modifier = Modifier.height(14.dp))
                        HorizontalDivider(color = colors.borderSubtle)
                        Spacer(modifier = Modifier.height(10.dp))
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            state.watchedFolders.forEach { folder ->
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(12.dp))
                                        .background(colors.canvas)
                                        .padding(start = 12.dp, end = 4.dp, top = 4.dp, bottom = 4.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text(
                                        text = folder.displayName,
                                        fontSize = 13.sp,
                                        fontWeight = FontWeight.Medium,
                                        color = colors.inkPrimary,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f)
                                    )
                                    IconButton(
                                        onClick = { onRemoveFolder(folder.uriString) },
                                        modifier = Modifier.size(44.dp)
                                    ) {
                                        Icon(
                                            imageVector = Icons.Outlined.DeleteOutline,
                                            contentDescription = "เอาโฟลเดอร์ออก",
                                            tint = colors.expenseRed,
                                            modifier = Modifier.size(18.dp)
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // 3. Bank & Finance Notification Listener Card
        item {
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = colors.surface,
                border = BorderStroke(1.dp, colors.border),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.weight(1f)
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.NotificationsActive,
                                contentDescription = null,
                                tint = colors.forestText,
                                modifier = Modifier.size(20.dp)
                            )
                            Spacer(modifier = Modifier.width(10.dp))
                            Column {
                                Text(
                                    text = "ดักแจ้งเตือนธนาคาร & การเงิน",
                                    fontSize = 15.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = colors.inkPrimary
                                )
                                Text(
                                    text = "บันทึกทันทีตอนเงินเข้า-ออก แทบไม่กินแบต",
                                    fontSize = 12.sp,
                                    color = colors.inkSecondary
                                )
                            }
                        }

                        if (state.notificationPermissionGranted) {
                            Switch(
                                checked = state.notificationEnabled,
                                onCheckedChange = onToggleNotificationSync,
                                colors = SwitchDefaults.colors(
                                    checkedThumbColor = Color.White,
                                    checkedTrackColor = colors.forest,
                                    uncheckedThumbColor = Color.White,
                                    uncheckedTrackColor = colors.borderStrong,
                                    uncheckedBorderColor = Color.Transparent
                                )
                            )
                        }
                    }

                    Spacer(modifier = Modifier.height(10.dp))

                    Text(
                        text = "ดักเฉพาะแอพธนาคารไทย, เป๋าตัง, TrueMoney, ShopeePay, บัตรเครดิต และ LINE OA ธนาคาร (ไม่แตะแชทส่วนตัว/OTP/โปรโมชัน)",
                        fontSize = 12.sp,
                        color = colors.inkSecondary,
                        lineHeight = 17.sp
                    )

                    if (!state.notificationPermissionGranted) {
                        Spacer(modifier = Modifier.height(12.dp))
                        Button(
                            onClick = onOpenNotificationSettings,
                            colors = ButtonDefaults.buttonColors(
                                containerColor = colors.forest,
                                contentColor = Color.White
                            ),
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(48.dp)
                        ) {
                            Text(
                                text = "เปิดสิทธิ์อ่านแจ้งเตือนธนาคาร",
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 14.sp
                            )
                        }
                    } else {
                        Spacer(modifier = Modifier.height(10.dp))
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = if (state.notificationEnabled) colors.forestTint else colors.canvas
                        ) {
                            Text(
                                text = if (state.notificationEnabled) {
                                    "เปิดใช้งานอยู่ (ปิดแอพก็ยังดักได้ทันที)"
                                } else {
                                    "พักการใช้งานชั่วคราว"
                                },
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Medium,
                                color = if (state.notificationEnabled) colors.forestDark else colors.inkSecondary,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                            )
                        }
                    }
                }
            }
        }

        // 3b. Home Screen Widgets Card
        item {
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = colors.surface,
                border = BorderStroke(1.dp, colors.border),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.Widgets,
                            contentDescription = null,
                            tint = colors.forestText,
                            modifier = Modifier.size(20.dp)
                        )
                        Spacer(modifier = Modifier.width(10.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Widget หน้าจอโฮม",
                                fontSize = 15.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = colors.inkPrimary
                            )
                            Text(
                                text = "ดูเหลืองบวันนี้ และยอดรับ-จ่ายเดือนนี้ได้จากหน้าจอหลักทันที",
                                fontSize = 12.sp,
                                color = colors.inkSecondary
                            )
                        }
                    }

                    Spacer(modifier = Modifier.height(12.dp))

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        OutlinedButton(
                            onClick = onPinBudgetWidget,
                            border = BorderStroke(1.dp, colors.border),
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.outlinedButtonColors(contentColor = colors.inkPrimary),
                            modifier = Modifier
                                .weight(1f)
                                .height(46.dp)
                        ) {
                            Text(
                                text = "+ งบวันนี้",
                                fontSize = 13.sp,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1
                            )
                        }

                        OutlinedButton(
                            onClick = onPinMonthlyWidget,
                            border = BorderStroke(1.dp, colors.border),
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.outlinedButtonColors(contentColor = colors.inkPrimary),
                            modifier = Modifier
                                .weight(1f)
                                .height(46.dp)
                        ) {
                            Text(
                                text = "+ สรุปเดือนนี้",
                                fontSize = 13.sp,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1
                            )
                        }
                    }
                }
            }
        }

        // 4. App result notification permission helper (Android 13+)
        if (!state.postNotificationGranted) {
            item {
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = colors.warningTint,
                    border = BorderStroke(1.dp, colors.warningBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.weight(1f)
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.NotificationsActive,
                                contentDescription = null,
                                tint = colors.warningAmber,
                                modifier = Modifier.size(20.dp)
                            )
                            Spacer(modifier = Modifier.width(10.dp))
                            Column {
                                Text(
                                    text = "เปิดแจ้งเตือนผลจาก DogSearch",
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = colors.warningAmber
                                )
                                Text(
                                    text = "ให้แอพเด้งบอกทันทีว่าจดยอดเท่าไหร่แล้ว",
                                    fontSize = 12.sp,
                                    color = colors.warningAmber
                                )
                            }
                        }
                        Spacer(modifier = Modifier.width(8.dp))
                        OutlinedButton(
                            onClick = onRequestPostNotification,
                            border = BorderStroke(1.dp, colors.warningAmber),
                            shape = RoundedCornerShape(12.dp),
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 0.dp),
                            modifier = Modifier.height(44.dp)
                        ) {
                            Text(
                                text = "เปิด",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = colors.warningAmber
                            )
                        }
                    }
                }
            }
        }

        // 5. Battery optimization helper
        if (!state.batteryOptimizedIgnored) {
            item {
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = colors.warningTint,
                    border = BorderStroke(1.dp, colors.warningBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.weight(1f)
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.BatteryChargingFull,
                                contentDescription = null,
                                tint = colors.warningAmber,
                                modifier = Modifier.size(20.dp)
                            )
                            Spacer(modifier = Modifier.width(10.dp))
                            Column {
                                Text(
                                    text = "กันระบบปิดแอพเบื้องหลัง",
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = colors.warningAmber
                                )
                                Text(
                                    text = "อนุญาตให้จับสลิปได้แม้ปิดหน้าจอ",
                                    fontSize = 12.sp,
                                    color = colors.warningAmber
                                )
                            }
                        }
                        Spacer(modifier = Modifier.width(8.dp))
                        OutlinedButton(
                            onClick = onRequestIgnoreBattery,
                            border = BorderStroke(1.dp, colors.warningAmber),
                            shape = RoundedCornerShape(12.dp),
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 0.dp),
                            modifier = Modifier.height(44.dp)
                        ) {
                            Text(
                                text = "ตั้งค่า",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = colors.warningAmber
                            )
                        }
                    }
                }
            }
        }

        // 5. Recent background auto-sync log
        item {
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = colors.surface,
                border = BorderStroke(1.dp, colors.border),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 14.dp, vertical = 12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "บันทึกล่าสุดจากเบื้องหลัง",
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = colors.inkPrimary
                        )
                        if (state.lastScanMs > 0L) {
                            Text(
                                text = "ตรวจล่าสุด ${THAI_TIME_FMT.format(Instant.ofEpochMilli(state.lastScanMs))}",
                                fontSize = 12.sp,
                                color = colors.inkSecondary
                            )
                        }
                    }

                    HorizontalDivider(color = colors.border)

                    if (state.syncLogs.isEmpty()) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 16.dp, vertical = 24.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = "ยังไม่มีรายการที่จับได้จากเบื้องหลัง",
                                fontSize = 13.sp,
                                color = colors.inkSecondary
                            )
                        }
                    } else {
                        state.syncLogs.take(10).forEachIndexed { idx, entry ->
                            if (idx > 0) HorizontalDivider(color = colors.borderSubtle)
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 14.dp, vertical = 11.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                val uncategorized = entry.type == "expense" && entry.category == "ทั่วไป"
                                val categoryLabel = if (uncategorized) "รอจัดหมวด" else entry.category
                                CategoryTile(categoryLabel, isIncome = entry.type == "income")
                                Spacer(modifier = Modifier.width(12.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = entry.note.ifBlank { entry.category },
                                        fontSize = 13.sp,
                                        fontWeight = FontWeight.Medium,
                                        color = colors.inkPrimary,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Spacer(modifier = Modifier.height(2.dp))
                                    val sourceLabel = when (entry.source) {
                                        "notification" -> "แจ้งเตือน"
                                        "pending" -> "ส่งย้อนหลัง"
                                        else -> "สลิป"
                                    }
                                    val timeLabel = THAI_TIME_FMT.format(Instant.ofEpochMilli(entry.timestampMs))
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        Text(
                                            text = categoryLabel,
                                            fontSize = 12.sp,
                                            fontWeight = if (uncategorized) FontWeight.SemiBold else FontWeight.Normal,
                                            color = if (uncategorized) colors.warningAmber else colors.inkSecondary
                                        )
                                        Text(
                                            text = "$timeLabel ($sourceLabel)",
                                            fontSize = 12.sp,
                                            color = colors.inkSecondary,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                }
                                Spacer(modifier = Modifier.width(12.dp))
                                val prefix = if (entry.type == "income") "+" else "-"
                                Text(
                                    text = "$prefix${formatAmount(entry.amount)}",
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 14.sp,
                                    color = if (entry.type == "income") colors.incomeGreen else colors.inkPrimary
                                )
                            }
                        }
                    }
                }
            }
        }

        // 6. Data Management & Account
        item {
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = colors.surface,
                border = BorderStroke(1.dp, colors.border),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Column {
                        Text(
                            text = "ข้อมูลและบัญชี",
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = colors.inkPrimary
                        )
                        Text(
                            text = "ลบรายการทั้งหมดเพื่อเริ่มทดสอบใหม่ (ไม่ดึงสลิปเก่ากลับมา)",
                            fontSize = 12.sp,
                            color = colors.inkSecondary
                        )
                    }
                    OutlinedButton(
                        onClick = { confirmDeleteAll = true },
                        enabled = !state.isDeletingAll && !state.isScanning,
                        border = BorderStroke(1.dp, colors.expenseRed.copy(alpha = 0.5f)),
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(44.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.DeleteOutline,
                            contentDescription = null,
                            tint = colors.expenseRed,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = if (state.isDeletingAll) "กำลังลบข้อมูลทั้งหมด..." else "ลบข้อมูลทั้งหมด (สำหรับทดสอบ)",
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = colors.expenseRed
                        )
                    }

                    if (!state.signInRequired) {
                        OutlinedButton(
                            onClick = onLogout,
                            border = BorderStroke(1.dp, colors.border),
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(44.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.Logout,
                                contentDescription = null,
                                tint = colors.inkSecondary,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(
                                text = "ออกจากระบบ",
                                fontSize = 13.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = colors.inkSecondary
                            )
                        }
                    }
                }
            }
        }
    }

    if (confirmDeleteAll) {
        AlertDialog(
            onDismissRequest = { confirmDeleteAll = false },
            containerColor = colors.surface,
            titleContentColor = colors.inkPrimary,
            textContentColor = colors.inkSecondary,
            title = { Text("ลบข้อมูลทั้งหมด?", fontSize = 16.sp, fontWeight = FontWeight.SemiBold) },
            text = {
                Text(
                    "รายการรับ-จ่ายทุกเดือนบนเซิร์ฟเวอร์จะถูกลบทั้งหมด ไม่สามารถกู้คืนได้ " +
                        "และระบบจะเริ่มรอรับเฉพาะสลิปใหม่ที่เข้ามาหลังจากนี้เท่านั้น",
                    fontSize = 14.sp,
                    lineHeight = 20.sp
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    confirmDeleteAll = false
                    onDeleteAllData()
                }) { Text("ยืนยันลบทั้งหมด", color = colors.expenseRed, fontWeight = FontWeight.SemiBold) }
            },
            dismissButton = {
                TextButton(onClick = { confirmDeleteAll = false }) {
                    Text("ยกเลิก", color = colors.inkSecondary)
                }
            }
        )
    }
}

/** Same category colors and icon meanings as CategoryIconTile on the web. */
@Composable
private fun CategoryTile(category: String, isIncome: Boolean) {
    val colors = LocalDogColors.current
    val (background, foreground, icon) = when {
        isIncome -> Triple(colors.forestTint, colors.forestDark, Icons.Outlined.Payments)
        category == "อาหาร" -> Triple(colors.foodBg, colors.foodFg, Icons.Outlined.Restaurant)
        category == "เดินทาง" -> Triple(colors.travelBg, colors.travelFg, Icons.Outlined.DirectionsCar)
        category == "ช้อปปิ้ง" -> Triple(colors.shopBg, colors.shopFg, Icons.Outlined.ShoppingBag)
        category == "บิล" -> Triple(colors.billBg, colors.billFg, Icons.Outlined.Receipt)
        category == "สุขภาพ" -> Triple(colors.healthBg, colors.healthFg, Icons.Outlined.FavoriteBorder)
        category == "รอจัดหมวด" -> Triple(colors.warningTint, colors.warningAmber, Icons.Outlined.HelpOutline)
        else -> Triple(colors.generalBg, colors.generalFg, Icons.Outlined.Sell)
    }
    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .size(40.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(background)
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = foreground,
            modifier = Modifier.size(18.dp)
        )
    }
}
