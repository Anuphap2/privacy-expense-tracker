package app.slipledger.android.ocr

import android.app.ActivityManager
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Log
import app.slipledger.android.data.ParsedTransactionPayload
import com.googlecode.tesseract.android.TessBaseAPI
import java.io.Closeable
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.Callable
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import kotlin.math.max
import kotlin.math.min

sealed class SlipReadResult {
    data class Read(val payload: ParsedTransactionPayload) : SlipReadResult()

    /** The picture opened fine but holds no amount, so it is not a slip. */
    data object NotASlip : SlipReadResult()
}

/**
 * Reads slips on the phone. Pictures are never uploaded.
 *
 * Each slip is cut in two at a blank row and both halves are read at the same time. The second reader
 * is only created on phones with enough cores and memory. Both readers hold about 35 MB of native
 * memory each, and close() gives it back, so keep a session open only while there are slips to read.
 */
class OnDeviceSlipOcrSession private constructor(
    private val mainReader: TessBaseAPI,
    private val dataDir: File,
    private val canUseSecondReader: Boolean
) : Closeable {

    private var closed = false
    private var secondReader: TessBaseAPI? = null
    private var secondReaderFailed = false
    private val secondThread: ExecutorService by lazy { Executors.newSingleThreadExecutor() }

    /**
     * @param retryAlways set for pictures the user picked by hand. Otherwise the slower second attempt
     * only runs when the first one found slip-like words, so ordinary photos in the folder stay cheap.
     */
    fun readSlip(
        context: Context,
        uri: Uri,
        fallbackTimestampMs: Long,
        retryAlways: Boolean = false
    ): SlipReadResult {
        val fastText = readText(context, uri, FAST)
        SlipTextParser.parseSlipText(fastText, fallbackTimestampMs)?.let { return SlipReadResult.Read(it) }

        if (retryAlways || SlipTextParser.looksLikeSlip(fastText)) {
            val carefulText = readText(context, uri, CAREFUL)
            SlipTextParser.parseSlipText(carefulText, fallbackTimestampMs)?.let { return SlipReadResult.Read(it) }
        }
        return SlipReadResult.NotASlip
    }

    private fun readText(context: Context, uri: Uri, options: PrepareOptions): String {
        if (closed) return ""
        return try {
            val image = prepare(context, uri, options) ?: return ""
            val bands = SlipImagePrep.planBands(image, split = canUseSecondReader && !secondReaderFailed)
            if (bands.size < 2) {
                recognize(mainReader, image, bands[0])
            } else {
                // The second reader is created and used on its own thread
                val lowerHalf = secondThread.submit(
                    Callable { openSecondReader()?.let { recognize(it, image, bands[1]) } }
                )
                val upperText = recognize(mainReader, image, bands[0])
                val lowerText = lowerHalf.get() ?: recognize(mainReader, image, bands[1])
                "$upperText\n$lowerText"
            }
        } catch (e: Exception) {
            Log.w(TAG, "Could not read slip: ${e.javaClass.simpleName}")
            ""
        }
    }

    private fun openSecondReader(): TessBaseAPI? {
        secondReader?.let { return it }
        if (secondReaderFailed) return null
        val reader = createReader(dataDir)
        if (reader == null) secondReaderFailed = true else secondReader = reader
        return reader
    }

    private fun recognize(reader: TessBaseAPI, image: GrayImage, band: SlipBand): String {
        val rows = band.toRow - band.fromRow
        val pixels = image.data.copyOfRange(band.fromRow * image.width, band.toRow * image.width)
        reader.setImage(pixels, image.width, rows, 1, image.width)
        val text = reader.utF8Text
        reader.clear()
        return text.orEmpty().trim()
    }

    override fun close() {
        if (closed) return
        closed = true
        runCatching { mainReader.recycle() }
        if (canUseSecondReader) {
            secondThread.execute { secondReader?.let { runCatching { it.recycle() } } }
            secondThread.shutdown()
        }
    }

    private class PrepareOptions(val maxWidth: Int, val maxHeight: Int, val removePictures: Boolean)

    companion object {
        private const val TAG = "SlipOcr"
        private const val LANGUAGES = "tha+eng"
        private val REQUIRED_LANG_FILES = listOf("tha.traineddata", "eng.traineddata")

        private val FAST = PrepareOptions(maxWidth = 720, maxHeight = 1700, removePictures = true)

        /** Slower second attempt, used only when the fast pass could not find an amount. */
        private val CAREFUL = PrepareOptions(maxWidth = 960, maxHeight = 2200, removePictures = false)

        fun open(context: Context): OnDeviceSlipOcrSession? {
            val appContext = context.applicationContext
            val dataDir = ensureTessDataReady(appContext) ?: return null
            val reader = createReader(dataDir) ?: return null
            return OnDeviceSlipOcrSession(reader, dataDir, canRunTwoReaders(appContext))
        }

        private fun canRunTwoReaders(context: Context): Boolean {
            if (Runtime.getRuntime().availableProcessors() < 4) return false
            val manager = context.getSystemService(ActivityManager::class.java) ?: return false
            if (manager.isLowRamDevice) return false
            val memory = ActivityManager.MemoryInfo()
            manager.getMemoryInfo(memory)
            return !memory.lowMemory
        }

        private fun createReader(dataDir: File): TessBaseAPI? {
            val reader = TessBaseAPI()
            return try {
                if (reader.init(dataDir.absolutePath, LANGUAGES)) {
                    reader.pageSegMode = TessBaseAPI.PageSegMode.PSM_SINGLE_BLOCK
                    reader.setVariable("user_defined_dpi", "150")
                    reader
                } else {
                    reader.recycle()
                    null
                }
            } catch (_: Exception) {
                runCatching { reader.recycle() }
                null
            }
        }

        private fun ensureTessDataReady(context: Context): File? {
            val rootDir = File(context.filesDir, "tesseract")
            val tessDir = File(rootDir, "tessdata")
            if (!tessDir.exists()) tessDir.mkdirs()

            for (fileName in REQUIRED_LANG_FILES) {
                val target = File(tessDir, fileName)
                if (target.exists() && target.length() > 100_000L) continue

                // Copy under another name first, so a copy cut short is never mistaken for the real file
                val partial = File(tessDir, "$fileName.part")
                try {
                    context.assets.open("tessdata/$fileName").use { input ->
                        FileOutputStream(partial).use { output ->
                            input.copyTo(output, bufferSize = 64 * 1024)
                        }
                    }
                    if (!partial.renameTo(target)) return null
                } catch (_: Exception) {
                    partial.delete()
                    return null
                }
            }
            return rootDir
        }

        private fun prepare(context: Context, uri: Uri, options: PrepareOptions): GrayImage? {
            val bitmap = decodeScaled(context, uri, options) ?: return null
            val width = bitmap.width
            val height = bitmap.height
            val pixels = IntArray(width * height)
            try {
                bitmap.getPixels(pixels, 0, width, 0, 0, width, height)
            } finally {
                bitmap.recycle()
            }
            val image = SlipImagePrep.flattenBackground(SlipImagePrep.argbToGray(pixels), width, height)
            if (options.removePictures) SlipImagePrep.removePictures(image)
            return image
        }

        /** Never holds the full-size photo in memory: it is decoded near the target size, then scaled. */
        private fun decodeScaled(context: Context, uri: Uri, options: PrepareOptions): Bitmap? {
            val resolver = context.contentResolver
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null

            val scale = min(
                1f,
                min(
                    options.maxWidth.toFloat() / bounds.outWidth,
                    options.maxHeight.toFloat() / bounds.outHeight
                )
            )
            val targetWidth = max(1, (bounds.outWidth * scale).toInt())
            val targetHeight = max(1, (bounds.outHeight * scale).toInt())

            var sampleSize = 1
            while (bounds.outWidth / (sampleSize * 2) >= targetWidth &&
                bounds.outHeight / (sampleSize * 2) >= targetHeight
            ) {
                sampleSize *= 2
            }
            val decodeOptions = BitmapFactory.Options().apply {
                inSampleSize = sampleSize
                inPreferredConfig = Bitmap.Config.ARGB_8888
            }
            val decoded = resolver.openInputStream(uri)?.use {
                BitmapFactory.decodeStream(it, null, decodeOptions)
            } ?: return null

            if (decoded.width <= targetWidth && decoded.height <= targetHeight) return decoded
            val scaled = Bitmap.createScaledBitmap(decoded, targetWidth, targetHeight, true)
            if (scaled !== decoded) decoded.recycle()
            return scaled
        }
    }
}
