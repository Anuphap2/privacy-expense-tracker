package app.slipledger.android.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.view.View
import android.widget.RemoteViews
import androidx.core.content.ContextCompat
import app.slipledger.android.R
import app.slipledger.android.data.WidgetSummarySnapshot
import kotlin.math.abs
import kotlin.math.roundToInt

/** Home screen widget: how much of today's budget is left. Matches the DogSearch hero card. */
class BudgetWidgetProvider : AppWidgetProvider() {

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
            val views = RemoteViews(context.packageName, R.layout.widget_daily_budget)
            views.setOnClickPendingIntent(
                R.id.widget_budget_root,
                WidgetUpdater.openAppPendingIntent(context, requestCode = 101)
            )
            views.setOnClickPendingIntent(
                R.id.widget_budget_refresh,
                WidgetUpdater.refreshBroadcastPendingIntent(
                    context,
                    BudgetWidgetProvider::class.java,
                    requestCode = 201
                )
            )

            val budget = snapshot?.dailyBudget
            val spent = snapshot?.todayExpense ?: 0.0
            val remaining = (budget ?: 0.0) - spent
            val isOver = budget != null && remaining < 0.0
            val age = WidgetUpdater.staleSuffix(snapshot?.updatedAtMs)

            val label: String
            val amount: String
            val detail: String
            when {
                snapshot == null -> {
                    label = "DogSearch"
                    amount = "งบวันนี้"
                    detail = "แตะเพื่อเข้าสู่ระบบ"
                }
                budget == null -> {
                    label = "วันนี้ใช้ไป"
                    amount = WidgetUpdater.formatBaht(spent)
                    detail = "แตะเพื่อตั้งงบต่อวัน"
                }
                else -> {
                    label = if (isOver) "วันนี้ใช้เกินไป" else "วันนี้ใช้ได้อีก"
                    amount = WidgetUpdater.formatBaht(abs(remaining))
                    detail = "ใช้ไป ${WidgetUpdater.formatBaht(spent)} · งบ ${WidgetUpdater.formatBaht(budget)}"
                }
            }
            views.setInt(
                R.id.widget_budget_root,
                "setBackgroundResource",
                if (isOver) R.drawable.widget_hero_over_bg else R.drawable.widget_hero_bg
            )
            views.setTextViewText(R.id.widget_budget_label, label + age)
            views.setInt(
                R.id.widget_budget_pill,
                "setBackgroundResource",
                if (isOver) R.drawable.widget_hero_pill_over_bg else R.drawable.widget_hero_pill_bg
            )
            if (budget != null && budget > 0.0) {
                val rawPct = (spent / budget * 100.0).roundToInt().coerceAtLeast(0)
                views.setTextViewText(
                    R.id.widget_budget_pct,
                    if (isOver) "เกิน ${rawPct - 100}%" else "ใช้แล้ว $rawPct%"
                )
                views.setTextColor(
                    R.id.widget_budget_pct,
                    ContextCompat.getColor(context, if (isOver) R.color.widget_hero_over else R.color.widget_hero_muted)
                )
                views.setViewVisibility(R.id.widget_budget_pct, View.VISIBLE)
            } else {
                views.setViewVisibility(R.id.widget_budget_pct, View.GONE)
            }
            views.setTextViewText(R.id.widget_budget_amount, amount)
            views.setTextColor(
                R.id.widget_budget_amount,
                ContextCompat.getColor(context, if (isOver) R.color.widget_hero_over else R.color.widget_on_hero)
            )
            views.setTextViewText(R.id.widget_budget_detail, detail)

            views.setViewVisibility(R.id.widget_budget_meter, if (budget == null) View.GONE else View.VISIBLE)
            views.setViewVisibility(R.id.widget_budget_meter_normal, if (isOver) View.GONE else View.VISIBLE)
            views.setViewVisibility(R.id.widget_budget_meter_over, if (isOver) View.VISIBLE else View.GONE)
            if (budget != null) {
                val percent = (spent / budget * 100.0).roundToInt().coerceIn(0, 100)
                views.setProgressBar(R.id.widget_budget_meter_normal, 100, percent, false)
            }

            views.setImageViewResource(
                R.id.widget_budget_mascot,
                when {
                    budget == null -> R.drawable.ic_shiba_peek_happy
                    remaining <= budget * 0.1 -> R.drawable.ic_shiba_peek_worried
                    spent <= budget * 0.5 -> R.drawable.ic_shiba_peek_proud
                    else -> R.drawable.ic_shiba_peek_happy
                }
            )
            manager.updateAppWidget(appWidgetId, views)
        }
    }
}
