package app.slipledger.android.ocr

import app.slipledger.android.data.ParsedTransactionPayload
import java.security.MessageDigest
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import kotlin.math.abs
import kotlin.math.roundToLong

/**
 * Pure Kotlin parser for Thai bank slip OCR text (K PLUS, Krungthai NEXT, SCB, BBL, KMA, ttb, TrueMoney).
 * Follows the TypeScript web parser (src/lib/slipParser.ts), so phone and web read a slip the same way.
 */
object SlipTextParser {

    private val BANGKOK_OFFSET = ZoneOffset.ofHours(7)

    private val THAI_MONTHS = mapOf(
        "ม.ค." to 1, "มค" to 1, "มกราคม" to 1,
        "ก.พ." to 2, "กพ" to 2, "กุมภาพันธ์" to 2,
        "มี.ค." to 3, "มีค" to 3, "มีนาคม" to 3,
        "เม.ย." to 4, "เมย" to 4, "เมษายน" to 4,
        "พ.ค." to 5, "พค" to 5, "พฤษภาคม" to 5,
        "มิ.ย." to 6, "มิย" to 6, "มิถุนายน" to 6,
        "ก.ค." to 7, "กค" to 7, "กรกฎาคม" to 7,
        "ส.ค." to 8, "สค" to 8, "สิงหาคม" to 8,
        "ก.ย." to 9, "กย" to 9, "กันยายน" to 9,
        "ต.ค." to 10, "ตค" to 10, "ตุลาคม" to 10,
        "พ.ย." to 11, "พย" to 11, "พฤศจิกายน" to 11,
        "ธ.ค." to 12, "ธค" to 12, "ธันวาคม" to 12
    )

    private val ENG_MONTHS = mapOf(
        "jan" to 1, "january" to 1,
        "feb" to 2, "february" to 2,
        "mar" to 3, "march" to 3,
        "apr" to 4, "april" to 4,
        "may" to 5,
        "jun" to 6, "june" to 6,
        "jul" to 7, "july" to 7,
        "aug" to 8, "august" to 8,
        "sep" to 9, "sept" to 9, "september" to 9,
        "oct" to 10, "october" to 10,
        "nov" to 11, "november" to 11,
        "dec" to 12, "december" to 12
    )

    private val BANK_PATTERNS = listOf(
        Regex("กสิกร|kasikorn|k\\s*\\+|k\\s*plus|make\\s*by\\s*kbank", RegexOption.IGNORE_CASE) to "K PLUS",
        Regex("ไทยพาณิชย์|scb\\s*easy|\\bscb\\b", RegexOption.IGNORE_CASE) to "SCB",
        Regex("กรุงไทย|krungthai|ktb\\s*next", RegexOption.IGNORE_CASE) to "Krungthai NEXT",
        Regex("กรุงเทพ|bangkok\\s*bank|bualuang|\\bbbl\\b", RegexOption.IGNORE_CASE) to "Bangkok Bank",
        Regex("กรุงศรี|krungsri|\\bkma\\b", RegexOption.IGNORE_CASE) to "Krungsri",
        Regex("ทหารไทย|ธนชาต|ttb\\s*touch|\\bttb\\b", RegexOption.IGNORE_CASE) to "ttb",
        Regex("ออมสิน|mymo|\\bgsb\\b", RegexOption.IGNORE_CASE) to "GSB",
        Regex("truemoney|ทรูมันนี่", RegexOption.IGNORE_CASE) to "TrueMoney"
    )

    private val AMOUNT_CONTEXT_REGEX = Regex(
        "(?:จำนวน(?:เงิน)?|ยอด(?:เงิน|โอน|ชำระ)?|amount|total)\\s*[:\\-]?\\s*(?:฿|thb|บาท)?\\s*([0-9][0-9,.\\s]*[.,]\\d{2}|[0-9]{1,3}(?:,[0-9]{3})+)",
        RegexOption.IGNORE_CASE
    )
    private val AMOUNT_LABEL_ONLY_REGEX = Regex(
        "(?:จำนวน(?:เงิน)?|ยอด(?:เงิน|โอน|ชำระ)?|amount)\\s*[:.\\-]?$",
        RegexOption.IGNORE_CASE
    )
    private val AMOUNT_CURRENCY_REGEX = Regex(
        "(?:฿|thb)\\s*([0-9][0-9,.]*[.,]\\d{2})|([0-9][0-9,.]*[.,]\\d{2})\\s*(?:บาท|thb|฿)",
        RegexOption.IGNORE_CASE
    )
    private val ANY_DECIMAL_REGEX = Regex("(?<!\\d)([0-9]{1,3}(?:[,.][0-9]{3})*[.,]\\d{2}|[0-9]+[.,]\\d{2})(?!\\d)")
    private val FEE_LINE_REGEX = Regex("ค่าธรรมเนียม|\\bfee\\b", RegexOption.IGNORE_CASE)
    private val BALANCE_LINE_REGEX = Regex("คงเหลือ|balance", RegexOption.IGNORE_CASE)

    private val RECIPIENT_INLINE_REGEX = Regex(
        "(?:ไปยัง|ผู้รับ(?:โอน|เงิน)?|โอน(?:เงิน)?(?:ไปยัง|ไปให้|ให้|ถึง)|ชำระให้|จ่ายให้|to\\s*[:\\-])\\s*[:\\-]?\\s*(.+)",
        RegexOption.IGNORE_CASE
    )
    private val RECIPIENT_LABEL_ONLY_REGEX = Regex(
        "^(?:ไปยัง|ผู้รับ(?:โอน|เงิน)?|โอนไปยัง|ถึง|to)\\s*[:\\-]?$",
        RegexOption.IGNORE_CASE
    )
    private val HONORIFIC_NAME_REGEX = Regex(
        "^(?:นาย|นางสาว|นาง|น\\.ส\\.|ด\\.ช\\.|ด\\.ญ\\.|บจก\\.?|บริษัท|ร้าน|หจก\\.?|mr\\.?|mrs\\.?|ms\\.?|miss)\\s+.+",
        RegexOption.IGNORE_CASE
    )
    private val NON_RECIPIENT_LINE_REGEX = Regex(
        "(?:รหัสอ้างอิง|เลขที่รายการ|หมายเลขอ้างอิง|จำนวนเงิน|ค่าธรรมเนียม|บันทึกช่วยจำ|วันที่|เวลา|ref\\.?|transaction|promptpay|พร้อมเพย์|สแกนตรวจสอบ|^[xX\\-*0-9\\s/]+$)",
        RegexOption.IGNORE_CASE
    )
    private val BANK_ONLY_LINE_REGEX = Regex(
        "^(?:ธ\\.?|ธนาคาร)?(?:กสิกรไทย|ไทยพาณิชย์|กรุงไทย|กรุงเทพ|กรุงศรี(?:อยุธยา)?|ออมสิน|ทหารไทยธนชาต|ทีทีบี|ยูโอบี|ซีไอเอ็มบี|เกียรตินาคิน|ธ\\.ก\\.ส\\.?|อาคารสงเคราะห์|kbank|k\\s*plus|scb|ktb|bbl|bay|gsb|ttb|uob|baac|ghb|truemoney|promptpay|พร้อมเพย์)$",
        RegexOption.IGNORE_CASE
    )

    private val LEADING_SPECKS_REGEX = Regex("^[\\s•·\\-–—:>»→↓|_.,'\"*~=]+")
    private val TRAILING_SPECKS_REGEX = Regex("[\\s•·\\-–—:|_.,'\"*~=]+$")
    private val MISREAD_COMPANY_REGEX = Regex("^(?:UDA|uon|unn|vdn)\\.?\\s+", RegexOption.IGNORE_CASE)
    private val MISREAD_CP_ALL_REGEX = Regex("ซี[ฟผ]ี(?=\\s*ออลล์)")
    private val NAME_LETTERS_REGEX = Regex("[ก-๙a-zA-Z]{2,}")
    private val SHORT_LATIN_REGEX = Regex("^[a-zA-Z]{1,3}$")
    private val END_OF_RECIPIENT_REGEX = Regex(
        "^(?:จำนวน|ยอด|ค่าธรรมเนียม|amount|fee|รหัสอ้างอิง|ref)",
        RegexOption.IGNORE_CASE
    )

    // Tesseract writes สระอำ as two characters (นิคหิต + สระอา), with a tone mark before, between or missing
    private val SPLIT_SARA_AM_REGEX = Regex("\u0E4D([\u0E48-\u0E4B]?)\u0E32")
    private val TONE_BEFORE_SARA_AM_REGEX = Regex("([\u0E48-\u0E4B])\u0E4D\u0E32")
    private val SPACED_THOUSANDS_REGEX = Regex("(\\d)[ \\t]*,[ \\t]*(\\d{3})(?!\\d)")
    private val SPACED_DECIMAL_REGEX = Regex("(\\d)[ \\t]*\\.[ \\t]*(\\d{2})(?![\\d:])")

    private val SLIP_WORDS_REGEX = Regex(
        "บาท|โอน|จำนวน|ชำระ|สลิป|ธนาคาร|พร้อมเพย์|อ้างอิง|ค่าธรรมเนียม|thb|amount|transfer|payment|\\bref\\b",
        RegexOption.IGNORE_CASE
    )

    /** True when the text mentions money or a transfer, so a slower second reading is worth the battery. */
    fun looksLikeSlip(ocrText: String): Boolean =
        SLIP_WORDS_REGEX.containsMatchIn(normalizeOcrText(ocrText))

    /** Undoes the spelling and spacing mistakes OCR makes on every Thai slip. */
    fun normalizeOcrText(raw: String): String =
        normalizeThaiDigits(raw)
            .replace(SPLIT_SARA_AM_REGEX, "$1\u0E33")
            .replace(TONE_BEFORE_SARA_AM_REGEX, "$1\u0E33")
            .replace(SPACED_THOUSANDS_REGEX, "$1,$2")
            .replace(SPACED_DECIMAL_REGEX, "$1.$2")

    fun normalizeThaiDigits(text: String): String {
        val sb = StringBuilder(text.length)
        for (ch in text) {
            sb.append(
                when (ch) {
                    in '๐'..'๙' -> ('0'.code + (ch.code - '๐'.code)).toChar()
                    else -> ch
                }
            )
        }
        return sb.toString()
    }

    fun parseNumericAmount(raw: String): Double? {
        var cleaned = normalizeThaiDigits(raw).replace(Regex("[^0-9.,]"), "")
        if (cleaned.isEmpty()) return null

        // Handle OCR dot-as-comma e.g. "1.250.50" -> "1250.50"
        val dotCount = cleaned.count { it == '.' }
        val commaCount = cleaned.count { it == ',' }
        cleaned = when {
            dotCount > 1 && commaCount == 0 -> {
                val lastDot = cleaned.lastIndexOf('.')
                cleaned.substring(0, lastDot).replace(".", "") + cleaned.substring(lastDot)
            }
            commaCount == 1 && dotCount == 0 && cleaned.substringAfter(',').length == 2 -> {
                cleaned.replace(',', '.')
            }
            else -> cleaned.replace(",", "")
        }

        val value = cleaned.toDoubleOrNull() ?: return null
        if (!value.isFinite() || value <= 0.0 || value > 50_000_000.0) return null
        return (value * 100.0).roundToLong() / 100.0
    }

    fun extractAmount(rawText: String): Double? {
        val lines = normalizeOcrText(rawText).lines().map { it.trim() }.filter { it.isNotEmpty() }

        // 1. Line-level context match (ignoring fee & balance lines)
        for ((index, line) in lines.withIndex()) {
            if (FEE_LINE_REGEX.containsMatchIn(line) || BALANCE_LINE_REGEX.containsMatchIn(line)) continue
            AMOUNT_CONTEXT_REGEX.find(line)?.let { m ->
                parseNumericAmount(m.groupValues[1])?.let { return it }
            }
            // Label on this line, value on the next one
            if (AMOUNT_LABEL_ONLY_REGEX.containsMatchIn(line)) {
                val next = lines.getOrNull(index + 1) ?: continue
                if (FEE_LINE_REGEX.containsMatchIn(next) || BALANCE_LINE_REGEX.containsMatchIn(next)) continue
                ANY_DECIMAL_REGEX.find(next)?.let { m ->
                    parseNumericAmount(m.groupValues[1])?.let { return it }
                }
            }
        }

        // 2. Currency-tagged match (บาท / THB / ฿)
        for (line in lines) {
            if (FEE_LINE_REGEX.containsMatchIn(line) || BALANCE_LINE_REGEX.containsMatchIn(line)) continue
            AMOUNT_CURRENCY_REGEX.findAll(line).forEach { m ->
                val raw = m.groupValues[1].ifEmpty { m.groupValues[2] }
                parseNumericAmount(raw)?.let { return it }
            }
        }

        // 3. Fallback: first non-zero decimal amount on non-fee/non-balance lines
        val candidates = mutableListOf<Double>()
        for (line in lines) {
            if (FEE_LINE_REGEX.containsMatchIn(line) || BALANCE_LINE_REGEX.containsMatchIn(line)) continue
            ANY_DECIMAL_REGEX.findAll(line).forEach { m ->
                parseNumericAmount(m.groupValues[1])?.let { candidates.add(it) }
            }
        }
        return candidates.firstOrNull()
    }

    fun detectBankName(rawText: String): String? {
        for ((regex, label) in BANK_PATTERNS) {
            if (regex.containsMatchIn(rawText)) return label
        }
        return null
    }

    fun extractRecipientName(rawText: String): String? {
        val lines = normalizeOcrText(rawText).lines().map { it.trim() }.filter { it.isNotEmpty() }

        fun cleanCandidate(raw: String): String? {
            var s = raw
                .replace(LEADING_SPECKS_REGEX, "")
                .replace(Regex("^(?:ไปยัง|ผู้รับ(?:โอน|เงิน)?|โอน(?:เงิน)?(?:ไปยัง|ไปให้|ให้|ถึง)|ชำระให้|จ่ายให้|ถึง|to(?![a-z]))\\s*[:\\-]?\\s*", RegexOption.IGNORE_CASE), "")
                .replace(Regex("\\s{2,}"), " ")
                .replace(TRAILING_SPECKS_REGEX, "")
                .replace(MISREAD_COMPANY_REGEX, "บจก. ")
                .replace(MISREAD_CP_ALL_REGEX, "ซีพี")
                .trim()
            if (s.length < 2) return null
            if (!NAME_LETTERS_REGEX.containsMatchIn(s)) return null
            // Leftover specks of a logo read as "ay" or "aw"; real short names are capitals (KFC, AIS)
            if (SHORT_LATIN_REGEX.matches(s) && s != s.uppercase()) return null
            if (NON_RECIPIENT_LINE_REGEX.containsMatchIn(s)) return null
            if (BANK_ONLY_LINE_REGEX.matches(s)) return null
            if (s.count { it.isDigit() } > s.length / 2) return null
            if (s.length > 60) s = s.take(60).trim()
            return s
        }

        /** The name is within a few lines of the label, below a bank name or a masked account number. */
        fun findBelow(labelIndex: Int): String? {
            for (offset in 1..4) {
                val next = lines.getOrNull(labelIndex + offset) ?: return null
                if (END_OF_RECIPIENT_REGEX.containsMatchIn(next)) return null
                cleanCandidate(next)?.let { return it }
            }
            return null
        }

        // Pass 1: Look right after "ไปยัง / ผู้รับ / To"
        for (i in lines.indices) {
            val line = lines[i]
            if (RECIPIENT_LABEL_ONLY_REGEX.matches(line)) {
                findBelow(i)?.let { return it }
            }
            RECIPIENT_INLINE_REGEX.find(line)?.let { m ->
                cleanCandidate(m.groupValues[1])?.let { return it }
                findBelow(i)?.let { return it }
            }
        }

        // Pass 2: Look for the second honorific name (1st is sender, 2nd is recipient)
        val honorifics = lines.mapNotNull { line ->
            if (HONORIFIC_NAME_REGEX.matches(line)) cleanCandidate(line) else null
        }
        if (honorifics.size >= 2) return honorifics[1]
        if (honorifics.size == 1) return honorifics[0]

        return null
    }

    fun inferCategory(rawText: String, note: String?): String {
        val haystack = "${rawText}\n${note.orEmpty()}".lowercase()
        return when {
            Regex("7-?eleven|เซเว่น|cp\\s*all|cafe|amazon|starbucks|กาแฟ|อาหาร|ก๋วยเตี๋ยว|ข้าว|lineman|grabfood|foodpanda|kfc|mcdonald|mk\\b|สุกี้|ชาบู|หมูกระทะ|เบเกอรี่|bakery|lotus|big\\s*c|tops|makro").containsMatchIn(haystack) -> "อาหาร"
            Regex("ptt|ปตท|bangchak|บางจาก|shell|caltex|esso|น้ำมัน|bts|mrt|bem|ทางด่วน|easy\\s*pass|grab(?!food)|bolt|taxi|แท็กซี่|จอดรถ|parking").containsMatchIn(haystack) -> "เดินทาง"
            Regex("shopee|lazada|tiktok\\s*shop|uniqlo|zara|central|เซ็นทรัล|robinson|ikea|apple|watson|boots|eveandboy").containsMatchIn(haystack) -> "ช้อปปิ้ง"
            Regex("การไฟฟ้า|กฟน|กฟภ|mea\\b|pea\\b|การประปา|กปน|กปภ|ais\\b|true\\b|dtac|nt\\b|3bb|อินเทอร์เน็ต|ค่าไฟ|ค่าน้ำ|ค่าเน็ต|ค่าโทรศัพท์|ค่าเช่า|ประกัน|บัตรเครดิต|netflix|spotify|youtube|icloud").containsMatchIn(haystack) -> "บิล"
            else -> "ทั่วไป"
        }
    }

    fun extractTransactionTimestampMs(rawText: String, fallbackMs: Long): Long {
        val text = normalizeOcrText(rawText)

        // Thai month date: e.g. "30 ธ.ค. 69 14:30" or "30 ธ.ค. 2569 - 14:30"
        val thaiDateRegex = Regex(
            "(?<!\\d)(\\d{1,2})\\s*(ม\\.?ค\\.?|ก\\.?พ\\.?|มี\\.?ค\\.?|เม\\.?ย\\.?|พ\\.?ค\\.?|มิ\\.?ย\\.?|ก\\.?ค\\.?|ส\\.?ค\\.?|ก\\.?ย\\.?|ต\\.?ค\\.?|พ\\.?ย\\.?|ธ\\.?ค\\.?|มกราคม|กุมภาพันธ์|มีนาคม|เมษายน|พฤษภาคม|มิถุนายน|กรกฎาคม|สิงหาคม|กันยายน|ตุลาคม|พฤศจิกายน|ธันวาคม)\\s*(\\d{2,4})(?:[\\s,\\-–—เวลา]+(\\d{1,2})\\s*[:.]\\s*(\\d{2}))?"
        )
        val thaiMatch = thaiDateRegex.findAll(text).firstOrNull { !isStrayDigitBeforeMonth(text, it) }
        thaiMatch?.let { m ->
            val day = m.groupValues[1].toIntOrNull()
            val monthKey = m.groupValues[2].replace(" ", "")
            val month = THAI_MONTHS[monthKey] ?: THAI_MONTHS[monthKey.replace(".", "")]
            val rawYear = m.groupValues[3].toIntOrNull()
            if (day != null && month != null && rawYear != null) {
                val ceYear = normalizeYear(rawYear, preferBuddhist = true)
                val (hour, minute) = resolveHourMinute(
                    m.groupValues[4].toIntOrNull(),
                    m.groupValues[5].toIntOrNull(),
                    ceYear,
                    month,
                    day,
                    fallbackMs
                )
                buildIsoMs(ceYear, month, day, hour, minute)?.let { return it }
            }
        }

        // English month date: e.g. "30 Dec 2026 14:30"
        val engDateRegex = Regex(
            "(\\d{1,2})\\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\s*(\\d{2,4})(?:[\\s,\\-]+(\\d{1,2})[:.](\\d{2}))?",
            RegexOption.IGNORE_CASE
        )
        engDateRegex.find(text)?.let { m ->
            val day = m.groupValues[1].toIntOrNull()
            val month = ENG_MONTHS[m.groupValues[2].lowercase()]
            val rawYear = m.groupValues[3].toIntOrNull()
            if (day != null && month != null && rawYear != null) {
                val ceYear = normalizeYear(rawYear, preferBuddhist = false)
                val (hour, minute) = resolveHourMinute(
                    m.groupValues[4].toIntOrNull(),
                    m.groupValues[5].toIntOrNull(),
                    ceYear,
                    month,
                    day,
                    fallbackMs
                )
                buildIsoMs(ceYear, month, day, hour, minute)?.let { return it }
            }
        }

        // Numeric date: DD/MM/YYYY or DD-MM-YYYY
        val numDateRegex = Regex("(\\d{1,2})[/\\-](\\d{1,2})[/\\-](\\d{2,4})(?:[\\s,\\-]+(\\d{1,2})[:.](\\d{2}))?")
        numDateRegex.find(text)?.let { m ->
            val day = m.groupValues[1].toIntOrNull()
            val month = m.groupValues[2].toIntOrNull()
            val rawYear = m.groupValues[3].toIntOrNull()
            if (day != null && month != null && rawYear != null && month in 1..12 && day in 1..31) {
                val ceYear = normalizeYear(rawYear, preferBuddhist = rawYear >= 2400 || rawYear >= 60)
                val (hour, minute) = resolveHourMinute(
                    m.groupValues[4].toIntOrNull(),
                    m.groupValues[5].toIntOrNull(),
                    ceYear,
                    month,
                    day,
                    fallbackMs
                )
                buildIsoMs(ceYear, month, day, hour, minute)?.let { return it }
            }
        }

        // Day, year and time are readable but the Thai month is not ("28 5.A. 69 23:59")
        return recoverDateWithGarbledMonth(text, fallbackMs) ?: fallbackMs
    }

    /** "21 5ธ.ค. 69": the 5 is part of a misread month, and the real day is the 21 before it. */
    private fun isStrayDigitBeforeMonth(text: String, match: MatchResult): Boolean {
        val dayIsGluedToMonth = match.groupValues[1].length == 1 &&
            !text[match.range.first + 1].isWhitespace()
        return dayIsGluedToMonth &&
            DAY_AT_END_REGEX.containsMatchIn(text.substring(0, match.range.first).takeLast(6))
    }

    private data class MonthGuess(val months: List<Int>, val firstLetterKnown: Boolean)

    private fun guessMonths(token: String): MonthGuess {
        val letters = token.replace(MONTH_NOISE_REGEX, "")
        val last = letters.takeLast(1)
        val first = letters.dropLast(1)

        val byEnding = when {
            last.isEmpty() -> ALL_MONTHS
            last in "คAศด" -> listOf(1, 3, 5, 7, 8, 10, 12)
            last in "ยuUyผ" -> listOf(4, 6, 9, 11)
            last in "พwW" -> listOf(2)
            else -> ALL_MONTHS
        }
        val lookalike = MONTH_LOOKALIKES.firstOrNull { (regex, _) -> regex.containsMatchIn(first) }
        val months = lookalike?.second?.filter { it in byEnding }.orEmpty()
        return if (months.isNotEmpty()) MonthGuess(months, true) else MonthGuess(byEnding, false)
    }

    /**
     * Small Thai month abbreviations are the least reliable part of a slip ("ธ.ค." comes back as "5.A.").
     * Works out the month from look-alike letters, and uses the time the picture was saved to settle ties.
     */
    private fun recoverDateWithGarbledMonth(text: String, savedAtMs: Long): Long? {
        val savedYear = Instant.ofEpochMilli(savedAtMs).atOffset(BANGKOK_OFFSET).year
        for (match in GARBLED_DATE_REGEX.findAll(text)) {
            val (dayText, token, yearText, hourText, minuteText) = match.destructured
            if (!MONTH_LETTER_REGEX.containsMatchIn(token)) continue
            val year = normalizeYear(yearText.toInt(), preferBuddhist = true)
            if (year > savedYear + 1) continue

            val readings = mutableListOf(dayText.toInt() to token)
            // "15.ค." may be day 1 followed by "ธ.ค." whose first letter was read as a digit
            if (dayText.length == 2 && (token[0] == '.' || token[0].isWhitespace()) && dayText[1] in "568") {
                readings.add(dayText.take(1).toInt() to dayText.drop(1) + token)
            }

            var bestMs: Long? = null
            var bestDistance = Long.MAX_VALUE
            for ((day, monthToken) in readings) {
                val guess = guessMonths(monthToken)
                for (month in guess.months) {
                    val ms = buildIsoMs(year, month, day, hourText.toInt(), minuteText.toInt()) ?: continue
                    val age = savedAtMs - ms
                    // A picture cannot be older than the transfer it shows, so later dates rank last
                    val distance = if (age < -DAY_MS) -age + 366 * DAY_MS else abs(age)
                    // With nothing but the day to go on, only trust a slip saved right after the transfer
                    val isBlindGuess = !guess.firstLetterKnown && guess.months.size == ALL_MONTHS.size
                    if (isBlindGuess && distance > 2 * DAY_MS) continue
                    if (distance < bestDistance) {
                        bestDistance = distance
                        bestMs = ms
                    }
                }
            }
            if (bestMs != null) return bestMs
        }
        return null
    }

    private const val DAY_MS = 24 * 60 * 60 * 1000L
    private val ALL_MONTHS = (1..12).toList()
    private val DAY_AT_END_REGEX = Regex("(?:^|\\D)[0-3]?\\d[ \\t]+$")
    private val MONTH_LETTER_REGEX = Regex("[ก-๙A-Za-z]")
    private val MONTH_NOISE_REGEX = Regex("[\\s.,·'\"“”:;_*\u0E38\u0E39]")
    private val GARBLED_DATE_REGEX = Regex(
        "(?<!\\d)([0-3]?\\d)\\s*([5-9]?[^\\d\\s:/][^\\d:/\\n]{0,9}?)\\s*(25\\d{2}|20\\d{2}|\\d{2})(?!\\d)" +
            "[\\s,.\\-–—]*(?:เวลา\\s*)?([01]?\\d|2[0-3])\\s*[:.]\\s*([0-5]\\d)(?!\\d)"
    )

    /** Letters the OCR engine commonly mistakes for the first letter of a Thai month abbreviation. */
    private val MONTH_LOOKALIKES: List<Pair<Regex, List<Int>>> = listOf(
        Regex("ม\u0E35") to listOf(3),
        Regex("ม\u0E34") to listOf(6),
        Regex("เ") to listOf(4),
        Regex("[ธฮรB568Ss]$") to listOf(12),
        Regex("[พผฟฬwWv]$") to listOf(5, 11),
        Regex("[กถภnf]$") to listOf(2, 7, 9),
        Regex("[สลa]$") to listOf(8),
        Regex("[ตดฅm]$") to listOf(10),
        Regex("[มนuU]$") to listOf(1, 3, 4, 6)
    )

    /**
     * When OCR reads a slip date without HH:mm, inherit the file timestamp's hour/minute if
     * it falls on the same Bangkok calendar day so cross-source dedup against notifications still matches.
     */
    private fun resolveHourMinute(
        parsedHour: Int?,
        parsedMinute: Int?,
        year: Int,
        month: Int,
        day: Int,
        fallbackMs: Long
    ): Pair<Int, Int> {
        if (parsedHour != null && parsedMinute != null) {
            return parsedHour to parsedMinute
        }
        val fb = Instant.ofEpochMilli(fallbackMs).atOffset(BANGKOK_OFFSET)
        return if (fb.year == year && fb.monthValue == month && fb.dayOfMonth == day) {
            fb.hour to fb.minute
        } else {
            12 to 0
        }
    }

    private fun normalizeYear(rawYear: Int, preferBuddhist: Boolean): Int {
        return when {
            rawYear >= 2400 -> rawYear - 543
            rawYear >= 2000 -> rawYear
            rawYear < 100 && preferBuddhist -> (2500 + rawYear) - 543
            rawYear < 100 -> 2000 + rawYear
            else -> rawYear
        }
    }

    private fun buildIsoMs(year: Int, month: Int, day: Int, hour: Int, minute: Int): Long? {
        if (year !in 2015..2035 || month !in 1..12 || day !in 1..31) return null
        return try {
            LocalDateTime.of(year, month, day, hour.coerceIn(0, 23), minute.coerceIn(0, 59), 0)
                .toInstant(BANGKOK_OFFSET)
                .toEpochMilli()
        } catch (_: Exception) {
            null
        }
    }

    fun buildAutoNote(recipientName: String?, bankName: String?): String {
        if (!recipientName.isNullOrBlank()) {
            val clean = recipientName.trim()
            return if (clean.startsWith("โอนให้")) clean else "โอนให้ $clean"
        }
        return if (!bankName.isNullOrBlank()) "สลิป $bankName" else "สลิปโอนเงิน"
    }

    fun sha256Hex(input: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(input.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }

    fun parseSlipText(
        rawText: String,
        fallbackTimestampMs: Long
    ): ParsedTransactionPayload? {
        val amount = extractAmount(rawText) ?: return null
        val bankName = detectBankName(rawText)
        val recipientName = extractRecipientName(rawText)
        val note = buildAutoNote(recipientName, bankName)
        val category = inferCategory(normalizeOcrText(rawText), recipientName)
        val txMs = extractTransactionTimestampMs(rawText, fallbackTimestampMs)
        val iso = DateTimeFormatter.ISO_INSTANT.format(Instant.ofEpochMilli(txMs))

        val normalizedForHash = normalizeThaiDigits(rawText)
            .replace(Regex("\\s+"), " ")
            .trim()
            .lowercase()
        val hash = sha256Hex("slip:$normalizedForHash")

        return ParsedTransactionPayload(
            amount = amount,
            type = "expense",
            category = category,
            note = note,
            slipHash = hash,
            transactionDateIso = iso,
            eventTimestampMs = txMs
        )
    }
}
