package app.picplease.requester

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Environment
import android.provider.MediaStore
import java.io.File
import java.io.IOException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

enum class PhotoPermission { NOT_DETERMINED, GRANTED, DENIED }

/** Camera roll access (docs/mobile/requester.md, PhotoSaver). */
interface PhotoSaving {
    fun permissionStatus(): PhotoPermission
    suspend fun requestPermission(): PhotoPermission
    /** Saves the image file; returns its `content://` URI. */
    suspend fun save(file: File): String
    /** Deletes an item the app saved. */
    suspend fun delete(uri: String)
    fun openPhotosApp()
}

/**
 * MediaStore, Pictures/PicPlease. Android 10 and later saves its own photos and deletes them again with no
 * permission and no prompt, so the permission is always granted here.
 */
class PhotoSaver(private val context: Context) : PhotoSaving {
    private val resolver get() = context.contentResolver

    override fun permissionStatus() = PhotoPermission.GRANTED

    override suspend fun requestPermission() = PhotoPermission.GRANTED

    override suspend fun save(file: File): String = withContext(Dispatchers.IO) {
        val values = ContentValues().apply {
            put(MediaStore.Images.Media.DISPLAY_NAME, "PicPlease_${System.currentTimeMillis()}.jpg")
            put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg")
            put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/PicPlease")
            put(MediaStore.Images.Media.IS_PENDING, 1)
        }
        val collection = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
        val uri = resolver.insert(collection, values) ?: throw IOException("MediaStore insert failed")
        try {
            resolver.openOutputStream(uri)?.use { out -> file.inputStream().use { it.copyTo(out) } }
                ?: throw IOException("MediaStore stream missing")
            resolver.update(uri, ContentValues().apply { put(MediaStore.Images.Media.IS_PENDING, 0) }, null, null)
        } catch (e: Exception) {
            resolver.delete(uri, null, null)
            throw e
        }
        uri.toString()
    }

    override suspend fun delete(uri: String) {
        withContext(Dispatchers.IO) { resolver.delete(Uri.parse(uri), null, null) }
    }

    override fun openPhotosApp() {
        val intent = Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_GALLERY)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { context.startActivity(intent) }
    }
}
