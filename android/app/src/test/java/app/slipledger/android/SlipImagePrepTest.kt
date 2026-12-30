package app.slipledger.android

import app.slipledger.android.ocr.GrayImage
import app.slipledger.android.ocr.SlipBand
import app.slipledger.android.ocr.SlipImagePrep
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SlipImagePrepTest {

    private fun blank(width: Int, height: Int, level: Int): GrayImage =
        GrayImage(ByteArray(width * height) { level.toByte() }, width, height)

    private fun GrayImage.fill(x: Int, y: Int, w: Int, h: Int, level: Int) {
        for (row in y until y + h) {
            for (column in x until x + w) data[row * width + column] = level.toByte()
        }
    }

    private fun GrayImage.at(x: Int, y: Int): Int = data[y * width + x].toInt() and 0xFF

    @Test
    fun convertsColorsAndTreatsTransparentAsPaper() {
        val gray = SlipImagePrep.argbToGray(
            intArrayOf(0xFF000000.toInt(), 0xFFFFFFFF.toInt(), 0x00000000)
        )
        assertArrayEquals(byteArrayOf(0, -1, -1), gray)
    }

    @Test
    fun turnsLightAndDarkSlipsIntoDarkTextOnWhite() {
        for ((paper, inkLevel) in listOf(235 to 40, 25 to 230)) {
            val slip = blank(200, 120, paper).apply { fill(60, 50, 40, 6, inkLevel) }
            val flat = SlipImagePrep.flattenBackground(slip.data, slip.width, slip.height)
            assertEquals(255, flat.at(5, 5))
            assertTrue("ink was ${flat.at(70, 52)}", flat.at(70, 52) < 60)
        }
    }

    @Test
    fun removesLogosButKeepsText() {
        val slip = blank(720, 400, 255).apply {
            fill(40, 40, 100, 100, 0)
            fill(300, 60, 240, 20, 0)
        }
        assertEquals(1, SlipImagePrep.removePictures(slip))
        assertEquals(255, slip.at(90, 90))
        assertEquals(0, slip.at(400, 70))
    }

    @Test
    fun cutsTheSlipAtABlankRow() {
        val slip = blank(200, 300, 255).apply {
            fill(20, 30, 160, 10, 0)
            fill(20, 90, 160, 10, 0)
            fill(20, 180, 160, 10, 0)
            fill(20, 240, 160, 10, 0)
        }
        assertEquals(listOf(SlipBand(20, 140), SlipBand(140, 260)), SlipImagePrep.planBands(slip, split = true))
        assertEquals(listOf(SlipBand(20, 260)), SlipImagePrep.planBands(slip, split = false))
    }

    @Test
    fun doesNotCutThroughASingleBlockOfText() {
        val slip = blank(200, 200, 255).apply { fill(20, 40, 160, 100, 0) }
        assertEquals(1, SlipImagePrep.planBands(slip, split = true).size)
    }
}
