import Foundation
import PicPleaseHelper
import Testing

@testable import PicPlease

/// docs/mobile/tests.md, Shell (7).
@MainActor
@Suite struct ShellTests {
    static let sessionId = "3f2b8c1e-7d4a-4b6e-9a51-2c8e0f4d7a93"
    static let link = URL(string: "https://picplease.app/s/\(sessionId)#abc_DEF-123")!

    let helper = FakeHelperRole()
    let requester = FakeRequesterRole()
    var shell: AppShell { AppShell(helper: helper, requester: requester, linkHost: "picplease.app") }

    @Test func linkWhileIdleStartsTheClaim() async {
        let outcome = await shell.onOpenLink(Self.link)
        #expect(outcome == .claimed)
        #expect(helper.claimed == [SessionLink(sessionId: Self.sessionId, secret: "abc_DEF-123")])
        #expect(helper.activity == .live)
    }

    @Test func sameLinkDeliveredTwiceClaimsOnce() async {
        let shell = self.shell
        let start = Date()
        #expect(await shell.onOpenLink(Self.link, now: start) == .claimed)
        #expect(await shell.onOpenLink(Self.link, now: start.addingTimeInterval(1)) == .ignored)
        #expect(helper.claimed.count == 1)
        #expect(shell.notice == nil)
    }

    @Test func linkWhileHelpingIsIgnoredWithAMessage() async {
        let shell = self.shell
        await shell.onLaunch()
        helper.activity = .live
        let outcome = await shell.onOpenLink(Self.link)
        #expect(outcome == .busy)
        #expect(helper.claimed.isEmpty)
        #expect(shell.notice == AppShell.busyNotice)

        // Asking counts too.
        helper.activity = .idle
        requester.activity = .live
        #expect(await shell.onOpenLink(Self.link, now: Date().addingTimeInterval(10)) == .busy)
        #expect(helper.claimed.isEmpty)
    }

    @Test func unknownLinkIgnored() async {
        let shell = self.shell
        for text in [
            "https://example.com/s/\(Self.sessionId)#abc", "https://picplease.app/other", "picplease://s/x",
        ] {
            #expect(await shell.onOpenLink(URL(string: text)!) == .ignored)
        }
        #expect(helper.claimed.isEmpty)
        #expect(helper.invalidLinks == 0)
        #expect(shell.notice == nil)
        // Our path without a valid secret is a code problem, not a silent ignore.
        #expect(await shell.onOpenLink(URL(string: "https://picplease.app/s/\(Self.sessionId)")!) == .invalid)
        #expect(helper.invalidLinks == 1)
    }

    @Test func pushTapOpensReceiving() async {
        requester.restoreTo = (.live, Self.sessionId)
        let shell = self.shell
        // A cold start: the tap waits for the restore.
        #expect(await shell.onPushTap(sessionId: Self.sessionId.uppercased()) == .receiving)
        #expect(shell.router.currentRole == .requester)
        #expect(shell.shouldPresentPush(sessionId: Self.sessionId) == false)
    }

    @Test func staleTapGoesHome() async {
        requester.restoreTo = (.idle, nil)  // The stored session is gone.
        let shell = self.shell
        #expect(await shell.onPushTap(sessionId: Self.sessionId) == .home)
        #expect(shell.router.currentRole == .home)
        #expect(shell.shouldPresentPush(sessionId: Self.sessionId))

        // A stale tap while helping leaves the helper alone.
        helper.activity = .live
        #expect(await shell.onPushTap(sessionId: Self.sessionId) == .ignored)
        #expect(shell.router.currentRole == .helper)
    }

    @Test func restorePicksTheHelperIfBothLive() async {
        helper.restoreTo = .live
        requester.restoreTo = (.live, Self.sessionId)
        let shell = self.shell
        await shell.onLaunch()
        #expect(helper.restoreCalls == 1)
        #expect(requester.restoreCalls == 0)
        #expect(shell.router.currentRole == .helper)
        // Launch runs once; later callers wait for the same restore.
        await shell.onLaunch()
        #expect(helper.restoreCalls == 1)
    }

    @Test func goneSessionsLandOnHome() async {
        helper.restoreTo = .idle
        requester.restoreTo = (.idle, nil)
        let shell = self.shell
        await shell.onLaunch()
        #expect(helper.restoreCalls == 1)
        #expect(requester.restoreCalls == 1)
        #expect(shell.router.currentRole == .home)
    }
}

@MainActor
final class FakeHelperRole: HelperShellRole {
    var activity: RoleActivity = .idle
    var restoreTo: RoleActivity = .idle
    var restoreCalls = 0
    var claimed: [SessionLink] = []
    var invalidLinks = 0

    func restore() async {
        restoreCalls += 1
        activity = restoreTo
    }

    func dismissLeftover() async {
        if activity == .leftover { activity = .idle }
    }

    func claim(_ link: SessionLink) async {
        claimed.append(link)
        activity = .live
    }

    func openedInvalidLink() {
        invalidLinks += 1
        activity = .leftover
    }
}

@MainActor
final class FakeRequesterRole: RequesterShellRole {
    var activity: RoleActivity = .idle
    var sessionId: String?
    var restoreTo: (RoleActivity, String?) = (.idle, nil)
    var restoreCalls = 0

    func restore() async {
        restoreCalls += 1
        (activity, sessionId) = restoreTo
    }

    func dismissLeftover() {
        if activity == .leftover { activity = .idle }
    }
}
