package app.slipledger.android.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import app.slipledger.android.MainActivity
import app.slipledger.android.data.SlipLedgerApi
import app.slipledger.android.data.SyncStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.text.NumberFormat
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** Coordinates fetching fresh budget + monthly totals once and rendering both DogSearch widgets. */
object WidgetUpdater {

    const val ACTION_REFRESH_WIDGETS = "app.slipledger.android.ACTION_REFRESH_WIDGETS"

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val BANGKOK_ZONE = ZoneId.of("Asia/Bangkok")
    private val TIME_FMT = DateTimeFormatter.ofPattern("HH:mm", Locale.US).withZone(BANGKOK_ZONE)
    private val THAI_SHORT_MONTHS = listOf(
        "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.",
        "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."
    )

    fun formatBaht(amount: Double, decimals: Boolean = true): String {
        val nf = NumberFormat.getNumberInstance(Locale.US).apply {
            minimumFractionDigits = if (decimals) 2 else 0
            maximumFractionDigits = if (decimals) 2 else 0
        }
        return "฿${nf.format(amount)}"
    }

    fun formatThaiDay(isoDate: String): String {
        val parts = isoDate.split("-")
        if (parts.size != 3) return "วันนี้"
        val day = parts[2].toIntOrNull() ?: return "วันนี้"
        val monthIdx = (parts[1].toIntOrNull() ?: return "วันนี้") - 1
        if (monthIdx !in 0..11) return "วันนี้"
        return "$day ${THAI_SHORT_MONTHS[monthIdx]}"
    }

    fun formatThaiMonth(monthStr: String): String {
        val parts = monthStr.split("-")
        if (parts.size != 2) return "เดือนนี้"
        val year = parts[0].toIntOrNull() ?: return "เดือนนี้"
        val monthIdx = (parts[1].toIntOrNull() ?: return "เดือนนี้") - 1
        if (monthIdx !in 0..11) return "เดือนนี้"
        val beShort = (year + 543) % 100
        return "${THAI_SHORT_MONTHS[monthIdx]} $beShort"
    }

    fun formatUpdatedClock(tsMs: Long): String {
        if (tsMs <= 0L) return ""
        return TIME_FMT.format(Instant.ofEpochMilli(tsMs))
    }

    fun openAppPendingIntent(context: Context, requestCode: Int): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    fun refreshBroadcastPendingIntent(context: Context, targetClass: Class<*>, requestCode: Int): PendingIntent {
        val intent = Intent(context, targetClass).apply {
            action = ACTION_REFRESH_WIDGETS
        }
        return PendingIntent.getBroadcast(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    fun hasAnyWidgets(context: Context): Boolean {
        val mgr = AppWidgetManager.getInstance(context)
        val budgetIds = mgr.getAppWidgetIds(ComponentName(context, BudgetWidgetProvider::class.java))
        val monthlyIds = mgr.getAppWidgetIds(ComponentName(context, MonthlySummaryWidgetProvider::class.java))
        return budgetIds.isNotEmpty() || monthlyIds.isNotEmpty()
    }

    /** Immediately paints cached values, then fetches fresh server summary and repaints both widgets. */
    fun refreshAllAsync(context: Context, onComplete: (() -> Unit)? = null) {
        val appContext = context.applicationContext
        renderAllFromCache(appContext)
        if (!hasAnyWidgets(appContext)) {
            onComplete?.invoke()
            return
        }
        scope.launch {
            try {
                val store = SyncStore.getInstance(appContext)
                val fresh = SlipLedgerApi.fetchWidgetSummary(store)
                if (fresh != null) {
                    store.saveWidgetSummary(fresh)
                }
                renderAllFromCache(appContext)
            } finally {
                onComplete?.invoke()
            }
        }
    }

    fun renderAllFromCache(context: Context) {
        val appContext = context.applicationContext
        val mgr = AppWidgetManager.getInstance(appContext)
        val store = SyncStore.getInstance(appContext)
        val snapshot = store.getWidgetSummary()

        val budgetIds = mgr.getAppWidgetIds(ComponentName(appContext, BudgetWidgetProvider::class.java))
        for (id in budgetIds) {
            BudgetWidgetProvider.renderWidget(appContext, mgr, id, snapshot)
        }

        val monthlyIds = mgr.getAppWidgetIds(ComponentName(appContext, MonthlySummaryWidgetProvider::class.java))
        for (id in monthlyIds) {
            MonthlySummaryWidgetProvider.renderWidget(appContext, mgr, id, snapshot)
        }
    }
}
