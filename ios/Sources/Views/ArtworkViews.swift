import SwiftUI

struct ConvxTheme {
    static let background = Color(red: 0.035, green: 0.035, blue: 0.043)
    static let surface = Color(red: 0.085, green: 0.085, blue: 0.105)
    static let accent = Color(red: 0.98, green: 0.176, blue: 0.282)
    static let subtleBorder = Color.white.opacity(0.10)
}

struct RemoteArtworkImage: View {
    let urlString: String
    var cornerRadius: CGFloat = 12

    var body: some View {
        Group {
            if let url = URL(string: urlString), !urlString.isEmpty {
                AsyncImage(url: url) { phase in
                    switch phase {
                    case .success(let image):
                        image
                            .resizable()
                            .scaledToFill()
                    case .failure, .empty:
                        fallbackView
                    @unknown default:
                        fallbackView
                    }
                }
            } else {
                fallbackView
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                .stroke(Color.white.opacity(0.08), lineWidth: 0.8)
        )
    }

    private var fallbackView: some View {
        ZStack {
            LinearGradient(
                colors: [Color(red: 0.12, green: 0.12, blue: 0.16), Color(red: 0.18, green: 0.05, blue: 0.09)],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
            Image("BrandBadge")
                .resizable()
                .scaledToFit()
                .padding(14)
                .opacity(0.85)
        }
    }
}

struct SongRowView: View {
    let song: Song
    let isActive: Bool
    let isPlaying: Bool
    let isOffline: Bool
    let isDownloading: Bool
    let onTap: () -> Void
    let onDownloadTap: () -> Void
    let onQueueNext: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            ZStack {
                RemoteArtworkImage(urlString: song.artworkUrl, cornerRadius: 10)
                    .frame(width: 52, height: 52)
                if isActive {
                    RoundedRectangle(cornerRadius: 10, style: .continuous)
                        .fill(Color.black.opacity(0.45))
                        .frame(width: 52, height: 52)
                    Image(systemName: isPlaying ? "waveform" : "pause.fill")
                        .font(.system(size: 16, weight: .bold))
                        .foregroundColor(ConvxTheme.accent)
                }
            }

            VStack(alignment: .leading, spacing: 3) {
                Text(song.title)
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundColor(isActive ? ConvxTheme.accent : .white)
                    .lineLimit(1)

                HStack(spacing: 6) {
                    if isOffline {
                        Image(systemName: "arrow.down.circle.fill")
                            .font(.system(size: 11))
                            .foregroundColor(.green)
                    }
                    Text(song.artist)
                        .font(.system(size: 13))
                        .foregroundColor(.white.opacity(0.65))
                        .lineLimit(1)
                }
            }

            Spacer()

            Text(formatTimeMSS(song.durationSec))
                .font(.system(size: 12, weight: .medium).monospacedDigit())
                .foregroundColor(.white.opacity(0.48))

            Button {
                onDownloadTap()
            } label: {
                if isDownloading {
                    ProgressView()
                        .tint(ConvxTheme.accent)
                        .frame(width: 28, height: 28)
                } else {
                    Image(systemName: isOffline ? "checkmark.circle.fill" : "arrow.down.circle")
                        .font(.system(size: 18))
                        .foregroundColor(isOffline ? .green : .white.opacity(0.55))
                        .frame(width: 28, height: 28)
                }
            }
            .buttonStyle(.plain)
        }
        .padding(.vertical, 6)
        .padding(.horizontal, 12)
        .background(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .fill(isActive ? Color.white.opacity(0.08) : Color.white.opacity(0.03))
        )
        .contentShape(Rectangle())
        .onTapGesture(perform: onTap)
        .contextMenu {
            Button {
                onTap()
            } label: {
                Label("Reproducir ahora", systemImage: "play.fill")
            }
            Button {
                onQueueNext()
            } label: {
                Label("Reproducir a continuación", systemImage: "text.line.first.and.arrowtriangle.forward")
            }
            Button {
                onDownloadTap()
            } label: {
                Label(
                    isOffline ? "Eliminar descarga" : "Guardar offline",
                    systemImage: isOffline ? "trash" : "arrow.down.circle"
                )
            }
        }
    }
}
