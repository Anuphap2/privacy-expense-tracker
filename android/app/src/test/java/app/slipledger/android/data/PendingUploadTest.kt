package app.slipledger.android.data

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PendingUploadTest {

    @Test
    fun picksOnlyTheSessionCookie() {
        assertEquals(
            "expense_session=abc.def",
            SlipLedgerApi.findSessionCookie("theme=dark; expense_session=abc.def; other=1")
        )
        assertNull(SlipLedgerApi.findSessionCookie("theme=dark"))
        assertNull(SlipLedgerApi.findSessionCookie("expense_session="))
        assertNull(SlipLedgerApi.findSessionCookie(null))
    }

    @Test
    fun queuedTransactionSurvivesStorage() {
        val payload = ParsedTransactionPayload(
            amount = 185.5,
            type = "expense",
            category = "อาหาร",
            note = "โอนให้ ร้านทดสอบ",
            slipHash = "a".repeat(64),
            transactionDateIso = "2026-12-30T07:30:00Z",
            eventTimestampMs = 1_798_615_800_000L
        )
        val restored = ParsedTransactionPayload.fromJson(JSONObject(payload.toJson().toString()))
        assertEquals(payload, restored)
        assertNull(ParsedTransactionPayload.fromJson(JSONObject("{}")))
    }

    @Test
    fun widgetSummarySnapshotRoundTripsJson() {
        val snap = WidgetSummarySnapshot(
            dailyBudget = 300.0,
            todayDate = "2026-12-30",
            todayExpense = 120.5,
            todayIncome = 500.0,
            currentMonth = "2026-12",
            monthExpense = 4250.0,
            monthIncome = 15000.0,
            monthBalance = 10750.0,
            updatedAtMs = 1_798_615_800_000L
        )
        val restored = WidgetSummarySnapshot.fromJson(JSONObject(snap.toJson().toString()))
        assertEquals(snap, restored)
    }

    @Test
    fun widgetTotalsStartAgainOnANewDayAndMonth() {
        val snap = WidgetSummarySnapshot(
            dailyBudget = 300.0,
            todayDate = "2026-12-30",
            todayExpense = 120.5,
            todayIncome = 0.0,
            currentMonth = "2026-12",
            monthExpense = 4250.0,
            monthIncome = 15000.0,
            monthBalance = 10750.0,
            updatedAtMs = 1_798_615_800_000L
        )
        assertEquals(snap, snap.asOf("2026-12-30"))

        val nextDay = snap.asOf("2026-12-31")
        assertEquals(0.0, nextDay.todayExpense, 0.0)
        assertEquals(4250.0, nextDay.monthExpense, 0.0)
        assertEquals(300.0, nextDay.dailyBudget!!, 0.0)

        val nextMonth = snap.asOf("2027-01-01")
        assertEquals("2027-01", nextMonth.currentMonth)
        assertEquals(0.0, nextMonth.monthExpense, 0.0)
    }
}
