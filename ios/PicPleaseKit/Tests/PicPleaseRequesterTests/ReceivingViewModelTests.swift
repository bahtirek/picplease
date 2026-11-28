import Foundation
import Testing
import UIKit

@testable import PicPleaseCore
@testable import PicPleaseRequester

/// docs/mobile/tests.md, ReceivingViewModel (12).
@MainActor
@Suite struct ReceivingViewModelTests {
    let log = EventLog()
    let dir = tempDirectory()
    let api: FakeRequesterAPI
    let downloads: FakeDownloads
    let saver: FakeSaver
    let gallery: LocalGalleryStore
    let ledger: PhotoLedger

    init() {
        api = FakeRequesterAPI(log: log)
        downloads = FakeDownloads(log: log, directory: dir)
        saver = FakeSaver(log: log)
        gallery = LocalGalleryStore(directory: dir.appending(path: "Gallery"))
        ledger = PhotoLedger(fileURL: dir.appending(path: "ledger.json"))
    }

    func model(downloads: FakeDownloads? = nil, saver: FakeSaver? = nil) -> ReceivingViewModel {
        ReceivingViewModel(
            sessionId: "s1", api: api, downloads: downloads ?? self.downloads, saver: saver ?? self.saver,
            gallery: gallery, ledger: ledger, sleep: { _ in await Task.yield() })
    }

    @Test func downloadSaveAcknowledgeInOrder() async {
        let vm = model()
        vm.photoReady("p1")
        await vm.idle()
        #expect(log.items == ["url p1", "download p1", "save p1", "saved p1", "ack p1"])
        #expect(ledger.status("p1") == .acknowledged)
        #expect(vm.photos.map(\.id) == ["p1"])
        #expect(vm.photos.first?.location == .cameraRoll(assetId: "asset-p1"))
        #expect(vm.savedCount == 1)
    }

    @Test func alreadySavedOnlyAcknowledged() async throws {
        try ledger.markSaved("p1", sessionId: "s1", location: .cameraRoll(assetId: "a1"))
        let vm = model()
        vm.apply(pending: [PendingPhoto(photoId: "p1", sizeBytes: 1, uploadedAt: .now)])
        await vm.idle()
        #expect(log.items == ["ack p1"])
        #expect(ledger.status("p1") == .acknowledged)
        #expect(vm.photos.map(\.id) == ["p1"])
    }

    @Test func downloadFailureRetries() async {
        let flaky = FakeDownloads(log: log, failures: 2, directory: dir)
        let vm = model(downloads: flaky)
        vm.photoReady("p1")
        await vm.idle()
        #expect(log.count("download p1") == 3)
        #expect(log.count("save p1") == 1)
        #expect(ledger.status("p1") == .acknowledged)
    }

    @Test func downloadFailingEveryTimeStaysPendingForNextSync() async {
        let broken = FakeDownloads(log: log, failures: 3, directory: dir)
        let vm = model(downloads: broken)
        vm.photoReady("p1")
        await vm.idle()
        #expect(log.count("download p1") == 3)
        #expect(log.count("ack") == 0)
        #expect(ledger.status("p1") == nil)
        // The next catch-up fetches it again.
        vm.photoReady("p1")
        await vm.idle()
        #expect(ledger.status("p1") == .acknowledged)
    }

    @Test func acknowledgeFailureRetriesWithoutSavingTwice() async {
        api.fail("ack", with: .network, .server)
        let vm = model()
        vm.photoReady("p1")
        await vm.idle()
        #expect(log.count("ack p1") == 3)
        #expect(log.count("save p1") == 1)
        #expect(ledger.status("p1") == .acknowledged)

        // All attempts failing: stays saved; the next listing only acknowledges.
        api.fail("ack", with: .network, .network, .network)
        vm.photoReady("p2")
        await vm.idle()
        #expect(ledger.status("p2") == .saved)
        let second = model()
        second.photoReady("p2")
        await second.idle()
        #expect(log.count("save p2") == 1)
        #expect(ledger.status("p2") == .acknowledged)
    }

    @Test func permissionDeniedRoutesToGallery() async {
        let denied = FakeSaver(log: log, permission: .notDetermined, grantOnRequest: false)
        let vm = model(saver: denied)
        vm.photoReady("p1")
        await vm.idle()
        #expect(log.count("permission") == 1)
        #expect(log.count("save") == 0)
        #expect(vm.savedToGallery)
        #expect(vm.photos.first?.location == .gallery(fileName: "p1.jpg"))
        #expect(gallery.list().map(\.lastPathComponent) == ["p1.jpg"])
        #expect(ledger.status("p1") == .acknowledged)
    }

    @Test func oneAtATime() async {
        let vm = model()
        for id in ["p1", "p2", "p3"] { vm.photoReady(id) }
        vm.photoReady("p2")  // duplicate event
        await vm.idle()
        #expect(downloads.maxActive == 1)
        #expect(log.items.filter { $0.hasPrefix("download") } == ["download p1", "download p2", "download p3"])
        #expect(vm.savedCount == 3)
    }

    @Test func removeDeletesFromCameraRollAndList() async throws {
        let vm = model()
        vm.photoReady("p1")
        vm.photoReady("p2")
        await vm.idle()
        let first = try #require(vm.photos.first)
        await vm.remove(first)
        #expect(saver.deleted == ["asset-p1"])
        #expect(vm.photos.map(\.id) == ["p2"])
    }

    @Test func stopCancelsNothing() async {
        // The real model behind a store: Stop mid-download lets it finish, and photos left on the server
        // are still fetched, saved and acknowledged.
        let gate = SleepGate()
        let slow = FakeDownloads(log: log, directory: dir)
        slow.gate = gate
        api.queueCreate(.success(Samples.created("s1")))
        var vm: ReceivingViewModel?
        let store = RequesterSessionStore(
            api: api, tokens: InMemoryTokenStore(), push: FakePush(log: log), ledger: ledger,
            realtime: { AsyncStream { _ in } },
            makeReceiving: { [self] _ in
                let made = model(downloads: slow)
                vm = made
                return made
            },
            now: { Samples.date }, sleep: { _ in try await Task.sleep(for: .seconds(3600)) },
            defaults: testDefaults())
        await store.startAsking()
        await store.handleEvent(.message(.photoReady(photoId: "p1")))
        await store.handleEvent(.message(.photoReady(photoId: "p2")))
        #expect(await eventually { gate.waiting == 1 })

        await store.stopReceiving()
        #expect(store.state == .stopped)
        gate.fire()
        #expect(await eventually { gate.waiting == 1 })  // p2 starts after p1.
        gate.fire()
        await vm?.idle()
        #expect(slow.cancelAllCalls == 0)
        #expect(ledger.status("p1") == .acknowledged)
        #expect(ledger.status("p2") == .acknowledged)

        // One still on the server after Stop.
        await store.applySnapshot(Samples.snapshot("s1", .stopped, pending: ["p3"]))
        #expect(await eventually { gate.waiting == 1 })
        gate.fire()
        await vm?.idle()
        #expect(ledger.status("p3") == .acknowledged)
        #expect(vm?.savedCount == 3)
        #expect(store.state == .stopped)
    }

    /// Not in the test list: the window closing mid-download cancels it, and a photo mid-save finishes.
    @Test func closeCancelsDownloadsLetsSavingFinishAndDiscardsTheRest() async {
        let saveGate = SleepGate()
        let slowSaver = FakeSaver(log: log)
        slowSaver.gate = saveGate
        let vm = model(saver: slowSaver)
        for id in ["p1", "p2", "p3"] { vm.photoReady(id) }
        #expect(await eventually { saveGate.waiting == 1 })
        let closing = Task { await vm.close() }
        await Task.yield()
        saveGate.fire()
        await closing.value
        #expect(log.count("saved p1") == 1)
        #expect(ledger.status("p1") == .acknowledged)
        #expect(log.count("download p2") == 0)
        #expect(log.count("download p3") == 0)

        let downloadGate = SleepGate()
        let slow = FakeDownloads(log: log, directory: dir)
        slow.gate = downloadGate
        let vm2 = model(downloads: slow)
        vm2.photoReady("p9")
        #expect(await eventually { downloadGate.waiting == 1 })
        await vm2.close()
        #expect(slow.cancelAllCalls == 1)
        #expect(log.count("save p9") == 0)
        #expect(ledger.status("p9") == nil)
    }

    @Test func uploadingOnlyWhenServerCountsOne() async {
        let vm = model()
        #expect(await !vm.isUploading())

        api.pendingResult = .success(PendingPhotos(state: .claimed, photos: [], uploading: 1))
        #expect(await vm.isUploading())

        // Waiting on the server is not uploading; it still gets downloaded.
        api.pendingResult = .success(
            PendingPhotos(
                state: .claimed, photos: [PendingPhoto(photoId: "p1", sizeBytes: 100, uploadedAt: Samples.date)]))
        #expect(await !vm.isUploading())
        await vm.idle()
        #expect(vm.savedCount == 1)

        // Downloading here is not uploading either.
        let gate = SleepGate()
        downloads.gate = gate
        api.pendingResult = .success(PendingPhotos(state: .claimed, photos: []))
        vm.photoReady("p2")
        #expect(await eventually { gate.waiting == 1 })
        #expect(await !vm.isUploading())
        gate.fire()
        await vm.idle()
    }

    @Test func noAnswerCountsAsUploading() async {
        api.pendingResult = .failure(.network)
        #expect(await model().isUploading())

        // No answer within the check timeout counts the same.
        let silent = ReceivingViewModel(
            sessionId: "s1", api: HangingAPI(), downloads: downloads, saver: saver, gallery: gallery, ledger: ledger,
            checkTimeout: 0.05)
        #expect(await silent.isUploading())
    }

    @Test func sheetTextFromUploadingAndSavedCount() async {
        #expect(StopSheetText.pick(uploading: true, saved: 0) == .stillUploading)
        #expect(StopSheetText.pick(uploading: true, saved: 2) == .stillUploading)
        #expect(StopSheetText.pick(uploading: false, saved: 2) == .someReceived)
        #expect(StopSheetText.pick(uploading: false, saved: 0) == .noneReceived)

        let vm = model()
        #expect(await vm.stopSheetText() == .noneReceived)
        vm.photoReady("p1")
        await vm.idle()
        #expect(await vm.stopSheetText() == .someReceived)
        api.pendingResult = .success(PendingPhotos(state: .claimed, photos: [], uploading: 2))
        #expect(await vm.stopSheetText() == .stillUploading)
    }

    /// Not in the test list: an owner report (after a restart in the background, Receiving showed only new photos).
    @Test func restartKeepsTheSessionsPhotos() async throws {
        let start = Date(timeIntervalSince1970: 1_000)
        try ledger.markSaved("p2", sessionId: "s1", location: .cameraRoll(assetId: "a2"), savedAt: start + 2)
        try ledger.markSaved("p1", sessionId: "s1", location: .cameraRoll(assetId: "a1"), savedAt: start + 1)
        try ledger.markSaved("x1", sessionId: "s0", location: .cameraRoll(assetId: "ax"), savedAt: start)
        try ledger.markAcknowledged("p1")
        try ledger.markAcknowledged("p2")
        // The thumbnail kept for p1 (add-only access cannot read the camera roll back).
        let thumbnail = UIGraphicsImageRenderer(size: CGSize(width: 4, height: 4)).image { context in
            UIColor.red.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 4, height: 4))
        }
        try FileManager.default.createDirectory(
            at: ledger.thumbnailURL("p1").deletingLastPathComponent(), withIntermediateDirectories: true)
        try #require(thumbnail.jpegData(compressionQuality: 0.8)).write(to: ledger.thumbnailURL("p1"))

        let vm = model()  // A new process: a new model for the same session.
        #expect(vm.photos.map(\.id) == ["p1", "p2"])
        #expect(vm.photos.first?.thumbnail != nil)
        #expect(vm.savedCount == 2)

        vm.photoReady("p3")
        await vm.idle()
        #expect(vm.photos.map(\.id) == ["p1", "p2", "p3"])
        #expect(vm.savedCount == 3)

        // A removed photo stays removed after the next restart, and its thumbnail is gone.
        await vm.remove(try #require(vm.photos.first))
        let again = model()
        #expect(again.photos.map(\.id) == ["p2", "p3"])
        #expect(again.savedCount == 3)
        #expect(!FileManager.default.fileExists(atPath: ledger.thumbnailURL("p1").path()))
    }
}

/// A server that never answers `listPending`.
final class HangingAPI: RequesterAPI, @unchecked Sendable {
    func createSession() async throws(ApiError) -> CreatedSession { throw .server }
    func getStatus(_ sessionId: String, as role: Role) async throws(ApiError) -> SessionStatus { throw .server }
    func stopSession(_ sessionId: String) async throws(ApiError) -> SessionStatus { throw .server }
    func revokeSession(_ sessionId: String) async throws(ApiError) -> SessionStatus { throw .server }
    func listPending(_ sessionId: String) async throws(ApiError) -> PendingPhotos {
        try? await Task.sleep(for: .seconds(60))
        throw .network
    }
    func getDownloadUrl(_ photoId: String) async throws(ApiError) -> DownloadUrl { throw .server }
    func acknowledge(_ photoId: String) async throws(ApiError) {}
    func registerDevice(_ sessionId: String, platform: DevicePlatform, pushToken: String) async throws(ApiError) {}
}
