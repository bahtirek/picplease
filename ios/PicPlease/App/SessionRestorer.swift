/// Picks up stored sessions on launch. If both roles have a live session, the helper wins: the requester
/// is not restored, and its token stays for a later launch (docs/mobile/shell.md).
@MainActor
struct SessionRestorer {
    let helper: any HelperShellRole
    let requester: any RequesterShellRole

    func restoreAll() async {
        await restoreHelper()
        if helper.activity == .idle { await restoreRequester() }
    }

    func restoreHelper() async { await helper.restore() }
    func restoreRequester() async { await requester.restore() }
}
