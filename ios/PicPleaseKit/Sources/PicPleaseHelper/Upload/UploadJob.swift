import Foundation
import PicPleaseCore

/// One photo on its way to R2 (docs/mobile/helper.md, upload pipeline). Saved to disk on every change
/// so a relaunch can finish it (`UploadCoordinator.recover`).
public struct UploadJob: Codable, Sendable, Equatable, Identifiable {
    public enum Status: String, Codable, Sendable {
        /// Waiting for its file or its URL (or a new URL).
        case queued
        /// Handed to the OS.
        case uploading
        /// In R2, not confirmed yet.
        case uploaded
        /// Confirmed. The file is deleted.
        case done
        /// Gave up (URL refused 4 times, confirm said not found, compression failed).
        case failed
        /// Dropped because the session finished before it had a URL, or ended.
        case discarded

        /// Holds one of the in-flight slots.
        public var isInFlight: Bool { self == .queued || self == .uploading || self == .uploaded }
    }

    /// Signed PUT. `headers` go with the PUT exactly as given.
    public struct Ticket: Codable, Sendable, Equatable {
        public let photoId: String
        public let url: URL
        public let headers: [String: String]
        public let expiresAt: Date

        init(_ ticket: UploadTicket) {
            self.init(photoId: ticket.photoId, url: ticket.url, headers: ticket.headers, expiresAt: ticket.expiresAt)
        }

        init(photoId: String, url: URL, headers: [String: String], expiresAt: Date) {
            self.photoId = photoId
            self.url = url
            self.headers = headers
            self.expiresAt = expiresAt
        }
    }

    /// Local id (also the file name and the URLSession task description). Not the server's photo id.
    public let id: String
    public let sessionId: String
    public var status: Status
    /// The compressed JPEG in the uploads directory; nil until compression finishes.
    public var fileName: String?
    public var ticket: Ticket?
    /// URLs issued so far for this photo (the first plus up to 3 new ones).
    public var urlsIssued: Int
    /// PUT retries with the current URL after a network error or a 5xx.
    public var putRetries: Int
    public let createdAt: Date

    public init(id: String = UUID().uuidString, sessionId: String, createdAt: Date) {
        self.id = id
        self.sessionId = sessionId
        self.status = .queued
        self.fileName = nil
        self.ticket = nil
        self.urlsIssued = 0
        self.putRetries = 0
        self.createdAt = createdAt
    }
}

/// The job list on disk: one JSON file, rewritten atomically on every change.
public final class UploadJobStore: @unchecked Sendable {
    private let fileURL: URL
    private let lock = NSLock()
    private var jobs: [String: UploadJob]

    public init(fileURL: URL) {
        self.fileURL = fileURL
        if let data = try? Data(contentsOf: fileURL),
            let stored = try? JSONDecoder().decode([String: UploadJob].self, from: data)
        {
            jobs = stored
        } else {
            jobs = [:]
        }
    }

    /// Application Support/PicPlease/Uploads: the job list and the JPEGs waiting to upload.
    public static var uploadsDirectory: URL { HelperStorage.uploadsDirectory }

    /// Application Support/PicPlease/Uploads/jobs.json.
    public static func live() -> UploadJobStore {
        UploadJobStore(fileURL: HelperStorage.uploadsDirectory.appending(path: "jobs.json"))
    }

    public func insert(_ job: UploadJob) {
        mutate { $0[job.id] = job }
    }

    public func update(_ job: UploadJob) {
        mutate { $0[job.id] = job }
    }

    public func find(_ id: String) -> UploadJob? {
        lock.withLock { jobs[id] }
    }

    public func findByStatus(_ status: UploadJob.Status) -> [UploadJob] {
        loadAll().filter { $0.status == status }
    }

    public func delete(_ id: String) {
        mutate { $0[id] = nil }
    }

    /// Oldest first.
    public func loadAll() -> [UploadJob] {
        lock.withLock { jobs.values.sorted { ($0.createdAt, $0.id) < ($1.createdAt, $1.id) } }
    }

    /// A failed write keeps the change in memory; the next write tries again.
    private func mutate(_ change: (inout [String: UploadJob]) -> Void) {
        lock.withLock {
            change(&jobs)
            guard let data = try? JSONEncoder().encode(jobs) else { return }
            try? FileManager.default.createDirectory(
                at: fileURL.deletingLastPathComponent(), withIntermediateDirectories: true)
            try? data.write(to: fileURL, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        }
    }
}

/// What the camera screen shows.
public struct UploadCounts: Equatable, Sendable {
    /// Queued, uploading or uploaded (not confirmed). At the limit the shutter is disabled.
    public var inFlight = 0
    /// Queued without a URL yet. Finish waits for this to reach zero.
    public var awaitingUrl = 0
    public var sent = 0
    public var failed = 0

    public init(inFlight: Int = 0, awaitingUrl: Int = 0, sent: Int = 0, failed: Int = 0) {
        self.inFlight = inFlight
        self.awaitingUrl = awaitingUrl
        self.sent = sent
        self.failed = failed
    }
}

/// The local queue. The in-flight count is worked out here, never asked from the server.
@MainActor
public final class UploadQueue {
    private let store: UploadJobStore
    private let now: @Sendable () -> Date
    /// The session's `maxInFlight`.
    public var limit: Int
    /// The session on the camera: `sent` and `failed` count only its photos. In flight counts every session's.
    public var session: String? {
        didSet { notify() }
    }
    private var observers: [UUID: AsyncStream<UploadCounts>.Continuation] = [:]

    public init(store: UploadJobStore, limit: Int, now: @escaping @Sendable () -> Date = { Date() }) {
        self.store = store
        self.limit = limit
        self.now = now
    }

    public var jobs: [UploadJob] { store.loadAll() }

    public var inFlightCount: Int { jobs.filter(\.status.isInFlight).count }
    public var hasFreeSlot: Bool { inFlightCount < limit }
    public var awaitingUrlCount: Int { jobs.filter { $0.status == .queued && $0.ticket == nil }.count }

    public var counts: UploadCounts {
        let all = jobs
        let mine = all.filter { session == nil || $0.sessionId == session }
        return UploadCounts(
            inFlight: all.filter(\.status.isInFlight).count,
            awaitingUrl: all.filter { $0.status == .queued && $0.ticket == nil }.count,
            sent: mine.filter { $0.status == .done }.count,
            failed: mine.filter { $0.status == .failed }.count)
    }

    /// Takes a slot. Nil when all slots are taken.
    public func enqueue(sessionId: String) -> UploadJob? {
        guard hasFreeSlot else { return nil }
        let job = UploadJob(sessionId: sessionId, createdAt: now())
        store.insert(job)
        notify()
        return job
    }

    public func find(_ id: String) -> UploadJob? { store.find(id) }

    /// Oldest queued job that has its file and no URL.
    public func nextQueued() -> UploadJob? {
        jobs.first { $0.status == .queued && $0.fileName != nil && $0.ticket == nil }
    }

    public func update(_ job: UploadJob) {
        store.update(job)
        notify()
    }

    public func delete(_ id: String) {
        store.delete(id)
        notify()
    }

    /// Marks every in-flight job of the session (or only those without a URL) discarded and returns them.
    @discardableResult
    public func discardAll(sessionId: String, onlyWithoutUrl: Bool = false) -> [UploadJob] {
        var discarded: [UploadJob] = []
        for var job in jobs where job.sessionId == sessionId && job.status.isInFlight {
            if onlyWithoutUrl && !(job.status == .queued && job.ticket == nil) { continue }
            job.status = .discarded
            store.update(job)
            discarded.append(job)
        }
        if !discarded.isEmpty { notify() }
        return discarded
    }

    /// Current counts first, then one value per change.
    public func observeCounts() -> AsyncStream<UploadCounts> {
        let (stream, continuation) = AsyncStream<UploadCounts>.makeStream(bufferingPolicy: .bufferingNewest(1))
        let id = UUID()
        observers[id] = continuation
        continuation.yield(counts)
        continuation.onTermination = { [weak self] _ in
            Task { @MainActor in self?.observers[id] = nil }
        }
        return stream
    }

    private func notify() {
        guard !observers.isEmpty else { return }
        let current = counts
        for observer in observers.values { observer.yield(current) }
    }
}
