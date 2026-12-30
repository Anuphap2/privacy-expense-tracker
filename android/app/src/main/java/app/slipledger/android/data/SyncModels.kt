package app.slipledger.android.data

import org.json.JSONObject

data class WatchedFolderItem(
    val uriString: String,
    val displayName: String,
    val addedAtMs: Long
)

data class SyncLogEntry(
    val id: String,
    val source: String, // "notification" | "slip"
    val type: String, // "expense" | "income"
    val amount: Double,
    val note: String,
    val category: String,
    val timestampMs: Long
)

data class ParsedTransactionPayload(
    val amount: Double,
    val type: String, // "expense" | "income"
    val category: String,
    val note: String,
    val slipHash: String,
    val transactionDateIso: String,
    val eventTimestampMs: Long
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("amount", amount)
        put("type", type)
        put("category", category)
        put("note", note)
        put("slip_hash", slipHash)
        put("transaction_date", transactionDateIso)
        put("event_ts", eventTimestampMs)
    }

    companion object {
        fun fromJson(obj: JSONObject): ParsedTransactionPayload? {
            val hash = obj.optString("slip_hash", "")
            val amount = obj.optDouble("amount", 0.0)
            if (hash.isEmpty() || amount.isNaN() || amount <= 0.0) return null
            return ParsedTransactionPayload(
                amount = amount,
                type = obj.optString("type", "expense"),
                category = obj.optString("category", "ทั่วไป"),
                note = obj.optString("note", ""),
                slipHash = hash,
                transactionDateIso = obj.optString("transaction_date", ""),
                eventTimestampMs = obj.optLong("event_ts", 0L)
            )
        }
    }
}

sealed class SyncUploadResult {
    data class Created(val id: String) : SyncUploadResult()
    data object Duplicate : SyncUploadResult()

    /** No web session, or the server rejected it. Nothing was saved; try again after signing in. */
    data object AuthRequired : SyncUploadResult()
    data class Failure(val message: String, val retryable: Boolean) : SyncUploadResult()
}

sealed class DeleteAllResult {
    data class Deleted(val count: Int) : DeleteAllResult()
    data object AuthRequired : DeleteAllResult()
    data class Failure(val message: String) : DeleteAllResult()
}

data class WidgetSummarySnapshot(
    val dailyBudget: Double?,
    val todayDate: String,
    val todayExpense: Double,
    val todayIncome: Double,
    val currentMonth: String,
    val monthExpense: Double,
    val monthIncome: Double,
    val monthBalance: Double,
    val updatedAtMs: Long
) {
    /** Totals from an earlier day or month count as zero on [today] ("2026-12-31"). */
    fun asOf(today: String): WidgetSummarySnapshot {
        val month = today.take(7)
        val sameDay = if (todayDate == today) this else copy(todayDate = today, todayExpense = 0.0, todayIncome = 0.0)
        if (currentMonth == month) return sameDay
        return sameDay.copy(currentMonth = month, monthExpense = 0.0, monthIncome = 0.0, monthBalance = 0.0)
    }

    fun toJson(): JSONObject = JSONObject().apply {
        if (dailyBudget != null) put("daily_budget", dailyBudget) else put("daily_budget", JSONObject.NULL)
        put("today_date", todayDate)
        put("today_expense", todayExpense)
        put("today_income", todayIncome)
        put("current_month", currentMonth)
        put("month_expense", monthExpense)
        put("month_income", monthIncome)
        put("month_balance", monthBalance)
        put("updated_at_ms", updatedAtMs)
    }

    companion object {
        fun fromJson(obj: JSONObject): WidgetSummarySnapshot {
            val budget = if (obj.isNull("daily_budget")) null else obj.optDouble("daily_budget").takeIf { !it.isNaN() && it > 0.0 }
            return WidgetSummarySnapshot(
                dailyBudget = budget,
                todayDate = obj.optString("today_date", ""),
                todayExpense = obj.optDouble("today_expense", 0.0),
                todayIncome = obj.optDouble("today_income", 0.0),
                currentMonth = obj.optString("current_month", ""),
                monthExpense = obj.optDouble("month_expense", 0.0),
                monthIncome = obj.optDouble("month_income", 0.0),
                monthBalance = obj.optDouble("month_balance", 0.0),
                updatedAtMs = obj.optLong("updated_at_ms", System.currentTimeMillis())
            )
        }
    }
}
