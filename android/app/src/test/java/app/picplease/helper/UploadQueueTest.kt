package app.picplease.helper

import app.picplease.core.T0
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** docs/mobile/tests.md, UploadQueue (5). */
class UploadQueueTest {
    @get:Rule val folder = TemporaryFolder()
    private val file by lazy { File(folder.root, "jobs.json") }
    private val store by lazy { UploadJobStore(file) }

    private fun makeQueue() = UploadQueue(store, 5)
    private fun ticket(id: String) = UploadJob.Ticket(id, "https://r2.test/$id", emptyMap(), T0)

    @Test fun enqueueCountsAsInFlight() {
        val queue = makeQueue()
        assertNotNull(queue.enqueue("s1"))
        assertEquals(1, queue.inFlightCount)
        assertEquals(1, queue.counts.value.inFlight)
        // Saved to disk at once.
        assertEquals(1, UploadJobStore(file).loadAll().size)
    }

    @Test fun sixthRefused() {
        val queue = makeQueue()
        repeat(5) { assertNotNull(queue.enqueue("s1")) }
        assertFalse(queue.hasFreeSlot)
        assertNull(queue.enqueue("s1"))
        assertEquals(5, queue.inFlightCount)
    }

    @Test fun doneFreesSlot() {
        val queue = makeQueue()
        val jobs = List(5) { queue.enqueue("s1")!! }
        queue.update(jobs[0].copy(status = UploadJob.Status.DONE))
        assertTrue(queue.hasFreeSlot)
        assertEquals(UploadCounts(inFlight = 4, awaitingUrl = 4, sent = 1, failed = 0), queue.counts.value)
        assertNotNull(queue.enqueue("s1"))
    }

    @Test fun awaitingUrlCount() {
        val queue = makeQueue()
        val first = queue.enqueue("s1")!!
        queue.enqueue("s1")
        assertEquals(2, queue.awaitingUrlCount)
        queue.update(first.copy(ticket = ticket("p1"), status = UploadJob.Status.UPLOADING))
        assertEquals(1, queue.awaitingUrlCount)
    }

    @Test fun discardAll() {
        val queue = makeQueue()
        val withUrl = queue.enqueue("s1")!!.copy(ticket = ticket("p1"), status = UploadJob.Status.UPLOADING)
        queue.update(withUrl)
        queue.enqueue("s1")
        queue.enqueue("other")

        // Finished: only photos without a URL go.
        assertEquals(1, queue.discardAll("s1", onlyWithoutUrl = true).size)
        assertEquals(2, queue.inFlightCount)
        // Gone: everything of the session goes.
        assertEquals(listOf(withUrl.id), queue.discardAll("s1").map { it.id })
        assertEquals(1, queue.inFlightCount)
        assertTrue(queue.jobs.filter { it.sessionId == "s1" }.all { it.status == UploadJob.Status.DISCARDED })
    }
}
