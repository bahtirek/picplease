import Foundation

@testable import PicPleaseCore
@testable import PicPleaseHelper

// MARK: Shared log (order checks)

final class EventLog: @unchecked Sendable {
    private let lock = NSLock()
    private var _items: [String] = []
    var items: [String] { lock.withLock { _items } }
    func add(_ item: String) { lock.withLock { _items.append(item) } }
    /// Items that are `word` or start with `word` and a space ("issue" does not count "issued p1").
    func count(_ word: String) -> Int { items.filter { $0 == word || $0.hasPrefix(word + " ") }.count }
}

// MARK: API

final class FakeHelperAPI: HelperAPI, @unchecked Sendable {
    let log: EventLog
    private let lock = NSLock()
    /// Errors handed out (in order) before a call succeeds, per call name.
    private var failures: [String: [ApiError]] = [:]
    private var photoCounter = 0
    var claimResult: Result<ClaimedSession, ApiError> = .success(Samples.claimed("s1"))
    var statusState: SessionState = .claimed
    var statusError: ApiError?
    /// When set, issueUploadUrl waits on this gate first.
    var issueGate: SleepGate?
    /// When set, requestFinish waits on this gate first.
    var finishGate: SleepGate?
    /// The session the stored helper token belongs to. When set, issueUploadUrl for any other
    /// session is refused with UNAUTHORIZED, like the server's guard (token session != route id).
    var tokenSession: String?
    /// The session of every issueUploadUrl call, in order.
    private(set) var issuedFor: [String] = []

    init(log: EventLog) { self.log = log }

    func fail(_ call: String, with errors: ApiError...) { lock.withLock { failures[call, default: []] += errors } }

    private func check(_ call: String) throws(ApiError) {
        let error: ApiError? = lock.withLock {
            guard var list = failures[call], !list.isEmpty else { return nil }
            let first = list.removeFirst()
            failures[call] = list
            return first
        }
        if let error { throw error }
    }

    func claimSession(_ sessionId: String, secret: String) async throws(ApiError) -> ClaimedSession {
        log.add("claim \(sessionId) \(secret)")
        return try claimResult.get()
    }

    func getStatus(_ sessionId: String, as role: Role) async throws(ApiError) -> SessionStatus {
        log.add("status \(sessionId)")
        if let statusError { throw statusError }
        return Samples.status(sessionId, statusState)
    }

    func issueUploadUrl(_ sessionId: String) async throws(ApiError) -> UploadTicket {
        log.add("issue")
        lock.withLock { issuedFor.append(sessionId) }
        if let issueGate { try? await issueGate.sleep(0) }
        if let tokenSession, tokenSession != sessionId { throw .unauthorized }
        try check("issue")
        let id = lock.withLock {
            photoCounter += 1
            return "p\(photoCounter)"
        }
        log.add("issued \(id)")
        return UploadTicket(
            photoId: id, url: URL(string: "https://r2.test/\(id)")!, headers: ["content-type": "image/jpeg"],
            expiresAt: Samples.date.addingTimeInterval(600))
    }

    func confirmUpload(_ photoId: String) async throws(ApiError) {
        log.add("confirm \(photoId)")
        try check("confirm")
    }

    func requestFinish(_ sessionId: String, graceSeconds: Int?) async throws(ApiError) -> SessionStatus {
        log.add("finish \(graceSeconds.map(String.init) ?? "now")")
        if let finishGate { try? await finishGate.sleep(0) }
        try check("finish")
        return Samples.status(sessionId, graceSeconds == nil ? .finished : .claimed)
    }

    func resume(_ sessionId: String) async throws(ApiError) -> SessionStatus {
        log.add("resume")
        try check("resume")
        return Samples.status(sessionId, .claimed)
    }
}

enum Samples {
    static let date = Date(timeIntervalSince1970: 1_794_996_600)
    static let sessionId = "8f14e45f-ceea-467a-9575-6e2b5c1e7c3a"
    static let link = "https://picplease.app/s/\(sessionId)#c2VjcmV0"

    static func claimed(_ id: String, limits: SessionLimits = .fallback) -> ClaimedSession {
        ClaimedSession(sessionId: id, helperToken: "\(id).random", limits: limits)
    }

    static func status(_ id: String, _ state: SessionState) -> SessionStatus {
        SessionStatus(
            sessionId: id, state: state, createdAt: date, expiresAt: date, claimedAt: nil, finishedAt: nil,
            closedAt: nil, revokedAt: nil)
    }

    static func snapshot(_ id: String, _ state: SessionState) -> WireEvent.Snapshot {
        WireEvent.Snapshot(role: .helper, session: status(id, state), pendingPhotos: nil)
    }
}

// MARK: Uploader, compressor, camera, connectivity, tokens, background task

final class FakeUploader: BackgroundUploading, @unchecked Sendable {
    let log: EventLog
    private let lock = NSLock()
    private var handler: (@Sendable (String, UploadOutcome) -> Void)?
    private(set) var started: [(jobId: String, photoId: String)] = []
    private(set) var cancelled: [String] = []
    var active: Set<String> = []

    init(log: EventLog) { self.log = log }

    func setHandler(_ handler: @escaping @Sendable (String, UploadOutcome) -> Void) {
        lock.withLock { self.handler = handler }
    }

    func start(jobId: String, file: URL, ticket: UploadJob.Ticket) {
        log.add("put \(ticket.photoId)")
        lock.withLock { started.append((jobId, ticket.photoId)) }
    }

    func cancel(jobId: String) {
        log.add("cancel")
        lock.withLock { cancelled.append(jobId) }
    }

    func activeJobIds() async -> Set<String> { lock.withLock { active } }

    /// The OS reports the PUT of this job as over.
    func complete(_ jobId: String, _ outcome: UploadOutcome) {
        lock.withLock { handler }?(jobId, outcome)
    }
}

final class FakeCompressor: ImageCompressing, @unchecked Sendable {
    let log: EventLog
    var gate: SleepGate?
    var fails = false
    init(log: EventLog) { self.log = log }

    func compress(_ data: Data, maxBytes: Int) async throws -> Data {
        log.add("compress")
        if let gate { try await gate.sleep(0) }
        if fails { throw CompressError() }
        log.add("compressed")
        return Data("jpeg".utf8)
    }
}

@MainActor
final class FakeCamera: CameraControlling {
    let log: EventLog
    var permission: CameraPermission = .granted
    init(log: EventLog) { self.log = log }
    func requestPermission() async -> CameraPermission { permission }
    func start() { log.add("camera start") }
    func stop() { log.add("camera stop") }
    func capture() async throws -> Data {
        log.add("capture")
        return Data("raw".utf8)
    }
}

final class FakeConnectivity: ConnectivityMonitoring, @unchecked Sendable {
    private let lock = NSLock()
    private var online: Bool
    private var observers: [AsyncStream<Bool>.Continuation] = []
    init(online: Bool = true) { self.online = online }

    var isOnline: Bool { lock.withLock { online } }

    func observe() -> AsyncStream<Bool> {
        let (stream, continuation) = AsyncStream<Bool>.makeStream()
        lock.withLock {
            observers.append(continuation)
            continuation.yield(online)
        }
        return stream
    }

    func set(_ value: Bool) {
        let all = lock.withLock {
            online = value
            return observers
        }
        for observer in all { observer.yield(value) }
    }
}

final class InMemoryTokenStore: TokenStoring, @unchecked Sendable {
    private let lock = NSLock()
    private var tokens: [Role: String] = [:]
    init(_ tokens: [Role: String] = [:]) { self.tokens = tokens }
    func save(_ token: String, for role: Role) { lock.withLock { tokens[role] = token } }
    func load(_ role: Role) -> String? { lock.withLock { tokens[role] } }
    func clear(_ role: Role) { lock.withLock { tokens[role] = nil } }
    func clearAll() { lock.withLock { tokens.removeAll() } }
}

struct ImmediateBackgroundTask: BackgroundTaskRunning {
    func run(_ name: String, _ work: @escaping @Sendable () async -> Void) async { await work() }
}

/// A settable clock.
final class TestClock: @unchecked Sendable {
    private let lock = NSLock()
    private var _now = Samples.date
    var now: Date { lock.withLock { _now } }
    func advance(_ seconds: TimeInterval) { lock.withLock { _now = _now.addingTimeInterval(seconds) } }
}

// MARK: Sleep gate

/// `sleep` suspends until the test calls `fire()`; cancellation ends the wait.
final class SleepGate: @unchecked Sendable {
    private let lock = NSLock()
    private var waiters: [UUID: CheckedContinuation<Void, Error>] = [:]
    private var _requested: [TimeInterval] = []
    var requested: [TimeInterval] { lock.withLock { _requested } }
    var waiting: Int { lock.withLock { waiters.count } }

    func sleep(_ seconds: TimeInterval) async throws {
        let id = UUID()
        lock.withLock { _requested.append(seconds) }
        try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                lock.withLock { waiters[id] = continuation }
            }
        } onCancel: {
            let waiter = lock.withLock { waiters.removeValue(forKey: id) }
            waiter?.resume(throwing: CancellationError())
        }
    }

    func fire() {
        let all = lock.withLock {
            let all = Array(waiters.values)
            waiters.removeAll()
            return all
        }
        for waiter in all { waiter.resume() }
    }
}

// MARK: Harness

/// The real queue, coordinator, lifecycle and store over fakes.
@MainActor
final class Harness {
    let log = EventLog()
    let api: FakeHelperAPI
    let uploader: FakeUploader
    let compressor: FakeCompressor
    let tokens = InMemoryTokenStore()
    let gate = SleepGate()
    let clock = TestClock()
    let directory = tempDirectory()
    let jobStore: UploadJobStore
    let queue: UploadQueue
    let coordinator: UploadCoordinator
    let realtime = AsyncStream<RealtimeEvent>.makeStream()

    init(jobsFile: URL? = nil) {
        api = FakeHelperAPI(log: log)
        uploader = FakeUploader(log: log)
        compressor = FakeCompressor(log: log)
        jobStore = UploadJobStore(fileURL: jobsFile ?? directory.appending(path: "jobs.json"))
        let clock = self.clock
        let gate = self.gate
        queue = UploadQueue(store: jobStore, limit: 5, now: { clock.now })
        coordinator = UploadCoordinator(
            api: api, queue: queue, uploader: uploader, compressor: compressor, directory: directory,
            now: { clock.now }, sleep: { try await gate.sleep($0) })
    }

    func makeStore() -> HelperSessionStore {
        let stream = realtime.stream
        let clock = self.clock
        return HelperSessionStore(
            api: api, tokens: tokens, uploads: coordinator,
            lifecycle: LifecycleWatcher(
                api: api, graceSeconds: 30, backgroundTask: ImmediateBackgroundTask(), now: { clock.now }),
            config: .make(.release), realtime: { stream })
    }

    /// A store already shooting for "s1".
    func shootingStore() async -> HelperSessionStore {
        api.claimResult = .success(Samples.claimed("s1"))
        let store = makeStore()
        await store.claim(SessionLink(sessionId: "s1", secret: "secret"))
        return store
    }

    func job(_ index: Int = 0) -> UploadJob? {
        let all = queue.jobs
        return index < all.count ? all[index] : nil
    }
}

// MARK: Helpers

func tempDirectory() -> URL {
    let url = FileManager.default.temporaryDirectory.appending(path: "picplease-tests-\(UUID().uuidString)")
    try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
    return url
}

@MainActor
func eventually(_ condition: @MainActor () -> Bool) async -> Bool {
    for _ in 0..<400 {
        if condition() { return true }
        try? await Task.sleep(for: .milliseconds(5))
    }
    return condition()
}
