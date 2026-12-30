package app.slipledger.android.service

import app.slipledger.android.data.ParsedTransactionPayload
import app.slipledger.android.ocr.SlipTextParser
import java.time.Instant
import java.time.format.DateTimeFormatter
import kotlin.math.roundToLong

/**
 * Pure Kotlin parser for Thai bank app push notifications.
 * Strict filtering rejects OTPs, promotions, and login alerts while accurately capturing
 * both expenses and income with counterparty names and deterministic deduplication hashes.
 */
object BankNotificationParser {

    val SUPPORTED_BANK_PACKAGES: Map<String, String> = mapOf(
        "ktbcs.netbank" to "Krungthai NEXT",
        "com.kasikorn.retail.mbanking.wap" to "K PLUS",
        "com.kasikornbank.kplus.make" to "MAKE by KBank",
        "com.kbtg.make" to "MAKE by KBank",
        "com.scb.phone" to "SCB EASY",
        "com.bbl.mobilebanking" to "Bangkok Bank",
        "com.krungsri.kma" to "KMA",
        "com.TMBTOUCH.PRODUCTION" to "ttb touch",
        "com.gsb.mymo" to "MyMo",
        "th.co.truemoney.wallet" to "TrueMoney",
        "com.baac.baacmobile" to "BAAC A-Mobile",
        "com.uob.mightymy" to "UOB TMRW",
        "com.cimbthai.digital" to "CIMB Thai"
    )

    private val IGNORED_NOISE_REGEX = Regex(
        "\\botp\\b|รหัสผ่าน|รหัสยืนยัน|โปรโมชั|ส่วนลด|คูปอง|สินเชื่อ|กู้เงิน|เข้าสู่ระบบ|login|verification\\s*code|แจ้งเตือนความปลอดภัย",
        RegexOption.IGNORE_CASE
    )

    private val INCOME_REGEX = Regex(
        "เงินเข้า|รับโอน|ได้รับเงิน|เข้าบัญชี|ฝากเงิน|คืนเงิน|cashback|credited|received|deposit|money\\s*in",
        RegexOption.IGNORE_CASE
    )

    private val EXPENSE_REGEX = Regex(
        "เงินออก|โอนเงิน|ชำระเงิน|ชำระค่า|จ่ายเงิน|หักบัญชี|ถอนเงิน|ใช้จ่าย|รูดบัตร|ซื้อสินค้า|payment|paid|transfer(?:red)?|debited|withdraw|spent|money\\s*out",
        RegexOption.IGNORE_CASE
    )

    private val AMOUNT_WITH_CURRENCY_REGEX = Regex(
        "(?:฿|thb)\\s*([0-9][0-9,.]*[.,]\\d{2}|[0-9]{1,3}(?:,[0-9]{3})+)|([0-9][0-9,.]*[.,]\\d{2}|[0-9]{1,3}(?:,[0-9]{3})+)\\s*(?:บาท|thb|฿)",
        RegexOption.IGNORE_CASE
    )

    private val AMOUNT_AFTER_KEYWORD_REGEX = Regex(
        "(?:จำนวน(?:เงิน)?|ยอด(?:เงิน)?|เงินออก|เงินเข้า|โอนเงิน|ชำระ(?:เงิน)?|จ่าย(?:เงิน)?|หักบัญชี|รับโอน|amount)\\s*[:\\-]?\\s*([0-9][0-9,.]*[.,]\\d{2})",
        RegexOption.IGNORE_CASE
    )

    private val BALANCE_SEGMENT_REGEX = Regex("(?:ยอดคงเหลือ|คงเหลือ|balance)\\s*[:\\-]?\\s*(?:฿|thb)?\\s*[0-9,.]+\\s*(?:บาท|thb)?", RegexOption.IGNORE_CASE)

    private val RECIPIENT_FROM_NOTIF_REGEX = Regex(
        "(?:ไปยัง|โอนให้|ให้แก่|ชำระให้|จ่ายให้|ที่ร้าน|ร้าน|to)\\s*[:\\-]?\\s*([^\\n,.()]+)",
        RegexOption.IGNORE_CASE
    )
    private val SENDER_FROM_NOTIF_REGEX = Regex(
        "(?:จาก|โดย|from)\\s*[:\\-]?\\s*([^\\n,.()]+)",
        RegexOption.IGNORE_CASE
    )

    fun isSupportedBankPackage(packageName: String?): Boolean {
        return packageName != null && SUPPORTED_BANK_PACKAGES.containsKey(packageName)
    }

    fun parseNotification(
        packageName: String,
        title: String?,
        body: String?,
        postedAtMs: Long
    ): ParsedTransactionPayload? {
        val bankLabel = SUPPORTED_BANK_PACKAGES[packageName] ?: return null
        val combined = listOfNotNull(title?.trim(), body?.trim())
            .filter { it.isNotEmpty() }
            .joinToString("\n")
        if (combined.length < 6) return null

        val normalized = SlipTextParser.normalizeThaiDigits(combined)
        if (IGNORED_NOISE_REGEX.containsMatchIn(normalized)) return null

        // Strip trailing "ยอดคงเหลือ xxx.xx บาท" so balance is never mistaken for transaction amount
        val withoutBalance = BALANCE_SEGMENT_REGEX.replace(normalized, " ")

        val isIncome = INCOME_REGEX.containsMatchIn(withoutBalance)
        val isExpense = EXPENSE_REGEX.containsMatchIn(withoutBalance)
        if (!isIncome && !isExpense) return null

        // If both keywords appear (rare, e.g. "ได้รับเงินโอน"), income takes priority when "เงินเข้า/รับโอน/ได้รับเงิน" is present
        val txType = if (isIncome && !withoutBalance.contains("เงินออก") && !withoutBalance.contains("หักบัญชี")) {
            "income"
        } else {
            "expense"
        }

        val amount = extractNotificationAmount(withoutBalance) ?: return null

        val counterparty = extractCounterparty(withoutBalance, txType)
        val note = when {
            !counterparty.isNullOrBlank() && txType == "expense" -> "โอนให้ $counterparty"
            !counterparty.isNullOrBlank() && txType == "income" -> "รับเงินจาก $counterparty"
            txType == "income" -> "เงินเข้า ($bankLabel)"
            else -> "แจ้งเตือน $bankLabel"
        }

        val category = if (txType == "income") {
            "ทั่วไป"
        } else {
            SlipTextParser.inferCategory(withoutBalance, counterparty)
        }

        val amountCents = (amount * 100.0).roundToLong()
        val minuteBucket = postedAtMs / 60_000L
        val compactBody = withoutBalance.replace(Regex("\\s+"), " ").trim().lowercase().take(80)
        val hash = SlipTextParser.sha256Hex(
            "notif:$packageName:$txType:$amountCents:$minuteBucket:$compactBody"
        )
        val iso = DateTimeFormatter.ISO_INSTANT.format(Instant.ofEpochMilli(postedAtMs))

        return ParsedTransactionPayload(
            amount = amount,
            type = txType,
            category = category,
            note = note,
            slipHash = hash,
            transactionDateIso = iso,
            eventTimestampMs = postedAtMs
        )
    }

    private fun extractNotificationAmount(text: String): Double? {
        AMOUNT_AFTER_KEYWORD_REGEX.find(text)?.let { m ->
            SlipTextParser.parseNumericAmount(m.groupValues[1])?.let { return it }
        }
        AMOUNT_WITH_CURRENCY_REGEX.find(text)?.let { m ->
            val raw = m.groupValues[1].ifEmpty { m.groupValues[2] }
            SlipTextParser.parseNumericAmount(raw)?.let { return it }
        }
        return null
    }

    private fun extractCounterparty(text: String, txType: String): String? {
        val regex = if (txType == "income") SENDER_FROM_NOTIF_REGEX else RECIPIENT_FROM_NOTIF_REGEX
        val match = regex.find(text) ?: return null
        val cleaned = match.groupValues[1]
            .replace(Regex("(?:บัญชี|บช\\.?|เลขที่|เมื่อ|เวลา|จำนวน).*$", RegexOption.IGNORE_CASE), "")
            .replace(Regex("[xX\\-*]{2,}\\d*"), "")
            .replace(Regex("\\s{2,}"), " ")
            .trim()
            .trim(':', '-', '.', ' ')
        if (cleaned.length < 2 || cleaned.length > 50) return null
        if (cleaned.count { it.isDigit() } > cleaned.length / 2) return null
        return cleaned
    }
}
