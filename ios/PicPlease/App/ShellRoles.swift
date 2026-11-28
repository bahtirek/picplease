import PicPleaseCore
import PicPleaseHelper
import PicPleaseRequester

/// How busy a role is, as the shell sees it (docs/mobile/shell.md).
enum RoleActivity: Equatable {
    /// Nothing on screen for this role.
    case idle
    /// An end screen (summary, wrap-up, code problem…) that can be dismissed without losing anything.
    case leftover
    /// A session in progress: asking or helping.
    case live
}

/// What the shell needs from the helper side. `HelperSessionStore` in the app, a fake in tests.
@MainActor
protocol HelperShellRole: AnyObject {
    var activity: RoleActivity { get }
    func restore() async
    /// Leaves an end screen for Home. Uploads still sending keep going.
    func dismissLeftover() async
    func claim(_ link: SessionLink) async
    func openedInvalidLink()
}

/// What the shell needs from the requester side.
@MainActor
protocol RequesterShellRole: AnyObject {
    var activity: RoleActivity { get }
    var sessionId: String? { get }
    func restore() async
    func dismissLeftover()
}

extension HelperSessionStore: HelperShellRole {
    var activity: RoleActivity {
        switch state {
        case .idle: .idle
        case .scanning, .wrappingUp, .done, .codeProblem, .ended: .leftover
        case .claiming, .shooting, .cameraDenied: .live
        }
    }

    func dismissLeftover() async {
        switch state {
        case .wrappingUp, .done: doneTapped()
        case .scanning, .codeProblem, .ended: await resetToHome()
        case .idle, .claiming, .shooting, .cameraDenied: break
        }
    }
}

extension RequesterSessionStore: RequesterShellRole {
    var activity: RoleActivity {
        switch state {
        case .idle: .idle
        case .nobodyScanned, .summary, .failed: .leftover
        case .creating, .showingQR, .claimed, .receiving, .stopping, .stopped: .live
        }
    }

    func dismissLeftover() {
        guard activity == .leftover else { return }
        finishAndReset()
    }
}
