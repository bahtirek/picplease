/// Which flow the root view shows. Derived from the role stores, so it can never disagree with them:
/// a helper on screen wins over a requester (docs/mobile/shell.md).
@MainActor
struct RootRouter {
    enum Screen: Equatable {
        case home
        case helper
        case requester
    }

    let helper: any HelperShellRole
    let requester: any RequesterShellRole

    var currentRole: Screen {
        if helper.activity != .idle { return .helper }
        if requester.activity != .idle { return .requester }
        return .home
    }
}
