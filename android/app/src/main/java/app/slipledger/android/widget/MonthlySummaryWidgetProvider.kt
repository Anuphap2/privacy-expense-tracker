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

/** Home Screen Widget #2: Monthly Spending, Income & Balance Summary (สรุปยอดเดือนนี้). */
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
                views.setTextViewText(R.id.widget_monthly_header, "DogSearch · สรุปเดือนนี้")
                views.setTextViewText(R.id.widget_monthly_expense, "฿0.00")
                views.setTextViewText(R.id.widget_monthly_income, "+฿0")
                views.setTextViewText(R.id.widget_monthly_balance, "฿0")
            } else {
                val monthLabel = WidgetUpdater.formatThaiMonth(snapshot.currentMonth)
                val clock = WidgetUpdater.formatUpdatedClock(snapshot.updatedAtMs)
                val header = if (clock.isNotEmpty()) {
                    "DogSearch · $monthLabel ($clock)"
                } else {
                    "DogSearch · $monthLabel"
                }
                views.setTextViewText(R.id.widget_monthly_header, header)
                views.setTextViewText(
                    R.id.widget_monthly_expense,
                    WidgetUpdater.formatBaht(snapshot.monthExpense)
                )
                views.setTextViewText(
                    R.id.widget_monthly_income,
                    "+${WidgetUpdater.formatBaht(snapshot.monthIncome, decimals = false)}"
                )

                val balance = snapshot.monthBalance
                val balanceText = if (balance < 0.0) {
                    "-${WidgetUpdater.formatBaht(abs(balance), decimals = false)}"
                } else {
                    WidgetUpdater.formatBaht(balance, decimals = false)
                }
                views.setTextViewText(R.id.widget_monthly_balance, balanceText)
                views.setTextColor(
                    R.id.widget_monthly_balance,
                    ContextCompat.getColor(
                        context,
                        if (balance < 0.0) R.color.widget_expense else R.color.widget_ink
                    )
                )
            }

            manager.updateAppWidget(appWidgetId, views)
        }
    }
}
