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

/** Home screen widget: spent, received and balance this month with tinted stat pills. */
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

            val expense = snapshot?.monthExpense ?: 0.0
            val income = snapshot?.monthIncome ?: 0.0
            val balance = snapshot?.monthBalance ?: 0.0
            val isOver = balance < 0.0
            val showDecimals = maxOf(expense, income, abs(balance)) < 10_000.0 &&
                (expense % 1.0 != 0.0 || income % 1.0 != 0.0 || balance % 1.0 != 0.0)

            if (snapshot == null) {
                views.setTextViewText(R.id.widget_monthly_label, "DogSearch · แตะเพื่อเข้าสู่ระบบ")
                views.setTextViewText(R.id.widget_monthly_expense, "สรุปเดือนนี้")
            } else {
                val month = WidgetUpdater.formatThaiMonth(snapshot.currentMonth)
                views.setTextViewText(
                    R.id.widget_monthly_label,
                    "$month · ใช้ไป" + WidgetUpdater.staleSuffix(snapshot.updatedAtMs)
                )
                views.setTextViewText(
                    R.id.widget_monthly_expense,
                    WidgetUpdater.formatBaht(expense, decimals = showDecimals)
                )
            }
            views.setTextViewText(
                R.id.widget_monthly_income,
                WidgetUpdater.formatBaht(income, decimals = showDecimals)
            )
            views.setTextViewText(
                R.id.widget_monthly_balance_label,
                if (isOver) "เกินรายรับ" else "คงเหลือ"
            )
            views.setTextViewText(
                R.id.widget_monthly_balance,
                (if (isOver) "-" else "") + WidgetUpdater.formatBaht(abs(balance), decimals = showDecimals)
            )
            views.setTextColor(
                R.id.widget_monthly_balance,
                ContextCompat.getColor(context, if (isOver) R.color.widget_expense else R.color.widget_balance_warm)
            )
            views.setInt(
                R.id.widget_monthly_balance_box,
                "setBackgroundResource",
                if (isOver) R.drawable.widget_stat_over_bg else R.drawable.widget_stat_neutral_bg
            )
            views.setImageViewResource(
                R.id.widget_monthly_mascot,
                when {
                    isOver -> R.drawable.ic_shiba_peek_worried
                    income > 0.0 && balance >= income * 0.3 -> R.drawable.ic_shiba_peek_proud
                    else -> R.drawable.ic_shiba_peek_happy
                }
            )
            manager.updateAppWidget(appWidgetId, views)
        }
    }
}
