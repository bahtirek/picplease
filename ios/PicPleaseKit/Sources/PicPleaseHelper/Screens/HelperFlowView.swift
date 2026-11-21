import PicPleaseCore
import SwiftUI
import UIKit

/// Shows the screen for the helper's state. Home (idle) belongs to the app shell.
public struct HelperFlowView: View {
    let store: HelperSessionStore
    let makeCamera: @MainActor () -> CameraViewModel
    let scanner: QRScanner

    public init(store: HelperSessionStore, scanner: QRScanner, makeCamera: @escaping @MainActor () -> CameraViewModel) {
        self.store = store
        self.scanner = scanner
        self.makeCamera = makeCamera
    }

    public var body: some View {
        Group {
            switch store.state {
            case .idle, .claiming:
                ProgressView()
            case .scanning:
                ScanScreen(
                    scanner: scanner,
                    scanned: { text in Task { await store.scanned(text) } },
                    denied: { store.cameraDenied() },
                    cancel: { Task { await store.resetToHome() } })
            case .shooting:
                CameraScreen(model: makeCamera())
            case .wrappingUp, .done:
                WrapUpScreen(stillSending: store.state == .wrappingUp, done: { store.doneTapped() })
            case .codeProblem(let problem):
                MessageScreen(text: HelperWording.message(for: problem)) { Task { await store.resetToHome() } }
            case .ended:
                Color.clear
                    .alert(HelperWording.sessionEnded, isPresented: .constant(true)) {
                        Button(HelperWording.ok) { Task { await store.resetToHome() } }
                    }
            case .cameraDenied:
                CameraDeniedScreen(cancel: { Task { await store.resetToHome() } })
            }
        }
        .animation(.default, value: store.state)
    }
}

/// Strings marked proposed are not in docs/mobile/ui-wording.md as final.
enum HelperWording {
    static let bufferFull = "All 5 sending, one second…"
    static let sending = "Sending…"
    static let wrapUp = "Thanks for helping! Still sending in the background."
    static let done = "Done"
    static let sessionEnded = "Session ended. Thanks for your help!"
    static let used = "This code was already used"
    static let invalid = "This code isn't valid anymore"
    static let offline = "No connection. You need to be online to help."
    // Proposed (iOS helper slice)
    static let scanTitle = "Scan the code on their phone"
    static let cancel = "Cancel"
    static let ok = "OK"
    static let finish = "Finish"
    static let takePhoto = "Take photo"
    static let allSent = "Thanks for helping!"
    static let cameraOff = "Camera access is off. Turn it on in Settings to help."
    static let openSettings = "Open Settings"
    static func sent(_ n: Int) -> String { "\(n) sent" }

    static func message(for problem: CodeProblem) -> String {
        switch problem {
        case .used: used
        case .invalid: invalid
        case .offline: offline
        }
    }
}

struct ScanScreen: View {
    let scanner: QRScanner
    let scanned: @MainActor @Sendable (String) -> Void
    let denied: () -> Void
    let cancel: () -> Void

    var body: some View {
        ZStack {
            CameraPreview(session: scanner.session).ignoresSafeArea()
            VStack {
                Text(HelperWording.scanTitle)
                    .font(.title3.bold())
                    .padding()
                    .background(.ultraThinMaterial, in: .capsule)
                Spacer()
                RoundedRectangle(cornerRadius: 24).stroke(.white, lineWidth: 3).frame(width: 240, height: 240)
                Spacer()
                Button(HelperWording.cancel, action: cancel)
                    .buttonStyle(.borderedProminent)
                    .tint(.black.opacity(0.6))
            }
            .padding()
        }
        .task {
            guard await scanner.requestPermission() == .granted else {
                denied()
                return
            }
            scanner.start(onCode: scanned)
        }
        .onDisappear { scanner.stop() }
    }
}

struct CameraScreen: View {
    @State var model: CameraViewModel
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        ZStack {
            if let controller = model.camera as? CameraController {
                CameraPreview(session: controller.session).ignoresSafeArea()
            } else {
                Color.black.ignoresSafeArea()
            }
            VStack(spacing: 12) {
                if !model.isOnline {
                    Text(HelperWording.offline)
                        .font(.callout)
                        .frame(maxWidth: .infinity)
                        .padding()
                        .background(.red.opacity(0.85))
                        .foregroundStyle(.white)
                }
                if model.isBufferFull {
                    Text(HelperWording.bufferFull)
                        .padding()
                        .background(.ultraThinMaterial, in: .rect(cornerRadius: 12))
                        .transition(.opacity)
                }
                Spacer()
                if model.showSendingToast {
                    Text(HelperWording.sending)
                        .padding(.horizontal, 16).padding(.vertical, 8)
                        .background(.ultraThinMaterial, in: .capsule)
                        .transition(.opacity)
                }
                HStack {
                    Text(HelperWording.sent(model.counts.sent))
                        .font(.callout.monospacedDigit())
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Button {
                        Task { await model.shutterTapped() }
                    } label: {
                        Circle().fill(.white).frame(width: 72, height: 72)
                            .overlay(Circle().stroke(.black.opacity(0.3), lineWidth: 4).padding(4))
                    }
                    .disabled(!model.isShutterEnabled)
                    .opacity(model.isShutterEnabled ? 1 : 0.4)
                    .accessibilityLabel(HelperWording.takePhoto)
                    Group {
                        if model.isFinishing {
                            ProgressView().tint(.white)
                        } else {
                            Button(HelperWording.finish) { Task { await model.finishTapped() } }
                                .foregroundStyle(.white)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .trailing)
                }
                .padding(.horizontal, 24)
                .padding(.bottom, 16)
            }
            .animation(.default, value: model.isBufferFull)
            .animation(.default, value: model.showSendingToast)
        }
        .task { await model.appear() }
        .onDisappear { model.disappear() }
        .onChange(of: scenePhase) { _, phase in
            // Pause the camera while away; the store handles the grace finish.
            if phase == .background { model.camera.stop() } else if phase == .active { model.camera.start() }
        }
    }
}

struct WrapUpScreen: View {
    let stillSending: Bool
    let done: () -> Void

    var body: some View {
        VStack(spacing: 24) {
            Spacer()
            Text(stillSending ? HelperWording.wrapUp : HelperWording.allSent)
                .font(.title2.bold())
                .multilineTextAlignment(.center)
            if stillSending { ProgressView() }
            Spacer()
            Button(action: done) { Text(HelperWording.done).frame(maxWidth: .infinity) }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
        }
        .padding()
    }
}

struct MessageScreen: View {
    let text: String
    let ok: () -> Void

    var body: some View {
        VStack(spacing: 16) {
            Text(text).font(.title3).multilineTextAlignment(.center)
            Button(HelperWording.ok, action: ok).buttonStyle(.borderedProminent)
        }
        .padding()
    }
}

struct CameraDeniedScreen: View {
    let cancel: () -> Void
    @Environment(\.openURL) private var openURL

    var body: some View {
        VStack(spacing: 16) {
            Text(HelperWording.cameraOff).font(.title3).multilineTextAlignment(.center)
            Button(HelperWording.openSettings) {
                if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
            }
            .buttonStyle(.borderedProminent)
            Button(HelperWording.cancel, action: cancel)
        }
        .padding()
    }
}
