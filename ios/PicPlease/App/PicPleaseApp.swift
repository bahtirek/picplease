import PicPleaseHelper
import PicPleaseRequester
import SwiftUI
import UIKit

@main
struct PicPleaseApp: App {
    @UIApplicationDelegateAdaptor private var delegate: AppDelegate
    @Environment(\.scenePhase) private var scenePhase
    @State private var container: AppContainer
    @State private var requester: RequesterSessionStore
    @State private var helper: HelperSessionStore

    init() {
        let container = AppContainer.shared
        _container = State(initialValue: container)
        _requester = State(initialValue: container.makeRequesterStore())
        _helper = State(initialValue: container.makeHelperStore())
    }

    var body: some Scene {
        WindowGroup {
            RootView(requester: requester, helper: helper)
                .environment(container)
                .task {
                    // If both roles have a live session, the helper wins (docs/mobile/shell.md).
                    await helper.restore()
                    if helper.state == .idle { await requester.restore() }
                }
        }
        .onChange(of: scenePhase) { _, phase in
            switch phase {
            case .background:
                helper.enterBackground()
                requester.enterBackground()
                if container.uploads.counts.inFlight > 0 { RetryTask.schedule() }
            case .active:
                requester.enterForeground()
                Task { await helper.enterForeground() }
            default:
                break
            }
        }
    }
}

/// Forwards the APNs device token to PushRegistrar, keeps the background-session handler, and registers
/// the upload retry task before launch finishes.
final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(
        _ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?
    ) -> Bool {
        RetryTask.register { await AppContainer.forBackgroundWork().uploads.recover() }
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
        AppContainer.shared.push.tokenReceived(token)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        AppContainer.shared.push.registrationFailed()
    }

    func application(
        _ application: UIApplication, handleEventsForBackgroundURLSession identifier: String,
        completionHandler: @escaping () -> Void
    ) {
        guard identifier == BackgroundUploader.sessionIdentifier else {
            completionHandler()
            return
        }
        AppContainer.forBackgroundWork().uploader.keepSystemCompletion(completionHandler)
    }
}
