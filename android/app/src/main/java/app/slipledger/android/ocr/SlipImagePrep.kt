package app.slipledger.android.ocr

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** One byte per pixel: 0 is black, 255 is white. */
class GrayImage(val data: ByteArray, val width: Int, val height: Int)

/** Rows [fromRow, toRow) of a slip. */
data class SlipBand(val fromRow: Int, val toRow: Int)

/**
 * Prepares a slip photo for OCR: flattens the background, drops logos and QR codes that only slow the
 * reader down, and finds a blank row where the slip can be cut in two and read in parallel.
 * Same steps and values as src/lib/slipImage.ts. No Android classes, so it runs in plain unit tests.
 */
object SlipImagePrep {

    private const val TILE = 40
    private const val CELL = 4
    private const val INK_LEVEL = 200

    /** Share of the background brightness at which a pixel counts as pure ink / pure paper. */
    private const val INK_RATIO = 0.12
    private const val PAPER_RATIO = 0.72

    private const val BAND_MARGIN = 10
    private const val MIN_BLANK_ROWS = 8

    /** Converts ARGB pixels to gray. Transparent areas count as white paper. */
    fun argbToGray(pixels: IntArray): ByteArray {
        val gray = ByteArray(pixels.size)
        for (i in pixels.indices) {
            val color = pixels[i]
            val alpha = color ushr 24
            var level = (77 * ((color ushr 16) and 0xFF) +
                150 * ((color ushr 8) and 0xFF) +
                29 * (color and 0xFF)) shr 8
            if (alpha != 255) level = (level * alpha + 255 * (255 - alpha)) / 255
            gray[i] = level.toByte()
        }
        return gray
    }

    /**
     * Turns every slip into dark text on white paper, whatever its theme. The paper colour is measured
     * per tile, so tinted cards, gradients and dark-mode slips all end up the same, and letter edges
     * stay soft (a hard black/white cut breaks the small marks above and below Thai letters).
     */
    fun flattenBackground(gray: ByteArray, width: Int, height: Int): GrayImage {
        val columns = (width + TILE - 1) / TILE
        val rows = (height + TILE - 1) / TILE
        val out = ByteArray(width * height)
        val histogram = IntArray(32)
        val curves = arrayOfNulls<ByteArray>(32)

        for (row in 0 until rows) {
            for (column in 0 until columns) {
                histogram.fill(0)
                val left = max(0, (column - 1) * TILE)
                val right = min(width, (column + 2) * TILE)
                val bottom = min(height, (row + 2) * TILE)
                var sampleY = max(0, (row - 1) * TILE)
                while (sampleY < bottom) {
                    var sampleX = left
                    while (sampleX < right) {
                        histogram[(gray[sampleY * width + sampleX].toInt() and 0xFF) shr 3]++
                        sampleX += 2
                    }
                    sampleY += 2
                }
                var mode = 0
                for (i in 1 until 32) {
                    if (histogram[i] > histogram[mode]) mode = i
                }

                val curve = curves[mode] ?: buildToneCurve(mode * 8 + 4).also { curves[mode] = it }
                val tileRight = min(width, (column + 1) * TILE)
                val tileBottom = min(height, (row + 1) * TILE)
                for (y in row * TILE until tileBottom) {
                    for (i in y * width + column * TILE until y * width + tileRight) {
                        out[i] = curve[gray[i].toInt() and 0xFF]
                    }
                }
            }
        }
        return GrayImage(out, width, height)
    }

    private fun buildToneCurve(background: Int): ByteArray {
        val isDark = background < 128
        val span = (if (isDark) 255 - background else background).toDouble()
        return ByteArray(256) { level ->
            val ratio = (if (isDark) 255 - level else level) / span
            val tone = (ratio - INK_RATIO) / (PAPER_RATIO - INK_RATIO)
            (tone.coerceIn(0.0, 1.0) * 255.0).roundToInt().toByte()
        }
    }

    /**
     * Paints over solid, roughly square shapes (bank logos, avatars, QR codes). Text is never that tall.
     * Returns how many were removed.
     */
    fun removePictures(image: GrayImage): Int {
        val data = image.data
        val width = image.width
        val height = image.height
        val columns = (width + CELL - 1) / CELL
        val rows = (height + CELL - 1) / CELL
        val minSide = max(48, (width * 0.075).roundToInt())

        val ink = ByteArray(columns * rows)
        for (y in 0 until height) {
            val rowStart = (y / CELL) * columns
            for (x in 0 until width) {
                if ((data[y * width + x].toInt() and 0xFF) < INK_LEVEL + 24) ink[rowStart + x / CELL]++
            }
        }
        for (i in ink.indices) ink[i] = if (ink[i] >= 3) 1 else 0

        // Every cell is pushed at most once
        val stack = IntArray(columns * rows)
        var removed = 0
        for (start in ink.indices) {
            if (ink[start].toInt() != 1) continue
            ink[start] = 2
            var stackSize = 0
            stack[stackSize++] = start
            var left = columns
            var right = 0
            var top = rows
            var bottom = 0
            var cells = 0
            while (stackSize > 0) {
                val current = stack[--stackSize]
                val x = current % columns
                val y = current / columns
                cells++
                left = min(left, x)
                right = max(right, x)
                top = min(top, y)
                bottom = max(bottom, y)
                for (ny in max(0, y - 1)..min(rows - 1, y + 1)) {
                    for (nx in max(0, x - 1)..min(columns - 1, x + 1)) {
                        val next = ny * columns + nx
                        if (ink[next].toInt() == 1) {
                            ink[next] = 2
                            stack[stackSize++] = next
                        }
                    }
                }
            }

            val boxWidth = right - left + 1
            val boxHeight = bottom - top + 1
            val ratio = boxWidth.toDouble() / boxHeight
            val isPicture = boxWidth * CELL >= minSide &&
                boxHeight * CELL >= minSide &&
                ratio > 0.55 && ratio < 1.8 &&
                cells.toDouble() / (boxWidth * boxHeight) > 0.55
            if (!isPicture) continue

            removed++
            val x0 = max(0, (left - 1) * CELL)
            val x1 = min(width, (right + 2) * CELL)
            for (y in max(0, (top - 1) * CELL) until min(height, (bottom + 2) * CELL)) {
                data.fill(WHITE, y * width + x0, y * width + x1)
            }
        }
        return removed
    }

    /**
     * Returns the row ranges to read. Empty margins are trimmed, and when [split] is set the slip is cut
     * at the blank row that shares the ink most evenly, so a line of text is never sliced through.
     */
    fun planBands(image: GrayImage, split: Boolean): List<SlipBand> {
        val ink = IntArray(image.height)
        for (y in 0 until image.height) {
            var count = 0
            for (i in y * image.width until (y + 1) * image.width) {
                if ((image.data[i].toInt() and 0xFF) < INK_LEVEL) count++
            }
            ink[y] = count
        }

        var top = 0
        var bottom = image.height - 1
        while (top < bottom && ink[top] == 0) top++
        while (bottom > top && ink[bottom] == 0) bottom--

        val first = max(0, top - BAND_MARGIN)
        val last = min(image.height, bottom + BAND_MARGIN + 1)
        val whole = listOf(SlipBand(first, last))
        if (!split) return whole

        var total = 0L
        for (y in top..bottom) total += ink[y]

        var seen = 0L
        var gapStart = -1
        var cut = -1
        var bestDistance = Double.MAX_VALUE
        for (y in top..bottom) {
            if (ink[y] == 0) {
                if (gapStart < 0) gapStart = y
                continue
            }
            if (gapStart >= 0 && y - gapStart >= MIN_BLANK_ROWS) {
                val distance = abs(seen - total / 2.0)
                if (distance < bestDistance) {
                    bestDistance = distance
                    cut = (gapStart + y) / 2
                }
            }
            gapStart = -1
            seen += ink[y]
        }

        // A lopsided cut saves no time, so read the slip in one go instead
        if (cut < 0 || bestDistance > total * 0.3) return whole
        return listOf(SlipBand(first, cut), SlipBand(cut, last))
    }

    private const val WHITE: Byte = -1
}
