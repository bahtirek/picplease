import Foundation
import Testing

@testable import PicPleaseCore
@testable import PicPleaseHelper

/// docs/mobile/tests.md, CameraViewModel (6).
@MainActor
@Suite struct CameraViewModelTests {
    let h = Harness()
    let camera: FakeCamera
    let connectivity = FakeConnectivity()
    let toastGate = SleepGate()

    init() {
        camera = FakeCamera(log: h.log)
    }

    func makeModel() async -> (CameraViewModel, HelperSessionStore) {
        let store = await h.shootingStore()
        let gate = toastGate
        let model = CameraViewModel(
            camera: camera, uploads: h.coordinator, connectivity: connectivity, store: store,
            sleep: { try await gate.sleep($0) })
        await model.appear()
        return (model, store)
    }

    @Test func shutterBlockedOffline() async {
        let (model, _) = await makeModel()
        connectivity.set(false)
        #expect(await eventually { !model.isOnline })
        #expect(!model.isShutterEnabled)

        await model.shutterTapped()
        #expect(h.log.count("capture") == 0)
        #expect(h.queue.jobs.isEmpty)

        connectivity.set(true)
        #expect(await eventually { model.isShutterEnabled })
    }

    @Test func fullBufferShowsAlertWithNoBackendCall() async {
        let (model, _) = await makeModel()
        for _ in 0..<5 { await model.shutterTapped() }
        #expect(await eventually { h.log.count("put") == 5 })
        #expect(model.isBufferFull)
        #expect(!model.isShutterEnabled)
        #expect(HelperWording.bufferFull == "All 5 sending, one second…")

        await model.shutterTapped()
        #expect(h.log.count("capture") == 5)
        #expect(h.log.count("issue") == 5)
    }

    @Test func captureCompressEnqueue() async {
        let (model, _) = await makeModel()
        await model.shutterTapped()

        #expect(model.showSendingToast)
        #expect(await eventually { h.log.items.contains("put p1") })
        let items = h.log.items.filter { ["capture", "compress", "put p1"].contains($0) }
        #expect(items == ["capture", "compress", "put p1"])
        #expect(h.queue.jobs.count == 1)
        #expect(model.counts.inFlight == 1)

        toastGate.fire()
        #expect(await eventually { !model.showSendingToast })
    }

    @Test func alertDismissesWhenSlotFrees() async {
        let (model, _) = await makeModel()
        for _ in 0..<5 { await model.shutterTapped() }
        #expect(await eventually { h.log.count("put") == 5 && model.isBufferFull })

        h.uploader.complete(h.job(0)!.id, .success)
        #expect(await eventually { !model.isBufferFull })
        #expect(model.isShutterEnabled)
        #expect(model.counts.sent == 1)
    }

    @Test func finishWaitsForPendingUrls() async {
        let (model, store) = await makeModel()
        let issueGate = SleepGate()
        h.api.issueGate = issueGate
        await model.shutterTapped()
        #expect(await eventually { issueGate.waiting == 1 })

        let finishing = Task { await model.finishTapped() }
        #expect(await eventually { model.isFinishing })
        #expect(!model.isShutterEnabled)
        #expect(h.log.count("finish") == 0)

        issueGate.fire()
        await finishing.value
        #expect(h.log.items.last == "finish now")
        #expect(store.state == .wrappingUp)
    }

    @Test func deniedCamera() async {
        camera.permission = .denied
        let (_, store) = await makeModel()
        #expect(store.state == .cameraDenied)
        #expect(h.log.count("camera start") == 0)
    }
}
