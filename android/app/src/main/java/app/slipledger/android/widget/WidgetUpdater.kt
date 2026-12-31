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
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

/** Coordinates fetching fresh budget + monthly totals once and rendering both DogSearch widgets. */
object WidgetUpdater {

    private const val STALE_AFTER_MS = 3 * 60 * 60 * 1000L
    private const val MIN_REFRESH_INTERVAL_MS = 30_000L
    const val ACTION_REFRESH_WIDGETS = "app.slipledger.android.ACTION_REFRESH_WIDGETS"

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val refreshInFlight = AtomicBoolean(false)
    private val lastRefreshMs = AtomicLong(0L)
    private val BANGKOK_ZONE = ZoneId.of("Asia/Bangkok")
    private val TIME_FMT = DateTimeFormatter.ofPattern("HH:mm", Locale.US).withZone(BANGKOK_ZONE)
    private val THAI_SHORT_MONTHS = listOf(
        "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.",
        "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."
    )

    /** Whole amounts are shown without ".00", always with thousands commas (e.g. ฿12,500 or ฿12,500.50). */
    fun formatBaht(amount: Double, decimals: Boolean = amount % 1.0 != 0.0): String {
        val nf = NumberFormat.getNumberInstance(Locale.US).apply {
            isGroupingUsed = true
            minimumFractionDigits = if (decimals) 2 else 0
            maximumFractionDigits = if (decimals) 2 else 0
        }
        return "฿${nf.format(amount)}"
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

    /** Empty while the numbers are fresh, " (เมื่อ 09:15)" once they are a few hours old. */
    fun staleSuffix(updatedAtMs: Long?, nowMs: Long = System.currentTimeMillis()): String {
        if (updatedAtMs == null || updatedAtMs <= 0L || nowMs - updatedAtMs < STALE_AFTER_MS) return ""
        return " (เมื่อ ${TIME_FMT.format(Instant.ofEpochMilli(updatedAtMs))})"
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

    /**
     * Immediately paints cached values, then fetches fresh server summary and repaints both widgets.
     * Pass `force = false` on frequent lifecycle callbacks (like onResume) to honor the cooldown.
     */
    fun refreshAllAsync(
        context: Context,
        force: Boolean = true,
        onComplete: (() -> Unit)? = null
    ) {
        val appContext = context.applicationContext
        renderAllFromCache(appContext)
        if (!hasAnyWidgets(appContext)) {
            onComplete?.invoke()
            return
        }
        val now = System.currentTimeMillis()
        if (!force && now - lastRefreshMs.get() < MIN_REFRESH_INTERVAL_MS) {
            onComplete?.invoke()
            return
        }
        if (!refreshInFlight.compareAndSet(false, true)) {
            onComplete?.invoke()
            return
        }
        scope.launch {
            try {
                val store = SyncStore.getInstance(appContext)
                val fresh = SlipLedgerApi.fetchWidgetSummary(store)
                if (fresh != null) {
                    store.saveWidgetSummary(fresh)
                    lastRefreshMs.set(System.currentTimeMillis())
                }
                renderAllFromCache(appContext)
            } finally {
                refreshInFlight.set(false)
                onComplete?.invoke()
            }
        }
    }

    fun renderAllFromCache(context: Context) {
        val appContext = context.applicationContext
        val mgr = AppWidgetManager.getInstance(appContext)
        val store = SyncStore.getInstance(appContext)
        // After midnight the saved numbers belong to yesterday, so start the new day at zero
        val snapshot = store.getWidgetSummary()?.asOf(LocalDate.now(BANGKOK_ZONE).toString())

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
