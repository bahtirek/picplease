package app.picplease.helper

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import kotlin.math.max
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class CompressException : Exception("Photo could not be compressed")

/**
 * Bakes in the orientation, resizes so the longest edge is at most 4032 (a 12 MP photo stays full size; never upscales), encodes JPEG at quality
 * 80 and writes no metadata (`Bitmap.compress` writes no EXIF, so no location leaves the phone;
 * docs/mobile/helper.md). Runs off the main thread. Like iOS and the web page: over `maxBytes`, it tries quality
 * 50, then 35, then gives up.
 */
class ImageCompressor(private val maxEdge: Int = 4032, quality: Int = 80) : ImageCompressing {
    private val qualities = listOf(quality, 50, 35).filter { it <= quality }

    override suspend fun compress(data: ByteArray, maxBytes: Int): ByteArray =
        withContext(Dispatchers.Default) { compressNow(data, maxBytes) }

    fun compressNow(data: ByteArray, maxBytes: Int): ByteArray {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(data, 0, data.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw CompressException()

        // Decode at the smallest power-of-two reduction that still has the target size, then scale exactly.
        val longest = max(bounds.outWidth, bounds.outHeight)
        var sample = 1
        while (longest / (sample * 2) >= maxEdge) sample *= 2
        val decoded = BitmapFactory.decodeByteArray(
            data, 0, data.size, BitmapFactory.Options().apply { inSampleSize = sample },
        ) ?: throw CompressException()

        val orientation = runCatching {
            ExifInterface(ByteArrayInputStream(data))
                .getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
        }.getOrDefault(ExifInterface.ORIENTATION_NORMAL)

        val scale = minOf(1f, maxEdge.toFloat() / max(decoded.width, decoded.height))
        val matrix = orientationMatrix(orientation).apply { postScale(scale, scale) }
        val upright = if (matrix.isIdentity) decoded
        else Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true)
        try {
            for (quality in qualities) {
                val out = ByteArrayOutputStream()
                if (!upright.compress(Bitmap.CompressFormat.JPEG, quality, out)) throw CompressException()
                if (out.size() <= maxBytes) return out.toByteArray()
            }
            throw CompressException()
        } finally {
            if (upright !== decoded) upright.recycle()
            decoded.recycle()
        }
    }

    companion object {
        /** The transform that shows an image with this EXIF orientation upright. */
        fun orientationMatrix(orientation: Int): Matrix = Matrix().apply {
            when (orientation) {
                ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> postScale(-1f, 1f)
                ExifInterface.ORIENTATION_ROTATE_180 -> postRotate(180f)
                ExifInterface.ORIENTATION_FLIP_VERTICAL -> postScale(1f, -1f)
                ExifInterface.ORIENTATION_TRANSPOSE -> {
                    postRotate(90f)
                    postScale(-1f, 1f)
                }
                ExifInterface.ORIENTATION_ROTATE_90 -> postRotate(90f)
                ExifInterface.ORIENTATION_TRANSVERSE -> {
                    postRotate(-90f)
                    postScale(-1f, 1f)
                }
                ExifInterface.ORIENTATION_ROTATE_270 -> postRotate(-90f)
            }
        }
    }
}
