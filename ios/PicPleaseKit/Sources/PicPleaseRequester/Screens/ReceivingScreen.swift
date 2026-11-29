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
        // Our own sheet, not a confirmation dialog (on iOS 26 it shows as a popover that drops the cancel
        // button) or an alert (two buttons always side by side). Swiping it down keeps waiting.
        .sheet(isPresented: $confirmStop) {
            StopSheet(
                question: question,
                stop: {
                    confirmStop = false
                    stop()
                },
                keepWaiting: { confirmStop = false })
        }
    }
}

/// The Stop question, laid out like Android's: the question, "Stop" in the normal style (it deletes
/// nothing), then "Keep waiting" in bold as the default, stacked.
struct StopSheet: View {
    let question: String
    let stop: () -> Void
    let keepWaiting: () -> Void

    @State private var height: CGFloat = 220

    var body: some View {
        VStack(spacing: 0) {
            Text(question)
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, 24)
                .padding(.top, 24)
                .padding(.bottom, 16)
            Divider()
            Button(action: stop) {
                Text(Wording.stop).font(.title3).frame(maxWidth: .infinity, minHeight: 56)
            }
            Divider()
            Button(action: keepWaiting) {
                Text(Wording.keepWaiting).font(.title3.bold()).frame(maxWidth: .infinity, minHeight: 56)
            }
        }
        .padding(.bottom, 8)
        .onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { height = $0 }
        .presentationDetents([.height(height)])
        .presentationDragIndicator(.hidden)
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
