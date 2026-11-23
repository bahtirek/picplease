package app.picplease.requester

import app.picplease.core.PendingPhotos
import app.picplease.core.SessionState
import java.io.File
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

@OptIn(ExperimentalCoroutinesApi::class)
class ReceivingViewModelTest {
    @get:Rule val folder = TemporaryFolder()

    private val api = FakeRequesterApi()
    private val downloads by lazy { FakeDownloads(folder.root, api.calls) }
    private val saver = FakeSaver(api.calls)
    private val gallery = FakeGallery()
    private val ledger by lazy { PhotoLedger(File(folder.root, "ledger.json")) }

    private fun TestScope.model() =
        ReceivingViewModel("s1", api, downloads, saver, gallery, ledger, workScope())

    @Test fun downloadSaveAcknowledgeInOrder() = runTest {
        val model = model()
        model.photoReady("p1")
        advanceUntilIdle()
        assertEquals(listOf("url p1", "download p1", "save", "ack p1"), api.calls)
        assertEquals(PhotoLedger.Status.ACKNOWLEDGED, ledger.status("p1"))
        assertEquals(1, model.ui.value.savedCount)
        assertEquals(listOf("p1"), model.ui.value.photos.map { it.id })
    }

    @Test fun alreadySavedOnlyAcknowledged() = runTest {
        ledger.markSaved("p1", "s1", SavedLocation.CameraRoll("content://media/7"))
        val model = model()
        model.photoReady("p1")
        advanceUntilIdle()
        assertEquals(listOf("ack p1"), api.calls)
        assertEquals(SavedLocation.CameraRoll("content://media/7"), model.ui.value.photos.single().location)
    }

    @Test fun downloadFailureRetries() = runTest {
        downloads.failures = 1
        val model = model()
        model.photoReady("p1")
        advanceUntilIdle()
        assertEquals(2, api.calls.count { it == "download p1" })
        assertEquals(1, api.calls.count { it == "save" })
        assertEquals(PhotoLedger.Status.ACKNOWLEDGED, ledger.status("p1"))
    }

    @Test fun downloadFailingEveryTimeStaysPendingForNextSync() = runTest {
        downloads.failures = 3
        val model = model()
        model.photoReady("p1")
        advanceUntilIdle()
        assertFalse(api.calls.contains("save"))
        assertFalse(api.calls.contains("ack p1"))
        // The next catch-up lists it again and it goes through.
        model.apply(listOf(pendingPhoto("p1")))
        advanceUntilIdle()
        assertEquals(PhotoLedger.Status.ACKNOWLEDGED, ledger.status("p1"))
    }

    @Test fun acknowledgeFailureRetriesWithoutSavingTwice() = runTest {
        api.ackFailures = 1
        val model = model()
        model.photoReady("p1")
        advanceUntilIdle()
        assertEquals(1, api.calls.count { it == "save" })
        assertEquals(2, api.calls.count { it == "ack p1" })
        assertEquals(PhotoLedger.Status.ACKNOWLEDGED, ledger.status("p1"))
    }

    @Test fun permissionDeniedRoutesToGallery() = runTest {
        saver.permission = PhotoPermission.DENIED
        val model = model()
        model.photoReady("p1")
        advanceUntilIdle()
        assertFalse(api.calls.contains("save"))
        assertEquals(setOf("p1.jpg"), gallery.files.keys)
        assertTrue(model.ui.value.savedToGallery)
        assertEquals(SavedLocation.Gallery("p1.jpg"), ledger.entry("p1")?.location)
    }

    @Test fun oneAtATime() = runTest {
        downloads.delayMillis = 1_000
        val model = model()
        model.photoReady("p1")
        model.photoReady("p2")
        model.photoReady("p1")
        runCurrent()
        assertEquals(listOf("url p1", "download p1"), api.calls)
        advanceUntilIdle()
        assertEquals(
            listOf("url p1", "download p1", "save", "ack p1", "url p2", "download p2", "save", "ack p2"),
            api.calls,
        )
    }

    @Test fun removeDeletesFromCameraRollAndList() = runTest {
        val model = model()
        model.photoReady("p1")
        advanceUntilIdle()
        val photo = model.ui.value.photos.single()
        model.remove(photo)
        assertEquals(listOf("content://media/1"), saver.deleted)
        assertTrue(model.ui.value.photos.isEmpty())
        assertFalse(model.ui.value.removeFailed)
    }

    @Test fun stopCancelsDownloadsLetsSavingFinishAndDiscardsTheRest() = runTest {
        // A download in progress is cancelled; nothing is saved.
        downloads.delayMillis = 1_000
        val downloading = model()
        downloading.photoReady("p1")
        downloading.photoReady("p2")
        runCurrent()
        launch { downloading.stop() }
        advanceUntilIdle()
        assertEquals(1, downloads.cancelled)
        assertEquals(listOf("url p1", "download p1"), api.calls)

        // A photo being saved finishes and is acknowledged; the rest is discarded.
        api.calls.clear()
        downloads.delayMillis = 0
        saver.delayMillis = 1_000
        val saving = model()
        saving.photoReady("p3")
        saving.photoReady("p4")
        runCurrent()
        assertEquals(ReceivingViewModel.Stage.SAVING, saving.stage)
        launch { saving.stop() }
        advanceUntilIdle()
        assertEquals(listOf("url p3", "download p3", "save", "ack p3"), api.calls)
        assertEquals(1, saving.savedCount)
        saving.photoReady("p5")
        advanceUntilIdle()
        assertFalse(api.calls.contains("url p5"))
    }

    @Test fun moreOnTheWayOnlyWhenSomethingIsComing() = runTest {
        val model = model()
        api.pending = PendingPhotos(SessionState.CLAIMED, emptyList(), uploading = 0)
        assertFalse(model.isMoreOnTheWay())
        api.pending = PendingPhotos(SessionState.CLAIMED, emptyList(), uploading = 1)
        assertTrue(model.isMoreOnTheWay())
        api.pending = PendingPhotos(SessionState.CLAIMED, listOf(pendingPhoto("p1")), uploading = 0)
        assertTrue(model.isMoreOnTheWay())
        // Listed photos are queued, so the next ask answers from the queue.
        api.calls.clear()
        assertTrue(model.isMoreOnTheWay())
        assertFalse(api.calls.contains("list"))
        advanceUntilIdle()
        assertEquals(PhotoLedger.Status.ACKNOWLEDGED, ledger.status("p1"))
    }

    @Test fun moreOnTheWayWhenServerDoesNotAnswer() = runTest {
        val model = model()
        api.listDelayMillis = 10_000
        val started = testScheduler.currentTime
        assertTrue(model.isMoreOnTheWay())
        assertEquals(3_000, testScheduler.currentTime - started)
    }

    /** Not in the test list: an owner report (after a restart in the background, Receiving showed only new photos). */
    @Test fun restartKeepsTheSessionsPhotos() = runTest {
        ledger.markSaved("p2", "s1", SavedLocation.CameraRoll("u2"), savedAt = 2)
        ledger.markSaved("p1", "s1", SavedLocation.CameraRoll("u1"), savedAt = 1)
        ledger.markSaved("x1", "s0", SavedLocation.CameraRoll("ux"), savedAt = 0) // Another session.
        ledger.markAcknowledged("p1")
        ledger.markAcknowledged("p2")

        val model = model() // A new process: a new model for the same session.
        assertEquals(listOf("p1", "p2"), model.ui.value.photos.map { it.id })
        assertEquals(2, model.ui.value.savedCount)

        model.photoReady("p3")
        advanceUntilIdle()
        assertEquals(listOf("p1", "p2", "p3"), model.ui.value.photos.map { it.id })
        assertEquals(3, model.ui.value.savedCount)

        // A removed photo stays removed after the next restart.
        model.remove(model.ui.value.photos.first())
        val again = model()
        assertEquals(listOf("p2", "p3"), again.ui.value.photos.map { it.id })
        assertEquals(3, again.ui.value.savedCount)
    }
}
