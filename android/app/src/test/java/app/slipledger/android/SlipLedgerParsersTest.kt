package app.slipledger.android

import app.slipledger.android.ocr.FilenameTimestampParser
import app.slipledger.android.ocr.SlipTextParser
import app.slipledger.android.service.BankNotificationParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class SlipLedgerParsersTest {

    @Test
    fun parsesKrungthaiSlipWithRecipientAndIgnoresZeroFee() {
        val raw = """
            Krungthai NEXT
            โอนเงินสำเร็จ
            30 ธ.ค. 2569 - 14:30
            จาก นายอนุภาพ ทดสอบ
            ไปยัง นายสมชาย ใจดี
            จำนวนเงิน 185.50 บาท
            ค่าธรรมเนียม 0.00 บาท
        """.trimIndent()

        val parsed = SlipTextParser.parseSlipText(raw, fallbackTimestampMs = 1_700_000_000_000L)
        assertNotNull(parsed)
        assertEquals(185.50, parsed!!.amount, 0.001)
        assertEquals("expense", parsed.type)
        assertEquals("โอนให้ นายสมชาย ใจดี", parsed.note)
        assertEquals("2026-12-30T07:30:00Z", parsed.transactionDateIso)
        assertEquals(64, parsed.slipHash.length)
    }

    @Test
    fun parsesOcrDotAsCommaAndInfersFoodCategory() {
        val raw = """
            K PLUS
            ไปยัง Cafe Amazon สาขาสยาม
            จำนวน: 1.250.00 บาท
            ค่าธรรมเนียม 0.00 บาท
        """.trimIndent()

        val parsed = SlipTextParser.parseSlipText(raw, fallbackTimestampMs = 1_767_080_400_000L)
        assertNotNull(parsed)
        assertEquals(1250.0, parsed!!.amount, 0.001)
        assertEquals("อาหาร", parsed.category)
        assertEquals("โอนให้ Cafe Amazon สาขาสยาม", parsed.note)
    }

    @Test
    fun parsesThaiBankExpenseAndIncomeNotificationsAndRejectsOtp() {
        val ts = Instant.parse("2026-12-30T07:30:00Z").toEpochMilli()

        val ktbExpense = BankNotificationParser.parseNotification(
            packageName = "ktbcs.netbank",
            title = "แจ้งเตือนเงินออก",
            body = "โอนเงิน 240.00 บาท ไปยัง ร้านก๋วยเตี๋ยวเรือ ยอดคงเหลือ 12,500.00 บาท",
            postedAtMs = ts
        )
        assertNotNull(ktbExpense)
        assertEquals("expense", ktbExpense!!.type)
        assertEquals(240.0, ktbExpense.amount, 0.001)
        assertEquals("อาหาร", ktbExpense.category)
        assertEquals("โอนให้ ร้านก๋วยเตี๋ยวเรือ", ktbExpense.note)

        val kplusIncome = BankNotificationParser.parseNotification(
            packageName = "com.kasikorn.retail.mbanking.wap",
            title = "K PLUS",
            body = "เงินเข้า 5,000.00 บาท จาก นางสาวสมหญิง บัญชี xxx-x-x1234-x ยอดคงเหลือ 17,500.00 บาท",
            postedAtMs = ts
        )
        assertNotNull(kplusIncome)
        assertEquals("income", kplusIncome!!.type)
        assertEquals(5000.0, kplusIncome.amount, 0.001)
        assertEquals("รับเงินจาก นางสาวสมหญิง", kplusIncome.note)

        // Must ignore OTP / promo / unknown apps
        assertNull(
            BankNotificationParser.parseNotification(
                packageName = "ktbcs.netbank",
                title = "รหัส OTP",
                body = "รหัส OTP สำหรับโอนเงิน 1,000.00 บาท คือ 123456",
                postedAtMs = ts
            )
        )
        assertNull(
            BankNotificationParser.parseNotification(
                packageName = "com.whatsapp",
                title = "Friend",
                body = "โอนเงิน 500.00 บาท แล้วนะ",
                postedAtMs = ts
            )
        )
    }

    @Test
    fun parsesFilenameTimestampsAndBangkokStartOfMonth() {
        assertEquals(1767080400123L, FilenameTimestampParser.extractTimestampFromFilename("1767080400123.jpg"))
        assertEquals(
            Instant.parse("2026-12-30T07:30:25Z").toEpochMilli(),
            FilenameTimestampParser.extractTimestampFromFilename("KrungthaiNEXT_20261230_143025.jpg")
        )
        assertEquals(
            Instant.parse("2026-11-30T17:00:00Z").toEpochMilli(),
            FilenameTimestampParser.startOfMonthBangkokMs("2026-12")
        )
        assertEquals("2026-11", FilenameTimestampParser.shiftMonth("2026-12", -1))
        assertTrue(FilenameTimestampParser.isSupportedImageName("KTB_123.JPG"))
        assertFalse(FilenameTimestampParser.isSupportedImageName(".pending-123.jpg"))
    }

    @Test
    fun inheritsFallbackTimeWhenSlipDateHasNoClockOnSameDay() {
        val raw = """
            K PLUS
            30 ธ.ค. 2569
            ไปยัง ร้านกาแฟ
            จำนวนเงิน 85.00 บาท
        """.trimIndent()

        // Same Bangkok calendar day (2026-12-30 17:42+07:00 = 2026-12-30T10:42:00Z)
        val sameDayFallback = Instant.parse("2026-12-30T10:42:35Z").toEpochMilli()
        val parsedSameDay = SlipTextParser.parseSlipText(raw, fallbackTimestampMs = sameDayFallback)
        assertNotNull(parsedSameDay)
        assertEquals("2026-12-30T10:42:00Z", parsedSameDay!!.transactionDateIso)

        // Different day should still fall back to 12:00 Bangkok (05:00Z)
        val otherDayFallback = Instant.parse("2026-12-31T10:42:35Z").toEpochMilli()
        val parsedOtherDay = SlipTextParser.parseSlipText(raw, fallbackTimestampMs = otherDayFallback)
        assertNotNull(parsedOtherDay)
        assertEquals("2026-12-30T05:00:00Z", parsedOtherDay!!.transactionDateIso)
    }
}
