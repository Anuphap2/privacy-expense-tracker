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

/** Home Screen Widget #1: Cozy Shiba Daily Budget Remaining (เหลืองบวันนี้). */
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

            if (snapshot == null) {
                views.setTextViewText(R.id.widget_budget_header, "งบวันนี้")
                views.setTextViewText(R.id.widget_budget_label, "แตะเพื่อเปิดแอพ")
                views.setTextViewText(R.id.widget_budget_amount, "฿0.00")
                views.setTextColor(
                    R.id.widget_budget_amount,
                    ContextCompat.getColor(context, R.color.widget_ink)
                )
                views.setTextViewText(R.id.widget_budget_mood_text, "เข้าสู่ระบบเพื่อซิงก์งบกับน้องหมา")
                views.setImageViewResource(R.id.widget_budget_mascot, R.drawable.ic_shiba_happy)
                views.setTextViewText(R.id.widget_budget_subtext, "แตะเพื่อตั้งงบต่อวัน")
                views.setTextViewText(R.id.widget_budget_pct, "")
                views.setTextViewText(R.id.widget_budget_updated, "")
                views.setViewVisibility(R.id.widget_budget_progress_container, View.GONE)
            } else {
                val dayLabel = WidgetUpdater.formatThaiDay(snapshot.todayDate)
                views.setTextViewText(R.id.widget_budget_header, "วันนี้ $dayLabel")
                views.setTextViewText(
                    R.id.widget_budget_updated,
                    WidgetUpdater.formatUpdatedClock(snapshot.updatedAtMs)
                )

                val budget = snapshot.dailyBudget
                val spent = snapshot.todayExpense
                if (budget != null && budget > 0.0) {
                    val remaining = budget - spent
                    val isOver = remaining < 0.0
                    val isLow = !isOver && remaining <= budget * 0.25
                    val isProud = !isOver && spent <= budget * 0.5
                    val pct = ((spent / budget) * 100.0).roundToInt()
                    val clampedPct = pct.coerceIn(0, 100)

                    views.setTextViewText(
                        R.id.widget_budget_label,
                        if (isOver) "เกินงบวันนี้" else "เหลืองบวันนี้"
                    )
                    views.setTextViewText(
                        R.id.widget_budget_amount,
                        if (isOver) "-${WidgetUpdater.formatBaht(abs(remaining))}"
                        else WidgetUpdater.formatBaht(remaining)
                    )
                    val amountColor = ContextCompat.getColor(
                        context,
                        when {
                            isOver -> R.color.widget_expense
                            isLow -> R.color.widget_warn
                            else -> R.color.widget_income
                        }
                    )
                    views.setTextColor(R.id.widget_budget_amount, amountColor)

                    val (mascotRes, moodText) = when {
                        isOver -> R.drawable.ic_shiba_worried to "เกินงบแล้ว เบามือหน่อยนะ"
                        isLow -> R.drawable.ic_shiba_worried to "งบใกล้หมดแล้วน้า"
                        isProud -> R.drawable.ic_shiba_proud to "เก่งมาก เหลืองบอีกเพียบ!"
                        else -> R.drawable.ic_shiba_happy to "ยังคุมงบได้ดีอยู่นะ"
                    }
                    views.setImageViewResource(R.id.widget_budget_mascot, mascotRes)
                    views.setTextViewText(R.id.widget_budget_mood_text, moodText)

                    views.setViewVisibility(R.id.widget_budget_progress_container, View.VISIBLE)
                    views.setViewVisibility(
                        R.id.widget_budget_progress_green,
                        if (!isOver && !isLow) View.VISIBLE else View.GONE
                    )
                    views.setViewVisibility(
                        R.id.widget_budget_progress_amber,
                        if (isLow) View.VISIBLE else View.GONE
                    )
                    views.setViewVisibility(
                        R.id.widget_budget_progress_red,
                        if (isOver) View.VISIBLE else View.GONE
                    )
                    views.setProgressBar(R.id.widget_budget_progress_green, 100, clampedPct, false)
                    views.setProgressBar(R.id.widget_budget_progress_amber, 100, clampedPct, false)
                    views.setProgressBar(R.id.widget_budget_progress_red, 100, 100, false)

                    val spentLabel = WidgetUpdater.formatBaht(spent, decimals = spent % 1.0 != 0.0)
                    val budgetLabel = WidgetUpdater.formatBaht(budget, decimals = budget % 1.0 != 0.0)
                    views.setTextViewText(
                        R.id.widget_budget_subtext,
                        "ใช้ไป $spentLabel / $budgetLabel"
                    )
                    views.setTextViewText(R.id.widget_budget_pct, "$pct%")
                    views.setTextColor(R.id.widget_budget_pct, amountColor)
                } else {
                    views.setTextViewText(R.id.widget_budget_label, "รายจ่ายวันนี้")
                    views.setTextViewText(R.id.widget_budget_amount, WidgetUpdater.formatBaht(spent))
                    views.setTextColor(
                        R.id.widget_budget_amount,
                        ContextCompat.getColor(context, R.color.widget_ink)
                    )
                    views.setImageViewResource(R.id.widget_budget_mascot, R.drawable.ic_shiba_happy)
                    views.setTextViewText(R.id.widget_budget_mood_text, "ตั้งงบต่อวันให้น้องหมาช่วยดูนะ")
                    views.setViewVisibility(R.id.widget_budget_progress_container, View.GONE)
                    views.setTextViewText(R.id.widget_budget_subtext, "แตะเพื่อตั้งงบใช้จ่ายต่อวัน")
                    views.setTextViewText(R.id.widget_budget_pct, "")
                }
            }

            manager.updateAppWidget(appWidgetId, views)
        }
    }
}
