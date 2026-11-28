import SwiftUI

/// Claimed and Receiving. Stop shows until the traveler stops; Remove stays on each photo while this shows.
struct ReceivingScreen: View {
    let model: ReceivingViewModel?
    let waitingForFirst: Bool
    let stopHidden: Bool
    /// Asked when Stop is tapped, to pick the sheet's question.
    let stopSheetText: @MainActor () async -> StopSheetText
    let stop: () -> Void

    @State private var confirmStop = false
    @State private var checking = false
    @State private var question = Wording.stopQuestion(.stillUploading)

    var body: some View {
        VStack(spacing: 16) {
            if waitingForFirst || model?.photos.isEmpty != false {
                Spacer()
                ProgressView()
                Text(Wording.waitingForPhotos).font(.title3)
                Spacer()
            } else if let model {
                Text(Wording.received(model.savedCount)).font(.headline)
                PhotoGrid(model: model)
                if model.savedToGallery {
                    Text(Wording.savedInApp).font(.footnote).foregroundStyle(.secondary)
                }
                if model.removeFailed {
                    Text(Wording.removeFailed).font(.footnote).foregroundStyle(.red)
                }
            }
            if !stopHidden {
                // Not red: Stop deletes nothing.
                Button(Wording.stop) {
                    checking = true
                    Task {
                        question = Wording.stopQuestion(await stopSheetText())
                        checking = false
                        confirmStop = true
                    }
                }
                .buttonStyle(.bordered)
                .disabled(checking)
            }
        }
        .padding()
        .overlay { if checking { ProgressView() } }
        .confirmationDialog(question, isPresented: $confirmStop, titleVisibility: .visible) {
            Button(Wording.stop, action: stop)
            // The default, shown bold.
            Button(Wording.keepWaiting, role: .cancel) {}
        }
    }
}

struct PhotoGrid: View {
    let model: ReceivingViewModel

    var body: some View {
        ScrollView {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 100), spacing: 4)], spacing: 4) {
                ForEach(model.photos.reversed()) { photo in
                    thumbnail(photo)
                        .contextMenu {
                            Button(Wording.remove, systemImage: "trash", role: .destructive) {
                                Task { await model.remove(photo) }
                            }
                        }
                }
            }
        }
    }

    @ViewBuilder
    private func thumbnail(_ photo: ReceivingViewModel.ReceivedPhoto) -> some View {
        Color.secondary.opacity(0.15)
            .aspectRatio(1, contentMode: .fit)
            .overlay {
                if let image = photo.thumbnail {
                    Image(uiImage: image).resizable().scaledToFill()
                } else {
                    Image(systemName: "photo")
                }
            }
            .clipped()
    }
}
