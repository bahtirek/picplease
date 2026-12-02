import Foundation
import Testing

@testable import PicPleaseCore
@testable import PicPleaseHelper

/// docs/mobile/tests.md, UploadCoordinator (10).
@MainActor
@Suite struct UploadCoordinatorTests {
    let h = Harness()

    init() {
        h.coordinator.start(sessionId: "s1", limits: .fallback)
    }

    /// Submits one photo and waits for its PUT to be handed off.
    func uploading() async -> UploadJob {
        #expect(h.coordinator.submit(Data("raw".utf8)))
        _ = await eventually { h.job()?.status == .uploading }
        return h.job()!
    }

    @Test func orderOfCompressUrlAndHandOff() async throws {
        let compressGate = SleepGate()
        h.compressor.gate = compressGate
        #expect(h.coordinator.submit(Data("raw".utf8)))

        // The URL is asked for while compression is still running.
        #expect(await eventually { h.log.items.contains("issued p1") && compressGate.waiting == 1 })
        #expect(h.log.count("put") == 0)
        #expect(h.job()?.status == .queued)

        compressGate.fire()
        #expect(await eventually { h.log.count("put") == 1 })
        let items = h.log.items
        #expect(items.firstIndex(of: "put p1")! > items.firstIndex(of: "compressed")!)
        #expect(items.firstIndex(of: "put p1")! > items.firstIndex(of: "issued p1")!)
        let job = try #require(h.job())
        #expect(job.status == .uploading)
        #expect(FileManager.default.fileExists(atPath: h.directory.appending(path: job.fileName!).path()))
    }

    @Test func limitReachedKeepsJobQueued() async {
        h.api.fail("issue", with: .uploadLimitReached)
        #expect(h.coordinator.submit(Data("raw".utf8)))

        #expect(await eventually { h.gate.waiting == 1 && h.job()?.fileName != nil })
        #expect(h.job()?.status == .queued)
        #expect(h.job()?.ticket == nil)
        #expect(h.coordinator.counts.awaitingUrl == 1)

        h.gate.fire()
        #expect(await eventually { h.log.items.contains("put p1") })
    }

    @Test func expiredUrlAsksForNewOneThreeTimes() async {
        let job = await uploading()
        for n in 2...4 {
            h.uploader.complete(job.id, .httpStatus(403))
            #expect(await eventually { h.log.items.contains("put p\(n)") })
        }
        #expect(h.log.count("issue") == 4)
        #expect(h.job()?.status == .uploading)
        #expect(h.job()?.urlsIssued == 4)
    }

    @Test func fourthFailureMarksFailed() async {
        let job = await uploading()
        for n in 2...4 {
            h.uploader.complete(job.id, .httpStatus(403))
            _ = await eventually { h.log.items.contains("put p\(n)") }
        }
        h.uploader.complete(job.id, .httpStatus(403))
        #expect(await eventually { h.job()?.status == .failed })
        #expect(h.log.count("issued") == 4)
        #expect(h.coordinator.counts == UploadCounts(inFlight: 0, awaitingUrl: 0, sent: 0, failed: 1))
        #expect(!FileManager.default.fileExists(atPath: h.directory.appending(path: job.fileName!).path()))
    }

    @Test func successTriggersConfirm() async {
        let job = await uploading()
        h.uploader.complete(job.id, .success)
        #expect(await eventually { h.job()?.status == .done })
        #expect(h.log.items.contains("confirm p1"))
        #expect(h.coordinator.counts.sent == 1)
        #expect(h.coordinator.hasFreeSlot)
        #expect(!FileManager.default.fileExists(atPath: h.directory.appending(path: job.fileName!).path()))
    }

    @Test func failedConfirmRetriesWithoutReuploading() async {
        h.api.fail("confirm", with: .network, .invalidRequest)
        let job = await uploading()
        h.uploader.complete(job.id, .success)

        #expect(await eventually { h.gate.waiting == 1 })
        #expect(h.job()?.status == .uploaded)
        h.gate.fire()
        #expect(await eventually { h.gate.waiting == 1 })
        h.gate.fire()
        #expect(await eventually { h.job()?.status == .done })
        #expect(h.log.count("confirm") == 3)
        #expect(h.log.count("put") == 1)
        #expect(h.gate.requested == [1, 2])
    }

    @Test func sessionGoneDiscards() async {
        var gone: [String] = []
        h.coordinator.onSessionGone = { gone.append($0) }
        let first = await uploading()
        h.api.fail("issue", with: .sessionGone)
        #expect(h.coordinator.submit(Data("raw".utf8)))

        #expect(await eventually { gone == ["s1"] })
        #expect(h.queue.jobs.allSatisfy { $0.status == .discarded })
        #expect(h.uploader.cancelled == [first.id])
        #expect(!h.coordinator.submit(Data("raw".utf8)))  // No new photos for that session.
        // A late completion of the cancelled PUT changes nothing.
        h.uploader.complete(first.id, .success)
        try? await Task.sleep(for: .milliseconds(20))
        #expect(h.log.count("confirm") == 0)
    }

    @Test func recoverConfirmsFinishedJobs() async {
        var job = UploadJob(sessionId: "s1", createdAt: Samples.date)
        job.status = .uploaded
        job.fileName = "\(job.id).jpg"
        job.ticket = .init(
            photoId: "p9", url: URL(string: "https://r2.test/p9")!, headers: [:], expiresAt: Samples.date)
        try? Data("jpeg".utf8).write(to: h.directory.appending(path: job.fileName!))
        h.jobStore.insert(job)

        await h.coordinator.recover()
        #expect(await eventually { h.job()?.status == .done })
        #expect(h.log.items == ["confirm p9"])
    }

    @Test func recoverReissuesQueuedJobs() async {
        var job = UploadJob(sessionId: "s1", createdAt: Samples.date)
        job.fileName = "\(job.id).jpg"
        try? Data("jpeg".utf8).write(to: h.directory.appending(path: job.fileName!))
        h.jobStore.insert(job)
        // Handed off before the app was swiped away; the OS no longer has it and its URL expired.
        var lost = UploadJob(sessionId: "s1", createdAt: Samples.date.addingTimeInterval(1))
        lost.status = .uploading
        lost.fileName = "\(lost.id).jpg"
        lost.urlsIssued = 1
        lost.ticket = .init(
            photoId: "p0", url: URL(string: "https://r2.test/p0")!, headers: [:],
            expiresAt: Samples.date.addingTimeInterval(-1))
        try? Data("jpeg".utf8).write(to: h.directory.appending(path: lost.fileName!))
        h.jobStore.insert(lost)

        await h.coordinator.recover()
        #expect(await eventually { h.log.count("put") == 2 })
        #expect(h.log.count("issue") == 2)
        #expect(h.queue.jobs.allSatisfy { $0.status == .uploading })
    }

    @Test func stopLeavesUploadsRunning() async {
        let job = await uploading()
        h.coordinator.stop()

        #expect(h.uploader.cancelled.isEmpty)
        #expect(h.job()?.status == .uploading)
        #expect(!h.coordinator.submit(Data("raw".utf8)))
        // The running PUT still gets confirmed.
        h.uploader.complete(job.id, .success)
        #expect(await eventually { h.job()?.status == .done })
    }

    /// Not in the test list: an owner report (a new session showed "2 sent" from an earlier one).
    @Test func newSessionStartsAtZeroSent() {
        // Left behind by a session the app was stopped in before Done: two sent, one still uploading.
        for _ in 0..<2 {
            var done = UploadJob(sessionId: "s0", createdAt: Samples.date)
            done.status = .done
            h.jobStore.insert(done)
        }
        var running = UploadJob(sessionId: "s0", createdAt: Samples.date)
        running.status = .uploading
        h.jobStore.insert(running)

        h.coordinator.start(sessionId: "s1", limits: .fallback)
        #expect(h.coordinator.counts.sent == 0)
        #expect(h.coordinator.counts.inFlight == 1)  // The earlier upload keeps going.
        #expect(h.queue.jobs.map(\.id) == [running.id])

        // When it finishes, it does not count for the new session either.
        running.status = .done
        h.queue.update(running)
        #expect(h.coordinator.counts.sent == 0)
    }

    /// Not in the test list (owner question 2026-12-01): a photo left from an earlier session is
    /// never sent to the current one. Its URL is asked for its own session, which the server refuses
    /// with the current token; the photo is discarded and its file deleted.
    @Test func leftoverFromEarlierSessionIsRefusedAndDeleted() async {
        h.api.tokenSession = "s1"
        var gone: [String] = []
        h.coordinator.onSessionGone = { gone.append($0) }
        // Handed off in session s0 before the app was swiped away; its URL expired.
        var left = UploadJob(sessionId: "s0", createdAt: Samples.date)
        left.status = .uploading
        left.fileName = "\(left.id).jpg"
        left.urlsIssued = 1
        left.ticket = .init(
            photoId: "p0", url: URL(string: "https://r2.test/p0")!, headers: [:],
            expiresAt: Samples.date.addingTimeInterval(-1))
        let file = h.directory.appending(path: left.fileName!)
        try? Data("jpeg".utf8).write(to: file)
        h.jobStore.insert(left)

        await h.coordinator.recover()
        #expect(await eventually { gone == ["s0"] })
        #expect(h.api.issuedFor == ["s0"])
        #expect(h.log.count("put") == 0)
        #expect(h.queue.find(left.id)?.status == .discarded)
        #expect(!FileManager.default.fileExists(atPath: file.path()))
        // The current session goes on and its photos use its own session.
        #expect(h.coordinator.submit(Data("raw".utf8)))
        #expect(await eventually { h.log.count("put") == 1 })
        #expect(h.api.issuedFor == ["s0", "s1"])
    }

    /// Not in the test list: a photo from an earlier session that reached the bucket before the app
    /// was swiped away is confirmed with the current token; the server answers NOT_FOUND (the photo
    /// is not in that session), so it is never delivered there and its file is deleted.
    @Test func leftoverUploadedFromEarlierSessionIsNotConfirmedHere() async {
        var left = UploadJob(sessionId: "s0", createdAt: Samples.date)
        left.status = .uploaded
        left.fileName = "\(left.id).jpg"
        left.ticket = .init(
            photoId: "p9", url: URL(string: "https://r2.test/p9")!, headers: [:], expiresAt: Samples.date)
        let file = h.directory.appending(path: left.fileName!)
        try? Data("jpeg".utf8).write(to: file)
        h.jobStore.insert(left)
        h.api.fail("confirm", with: .notFound)

        await h.coordinator.recover()
        #expect(await eventually { h.queue.find(left.id)?.status == .failed })
        #expect(h.log.items == ["confirm p9"])
        #expect(!FileManager.default.fileExists(atPath: file.path()))
    }
}
