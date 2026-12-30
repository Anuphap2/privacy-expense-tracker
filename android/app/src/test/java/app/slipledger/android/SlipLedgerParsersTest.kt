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

    @Test
    fun parsesThaiBankLineOaAndWalletsWhileRejectingPersonalLineChatsAndPromos() {
        val ts = Instant.parse("2026-12-30T07:30:00Z").toEpochMilli()

        val scbLineOa = BankNotificationParser.parseNotification(
            packageName = BankNotificationParser.LINE_PACKAGE,
            title = "SCB Connect",
            body = "เงินออก 350.00 บาท จากบัญชี x1234 ไปยัง ร้านอาหาร ยอดคงเหลือ 9,000.00 บาท",
            postedAtMs = ts
        )
        assertNotNull(scbLineOa)
        assertEquals("expense", scbLineOa!!.type)
        assertEquals(350.0, scbLineOa.amount, 0.001)

        val paotang = BankNotificationParser.parseNotification(
            packageName = "th.co.ktb.paotang",
            title = "เป๋าตัง",
            body = "ชำระเงิน 65.00 บาท ที่ร้าน กาแฟสด",
            postedAtMs = ts
        )
        assertNotNull(paotang)
        assertEquals(65.0, paotang!!.amount, 0.001)

        // Personal LINE chat mentioning money transfer MUST be ignored
        assertNull(
            BankNotificationParser.parseNotification(
                packageName = BankNotificationParser.LINE_PACKAGE,
                title = "เพื่อนสนิท",
                body = "โอนเงิน 500.00 บาท ไปยัง นายสมชาย แล้วนะ",
                postedAtMs = ts
            )
        )

        // Credit card / bank bill reminder or promo MUST be ignored
        assertNull(
            BankNotificationParser.parseNotification(
                packageName = "com.ktc.ktcmobile",
                title = "KTC Mobile",
                body = "แจ้งเตือนยอดชำระ 2,500.00 บาท ครบกำหนดชำระวันที่ 5 ม.ค.",
                postedAtMs = ts
            )
        )
    }

    @Test
    fun parsesRealKrungthaiNextPromptPayIncomeAndRealPhoneBankPackages() {
        val ts = Instant.parse("2026-12-30T10:50:20Z").toEpochMilli()

        // Exact real-world Krungthai NEXT notification captured from device
        val ktbPromptPay = BankNotificationParser.parseNotification(
            packageName = "ktbcs.netbank",
            title = "รับเงินสำเร็จ",
            body = "ได้รับ +9.99 บาท เข้าพร้อมเพย์ จากบัญชี กสิกรไทย XXX-X-XX682-1",
            postedAtMs = ts
        )
        assertNotNull(ktbPromptPay)
        assertEquals("income", ktbPromptPay!!.type)
        assertEquals(9.99, ktbPromptPay.amount, 0.001)

        // Real GSB MyMo, Dime!, ShopeePay packages and integer baht amounts
        val mymo = BankNotificationParser.parseNotification(
            packageName = "com.mobilife.gsb.mymo",
            title = "MyMo",
            body = "โอนเงิน 50 บาท สำเร็จ",
            postedAtMs = ts
        )
        assertNotNull(mymo)
        assertEquals("expense", mymo!!.type)
        assertEquals(50.0, mymo.amount, 0.001)

        val dime = BankNotificationParser.parseNotification(
            packageName = "com.dimekkp.dimeapp",
            title = "Dime!",
            body = "เงินเข้า +120 บาท จากพร้อมเพย์",
            postedAtMs = ts
        )
        assertNotNull(dime)
        assertEquals("income", dime!!.type)
        assertEquals(120.0, dime.amount, 0.001)

        val shopeepay = BankNotificationParser.parseNotification(
            packageName = "com.beeasy.airpay",
            title = "ShopeePay",
            body = "ชำระเงิน 75 บาท สำเร็จ",
            postedAtMs = ts
        )
        assertNotNull(shopeepay)
        assertEquals("expense", shopeepay!!.type)
        assertEquals(75.0, shopeepay.amount, 0.001)

        // Rapid consecutive transfers of the exact same amount 10s apart MUST produce distinct hashes
        val secondTransfer = BankNotificationParser.parseNotification(
            packageName = "ktbcs.netbank",
            title = "รับเงินสำเร็จ",
            body = "ได้รับ +9.99 บาท เข้าพร้อมเพย์ จากบัญชี กสิกรไทย XXX-X-XX682-1",
            postedAtMs = ts + 10_000L
        )
        assertNotNull(secondTransfer)
        assertFalse(ktbPromptPay.slipHash == secondTransfer!!.slipHash)
    }

    @Test
    fun recoversTheMonthWhenOcrGarblesIt() {
        val savedAt = Instant.parse("2026-12-28T17:05:00Z").toEpochMilli()
        fun dateOf(line: String, savedMs: Long = savedAt): String =
            Instant.ofEpochMilli(SlipTextParser.extractTransactionTimestampMs(line, savedMs)).toString()

        assertEquals("2026-12-28T16:59:00Z", dateOf("28 5.A. 69 23:59 น."))
        assertEquals("2026-12-21T02:15:00Z", dateOf("21 5ธ.ค. 69 09:15 น."))
        // Saved on 1 December, so this is day 1 with "ธ" read as a 5, not the 15th
        val firstOfDecember = Instant.parse("2026-12-01T02:00:00Z").toEpochMilli()
        assertEquals("2026-12-01T01:30:00Z", dateOf("15.ค. 69 08:30 น.", firstOfDecember))
        assertEquals("2026-11-03T05:20:00Z", dateOf("3 w.ย. 69 12:20 น."))
        // Nothing but the day to go on, and the picture was saved long after it: keep the saved time
        assertEquals("2026-12-28T17:05:00Z", dateOf("3 ?x? 69 12:20 น."))
    }

    @Test
    fun readsRecipientAndAmountFromMessyOcr() {
        val raw = """
            ไปยัง
            aw
            UDA. ซีฟี ออลล์
            xxx-x-x1234-x
            จํานวน:
            1,250.00 บาท
        """.trimIndent()
        assertEquals("บจก. ซีพี ออลล์", SlipTextParser.extractRecipientName(raw))
        assertEquals(1250.0, SlipTextParser.extractAmount(raw)!!, 0.001)
        assertEquals("Tops Daily", SlipTextParser.extractRecipientName("ไปยัง Tops Daily"))
        assertEquals("ร้านน้ำชา", SlipTextParser.normalizeOcrText("ร้านนํ้าชา"))
        assertTrue(SlipTextParser.looksLikeSlip("จํานวน 50"))
        assertFalse(SlipTextParser.looksLikeSlip("IMG holiday beach"))
    }
}
