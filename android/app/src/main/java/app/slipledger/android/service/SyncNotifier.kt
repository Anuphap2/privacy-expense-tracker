package app.slipledger.android.service

import android.Manifest
import android.annotation.SuppressLint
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

/**
 * Tells the user what was recorded. Each transaction keeps one notification: it appears as "saving" the
 * moment the transfer is seen and changes in place once the server answers, without alerting twice.
 */
object SyncNotifier {

    private const val ID_AUTH_REQUIRED = 1999
    private const val ID_BATCH = 1998
    private const val ID_QUEUED_BATCH = 1997
    private const val SAVING_TIMEOUT_MS = 60_000L
    private const val RECORDED_TIMEOUT_MS = 24 * 60 * 60 * 1000L
    private const val PROBLEM_TIMEOUT_MS = 7 * RECORDED_TIMEOUT_MS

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

    private fun notificationId(payload: ParsedTransactionPayload): Int =
        (payload.slipHash.hashCode() and 0x0FFFFFFF) or 0x10000000

    private fun formatAmount(amount: Double): String {
        val format = NumberFormat.getNumberInstance(Locale.US).apply {
            isGroupingUsed = true
            minimumFractionDigits = 2
            maximumFractionDigits = 2
        }
        return "฿${format.format(amount)}"
    }

    private fun formatCount(count: Int): String =
        NumberFormat.getIntegerInstance(Locale.US).format(count)

    private fun signedAmount(payload: ParsedTransactionPayload): String =
        (if (payload.type == "income") "+" else "-") + formatAmount(payload.amount)

    /** "โอนให้ ร้านกาแฟ" reads better as just the name next to an amount. */
    private fun displayName(payload: ParsedTransactionPayload): String =
        payload.note
            .removePrefix("โอนให้ ")
            .removePrefix("รับเงินจาก ")
            .removePrefix("จ่ายให้ ")
            .removePrefix("ชำระให้ ")
            .ifBlank { payload.category }

    private fun openAppIntent(context: Context): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        return PendingIntent.getActivity(context, 0, intent, flags)
    }

    private fun builder(context: Context, channel: String, title: String, body: String) =
        NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_stat_dog)
            .setColor(ContextCompat.getColor(context, R.color.brand_green))
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .setPriority(
                if (channel == SlipLedgerApp.CHANNEL_RECORDED) {
                    NotificationCompat.PRIORITY_HIGH
                } else {
                    NotificationCompat.PRIORITY_DEFAULT
                }
            )
            // Always set: it also replaces the short timeout of the "saving" notification with the same id
            .setTimeoutAfter(
                if (channel == SlipLedgerApp.CHANNEL_RECORDED) RECORDED_TIMEOUT_MS else PROBLEM_TIMEOUT_MS
            )
            .setContentIntent(openAppIntent(context))

    // Permission is checked in canPost
    @SuppressLint("MissingPermission")
    private fun post(context: Context, id: Int, builder: NotificationCompat.Builder) {
        if (!canPost(context)) return
        runCatching { NotificationManagerCompat.from(context).notify(id, builder.build()) }
    }

    fun notifySaving(context: Context, payload: ParsedTransactionPayload) {
        val notification = builder(
            context,
            SlipLedgerApp.CHANNEL_RECORDED,
            "${signedAmount(payload)} ${displayName(payload)}",
            "กำลังบันทึก"
        )
            .setProgress(0, 0, true)
            // Android may stop the app in the middle, so do not leave "saving" on screen forever
            .setTimeoutAfter(SAVING_TIMEOUT_MS)
        post(context, notificationId(payload), notification)
    }

    fun notifyRecorded(context: Context, payload: ParsedTransactionPayload, source: String) {
        val sourceLabel = when (source) {
            TransactionUploader.SOURCE_NOTIFICATION -> "จากแจ้งเตือนธนาคาร"
            TransactionUploader.SOURCE_PENDING -> "จากคิวที่ค้างไว้"
            else -> "จากสลิป"
        }
        val category = if (payload.type == "expense" && (payload.category == "ทั่วไป" || payload.category == "อื่นๆ" || payload.category.isBlank())) {
            "แตะเพื่อเลือกหมวด"
        } else {
            "หมวด${payload.category}"
        }
        val body = if (payload.type == "income") {
            "จดรายรับแล้ว $sourceLabel"
        } else {
            "จดแล้ว $sourceLabel · $category"
        }
        post(
            context,
            notificationId(payload),
            builder(
                context,
                SlipLedgerApp.CHANNEL_RECORDED,
                "${signedAmount(payload)} ${displayName(payload)}",
                body
            )
        )
    }

    /** One line for a whole batch, so importing a month of slips does not bury everything else. */
    fun notifyBatch(context: Context, payloads: List<ParsedTransactionPayload>) {
        if (payloads.isEmpty()) return
        val expense = payloads.filter { it.type != "income" }.sumOf { it.amount }
        val income = payloads.filter { it.type == "income" }.sumOf { it.amount }
        val body = listOfNotNull(
            "จ่าย ${formatAmount(expense)}".takeIf { expense > 0 },
            "รับ ${formatAmount(income)}".takeIf { income > 0 }
        ).joinToString(" ")
        post(
            context,
            ID_BATCH,
            builder(context, SlipLedgerApp.CHANNEL_RECORDED, "จดให้แล้ว ${formatCount(payloads.size)} รายการ", body)
        )
    }

    fun notifyAuthRequired(context: Context, waiting: List<ParsedTransactionPayload>) {
        val latest = waiting.lastOrNull() ?: return
        val title = if (waiting.size == 1) {
            "${signedAmount(latest)} ยังไม่ได้จด"
        } else {
            "มี ${waiting.size} รายการยังไม่ได้จด"
        }
        post(
            context,
            ID_AUTH_REQUIRED,
            builder(context, SlipLedgerApp.CHANNEL_PROBLEMS, title, "แตะเพื่อเข้าสู่ระบบ แล้วจะจดให้เอง")
        )
    }

    /** Offline: the transaction is safe in the queue and goes out by itself. */
    fun notifyQueued(context: Context, payload: ParsedTransactionPayload) {
        replaceWithProblem(context, payload, "เก็บไว้แล้ว จะจดให้เองเมื่อต่อเน็ตได้")
    }

    fun notifyQueuedBatch(context: Context, count: Int) {
        post(
            context,
            ID_QUEUED_BATCH,
            builder(
                context,
                SlipLedgerApp.CHANNEL_PROBLEMS,
                "ยังไม่ได้จด $count รายการ",
                "เก็บไว้แล้ว จะจดให้เองเมื่อต่อเน็ตได้"
            )
        )
    }

    fun notifyRejected(context: Context, payload: ParsedTransactionPayload) {
        replaceWithProblem(context, payload, "จดไม่สำเร็จ แตะเพื่อจดเองในแอพ")
    }

    private fun replaceWithProblem(context: Context, payload: ParsedTransactionPayload, body: String) {
        // A posted notification keeps its channel, so take the "saving" one away first
        cancel(context, payload)
        post(
            context,
            notificationId(payload),
            builder(
                context,
                SlipLedgerApp.CHANNEL_PROBLEMS,
                "${signedAmount(payload)} ${displayName(payload)}",
                body
            )
        )
    }

    fun cancel(context: Context, payload: ParsedTransactionPayload) {
        runCatching { NotificationManagerCompat.from(context).cancel(notificationId(payload)) }
    }

    /** The queue is empty, so nothing is waiting for a sign-in or a connection any more. */
    fun cancelWaiting(context: Context) {
        runCatching {
            val manager = NotificationManagerCompat.from(context)
            manager.cancel(ID_AUTH_REQUIRED)
            manager.cancel(ID_QUEUED_BATCH)
        }
    }
}
