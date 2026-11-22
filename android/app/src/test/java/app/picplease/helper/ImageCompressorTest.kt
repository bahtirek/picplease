package app.picplease.helper

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.media.ExifInterface
import java.io.ByteArrayInputStream
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.GraphicsMode

/** docs/mobile/tests.md, ImageCompressor (4). Real JPEG encoding and decoding (Robolectric native graphics). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class ImageCompressorTest {
    @get:Rule val folder = TemporaryFolder()
    private val compressor = ImageCompressor()
    private val maxBytes = 5 * 1024 * 1024

    @Test fun longestEdgeAtMost4032() {
        val output = compressor.compressNow(jpeg(5000, 3750), maxBytes)
        assertEquals(4032 to 3024, size(output))
    }

    @Test fun locationRemoved() {
        val input = jpeg(800, 600, gps = true)
        assertNotNull(exif(input).getAttribute(ExifInterface.TAG_GPS_LATITUDE)) // The fixture has it.
        val output = exif(compressor.compressNow(input, maxBytes))
        assertNull(output.getAttribute(ExifInterface.TAG_GPS_LATITUDE))
        assertNull(output.getAttribute(ExifInterface.TAG_GPS_LONGITUDE))
        assertNull(output.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL))
        assertNull(output.getAttribute(ExifInterface.TAG_USER_COMMENT))
    }

    @Test fun rotatedPhotoUpright() {
        // Stored 400x200, red left half and blue right half, tagged "rotate 90 clockwise to view".
        val output = compressor.compressNow(jpeg(400, 200, orientation = ExifInterface.ORIENTATION_ROTATE_90), maxBytes)
        assertEquals(200 to 400, size(output))
        val orientation = exif(output).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_UNDEFINED)
        assertTrue(orientation == ExifInterface.ORIENTATION_UNDEFINED || orientation == ExifInterface.ORIENTATION_NORMAL)
        val bitmap = BitmapFactory.decodeByteArray(output, 0, output.size)
        val top = bitmap.getPixel(100, 50)
        val bottom = bitmap.getPixel(100, 350)
        assertTrue(Color.red(top) > 200 && Color.blue(top) < 60)
        assertTrue(Color.blue(bottom) > 200 && Color.red(bottom) < 60)
    }

    @Test fun noUpscaling() {
        assertEquals(800 to 600, size(compressor.compressNow(jpeg(800, 600), maxBytes)))
    }

    /** A JPEG whose left half is red and right half blue, with EXIF written by ExifInterface. */
    private fun jpeg(width: Int, height: Int, orientation: Int = ExifInterface.ORIENTATION_NORMAL, gps: Boolean = false): ByteArray {
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        canvas.drawRect(0f, 0f, width / 2f, height.toFloat(), Paint().apply { color = Color.RED })
        canvas.drawRect(width / 2f, 0f, width.toFloat(), height.toFloat(), Paint().apply { color = Color.BLUE })
        val file = File(folder.root, "fixture-${System.nanoTime()}.jpg")
        file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, 90, it) }
        ExifInterface(file.path).apply {
            setAttribute(ExifInterface.TAG_ORIENTATION, orientation.toString())
            if (gps) {
                setAttribute(ExifInterface.TAG_GPS_LATITUDE, "48/1,51/1,30/1")
                setAttribute(ExifInterface.TAG_GPS_LATITUDE_REF, "N")
                setAttribute(ExifInterface.TAG_GPS_LONGITUDE, "2/1,17/1,40/1")
                setAttribute(ExifInterface.TAG_GPS_LONGITUDE_REF, "E")
                setAttribute(ExifInterface.TAG_DATETIME_ORIGINAL, "2026:11:21 10:00:00")
                setAttribute(ExifInterface.TAG_USER_COMMENT, "hello")
            }
            saveAttributes()
        }
        return file.readBytes()
    }

    private fun exif(data: ByteArray) = ExifInterface(ByteArrayInputStream(data))

    private fun size(data: ByteArray): Pair<Int, Int> {
        val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(data, 0, data.size, options)
        return options.outWidth to options.outHeight
    }
}
