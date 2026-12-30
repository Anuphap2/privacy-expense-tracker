package app.slipledger.android.ocr

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import com.googlecode.tesseract.android.TessBaseAPI
import java.io.Closeable
import java.io.File
import java.io.FileOutputStream
import kotlin.math.max
import kotlin.math.min

/**
 * Memory-safe On-Device OCR Session (100% local, zero image upload).
 *
 * Anti-leak guarantees:
 * 1. Two-pass BitmapFactory decoding with exact power-of-2 inSampleSize (never decodes 4K full bitmap into RAM).
 * 2. Every intermediate & final Bitmap is recycled in try/finally.
 * 3. Implements Closeable: native C++ TessBaseAPI (~35MB) is allocated ONLY during a scan batch
 *    and immediately released via tess.recycle() in close() so idle native heap returns to 0 MB.
 */
class OnDeviceSlipOcrSession private constructor(
    private val tess: TessBaseAPI
) : Closeable {

    private var closed = false

    fun readTextFromUri(context: Context, uri: Uri): String? {
        if (closed) return null
        val preprocessed = decodeAndPreprocess(context, uri) ?: return null
        return try {
            tess.setImage(preprocessed)
            val text = tess.utF8Text
            tess.clear()
            text?.trim()?.takeIf { it.isNotEmpty() }
        } catch (_: Exception) {
            null
        } finally {
            if (!preprocessed.isRecycled) {
                preprocessed.recycle()
            }
        }
    }

    override fun close() {
        if (!closed) {
            closed = true
            try {
                tess.recycle()
            } catch (_: Exception) {
                // Ignore native shutdown errors
            }
        }
    }

    companion object {
        private const val MAX_WIDTH_PX = 720
        private const val MAX_HEIGHT_PX = 1480
        private val REQUIRED_LANG_FILES = listOf("tha.traineddata", "eng.traineddata")

        fun open(context: Context): OnDeviceSlipOcrSession? {
            val appCtx = context.applicationContext
            val dataDir = ensureTessDataReady(appCtx) ?: return null
            val tess = TessBaseAPI()
            return try {
                val initialized = tess.init(dataDir.absolutePath, "tha+eng")
                if (!initialized) {
                    tess.recycle()
                    return null
                }
                tess.pageSegMode = TessBaseAPI.PageSegMode.PSM_SINGLE_BLOCK
                OnDeviceSlipOcrSession(tess)
            } catch (_: Exception) {
                try {
                    tess.recycle()
                } catch (_: Exception) {
                }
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

                try {
                    context.assets.open("tessdata/$fileName").use { input ->
                        FileOutputStream(target).use { output ->
                            input.copyTo(output, bufferSize = 32 * 1024)
                        }
                    }
                } catch (_: Exception) {
                    return null
                }
            }
            return rootDir
        }

        private fun decodeAndPreprocess(context: Context, uri: Uri): Bitmap? {
            val resolver = context.contentResolver

            // Pass 1: Read image bounds only (0 pixels allocated)
            val boundsOpts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            try {
                resolver.openInputStream(uri)?.use { stream ->
                    BitmapFactory.decodeStream(stream, null, boundsOpts)
                }
            } catch (_: Exception) {
                return null
            }

            val srcW = boundsOpts.outWidth
            val srcH = boundsOpts.outHeight
            if (srcW <= 0 || srcH <= 0) return null

            var sampleSize = 1
            while ((srcW / (sampleSize * 2)) >= MAX_WIDTH_PX && (srcH / (sampleSize * 2)) >= MAX_HEIGHT_PX) {
                sampleSize *= 2
            }
            // Also guard against ultra-wide images
            while ((srcW / sampleSize) > MAX_WIDTH_PX * 2) {
                sampleSize *= 2
            }

            // Pass 2: Decode downsampled mutable ARGB_8888 bitmap
            val decodeOpts = BitmapFactory.Options().apply {
                inSampleSize = sampleSize
                inPreferredConfig = Bitmap.Config.ARGB_8888
                inMutable = true
            }
            val decoded = try {
                resolver.openInputStream(uri)?.use { stream ->
                    BitmapFactory.decodeStream(stream, null, decodeOpts)
                }
            } catch (_: Exception) {
                null
            } ?: return null

            val working = if (decoded.width > MAX_WIDTH_PX || decoded.height > MAX_HEIGHT_PX) {
                val scale = min(
                    MAX_WIDTH_PX.toFloat() / decoded.width.toFloat(),
                    MAX_HEIGHT_PX.toFloat() / decoded.height.toFloat()
                )
                val targetW = max(1, (decoded.width * scale).toInt())
                val targetH = max(1, (decoded.height * scale).toInt())
                val scaled = Bitmap.createScaledBitmap(decoded, targetW, targetH, true)
                if (scaled !== decoded && !decoded.isRecycled) {
                    decoded.recycle()
                }
                if (scaled.isMutable) scaled else {
                    val copy = scaled.copy(Bitmap.Config.ARGB_8888, true)
                    scaled.recycle()
                    copy
                }
            } else if (decoded.isMutable) {
                decoded
            } else {
                val copy = decoded.copy(Bitmap.Config.ARGB_8888, true)
                decoded.recycle()
                copy
            }

            return try {
                applyOtsuBinarizationInPlace(working)
                working
            } catch (_: Exception) {
                if (!working.isRecycled) working.recycle()
                null
            }
        }

        /**
         * Fast grayscale + Otsu threshold + dark-mode slip auto-inversion in place (removes watermarks).
         */
        private fun applyOtsuBinarizationInPlace(bitmap: Bitmap) {
            val w = bitmap.width
            val h = bitmap.height
            val total = w * h
            val pixels = IntArray(total)
            bitmap.getPixels(pixels, 0, w, 0, 0, w, h)

            val hist = IntArray(256)
            var sumLum = 0L
            for (i in 0 until total) {
                val c = pixels[i]
                val r = (c ushr 16) and 0xFF
                val g = (c ushr 8) and 0xFF
                val b = c and 0xFF
                val lum = ((r * 77 + g * 150 + b * 29) ushr 8).coerceIn(0, 255)
                pixels[i] = lum
                hist[lum]++
                sumLum += lum
            }

            val darkBackground = (sumLum.toDouble() / total.toDouble()) < 115.0

            // Compute Otsu threshold
            var sumB = 0.0
            var wB = 0
            var maxVariance = -1.0
            var threshold = 155
            val totalSum = sumLum.toDouble()

            for (t in 0..255) {
                wB += hist[t]
                if (wB == 0) continue
                val wF = total - wB
                if (wF == 0) break
                sumB += (t * hist[t]).toDouble()
                val mB = sumB / wB
                val mF = (totalSum - sumB) / wF
                val diff = mB - mF
                val variance = wB.toDouble() * wF.toDouble() * diff * diff
                if (variance > maxVariance) {
                    maxVariance = variance
                    threshold = t
                }
            }

            val white = 0xFFFFFFFF.toInt()
            val black = 0xFF000000.toInt()
            for (i in 0 until total) {
                val lum = pixels[i]
                val isInk = if (darkBackground) lum >= threshold else lum < threshold
                pixels[i] = if (isInk) black else white
            }
            bitmap.setPixels(pixels, 0, w, 0, 0, w, h)
        }
    }
}
