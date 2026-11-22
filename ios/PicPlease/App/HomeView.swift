import PicPleaseHelper
import PicPleaseRequester
import SwiftUI

/// Home while both roles are idle, otherwise the active role's flow (RootRouter), plus the shell's notices
/// (docs/mobile/shell.md).
struct RootView: View {
    let requester: RequesterSessionStore
    let helper: HelperSessionStore
    @Bindable var shell: AppShell
    @Environment(AppContainer.self) private var container

    var body: some View {
        content
            .alert(
                shell.notice ?? "",
                isPresented: Binding(get: { shell.notice != nil }, set: { if !$0 { shell.notice = nil } })
            ) {
                Button("OK") { shell.notice = nil }
            }
    }

    @ViewBuilder private var content: some View {
        switch shell.router.currentRole {
        case .helper:
            HelperFlowView(store: helper, scanner: container.scanner) { container.makeCamera(store: helper) }
        case .requester:
            RequesterFlowView(store: requester, gallery: container.gallery)
        case .home:
            HomeView(
                ask: { Task { await requester.startAsking() } },
                help: { helper.startHelping() })
        }
    }
}

struct HomeView: View {
    let ask: () -> Void
    let help: () -> Void
    @Environment(AppContainer.self) private var container

    var body: some View {
        VStack(spacing: 16) {
            Spacer()
            Text("PicPlease").font(.largeTitle.bold())
            Spacer()
            Button(action: ask) {
                Text("Ask someone nearby").frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)
            Button(action: help) {
                Text("Help someone").frame(maxWidth: .infinity)
            }
            .buttonStyle(.bordered)
            .controlSize(.large)
            if container.config.environment != .release {
                Text(container.config.environment.rawValue).font(.footnote).foregroundStyle(.secondary)
            }
        }
        .padding()
    }
}
