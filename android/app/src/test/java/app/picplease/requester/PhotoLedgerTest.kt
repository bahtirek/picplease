package app.picplease.requester

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class PhotoLedgerTest {
    @get:Rule val folder = TemporaryFolder()
    private val file by lazy { File(folder.root, "ledger.json") }

    @Test fun statusAfterMarkSaved() {
        PhotoLedger(file).markSaved("p1", "s1", SavedLocation.CameraRoll("content://media/1"))
        val reopened = PhotoLedger(file)
        assertEquals(PhotoLedger.Status.SAVED, reopened.status("p1"))
        assertEquals(SavedLocation.CameraRoll("content://media/1"), reopened.entry("p1")?.location)
    }

    @Test fun unacknowledgedList() {
        val ledger = PhotoLedger(file)
        ledger.markSaved("p2", "s1", SavedLocation.Gallery("p2.jpg"))
        ledger.markSaved("p1", "s1", SavedLocation.CameraRoll("u1"))
        ledger.markSaved("p3", "s2", SavedLocation.CameraRoll("u3"))
        ledger.markAcknowledged("p2")
        assertEquals(listOf("p1"), ledger.unacknowledged("s1").map { it.photoId })
    }

    @Test fun markAcknowledged() {
        val ledger = PhotoLedger(file)
        ledger.markSaved("p1", "s1", SavedLocation.CameraRoll("u1"))
        ledger.markAcknowledged("p1")
        assertEquals(PhotoLedger.Status.ACKNOWLEDGED, PhotoLedger(file).status("p1"))
    }

    @Test fun clear() {
        val ledger = PhotoLedger(file)
        ledger.markSaved("p1", "s1", SavedLocation.CameraRoll("u1"))
        ledger.clear()
        assertNull(ledger.status("p1"))
        assertNull(PhotoLedger(file).status("p1"))
    }
}
