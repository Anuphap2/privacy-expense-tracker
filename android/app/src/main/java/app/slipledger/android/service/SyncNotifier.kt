package app.slipledger.android.service

import android.Manifest
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import app.slipledger.android.MainActivity
import app.slipledger.android.R
import app.slipledger.android.SlipLedgerApp
import app.slipledger.android.data.ParsedTransactionPayload
import app.slipledger.android.data.TransactionUploader
import java.text.NumberFormat
import java.util.Locale
import java.util.concurrent.atomic.AtomicInteger

/** Posts clear DogSearch status notifications whenever a slip or bank alert is recorded or needs attention. */
object SyncNotifier {

    private val idCounter = AtomicInteger(2000)

    private fun canPost(context: Context): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return false
        }
        return NotificationManagerCompat.from(context).areNotificationsEnabled()
    }

    private fun formatAmount(amount: Double): String {
        val nf = NumberFormat.getNumberInstance(Locale.US).apply {
            minimumFractionDigits = 2
            maximumFractionDigits = 2
        }
        return nf.format(amount)
    }

    private fun openAppPendingIntent(context: Context): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        return PendingIntent.getActivity(context, 0, intent, flags)
    }

    fun notifyRecorded(context: Context, payload: ParsedTransactionPayload, source: String) {
        if (!canPost(context)) return

        val amountStr = formatAmount(payload.amount)
        val title = if (payload.type == "income") {
            "จดรายรับแล้ว +$amountStr บาท"
        } else {
            "จดรายจ่ายแล้ว -$amountStr บาท"
        }
        val sourceLabel = when (source) {
            TransactionUploader.SOURCE_NOTIFICATION -> "จากแจ้งเตือน"
            TransactionUploader.SOURCE_PENDING -> "ส่งย้อนหลัง"
            else -> "จากสลิป"
        }
        val body = "${payload.note.ifBlank { payload.category }} · หมวด ${payload.category} ($sourceLabel)"

        val notification = NotificationCompat.Builder(context, SlipLedgerApp.CHANNEL_AUTO_SYNC_V2)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setContentIntent(openAppPendingIntent(context))
            .build()

        runCatching {
            NotificationManagerCompat.from(context).notify(idCounter.incrementAndGet(), notification)
        }
    }

    fun notifyAuthRequired(context: Context, amount: Double) {
        if (!canPost(context)) return

        val amountStr = formatAmount(amount)
        val title = "ยังไม่ได้จดยอด $amountStr บาท"
        val body = "แตะเพื่อเข้าสู่ระบบ DogSearch แล้วระบบจะบันทึกยอดที่ค้างไว้ให้อัตโนมัติ"

        val notification = NotificationCompat.Builder(context, SlipLedgerApp.CHANNEL_AUTO_SYNC_V2)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setContentIntent(openAppPendingIntent(context))
            .build()

        runCatching {
            NotificationManagerCompat.from(context).notify(ID_AUTH_REQUIRED, notification)
        }
    }

    fun notifyFailure(context: Context, amount: Double, retryable: Boolean, message: String) {
        if (!canPost(context)) return

        val amountStr = formatAmount(amount)
        val title = "ยังจดยอด $amountStr บาท ไม่สำเร็จ"
        val body = if (retryable) {
            "เก็บคิวไว้ส่งใหม่ให้อัตโนมัติแล้ว ($message)"
        } else {
            "แตะเพื่อตรวจสอบในแอพ ($message)"
        }

        val notification = NotificationCompat.Builder(context, SlipLedgerApp.CHANNEL_AUTO_SYNC_V2)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setContentIntent(openAppPendingIntent(context))
            .build()

        runCatching {
            NotificationManagerCompat.from(context).notify(idCounter.incrementAndGet(), notification)
        }
    }

    private const val ID_AUTH_REQUIRED = 1999
}
