import Foundation

/// How one PUT ended.
public enum UploadOutcome: Equatable, Sendable {
    case success
    /// R2 answered with this status (403 for an expired or refused signature).
    case httpStatus(Int)
    /// No answer: connection lost, cancelled by the system (force quit), timeout.
    case transportError
}

/// Hands PUTs to the OS. `BackgroundUploader` in the app, a fake in tests.
public protocol BackgroundUploading: AnyObject, Sendable {
    /// Where finished uploads are reported. Outcomes that arrive before a handler is set are kept.
    func setHandler(_ handler: @escaping @Sendable (_ jobId: String, _ outcome: UploadOutcome) -> Void)
    func start(jobId: String, file: URL, ticket: UploadJob.Ticket)
    func cancel(jobId: String)
    /// Jobs the OS is still uploading (after a relaunch these are the ones that survived).
    func activeJobIds() async -> Set<String>
}

/// A background `URLSession` uploading from a file, so uploads continue with the app in the background
/// or suspended. Swiping the app away cancels them; `recover()` hands them off again at the next open.
/// One instance per process: two sessions with the same identifier would fight over the events.
public final class BackgroundUploader: NSObject, BackgroundUploading, @unchecked Sendable {
    public static let sessionIdentifier = "app.picplease.uploads"

    private let lock = NSLock()
    private var handler: (@Sendable (String, UploadOutcome) -> Void)?
    private var early: [(String, UploadOutcome)] = []
    private var systemCompletion: (() -> Void)?
    private lazy var session: URLSession = {
        let configuration = URLSessionConfiguration.background(withIdentifier: Self.sessionIdentifier)
        configuration.sessionSendsLaunchEvents = true
        configuration.isDiscretionary = false
        configuration.httpCookieStorage = nil
        configuration.urlCache = nil
        return URLSession(configuration: configuration, delegate: SessionDelegate(owner: self), delegateQueue: nil)
    }()

    override public init() {
        super.init()
    }

    /// Creates the session at once so events waiting from a previous run are delivered.
    public func activate() {
        _ = session
    }

    public func setHandler(_ handler: @escaping @Sendable (String, UploadOutcome) -> Void) {
        let pending = lock.withLock {
            self.handler = handler
            defer { early.removeAll() }
            return early
        }
        for (jobId, outcome) in pending { handler(jobId, outcome) }
    }

    public func start(jobId: String, file: URL, ticket: UploadJob.Ticket) {
        var request = URLRequest(url: ticket.url)
        request.httpMethod = "PUT"
        for (name, value) in ticket.headers {
            request.setValue(value, forHTTPHeaderField: name)
        }
        let task = session.uploadTask(with: request, fromFile: file)
        task.taskDescription = jobId
        task.resume()
    }

    public func cancel(jobId: String) {
        session.getAllTasks { tasks in
            for task in tasks where task.taskDescription == jobId { task.cancel() }
        }
    }

    public func activeJobIds() async -> Set<String> {
        let tasks = await session.allTasks
        return Set(tasks.filter { $0.state == .running || $0.state == .suspended }.compactMap(\.taskDescription))
    }

    /// From `application(_:handleEventsForBackgroundURLSession:completionHandler:)`.
    public func keepSystemCompletion(_ completion: @escaping () -> Void) {
        lock.withLock { systemCompletion = completion }
        activate()
    }

    fileprivate func finished(_ jobId: String, _ outcome: UploadOutcome) {
        let current: (@Sendable (String, UploadOutcome) -> Void)? = lock.withLock {
            if handler == nil { early.append((jobId, outcome)) }
            return handler
        }
        current?(jobId, outcome)
    }

    fileprivate func allEventsDelivered() {
        let completion = lock.withLock {
            defer { systemCompletion = nil }
            return systemCompletion
        }
        guard let completion else { return }
        // Give the confirm calls the events just started a moment before iOS suspends the app again.
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) { completion() }
    }
}

/// Completion goes to the coordinator (through the uploader's handler); the end of the event batch calls
/// the system handler kept by the app delegate.
final class SessionDelegate: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    private weak var owner: BackgroundUploader?

    init(owner: BackgroundUploader) {
        self.owner = owner
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let jobId = task.taskDescription else { return }
        let outcome: UploadOutcome
        if error != nil {
            outcome = .transportError
        } else if let status = (task.response as? HTTPURLResponse)?.statusCode {
            outcome = (200..<300).contains(status) ? .success : .httpStatus(status)
        } else {
            outcome = .transportError
        }
        owner?.finished(jobId, outcome)
    }

    func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        owner?.allEventsDelivered()
    }
}
