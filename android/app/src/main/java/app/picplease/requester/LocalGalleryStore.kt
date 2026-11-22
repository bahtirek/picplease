package app.picplease.requester

import java.io.File

/**
 * In-app gallery, used when photo access is denied (an iOS case; Android 10 and later
 * needs no permission to save). Files live in the no-backup
 * directory until the user removes them.
 */
interface LocalGalleryStoring {
    /** Copies the file in; returns the stored file name. */
    fun add(file: File, photoId: String): String
    fun file(fileName: String): File
    /** Newest first. */
    fun list(): List<File>
    fun remove(fileName: String)
}

class LocalGalleryStore(private val directory: File) : LocalGalleryStoring {
    override fun add(file: File, photoId: String): String {
        directory.mkdirs()
        val name = "$photoId.jpg"
        file.copyTo(file(name), overwrite = true)
        return name
    }

    override fun file(fileName: String) = File(directory, fileName)

    override fun list(): List<File> =
        (directory.listFiles() ?: emptyArray()).filter { it.extension == "jpg" }.sortedByDescending { it.lastModified() }

    override fun remove(fileName: String) {
        file(fileName).delete()
    }
}
