import Foundation
import PicPleaseCore

/// What the camera and the store need from the upload pipeline. `UploadCoordinator` in the app.
@MainActor
public protocol HelperUploads: AnyObject {
    var hasFreeSlot: Bool { get }
    /// The session's in-flight limit.
    var limit: Int { get }
    /// Called when an answer says the session finished (`SESSION_FINISHED`) or is gone.
    var onSessionFinished: ((String) -> Void)? { get set }
    var onSessionGone: ((String) -> Void)? { get set }
    var counts: UploadCounts { get }
    func observeCounts() -> AsyncStream<UploadCounts>
    /// Starts taking photos for a claimed session.
    func start(sessionId: String, limits: SessionLimits)
    /// Takes a slot and runs the pipeline. False when no slot is free or no session is started.
    @discardableResult func submit(_ photo: Data) -> Bool
    /// Waits until every captured photo has its URL, or the timeout.
    func waitForUrls(timeout: TimeInterval) async
    /// Finished: photos still without a URL are discarded, the rest drain.
    func handleSessionFinished(_ sessionId: String)
    /// Gone (revoked, expired, closed): everything of that session is discarded and cancelled.
    func handleSessionEnded(_ sessionId: String)
    /// No new photos. Uploads already handed off keep running and are confirmed.
    func stop()
    /// Forgets the session's finished records and files (after Done).
    func clear(_ sessionId: String)
    func recover() async
}

/// Runs the upload pipeline (docs/mobile/helper.md): compress and issue the URL in parallel, save the job,
/// hand off to the OS, confirm, clean up. Retries follow the web page (docs/PROGRESS.md, web W4):
/// - issue and confirm: network, rate limited and server errors (and, for confirm, "object not there yet")
///   are retried after 1, 2, 4, 8, 15, 15, 15 s. A full limit keeps the job queued and keeps retrying.
/// - PUT: a network error or 5xx retries the same URL after 1, 2, 4 s; a 4xx (expired or refused signature)
///   or running out of those retries gets a new URL, up to 3 new URLs, then the job fails.
@MainActor
public final class UploadCoordinator: HelperUploads {
    static let retryDelays: [TimeInterval] = [1, 2, 4, 8, 15, 15, 15]
    static let putRetryDelays: [TimeInterval] = [1, 2, 4]
    /// The first URL plus 3 new ones.
    static let maxUrls = 4

    private let api: HelperAPI
    private let queue: UploadQueue
    private let uploader: BackgroundUploading
    private let compressor: ImageCompressing
    private let directory: URL
    private let now: @Sendable () -> Date
    private let sleep: @Sendable (TimeInterval) async throws -> Void

    /// Called when an answer says the session finished (`SESSION_FINISHED`) or is gone.
    public var onSessionFinished: ((String) -> Void)?
    public var onSessionGone: ((String) -> Void)?

    private var sessionId: String?
    private var maxPhotoBytes: Int
    /// Running work per job (issue loops, retries, confirm), cancelled when the job is discarded.
    private var work: [String: (token: UUID, task: Task<Void, Never>)] = [:]

    public init(
        api: HelperAPI,
        queue: UploadQueue,
        uploader: BackgroundUploading,
        compressor: ImageCompressing,
        directory: URL,
        maxPhotoBytes: Int = SessionLimits.fallback.maxPhotoBytes,
        now: @escaping @Sendable () -> Date = { Date() },
        sleep: @escaping @Sendable (TimeInterval) async throws -> Void = { try await Task.sleep(for: .seconds($0)) }
    ) {
        self.api = api
        self.queue = queue
        self.uploader = uploader
        self.compressor = compressor
        self.directory = directory
        self.maxPhotoBytes = maxPhotoBytes
        self.now = now
        self.sleep = sleep
        uploader.setHandler { [weak self] jobId, outcome in
            Task { @MainActor in self?.onUploadFinished(jobId, outcome) }
        }
    }

    // MARK: HelperUploads

    public var hasFreeSlot: Bool { queue.hasFreeSlot }
    public var limit: Int { queue.limit }
    public var counts: UploadCounts { queue.counts }
    public func observeCounts() -> AsyncStream<UploadCounts> { queue.observeCounts() }

    /// Also forgets what is over from other sessions (left behind when the app was stopped before Done), so a
    /// new session starts at "0 sent". Uploads of an earlier session still running keep going.
    public func start(sessionId: String, limits: SessionLimits) {
        self.sessionId = sessionId
        queue.limit = limits.maxInFlight
        maxPhotoBytes = limits.maxPhotoBytes
        for job in queue.jobs where job.sessionId != sessionId && !job.status.isInFlight {
            deleteFile(job)
            queue.delete(job.id)
        }
        queue.session = sessionId
    }

    @discardableResult
    public func submit(_ photo: Data) -> Bool {
        guard let sessionId, let job = queue.enqueue(sessionId: sessionId) else { return false }
        run(job.id) { await self.process(job.id, photo: photo) }
        return true
    }

    public func waitForUrls(timeout: TimeInterval) async {
        guard queue.awaitingUrlCount > 0 else { return }
        let counts = queue.observeCounts()
        let sleep = self.sleep
        await withTaskGroup(of: Void.self) { group in
            group.addTask {
                for await value in counts where value.awaitingUrl == 0 { return }
            }
            group.addTask { try? await sleep(timeout) }
            await group.next()
            group.cancelAll()
        }
    }

    public func handleSessionFinished(_ sessionId: String) {
        if self.sessionId == sessionId { self.sessionId = nil }
        discard(queue.discardAll(sessionId: sessionId, onlyWithoutUrl: true))
    }

    public func handleSessionEnded(_ sessionId: String) {
        if self.sessionId == sessionId { self.sessionId = nil }
        discard(queue.discardAll(sessionId: sessionId))
    }

    public func stop() {
        sessionId = nil
    }

    public func clear(_ sessionId: String) {
        for job in queue.jobs where job.sessionId == sessionId && !job.status.isInFlight {
            deleteFile(job)
            queue.delete(job.id)
        }
    }

    /// After a relaunch: confirms jobs that finished uploading, hands off again the ones the OS lost,
    /// re-issues URLs for queued ones, and removes files of jobs that are over.
    public func recover() async {
        let active = await uploader.activeJobIds()
        for job in queue.jobs where work[job.id] == nil {
            switch job.status {
            case .done, .failed, .discarded:
                deleteFile(job)
            case .uploaded:
                run(job.id) { await self.confirm(job.id) }
            case .uploading where active.contains(job.id):
                break
            case .uploading:
                run(job.id) { await self.uploadAgain(job.id) }
            case .queued:
                guard job.fileName != nil else {
                    var lost = job
                    lost.status = .discarded
                    queue.update(lost)
                    continue
                }
                run(job.id) { await self.issueAndHandOff(job.id) }
            }
        }
    }

    // MARK: Pipeline

    /// Compress and get the URL in parallel; the file is saved as soon as it is ready, then the hand-off.
    private func process(_ jobId: String, photo: Data) async {
        async let gotTicket = obtainTicket(jobId)
        let jpeg = try? await compressor.compress(photo, maxBytes: maxPhotoBytes)
        guard var job = queue.find(jobId), job.status == .queued else { return }
        let fileName = "\(job.id).jpg"
        let saved: Bool
        if let jpeg {
            saved =
                (try? jpeg.write(
                    to: directory.appending(path: fileName),
                    options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])) != nil
        } else {
            saved = false
        }
        guard saved else {
            fail(job)  // An issued URL is swept by the server after it expires.
            return
        }
        job.fileName = fileName
        queue.update(job)
        if await gotTicket { handOff(jobId) }
    }

    /// Issues a URL (retrying) and hands off once the file is there.
    func issueAndHandOff(_ jobId: String) async {
        if await obtainTicket(jobId) { handOff(jobId) }
    }

    /// Asks for a URL until one comes, the job is no longer queued, or the retries run out.
    /// True when the job now has a URL.
    private func obtainTicket(_ jobId: String) async -> Bool {
        var attempt = 0
        while true {
            guard var job = queue.find(jobId), job.status == .queued, !Task.isCancelled else { return false }
            if job.ticket != nil { return true }
            if job.urlsIssued >= Self.maxUrls {
                fail(job)
                return false
            }
            do {
                let ticket = try await api.issueUploadUrl(job.sessionId)
                guard var current = queue.find(jobId), current.status == .queued else { return false }
                current.ticket = .init(ticket)
                current.urlsIssued += 1
                current.putRetries = 0
                queue.update(current)
                return true
            } catch .uploadLimitReached {
                // Keep the job queued; a slot frees when the server sweeps or confirms one.
                let delay = Self.retryDelays[min(attempt, Self.retryDelays.count - 1)]
                attempt += 1
                guard (try? await sleep(delay)) != nil else { return false }
            } catch .network, .rateLimited, .server {
                guard attempt < Self.retryDelays.count else {
                    if let current = queue.find(jobId) { fail(current) }
                    return false
                }
                let delay = Self.retryDelays[attempt]
                attempt += 1
                guard (try? await sleep(delay)) != nil else { return false }
            } catch .sessionFinished {
                sessionFinished(job.sessionId)
                return false
            } catch .sessionGone, .unauthorized {
                sessionGone(job.sessionId)
                return false
            } catch {
                job = queue.find(jobId) ?? job
                fail(job)
                return false
            }
        }
    }

    private func handOff(_ jobId: String) {
        guard var job = queue.find(jobId), job.status == .queued || job.status == .uploading,
            let ticket = job.ticket, let fileName = job.fileName
        else { return }
        job.status = .uploading
        queue.update(job)
        uploader.start(jobId: job.id, file: directory.appending(path: fileName), ticket: ticket)
    }

    func onUploadFinished(_ jobId: String, _ outcome: UploadOutcome) {
        guard var job = queue.find(jobId), job.status == .uploading else { return }
        switch outcome {
        case .success:
            job.status = .uploaded
            queue.update(job)
            run(jobId) { await self.confirm(jobId) }
        case .httpStatus(let status) where (400..<500).contains(status):
            newUrl(&job)
        case .httpStatus, .transportError:
            if job.putRetries < Self.putRetryDelays.count, let ticket = job.ticket, ticket.expiresAt > now() {
                let delay = Self.putRetryDelays[job.putRetries]
                job.putRetries += 1
                queue.update(job)
                run(jobId) {
                    guard (try? await self.sleep(delay)) != nil else { return }
                    self.handOff(jobId)
                }
            } else {
                newUrl(&job)
            }
        }
    }

    /// The URL was refused or ran out of retries: back to queued for a new one, unless 4 were used.
    private func newUrl(_ job: inout UploadJob) {
        guard job.urlsIssued < Self.maxUrls else {
            fail(job)
            return
        }
        job.status = .queued
        job.ticket = nil
        job.putRetries = 0
        queue.update(job)
        let jobId = job.id
        run(jobId) { await self.issueAndHandOff(jobId) }
    }

    /// After a relaunch, for a job the OS no longer has: the same URL if still valid, else a new one.
    private func uploadAgain(_ jobId: String) async {
        guard var job = queue.find(jobId) else { return }
        if let ticket = job.ticket, ticket.expiresAt > now().addingTimeInterval(30) {
            handOff(jobId)
        } else {
            newUrl(&job)
        }
    }

    /// Safe to repeat. A confirm still failing after the retries stays `uploaded` for `recover()`
    /// or the background retry; it is never uploaded again.
    func confirm(_ jobId: String) async {
        var attempt = 0
        while true {
            guard var job = queue.find(jobId), job.status == .uploaded, let photoId = job.ticket?.photoId,
                !Task.isCancelled
            else { return }
            do {
                try await api.confirmUpload(photoId)
                guard var current = queue.find(jobId), current.status == .uploaded else { return }
                current.status = .done
                deleteFile(current)
                current.fileName = nil
                queue.update(current)
                return
            } catch .network, .rateLimited, .server, .invalidRequest {
                guard attempt < Self.retryDelays.count else { return }
                let delay = Self.retryDelays[attempt]
                attempt += 1
                guard (try? await sleep(delay)) != nil else { return }
            } catch .sessionGone, .unauthorized {
                sessionGone(job.sessionId)
                return
            } catch {
                job = queue.find(jobId) ?? job
                fail(job)
                return
            }
        }
    }

    // MARK: Helpers

    private func sessionFinished(_ sessionId: String) {
        handleSessionFinished(sessionId)
        onSessionFinished?(sessionId)
    }

    private func sessionGone(_ sessionId: String) {
        handleSessionEnded(sessionId)
        onSessionGone?(sessionId)
    }

    private func discard(_ jobs: [UploadJob]) {
        for job in jobs {
            work.removeValue(forKey: job.id)?.task.cancel()
            if job.ticket != nil { uploader.cancel(jobId: job.id) }
            deleteFile(job)
        }
    }

    private func fail(_ job: UploadJob) {
        var failed = job
        failed.status = .failed
        deleteFile(failed)
        failed.fileName = nil
        queue.update(failed)
    }

    private func deleteFile(_ job: UploadJob) {
        guard let fileName = job.fileName else { return }
        try? FileManager.default.removeItem(at: directory.appending(path: fileName))
    }

    /// Runs the job's next piece of work, replacing (and cancelling) the previous one.
    private func run(_ jobId: String, _ body: @escaping @MainActor () async -> Void) {
        let token = UUID()
        work[jobId]?.task.cancel()
        let task = Task {
            await body()
            if self.work[jobId]?.token == token { self.work[jobId] = nil }
        }
        work[jobId] = (token, task)
    }
}
