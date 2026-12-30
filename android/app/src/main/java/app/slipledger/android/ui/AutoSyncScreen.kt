package app.slipledger.android.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.material.icons.outlined.ChevronLeft
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.CreateNewFolder
import androidx.compose.material.icons.outlined.DarkMode
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.DirectionsCar
import androidx.compose.material.icons.outlined.FavoriteBorder
import androidx.compose.material.icons.outlined.HelpOutline
import androidx.compose.material.icons.outlined.LightMode
import androidx.compose.material.icons.outlined.NotificationsActive
import androidx.compose.material.icons.outlined.Payments
import androidx.compose.material.icons.outlined.Receipt
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.outlined.Sell
import androidx.compose.material.icons.outlined.ShoppingBag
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
import app.slipledger.android.data.SyncStore
import app.slipledger.android.data.WatchedFolderItem
import app.slipledger.android.ocr.FilenameTimestampParser
import java.text.NumberFormat
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

data class AutoSyncUiState(
    val darkTheme: Boolean,
    val notificationPermissionGranted: Boolean,
    val notificationEnabled: Boolean,
    val folderWatchEnabled: Boolean,
    val batteryOptimizedIgnored: Boolean,
    val sinceMonth: String,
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
private val THAI_MONTH_NAMES = listOf(
    "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
    "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"
)
private val THAI_SHORT_MONTHS = listOf(
    "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.",
    "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."
)

private fun formatThaiMonthFull(monthValue: String): String {
    val parts = monthValue.split("-")
    val y = parts.getOrNull(0)?.toIntOrNull() ?: return monthValue
    val m = parts.getOrNull(1)?.toIntOrNull() ?: return monthValue
    if (m !in 1..12) return monthValue
    return "${THAI_MONTH_NAMES[m - 1]} ${y + 543}"
}

private fun formatThaiMonthShort(monthValue: String): String {
    val parts = monthValue.split("-")
    val y = parts.getOrNull(0)?.toIntOrNull() ?: return monthValue
    val m = parts.getOrNull(1)?.toIntOrNull() ?: return monthValue
    if (m !in 1..12) return monthValue
    val beShort = (y + 543) % 100
    return "${THAI_SHORT_MONTHS[m - 1]} $beShort"
}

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
    onToggleNotificationSync: (Boolean) -> Unit,
    onPickFolder: () -> Unit,
    onRemoveFolder: (String) -> Unit,
    onToggleFolderWatch: (Boolean) -> Unit,
    onChangeSinceMonth: (String) -> Unit,
    onScanNow: () -> Unit,
    onRescanAll: () -> Unit,
    onDeleteAllData: () -> Unit,
    onSignIn: () -> Unit,
    onRequestIgnoreBattery: () -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalDogColors.current
    val currentMonth = SyncStore.currentBangkokMonth()
    val prevMonth = FilenameTimestampParser.shiftMonth(currentMonth, -1)
    val threeMonthsAgo = FilenameTimestampParser.shiftMonth(currentMonth, -2)
    val isAnyBackgroundActive = !state.signInRequired && (
        (state.notificationPermissionGranted && state.notificationEnabled) ||
            (state.folderWatchEnabled && state.watchedFolders.isNotEmpty())
        )
    var confirmRescan by remember { mutableStateOf(false) }
    var confirmDeleteAll by remember { mutableStateOf(false) }

    LazyColumn(
        modifier = modifier
            .fillMaxSize()
            .background(colors.canvas),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // 1. Brand header + status + Light/Dark theme toggle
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
                                    text = "DogSearch",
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
                                    "พร้อมจดให้อัตโนมัติ อ่านสลิปในเครื่อง"
                                } else if (state.signInRequired) {
                                    "หยุดพักอยู่ รอเข้าสู่ระบบ"
                                } else {
                                    "เปิดสิทธิ์ด้านล่างเพื่อให้จดให้อัตโนมัติ"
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

        // Background uploads use the web session, so nothing is saved until the user signs in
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

        // 2. Real-time Bank Notification Listener Card (Lowest battery usage)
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
                                    text = "ดักแจ้งเตือนธนาคาร",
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
                        text = "รองรับ Krungthai NEXT, K PLUS, MAKE, SCB, BBL, KMA, ttb, MyMo, TrueMoney",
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

        // 3. Background Slip Folder Watcher Card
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
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "เฝ้าโฟลเดอร์สลิปเบื้องหลัง",
                                fontSize = 15.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = colors.inkPrimary
                            )
                            Text(
                                text = "อ่าน OCR ในเครื่องเมื่อมีสลิปใหม่ลงโฟลเดอร์",
                                fontSize = 12.sp,
                                color = colors.inkSecondary
                            )
                        }
                        Switch(
                            checked = state.folderWatchEnabled,
                            onCheckedChange = onToggleFolderWatch,
                            colors = SwitchDefaults.colors(
                                checkedThumbColor = Color.White,
                                checkedTrackColor = colors.forest,
                                uncheckedThumbColor = Color.White,
                                uncheckedTrackColor = colors.borderStrong,
                                uncheckedBorderColor = Color.Transparent
                            )
                        )
                    }

                    Spacer(modifier = Modifier.height(14.dp))

                    Text(
                        text = "เริ่มอ่านสลิปตั้งแต่",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Medium,
                        color = colors.inkSecondary
                    )
                    Spacer(modifier = Modifier.height(6.dp))

                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = colors.surface,
                        border = BorderStroke(1.dp, colors.border),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 4.dp, vertical = 2.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                IconButton(
                                    onClick = {
                                        onChangeSinceMonth(
                                            FilenameTimestampParser.shiftMonth(state.sinceMonth, -1)
                                        )
                                    },
                                    modifier = Modifier.size(48.dp)
                                ) {
                                    Icon(
                                        imageVector = Icons.Outlined.ChevronLeft,
                                        contentDescription = "เดือนก่อนหน้า",
                                        tint = colors.inkSecondary
                                    )
                                }

                                Text(
                                    text = "ตั้งแต่ ${formatThaiMonthFull(state.sinceMonth)}",
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = colors.inkPrimary
                                )

                                IconButton(
                                    enabled = state.sinceMonth < currentMonth,
                                    onClick = {
                                        if (state.sinceMonth < currentMonth) {
                                            onChangeSinceMonth(
                                                FilenameTimestampParser.shiftMonth(state.sinceMonth, 1)
                                            )
                                        }
                                    },
                                    modifier = Modifier.size(48.dp)
                                ) {
                                    Icon(
                                        imageVector = Icons.Outlined.ChevronRight,
                                        contentDescription = "เดือนถัดไป",
                                        tint = if (state.sinceMonth < currentMonth) {
                                            colors.inkSecondary
                                        } else {
                                            colors.border
                                        }
                                    )
                                }
                            }

                            HorizontalDivider(color = colors.borderSubtle)

                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(6.dp),
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                listOf(
                                    "เดือนนี้" to currentMonth,
                                    "เดือนที่แล้ว" to prevMonth,
                                    "3 เดือนนี้" to threeMonthsAgo
                                ).forEach { (label, value) ->
                                    val selected = state.sinceMonth == value
                                    Box(
                                        contentAlignment = Alignment.Center,
                                        modifier = Modifier
                                            .weight(1f)
                                            .height(44.dp)
                                            .clip(RoundedCornerShape(10.dp))
                                            .background(
                                                if (selected) colors.forestTint else Color.Transparent
                                            )
                                            .clickable { onChangeSinceMonth(value) }
                                    ) {
                                        Text(
                                            text = label,
                                            fontSize = 12.sp,
                                            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                                            color = if (selected) colors.forestDark else colors.inkSecondary
                                        )
                                    }
                                }
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        text = "ข้ามรูปเก่าก่อน ${formatThaiMonthShort(state.sinceMonth)} อัตโนมัติ ไม่เปลืองแบต",
                        fontSize = 12.sp,
                        color = colors.inkSecondary
                    )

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
                                onClick = onScanNow,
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
                                    text = if (state.isScanning) "กำลังอ่าน..." else "สแกนตอนนี้",
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 13.sp
                                )
                            }
                        }
                    }

                    if (state.watchedFolders.isNotEmpty() && !state.isScanning) {
                        TextButton(
                            onClick = { confirmRescan = true },
                            modifier = Modifier.height(48.dp)
                        ) {
                            Text(
                                text = "อ่านสลิปที่เคยอ่านแล้วใหม่",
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
                        Text(
                            text = "โฟลเดอร์ที่เฝ้าดูอยู่ (${state.watchedFolders.size})",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                            color = colors.inkSecondary
                        )
                        Spacer(modifier = Modifier.height(6.dp))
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

        // 4. Battery optimization helper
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

        // 5. Recent background auto-sync log (sharp-bordered ledger)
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

        // 6. Delete all data (for testing)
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
                            text = "ล้างข้อมูลสำหรับทดสอบ",
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = colors.inkPrimary
                        )
                        Text(
                            text = "ลบรายการรับ-จ่ายทั้งหมดบนเซิร์ฟเวอร์ และล้างแคชสลิปในเครื่องนี้",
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
                            text = if (state.isDeletingAll) "กำลังลบข้อมูลทั้งหมด..." else "ลบข้อมูลทั้งหมด",
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = colors.expenseRed
                        )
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
                    "รายการรับ-จ่ายทุกเดือนบนเซิร์ฟเวอร์ รวมถึงประวัติสลิปที่เคยอ่านในเครื่องนี้จะถูกลบทั้งหมด ไม่สามารถกู้คืนได้",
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

    if (confirmRescan) {
        AlertDialog(
            onDismissRequest = { confirmRescan = false },
            containerColor = colors.surface,
            titleContentColor = colors.inkPrimary,
            textContentColor = colors.inkSecondary,
            title = { Text("อ่านสลิปใหม่ทั้งหมด?", fontSize = 16.sp, fontWeight = FontWeight.SemiBold) },
            text = {
                Text(
                    "จะอ่านสลิปตั้งแต่ ${formatThaiMonthFull(state.sinceMonth)} อีกครั้ง รอบละไม่เกิน 100 ใบ " +
                        "ใบที่บันทึกแล้วจะถูกข้าม แต่รายการที่คุณเคยลบอาจกลับมา",
                    fontSize = 14.sp,
                    lineHeight = 20.sp
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    confirmRescan = false
                    onRescanAll()
                }) { Text("อ่านใหม่", color = colors.forestText, fontWeight = FontWeight.SemiBold) }
            },
            dismissButton = {
                TextButton(onClick = { confirmRescan = false }) {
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
