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

    const val LINE_PACKAGE = "jp.naver.line.android"

    /** Official Thai bank, e-wallet, and credit card apps only. */
    val SUPPORTED_BANK_PACKAGES: Map<String, String> = mapOf(
        // Major Thai banks
        "ktbcs.netbank" to "Krungthai NEXT",
        "th.co.ktb.next" to "Krungthai NEXT",
        "com.kasikorn.retail.mbanking.wap" to "K PLUS",
        "com.kasikornbank.kplus.make" to "MAKE by KBank",
        "com.kbtg.make" to "MAKE by KBank",
        "com.scb.phone" to "SCB EASY",
        "com.bbl.mobilebanking" to "Bangkok Bank",
        "com.krungsri.kma" to "KMA",
        "com.krungsri.kept" to "Kept by Krungsri",
        "com.TMBTOUCH.PRODUCTION" to "ttb touch",
        "com.mobilife.gsb.mymo" to "MyMo",
        "com.gsb.mymo" to "MyMo",
        "com.baac.baacmobile" to "BAAC A-Mobile",
        "th.co.baac.amobile" to "BAAC A-Mobile",
        "com.baac.amobileplus" to "BAAC A-Mobile",
        "com.uob.mightymy" to "UOB TMRW",
        "com.uob.tmrw.th" to "UOB TMRW",
        "com.cimbthai.digital" to "CIMB Thai",
        "com.kkp.mobile" to "KKP Mobile",
        "com.dimekkp.dimeapp" to "Dime!",
        "th.co.kkpfg.dime" to "Dime!",
        "com.lhbank.lhb" to "LHB You",
        "th.co.lhbank.lhb_you" to "LHB You",
        "com.ghbank.ghball" to "GHB ALL GEN",
        "th.co.ghbank.ghballgen" to "GHB ALL GEN",
        "com.tisco.mywealth" to "TISCO",
        "com.icbc.mobile.abroadapp" to "ICBC Thai",
        "com.ibank.mobile" to "ibank",
        // Thai e-wallets, government wallet & credit card apps
        "th.co.truemoney.wallet" to "TrueMoney",
        "com.ktb.customer.qr" to "เป๋าตัง",
        "th.co.ktb.paotang" to "เป๋าตัง",
        "com.krungthai.paotang" to "เป๋าตัง",
        "com.beeasy.airpay" to "ShopeePay",
        "com.shopeepay.th" to "ShopeePay",
        "com.airpay.th" to "ShopeePay",
        "com.linecorp.linepay" to "LINE Pay",
        "com.ktc.ktcmobile" to "KTC Mobile",
        "com.krungsri.uchoose" to "UCHOOSE",
        "th.co.cardx.app" to "CardX",
        "com.aeonthailand.aeonthaimobile" to "AEON Thai"
    )

    /** Official Thai bank LINE OA titles allowed from LINE (never personal or group chats). */
    private val BANK_LINE_OA_TITLE_REGEX = Regex(
        "^(?:kbank\\s*live|scb\\s*connect|krungthai\\s*connext|line\\s*bk|bualuang|krungsri(?:\\s*simple)?|ttb\\s*connect|gsb\\s*now|baac\\s*family|truemoney|ktc|cardx|uob|cimb)(?:\\b|\\s|$)",
        RegexOption.IGNORE_CASE
    )

    private val IGNORED_NOISE_REGEX = Regex(
        "\\botp\\b|รหัสผ่าน|รหัสยืนยัน|โปรโมชั|ส่วนลด|คูปอง|สินเชื่อ|กู้เงิน|เข้าสู่ระบบ|login|verification\\s*code|แจ้งเตือนความปลอดภัย|ชวนเพื่อน|สิทธิพิเศษ|คะแนนสะสม|แลกพอยท์|ผ่อน\\s*0%|สมัครบัตร|วงเงินอนุมัติ|ครบกำหนดชำระ|แจ้งเตือนยอดชำระ|อัปเดตเวอร์ชัน",
        RegexOption.IGNORE_CASE
    )

    private val INCOME_REGEX = Regex(
        "เงินเข้า|รับเงิน|รับโอน|ได้รับ|เข้าบัญชี|เข้าพร้อมเพย์|เข้าวอลเล็ต|ฝากเงิน|ฝากเข้า|คืนเงิน|เติมเงินเข้า|cashback|credited|received|deposit|money\\s*in",
        RegexOption.IGNORE_CASE
    )

    private val EXPENSE_REGEX = Regex(
        "เงินออก|โอนเงิน|โอนออก|โอนให้|โอนสำเร็จ|ชำระเงิน|ชำระค่า|ชำระสำเร็จ|จ่ายเงิน|จ่ายค่า|จ่ายบิล|จ่ายสำเร็จ|จ่ายให้|สแกนจ่าย|หักบัญชี|ตัดบัญชี|หักเงิน|ตัดเงิน|ถอนเงิน|ถอนออก|ใช้จ่าย|รูดบัตร|ใช้บัตร|ซื้อสินค้า|payment|paid|transfer(?:red)?|debited|withdraw|spent|money\\s*out|purchase",
        RegexOption.IGNORE_CASE
    )

    private val SIGNED_PLUS_AMOUNT_REGEX = Regex("\\+\\s*(?:฿|thb)?\\s*[0-9][0-9,.]*\\s*(?:บาท|บ\\.|thb|฿)?", RegexOption.IGNORE_CASE)
    private val SIGNED_MINUS_AMOUNT_REGEX = Regex("-\\s*(?:฿|thb)?\\s*[0-9][0-9,.]*\\s*(?:บาท|บ\\.|thb|฿)", RegexOption.IGNORE_CASE)

    private val AMOUNT_WITH_CURRENCY_REGEX = Regex(
        "(?:฿|thb)\\s*[+\\-]?\\s*([0-9][0-9,.]*)|[+\\-]?\\s*([0-9]{1,3}(?:,[0-9]{3})+(?:\\.\\d{1,2})?|[0-9]+(?:\\.\\d{1,2})?)\\s*(?:บาท|บ\\.|thb|฿)",
        RegexOption.IGNORE_CASE
    )

    private val AMOUNT_AFTER_KEYWORD_REGEX = Regex(
        "(?:จำนวน(?:เงิน)?|ยอด(?:เงิน)?|เงินออก|เงินเข้า|โอนเงิน|โอนออก|รับเงิน|ได้รับ|ชำระ(?:เงิน|ค่า)?|จ่าย(?:เงิน|ค่า)?|หักบัญชี|ตัดบัญชี|รับโอน|amount)\\s*[:\\-]?\\s*[+\\-]?\\s*(?:฿|thb)?\\s*([0-9]{1,3}(?:,[0-9]{3})+(?:\\.\\d{1,2})?|[0-9]+(?:\\.\\d{1,2})?)(?![0-9A-Za-z])",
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
        return packageName != null && (
            SUPPORTED_BANK_PACKAGES.containsKey(packageName) || packageName == LINE_PACKAGE
            )
    }

    private fun resolveBankLabel(packageName: String, title: String?): String? {
        SUPPORTED_BANK_PACKAGES[packageName]?.let { return it }
        if (packageName == LINE_PACKAGE) {
            val cleanTitle = title?.trim().orEmpty()
            if (cleanTitle.isNotEmpty() && BANK_LINE_OA_TITLE_REGEX.containsMatchIn(cleanTitle)) {
                return cleanTitle.take(30)
            }
        }
        return null
    }

    fun parseNotification(
        packageName: String,
        title: String?,
        body: String?,
        postedAtMs: Long
    ): ParsedTransactionPayload? {
        val bankLabel = resolveBankLabel(packageName, title) ?: return null
        val combined = listOfNotNull(title?.trim(), body?.trim())
            .filter { it.isNotEmpty() }
            .joinToString("\n")
        if (combined.length < 6) return null

        val normalized = SlipTextParser.normalizeThaiDigits(combined)
        if (IGNORED_NOISE_REGEX.containsMatchIn(normalized)) return null

        // Strip trailing "ยอดคงเหลือ xxx.xx บาท" so balance is never mistaken for transaction amount
        val withoutBalance = BALANCE_SEGMENT_REGEX.replace(normalized, " ")

        val isIncome = INCOME_REGEX.containsMatchIn(withoutBalance) ||
            SIGNED_PLUS_AMOUNT_REGEX.containsMatchIn(withoutBalance)
        val isExpense = EXPENSE_REGEX.containsMatchIn(withoutBalance) ||
            SIGNED_MINUS_AMOUNT_REGEX.containsMatchIn(withoutBalance)
        if (!isIncome && !isExpense) return null

        // Explicit negative sign or expense keywords ("เงินออก/หักบัญชี/ตัดบัญชี/โอนออก") win over generic words
        val explicitExpense = withoutBalance.contains("เงินออก") ||
            withoutBalance.contains("หักบัญชี") ||
            withoutBalance.contains("ตัดบัญชี") ||
            withoutBalance.contains("โอนออก") ||
            SIGNED_MINUS_AMOUNT_REGEX.containsMatchIn(withoutBalance)
        val txType = if (isIncome && !explicitExpense) {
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
        // 5-second bucket deduplicates OS notification re-posts while allowing rapid consecutive transfers
        val fiveSecBucket = postedAtMs / 5_000L
        val compactBody = withoutBalance.replace(Regex("\\s+"), " ").trim().lowercase().take(80)
        val hash = SlipTextParser.sha256Hex(
            "notif:$packageName:$txType:$amountCents:$fiveSecBucket:$compactBody"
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
        // Currency-tagged amounts ("+9.99 บาท", "50 บาท", "฿120") have highest precision
        AMOUNT_WITH_CURRENCY_REGEX.find(text)?.let { m ->
            val raw = m.groupValues[1].ifEmpty { m.groupValues[2] }
            SlipTextParser.parseNumericAmount(raw)?.let { return it }
        }
        AMOUNT_AFTER_KEYWORD_REGEX.find(text)?.let { m ->
            SlipTextParser.parseNumericAmount(m.groupValues[1])?.let { return it }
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
