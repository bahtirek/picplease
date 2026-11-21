import Foundation
import Testing

@testable import PicPleaseHelper

/// docs/mobile/tests.md, UploadQueue (5).
@MainActor
@Suite struct UploadQueueTests {
    let file = tempDirectory().appending(path: "jobs.json")
    let store: UploadJobStore

    init() { store = UploadJobStore(fileURL: file) }

    func makeQueue() -> UploadQueue { UploadQueue(store: store, limit: 5) }

    @Test func enqueueCountsAsInFlight() {
        let queue = makeQueue()
        #expect(queue.enqueue(sessionId: "s1") != nil)
        #expect(queue.inFlightCount == 1)
        #expect(queue.counts.inFlight == 1)
        // Saved to disk at once.
        #expect(UploadJobStore(fileURL: file).loadAll().count == 1)
    }

    @Test func sixthRefused() {
        let queue = makeQueue()
        for _ in 0..<5 { #expect(queue.enqueue(sessionId: "s1") != nil) }
        #expect(!queue.hasFreeSlot)
        #expect(queue.enqueue(sessionId: "s1") == nil)
        #expect(queue.inFlightCount == 5)
    }

    @Test func doneFreesSlot() {
        let queue = makeQueue()
        var jobs: [UploadJob] = []
        for _ in 0..<5 { jobs.append(queue.enqueue(sessionId: "s1")!) }
        jobs[0].status = .done
        queue.update(jobs[0])
        #expect(queue.hasFreeSlot)
        #expect(queue.counts == UploadCounts(inFlight: 4, awaitingUrl: 4, sent: 1, failed: 0))
        #expect(queue.enqueue(sessionId: "s1") != nil)
    }

    @Test func awaitingUrlCount() {
        let queue = makeQueue()
        var first = queue.enqueue(sessionId: "s1")!
        _ = queue.enqueue(sessionId: "s1")
        #expect(queue.awaitingUrlCount == 2)
        first.ticket = .init(photoId: "p1", url: URL(string: "https://r2.test/p1")!, headers: [:], expiresAt: .now)
        first.status = .uploading
        queue.update(first)
        #expect(queue.awaitingUrlCount == 1)
    }

    @Test func discardAll() {
        let queue = makeQueue()
        var withUrl = queue.enqueue(sessionId: "s1")!
        withUrl.ticket = .init(photoId: "p1", url: URL(string: "https://r2.test/p1")!, headers: [:], expiresAt: .now)
        withUrl.status = .uploading
        queue.update(withUrl)
        _ = queue.enqueue(sessionId: "s1")
        _ = queue.enqueue(sessionId: "other")

        // Finished: only photos without a URL go.
        #expect(queue.discardAll(sessionId: "s1", onlyWithoutUrl: true).count == 1)
        #expect(queue.inFlightCount == 2)
        // Gone: everything of the session goes.
        #expect(queue.discardAll(sessionId: "s1").map(\.id) == [withUrl.id])
        #expect(queue.inFlightCount == 1)
        #expect(queue.jobs.filter { $0.sessionId == "s1" }.allSatisfy { $0.status == .discarded })
    }

}
