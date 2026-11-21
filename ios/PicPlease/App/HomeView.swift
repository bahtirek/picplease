import PicPleaseHelper
import PicPleaseRequester
import SwiftUI

/// Home while both roles are idle, otherwise the active role's flow. The shell slice adds deep links and
/// push taps (docs/mobile/shell.md).
struct RootView: View {
    let requester: RequesterSessionStore
    let helper: HelperSessionStore
    @Environment(AppContainer.self) private var container

    var body: some View {
        if helper.state != .idle {
            HelperFlowView(store: helper, scanner: container.scanner) { container.makeCamera(store: helper) }
        } else if requester.state != .idle {
            RequesterFlowView(store: requester, gallery: container.gallery)
        } else {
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
