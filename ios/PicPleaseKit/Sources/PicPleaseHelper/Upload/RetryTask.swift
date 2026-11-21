import BackgroundTasks
import UIKit

/// A background processing task that runs `recover()` for jobs still unconfirmed (or handed off and lost)
/// after the app left the screen. The identifier is listed in BGTaskSchedulerPermittedIdentifiers.
public enum RetryTask {
    public static let identifier = "app.picplease.upload-retry"

    /// Must run before the app finishes launching.
    public static func register(recover: @escaping @MainActor () async -> Void) {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: identifier, using: .main) { task in
            let box = TaskBox(task)
            let work = Task { @MainActor in
                await recover()
                box.task.setTaskCompleted(success: !Task.isCancelled)
            }
            task.expirationHandler = { work.cancel() }
        }
    }

    /// Asks iOS to run the retry when a network is available. Harmless if one is already scheduled.
    public static func schedule() {
        let request = BGProcessingTaskRequest(identifier: identifier)
        request.requiresNetworkConnectivity = true
        request.earliestBeginDate = Date(timeIntervalSinceNow: 60)
        try? BGTaskScheduler.shared.submit(request)
    }
}

/// BGTask is not Sendable; it is only touched on the main queue (the launch handler runs there).
private final class TaskBox: @unchecked Sendable {
    let task: BGTask
    init(_ task: BGTask) { self.task = task }
}

/// `UIApplication.beginBackgroundTask` around short work (the grace finish).
public struct UIKitBackgroundTask: BackgroundTaskRunning {
    public init() {}

    public func run(_ name: String, _ work: @escaping @Sendable () async -> Void) async {
        let id = await MainActor.run { UIApplication.shared.beginBackgroundTask(withName: name) }
        await work()
        await MainActor.run { UIApplication.shared.endBackgroundTask(id) }
    }
}
