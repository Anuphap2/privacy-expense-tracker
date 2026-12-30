package app.slipledger.android.ocr

import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZoneOffset

/**
 * Zero-IO filename timestamp and month boundary utilities.
 * Filters 3,000+ slip folders in RAM before touching ContentResolver streams or Bitmaps.
 */
object FilenameTimestampParser {

    private val BANGKOK_ZONE = ZoneId.of("Asia/Bangkok")
    private val BANGKOK_OFFSET = ZoneOffset.ofHours(7)
    private val MIN_EPOCH_MS = LocalDate.of(2015, 1, 1).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
    private val MAX_EPOCH_MS = LocalDate.of(2035, 1, 1).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()

    private val IMAGE_EXT_REGEX = Regex("\\.(png|jpe?g|webp|bmp|heic|heif)$", RegexOption.IGNORE_CASE)
    private val IGNORED_TEMP_REGEX = Regex("(^\\.|^thumbs\\.db$|\\.(tmp|part|crdownload|download)$)", RegexOption.IGNORE_CASE)

    private val UNIX_MS_REGEX = Regex("(?<!\\d)(1[4-9]\\d{11}|20[0-4]\\d{10})(?!\\d)")
    private val YMD_REGEX = Regex(
        "(?<!\\d)(20\\d{2}|25\\d{2})[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\\d|3[01])(?:[T _.-]?([01]\\d|2[0-3])[-_:.]?([0-5]\\d)(?:[-_:.]?([0-5]\\d))?)?(?!\\d)"
    )
    private val DMY_REGEX = Regex(
        "(?<!\\d)(0[1-9]|[12]\\d|3[01])[-_.](0[1-9]|1[0-2])[-_.](20\\d{2}|25\\d{2})(?!\\d)"
    )
    private val UNIX_SEC_REGEX = Regex("(?<!\\d)(1[4-9]\\d{8}|20[0-4]\\d{7})(?!\\d)")

    fun isSupportedImageName(name: String?): Boolean {
        val trimmed = name?.trim().orEmpty()
        if (trimmed.isEmpty() || IGNORED_TEMP_REGEX.containsMatchIn(trimmed)) return false
        return IMAGE_EXT_REGEX.containsMatchIn(trimmed)
    }

    fun startOfMonthBangkokMs(monthValue: String, nowMs: Long = System.currentTimeMillis()): Long {
        val match = Regex("^(\\d{4})-(\\d{2})$").matchEntire(monthValue.trim())
        if (match != null) {
            val year = match.groupValues[1].toIntOrNull()
            val month = match.groupValues[2].toIntOrNull()
            if (year != null && month != null && year in 2000..2100 && month in 1..12) {
                return LocalDate.of(year, month, 1)
                    .atStartOfDay(BANGKOK_ZONE)
                    .toInstant()
                    .toEpochMilli()
            }
        }
        val today = Instant.ofEpochMilli(nowMs).atZone(BANGKOK_ZONE).toLocalDate()
        return today.withDayOfMonth(1).atStartOfDay(BANGKOK_ZONE).toInstant().toEpochMilli()
    }

    fun shiftMonth(monthValue: String, deltaMonths: Long): String {
        val match = Regex("^(\\d{4})-(\\d{2})$").matchEntire(monthValue.trim())
        val base = if (match != null) {
            val y = match.groupValues[1].toIntOrNull() ?: 2026
            val m = (match.groupValues[2].toIntOrNull() ?: 1).coerceIn(1, 12)
            LocalDate.of(y, m, 1)
        } else {
            Instant.now().atZone(BANGKOK_ZONE).toLocalDate().withDayOfMonth(1)
        }
        val shifted = base.plusMonths(deltaMonths)
        return "%04d-%02d".format(shifted.year, shifted.monthValue)
    }

    fun extractTimestampFromFilename(name: String): Long? {
        UNIX_MS_REGEX.find(name)?.let { m ->
            val v = m.groupValues[1].toLongOrNull()
            if (v != null && v in MIN_EPOCH_MS..MAX_EPOCH_MS) return v
        }

        YMD_REGEX.find(name)?.let { m ->
            val rawYear = m.groupValues[1].toIntOrNull() ?: return@let
            val month = m.groupValues[2].toIntOrNull() ?: return@let
            val day = m.groupValues[3].toIntOrNull() ?: return@let
            val hour = m.groupValues[4].toIntOrNull() ?: 12
            val minute = m.groupValues[5].toIntOrNull() ?: 0
            val second = m.groupValues[6].toIntOrNull() ?: 0
            buildBangkokMs(rawYear, month, day, hour, minute, second)?.let { return it }
        }

        DMY_REGEX.find(name)?.let { m ->
            val day = m.groupValues[1].toIntOrNull() ?: return@let
            val month = m.groupValues[2].toIntOrNull() ?: return@let
            val rawYear = m.groupValues[3].toIntOrNull() ?: return@let
            buildBangkokMs(rawYear, month, day, 12, 0, 0)?.let { return it }
        }

        UNIX_SEC_REGEX.find(name)?.let { m ->
            val v = m.groupValues[1].toLongOrNull()?.times(1000L)
            if (v != null && v in MIN_EPOCH_MS..MAX_EPOCH_MS) return v
        }

        return null
    }

    private fun buildBangkokMs(
        rawYear: Int,
        month: Int,
        day: Int,
        hour: Int,
        minute: Int,
        second: Int
    ): Long? {
        val year = if (rawYear >= 2400) rawYear - 543 else rawYear
        if (year !in 2015..2035 || month !in 1..12 || day !in 1..31) return null
        return try {
            LocalDateTime.of(year, month, day, hour.coerceIn(0, 23), minute.coerceIn(0, 59), second.coerceIn(0, 59))
                .toInstant(BANGKOK_OFFSET)
                .toEpochMilli()
        } catch (_: Exception) {
            null
        }
    }
}
