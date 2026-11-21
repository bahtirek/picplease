import Foundation
import Observation
import PicPleaseCore

public enum CameraPermission: Equatable, Sendable {
    case granted
    case denied
}

/// The camera for live shots. `CameraController` in the app, a fake in tests.
@MainActor
public protocol CameraControlling: AnyObject {
    /// Asks the first time; later answers the stored choice.
    func requestPermission() async -> CameraPermission
    func start()
    func stop()
    /// One live shot as captured (HEIC or JPEG with its orientation tag).
    func capture() async throws -> Data
}

/// The camera screen (docs/mobile/helper.md, camera rules): offline blocks the shutter and shows the
/// banner; at the in-flight limit the buffer alert shows and the shutter is disabled, worked out from the
/// local queue with no backend call; the alert goes away by itself when a slot frees.
@MainActor
@Observable
public final class CameraViewModel {
    public private(set) var isOnline: Bool
    public private(set) var counts: UploadCounts
    public private(set) var isCapturing = false
    /// "Sending…", shown briefly after each shot.
    public private(set) var showSendingToast = false

    public var isBufferFull: Bool { counts.inFlight >= uploads.limit }
    public var isShutterEnabled: Bool { isOnline && !isBufferFull && !isCapturing && !store.isFinishing }
    public var isFinishing: Bool { store.isFinishing }

    let camera: CameraControlling
    private let uploads: HelperUploads
    private let connectivity: ConnectivityMonitoring
    private let store: HelperSessionStore
    private let sleep: @Sendable (TimeInterval) async throws -> Void

    @ObservationIgnored private var observing: [Task<Void, Never>] = []
    @ObservationIgnored private var toastTask: Task<Void, Never>?

    static let toastSeconds: TimeInterval = 1.5

    public init(
        camera: CameraControlling,
        uploads: HelperUploads,
        connectivity: ConnectivityMonitoring,
        store: HelperSessionStore,
        sleep: @escaping @Sendable (TimeInterval) async throws -> Void = { try await Task.sleep(for: .seconds($0)) }
    ) {
        self.camera = camera
        self.uploads = uploads
        self.connectivity = connectivity
        self.store = store
        self.sleep = sleep
        self.isOnline = connectivity.isOnline
        self.counts = uploads.counts
    }

    /// Camera screen shown: permission, start the camera, follow connectivity and the queue.
    public func appear() async {
        guard await camera.requestPermission() == .granted else {
            store.cameraDenied()
            return
        }
        camera.start()
        guard observing.isEmpty else { return }
        let online = connectivity.observe()
        let counts = uploads.observeCounts()
        observing = [
            Task { [weak self] in
                for await value in online { self?.isOnline = value }
            },
            Task { [weak self] in
                for await value in counts { self?.counts = value }
            },
        ]
    }

    public func disappear() {
        camera.stop()
        for task in observing { task.cancel() }
        observing = []
    }

    public func shutterTapped() async {
        // Checked again here: the counts may have changed since the button was drawn.
        guard isOnline, connectivity.isOnline, uploads.hasFreeSlot, !isCapturing, !store.isFinishing else {
            counts = uploads.counts
            return
        }
        isCapturing = true
        defer { isCapturing = false }
        guard let photo = try? await camera.capture() else { return }
        guard uploads.submit(photo) else { return }
        counts = uploads.counts
        showToast()
    }

    public func finishTapped() async {
        await store.finishTapped()
    }

    private func showToast() {
        showSendingToast = true
        toastTask?.cancel()
        let sleep = self.sleep
        toastTask = Task { [weak self] in
            guard (try? await sleep(Self.toastSeconds)) != nil else { return }
            self?.showSendingToast = false
        }
    }
}
