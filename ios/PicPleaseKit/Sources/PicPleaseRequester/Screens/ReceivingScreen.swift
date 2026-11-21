import SwiftUI

/// Claimed and Receiving. Stop is available at all times; Remove stays on each photo while this shows.
struct ReceivingScreen: View {
    let model: ReceivingViewModel?
    let waitingForFirst: Bool
    let stopping: Bool
    /// Asked when Stop is tapped, to pick the sheet's question.
    let moreOnTheWay: @MainActor () async -> Bool
    let stop: () -> Void

    @State private var confirmStop = false
    @State private var checking = false
    @State private var question = Wording.stopQuestion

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
            Button(Wording.stop, role: .destructive) {
                checking = true
                Task {
                    question = await moreOnTheWay() ? Wording.stopQuestion : Wording.stopQuestionNothingComing
                    checking = false
                    confirmStop = true
                }
            }
            .buttonStyle(.bordered)
            .disabled(stopping || checking)
        }
        .padding()
        .overlay { if stopping || checking { ProgressView() } }
        .confirmationDialog(question, isPresented: $confirmStop, titleVisibility: .visible) {
            Button(Wording.stop, role: .destructive, action: stop)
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
