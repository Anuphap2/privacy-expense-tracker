package app.slipledger.android.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import androidx.core.content.ContextCompat
import app.slipledger.android.R
import app.slipledger.android.data.WidgetSummarySnapshot
import kotlin.math.abs
import kotlin.math.roundToInt

/** Home Screen Widget #2: Cozy Shiba Monthly Expense, Income & Balance Summary (สรุปยอดเดือนนี้). */
class MonthlySummaryWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        val pending = goAsync()
        WidgetUpdater.refreshAllAsync(context) {
            pending.finish()
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        if (intent.action == WidgetUpdater.ACTION_REFRESH_WIDGETS) {
            val pending = goAsync()
            WidgetUpdater.refreshAllAsync(context) {
                pending.finish()
            }
        }
    }

    companion object {
        fun renderWidget(
            context: Context,
            manager: AppWidgetManager,
            appWidgetId: Int,
            snapshot: WidgetSummarySnapshot?
        ) {
            val views = RemoteViews(context.packageName, R.layout.widget_monthly_summary)
            views.setOnClickPendingIntent(
                R.id.widget_monthly_root,
                WidgetUpdater.openAppPendingIntent(context, requestCode = 102)
            )
            views.setOnClickPendingIntent(
                R.id.widget_monthly_refresh,
                WidgetUpdater.refreshBroadcastPendingIntent(
                    context,
                    MonthlySummaryWidgetProvider::class.java,
                    requestCode = 202
                )
            )

            if (snapshot == null) {
                views.setTextViewText(R.id.widget_monthly_header, "สรุปเดือนนี้")
                views.setTextViewText(R.id.widget_monthly_updated, "")
                views.setTextViewText(R.id.widget_monthly_expense, "฿0.00")
                views.setTextViewText(R.id.widget_monthly_caption, "แตะเพื่อเข้าสู่ระบบ DogSearch")
                views.setImageViewResource(R.id.widget_monthly_mascot, R.drawable.ic_shiba_happy)
                views.setTextViewText(R.id.widget_monthly_income, "+฿0")
                views.setTextViewText(R.id.widget_monthly_balance, "฿0")
            } else {
                val monthLabel = WidgetUpdater.formatThaiMonth(snapshot.currentMonth)
                views.setTextViewText(R.id.widget_monthly_header, "สรุป $monthLabel")
                views.setTextViewText(
                    R.id.widget_monthly_updated,
                    WidgetUpdater.formatUpdatedClock(snapshot.updatedAtMs)
                )
                views.setTextViewText(
                    R.id.widget_monthly_expense,
                    WidgetUpdater.formatBaht(snapshot.monthExpense)
                )
                views.setTextViewText(
                    R.id.widget_monthly_income,
                    "+${WidgetUpdater.formatBaht(snapshot.monthIncome, decimals = false)}"
                )

                val balance = snapshot.monthBalance
                val isOver = balance < 0.0
                val balanceText = if (isOver) {
                    "-${WidgetUpdater.formatBaht(abs(balance), decimals = false)}"
                } else {
                    WidgetUpdater.formatBaht(balance, decimals = false)
                }
                views.setTextViewText(R.id.widget_monthly_balance, balanceText)
                views.setTextColor(
                    R.id.widget_monthly_balance,
                    ContextCompat.getColor(
                        context,
                        if (isOver) R.color.widget_expense else R.color.widget_ink
                    )
                )

                val (mascotRes, caption) = when {
                    isOver -> R.drawable.ic_shiba_worried to "จ่ายเกินรายรับแล้ว ค่อยๆ ใช้นะ"
                    snapshot.monthIncome > 0.0 -> {
                        val savedPct = ((balance / snapshot.monthIncome) * 100.0).roundToInt().coerceIn(0, 100)
                        if (savedPct >= 30) {
                            R.drawable.ic_shiba_proud to "เหลือเก็บ $savedPct% เก่งมาก!"
                        } else {
                            R.drawable.ic_shiba_happy to "เหลือเก็บ $savedPct% ของรายรับ"
                        }
                    }
                    else -> R.drawable.ic_shiba_happy to "น้องหมาช่วยจดให้อัตโนมัติ"
                }
                views.setImageViewResource(R.id.widget_monthly_mascot, mascotRes)
                views.setTextViewText(R.id.widget_monthly_caption, caption)
            }

            manager.updateAppWidget(appWidgetId, views)
        }
    }
}
