package app.picplease.helper

import app.picplease.core.ApiError
import app.picplease.core.SessionLimits
import app.picplease.core.T0
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

/** docs/mobile/tests.md, UploadCoordinator (10). */
@OptIn(ExperimentalCoroutinesApi::class)
class UploadCoordinatorTest {
    @get:Rule val folder = TemporaryFolder()

    private fun TestScope.harness() = Harness(this, folder.root).also {
        it.coordinator.start("s1", SessionLimits.FALLBACK)
    }

    /** Submits one photo and lets its PUT be handed off. */
    private fun TestScope.uploading(h: Harness): UploadJob {
        assertTrue(h.coordinator.submit(Samples.RAW))
        runCurrent()
        return h.job()!!.also { assertEquals(UploadJob.Status.UPLOADING, it.status) }
    }

    private fun Harness.fileExists(job: UploadJob) = directory.resolve(job.fileName!!).exists()

    @Test fun orderOfCompressUrlAndHandOff() = runTest {
        val h = harness()
        val compressGate = CompletableDeferred<Unit>().also { h.compressor.gate = it }
        assertTrue(h.coordinator.submit(Samples.RAW))
        runCurrent()

        // The URL is asked for while compression is still running.
        assertTrue("issued p1" in h.log.items)
        assertFalse("compressed" in h.log.items)
        assertEquals(0, h.log.count("put"))
        assertEquals(UploadJob.Status.QUEUED, h.job()?.status)

        compressGate.complete(Unit)
        runCurrent()
        val items = h.log.items
        assertTrue(items.indexOf("put p1") > items.indexOf("compressed"))
        assertTrue(items.indexOf("put p1") > items.indexOf("issued p1"))
        val job = h.job()!!
        assertEquals(UploadJob.Status.UPLOADING, job.status)
        assertTrue(h.fileExists(job))
    }

    @Test fun limitReachedKeepsJobQueued() = runTest {
        val h = harness()
        h.api.fail("issue", ApiError.UPLOAD_LIMIT_REACHED)
        assertTrue(h.coordinator.submit(Samples.RAW))
        runCurrent()

        val job = h.job()!!
        assertEquals(UploadJob.Status.QUEUED, job.status)
        assertNull(job.ticket)
        assertTrue(job.fileName != null)
        assertEquals(1, h.coordinator.counts.value.awaitingUrl)

        advanceTimeBy(1_001)
        assertTrue("put p1" in h.log.items)
    }

    @Test fun expiredUrlAsksForNewOneThreeTimes() = runTest {
        val h = harness()
        val job = uploading(h)
        for (n in 2..4) {
            h.uploader.complete(job.id, UploadOutcome.HttpStatus(403))
            runCurrent()
            assertTrue("put p$n" in h.log.items)
        }
        assertEquals(4, h.log.count("issue"))
        assertEquals(UploadJob.Status.UPLOADING, h.job()?.status)
        assertEquals(4, h.job()?.urlsIssued)
    }

    @Test fun fourthFailureMarksFailed() = runTest {
        val h = harness()
        val job = uploading(h)
        repeat(3) {
            h.uploader.complete(job.id, UploadOutcome.HttpStatus(403))
            runCurrent()
        }
        h.uploader.complete(job.id, UploadOutcome.HttpStatus(403))
        runCurrent()
        assertEquals(UploadJob.Status.FAILED, h.job()?.status)
        assertEquals(4, h.log.count("issued"))
        assertEquals(UploadCounts(inFlight = 0, awaitingUrl = 0, sent = 0, failed = 1), h.coordinator.counts.value)
        assertFalse(h.fileExists(job))
    }

    @Test fun successTriggersConfirm() = runTest {
        val h = harness()
        val job = uploading(h)
        h.uploader.complete(job.id, UploadOutcome.Success)
        runCurrent()
        assertEquals(UploadJob.Status.DONE, h.job()?.status)
        assertTrue("confirm p1" in h.log.items)
        assertEquals(1, h.coordinator.counts.value.sent)
        assertTrue(h.coordinator.hasFreeSlot)
        assertFalse(h.fileExists(job))
    }

    @Test fun failedConfirmRetriesWithoutReuploading() = runTest {
        val h = harness()
        h.api.fail("confirm", ApiError.NETWORK, ApiError.INVALID_REQUEST)
        val job = uploading(h)
        h.uploader.complete(job.id, UploadOutcome.Success)
        runCurrent()
        assertEquals(UploadJob.Status.UPLOADED, h.job()?.status)

        advanceTimeBy(1_001) // First retry after 1 s.
        assertEquals(2, h.log.count("confirm"))
        assertEquals(UploadJob.Status.UPLOADED, h.job()?.status)
        advanceTimeBy(2_001) // Second after 2 s.
        assertEquals(UploadJob.Status.DONE, h.job()?.status)
        assertEquals(3, h.log.count("confirm"))
        assertEquals(1, h.log.count("put"))
    }

    @Test fun sessionGoneDiscards() = runTest {
        val h = harness()
        val gone = mutableListOf<String>()
        h.coordinator.onSessionGone = { gone += it }
        val first = uploading(h)
        h.api.fail("issue", ApiError.SESSION_GONE)
        assertTrue(h.coordinator.submit(Samples.RAW))
        runCurrent()

        assertEquals(listOf("s1"), gone)
        assertTrue(h.queue.jobs.all { it.status == UploadJob.Status.DISCARDED })
        assertEquals(listOf(first.id), h.uploader.cancelled)
        assertFalse(h.coordinator.submit(Samples.RAW)) // No new photos for that session.
        // A late completion of the cancelled PUT changes nothing.
        h.uploader.complete(first.id, UploadOutcome.Success)
        advanceUntilIdle()
        assertEquals(0, h.log.count("confirm"))
    }

    @Test fun recoverConfirmsFinishedJobs() = runTest {
        val h = harness()
        h.storedJob(
            UploadJob(
                id = "j1", sessionId = "s1", status = UploadJob.Status.UPLOADED, fileName = "j1.jpg",
                ticket = UploadJob.Ticket("p9", "https://r2.test/p9", emptyMap(), T0), urlsIssued = 1, createdAt = T0,
            ),
        )
        h.coordinator.recover()
        runCurrent()
        assertEquals(UploadJob.Status.DONE, h.job()?.status)
        assertEquals(listOf("confirm p9"), h.log.items)
    }

    @Test fun recoverReissuesQueuedJobs() = runTest {
        val h = harness()
        h.storedJob(UploadJob(id = "j1", sessionId = "s1", fileName = "j1.jpg", createdAt = T0))
        // Handed off before a force stop; WorkManager no longer has it and its URL expired.
        h.storedJob(
            UploadJob(
                id = "j2", sessionId = "s1", status = UploadJob.Status.UPLOADING, fileName = "j2.jpg",
                ticket = UploadJob.Ticket("p0", "https://r2.test/p0", emptyMap(), T0.minusSeconds(1)),
                urlsIssued = 1, createdAt = T0.plusSeconds(1),
            ),
        )
        h.coordinator.recover()
        runCurrent()
        assertEquals(2, h.log.count("put"))
        assertEquals(2, h.log.count("issue"))
        assertTrue(h.queue.jobs.all { it.status == UploadJob.Status.UPLOADING })
    }

    @Test fun stopLeavesUploadsRunning() = runTest {
        val h = harness()
        val job = uploading(h)
        h.coordinator.stop()

        assertTrue(h.uploader.cancelled.isEmpty())
        assertEquals(UploadJob.Status.UPLOADING, h.job()?.status)
        assertFalse(h.coordinator.submit(Samples.RAW))
        // The running PUT still gets confirmed.
        h.uploader.complete(job.id, UploadOutcome.Success)
        runCurrent()
        assertEquals(UploadJob.Status.DONE, h.job()?.status)
    }

    /** Not in the test list: the safety net `ConfirmWorker` uses after a relaunch. */
    @Test fun settleConfirmsAnUploadedJobNobodyIsConfirming() = runTest {
        val h = harness()
        h.storedJob(
            UploadJob(
                id = "j1", sessionId = "s1", status = UploadJob.Status.UPLOADED, fileName = "j1.jpg",
                ticket = UploadJob.Ticket("p9", "https://r2.test/p9", emptyMap(), T0), urlsIssued = 1, createdAt = T0,
            ),
        )
        assertTrue(h.coordinator.settle("j1"))
        assertEquals(UploadJob.Status.DONE, h.job()?.status)
        assertTrue(h.coordinator.settle("unknown"))
    }

    /** Not in the test list: an owner report (a new session showed "2 sent" from an earlier one). */
    @Test fun newSessionStartsAtZeroSent() = runTest {
        val h = harness()
        // Left behind by a session the app was stopped in before Done: two sent, one still uploading.
        h.storedJob(UploadJob(id = "old1", sessionId = "s0", status = UploadJob.Status.DONE, createdAt = T0))
        h.storedJob(UploadJob(id = "old2", sessionId = "s0", status = UploadJob.Status.DONE, createdAt = T0))
        h.storedJob(
            UploadJob(
                id = "old3", sessionId = "s0", status = UploadJob.Status.UPLOADING, fileName = "old3.jpg",
                ticket = UploadJob.Ticket("p0", "https://r2.test/p0", emptyMap(), T0.plusSeconds(600)),
                urlsIssued = 1, createdAt = T0,
            ),
        )
        h.coordinator.start("s1", SessionLimits.FALLBACK)
        assertEquals(0, h.coordinator.counts.value.sent)
        assertEquals(1, h.coordinator.counts.value.inFlight) // The earlier upload keeps going.
        assertEquals(listOf("old3"), h.queue.jobs.map { it.id })

        // When it finishes, it does not count for the new session either.
        h.queue.update(h.queue.find("old3")!!.copy(status = UploadJob.Status.DONE, fileName = null))
        assertEquals(0, h.coordinator.counts.value.sent)
    }

    /**
     * Not in the test list (owner question 2026-12-01): a photo left from an earlier session is never
     * sent to the current one. Its URL is asked for its own session, which the server refuses with the
     * current token; the photo is discarded and its file deleted.
     */
    @Test fun leftoverFromEarlierSessionIsRefusedAndDeleted() = runTest {
        val h = harness()
        h.api.tokenSession = "s1"
        val gone = mutableListOf<String>()
        h.coordinator.onSessionGone = { gone += it }
        // Handed off in session s0 before a force stop; its URL expired.
        h.storedJob(
            UploadJob(
                id = "old", sessionId = "s0", status = UploadJob.Status.UPLOADING, fileName = "old.jpg",
                ticket = UploadJob.Ticket("p0", "https://r2.test/p0", emptyMap(), T0.minusSeconds(1)),
                urlsIssued = 1, createdAt = T0,
            ),
        )

        h.coordinator.recover()
        runCurrent()
        assertEquals(listOf("s0"), gone)
        assertEquals(listOf("s0"), h.api.issuedFor)
        assertEquals(0, h.log.count("put"))
        assertEquals(UploadJob.Status.DISCARDED, h.queue.find("old")?.status)
        assertFalse(File(h.directory, "old.jpg").exists())
        // The current session goes on and its photos use its own session.
        assertTrue(h.coordinator.submit(Samples.RAW))
        runCurrent()
        assertEquals(1, h.log.count("put"))
        assertEquals(listOf("s0", "s1"), h.api.issuedFor)
    }

    /**
     * Not in the test list: a photo from an earlier session that reached the bucket before a force stop
     * is confirmed with the current token; the server answers NOT_FOUND (the photo is not in that
     * session), so it is never delivered there and its file is deleted.
     */
    @Test fun leftoverUploadedFromEarlierSessionIsNotConfirmedHere() = runTest {
        val h = harness()
        h.storedJob(
            UploadJob(
                id = "old", sessionId = "s0", status = UploadJob.Status.UPLOADED, fileName = "old.jpg",
                ticket = UploadJob.Ticket("p9", "https://r2.test/p9", emptyMap(), T0), urlsIssued = 1, createdAt = T0,
            ),
        )
        h.api.fail("confirm", ApiError.NOT_FOUND)

        h.coordinator.recover()
        runCurrent()
        assertEquals(UploadJob.Status.FAILED, h.queue.find("old")?.status)
        assertEquals(listOf("confirm p9"), h.log.items)
        assertFalse(File(h.directory, "old.jpg").exists())
    }
}
