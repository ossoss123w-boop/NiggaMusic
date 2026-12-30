import SwiftUI

struct NowPlayingSheet: View {
    let client: BackendClient
    @EnvironmentObject private var engine: NativeAudioEngine
    @EnvironmentObject private var library: OfflineLibraryStore
    @Environment(\.dismiss) private var dismiss

    @State private var activeTab: Int = 0
    @State private var isDraggingSlider = false
    @State private var dragPositionSec: Double = 0

    var body: some View {
        ZStack {
            ConvxTheme.background.ignoresSafeArea()

            if let song = engine.currentSong {
                AsyncImage(url: URL(string: song.artworkUrl)) { phase in
                    if case .success(let image) = phase {
                        image
                            .resizable()
                            .scaledToFill()
                            .blur(radius: 56)
                            .opacity(0.32)
                            .ignoresSafeArea()
                    }
                }
            }

            VStack(spacing: 16) {
                Capsule()
                    .fill(Color.white.opacity(0.3))
                    .frame(width: 40, height: 5)
                    .padding(.top, 10)

                Picker("Vista", selection: $activeTab) {
                    Text("Portada").tag(0)
                    Text("Letra").tag(1)
                    Text("Cola (\(engine.queue.count))").tag(2)
                }
                .pickerStyle(.segmented)
                .padding(.horizontal, 20)

                if let song = engine.currentSong {
                    Group {
                        if activeTab == 0 {
                            coverView(song: song)
                        } else if activeTab == 1 {
                            lyricsView
                        } else {
                            queueView
                        }
                    }
                    .frame(maxHeight: .infinity)

                    controlsSection(song: song)
                        .padding(.horizontal, 22)
                        .padding(.bottom, 26)
                } else {
                    Spacer()
                    Text("No hay ninguna canción seleccionada")
                        .foregroundColor(.white.opacity(0.6))
                    Spacer()
                }
            }
        }
    }

    private func coverView(song: Song) -> some View {
        VStack(spacing: 18) {
            Spacer()
            RemoteArtworkImage(urlString: song.artworkUrl, cornerRadius: 24)
                .frame(width: 280, height: 280)
                .shadow(color: .black.opacity(0.55), radius: 24, y: 12)
                .scaleEffect(engine.isPlaying ? 1.0 : 0.94)
                .animation(.spring(response: 0.4, dampingFraction: 0.78), value: engine.isPlaying)

            VStack(spacing: 4) {
                Text(song.title)
                    .font(.system(size: 22, weight: .bold))
                    .foregroundColor(.white)
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
                Text(song.artist)
                    .font(.system(size: 16, weight: .medium))
                    .foregroundColor(.white.opacity(0.7))
                    .lineLimit(1)
            }
            .padding(.horizontal, 24)
            Spacer()
        }
    }

    private var lyricsView: some View {
        ScrollViewReader { proxy in
            ScrollView {
                if !engine.currentLyrics.isEmpty {
                    let currentSec = engine.currentTimeSec
                    let activeIndex = engine.currentLyrics.lastIndex { $0.timeSec <= currentSec + 0.25 }
                    LazyVStack(alignment: .leading, spacing: 14) {
                        ForEach(Array(engine.currentLyrics.enumerated()), id: \.element.id) { idx, line in
                            Button {
                                engine.seek(to: line.timeSec)
                            } label: {
                                Text(line.text)
                                    .font(.system(size: idx == activeIndex ? 22 : 18, weight: idx == activeIndex ? .bold : .medium))
                                    .foregroundColor(idx == activeIndex ? .white : .white.opacity(0.42))
                                    .multilineTextAlignment(.leading)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                            }
                            .buttonStyle(.plain)
                            .id(line.id)
                        }
                    }
                    .padding(24)
                    .onChange(of: activeIndex) { nextIdx in
                        if let nextIdx, engine.currentLyrics.indices.contains(nextIdx) {
                            withAnimation(.easeInOut(duration: 0.35)) {
                                proxy.scrollTo(engine.currentLyrics[nextIdx].id, anchor: .center)
                            }
                        }
                    }
                } else if let plain = engine.plainLyrics, !plain.isEmpty {
                    Text(plain)
                        .font(.system(size: 17, weight: .medium))
                        .foregroundColor(.white.opacity(0.85))
                        .padding(24)
                        .frame(maxWidth: .infinity, alignment: .leading)
                } else {
                    VStack(spacing: 10) {
                        Image(systemName: "quote.bubble")
                            .font(.system(size: 32))
                            .foregroundColor(.white.opacity(0.35))
                        Text("Letra no disponible para esta pista")
                            .foregroundColor(.white.opacity(0.55))
                    }
                    .frame(maxWidth: .infinity, minHeight: 240)
                }
            }
        }
    }

    private var queueView: some View {
        List {
            ForEach(Array(engine.queue.enumerated()), id: \.element.id) { idx, item in
                HStack(spacing: 12) {
                    RemoteArtworkImage(urlString: item.artworkUrl, cornerRadius: 8)
                        .frame(width: 42, height: 42)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(item.title)
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundColor(idx == engine.queueIndex ? ConvxTheme.accent : .white)
                            .lineLimit(1)
                        Text(item.artist)
                            .font(.system(size: 12))
                            .foregroundColor(.white.opacity(0.6))
                            .lineLimit(1)
                    }
                    Spacer()
                    Text(formatTimeMSS(item.durationSec))
                        .font(.system(size: 11).monospacedDigit())
                        .foregroundColor(.white.opacity(0.45))
                }
                .listRowBackground(Color.white.opacity(idx == engine.queueIndex ? 0.08 : 0.02))
                .contentShape(Rectangle())
                .onTapGesture {
                    engine.playSong(item, queueContext: engine.queue)
                }
            }
            .onMove { src, dst in
                engine.moveQueueItem(from: src, to: dst)
            }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
    }

    private func controlsSection(song: Song) -> some View {
        let totalDur = max(1, engine.durationSec > 0 ? engine.durationSec : song.durationSec)
        let shownTime = isDraggingSlider ? dragPositionSec : engine.currentTimeSec

        return VStack(spacing: 16) {
            VStack(spacing: 6) {
                Slider(
                    value: Binding(
                        get: { min(shownTime, totalDur) },
                        set: { newVal in
                            dragPositionSec = newVal
                            isDraggingSlider = true
                        }
                    ),
                    in: 0...totalDur,
                    onEditingChanged: { editing in
                        if !editing {
                            isDraggingSlider = false
                            engine.seek(to: dragPositionSec)
                        }
                    }
                )
                .tint(ConvxTheme.accent)

                HStack {
                    Text(formatTimeMSS(shownTime))
                    Spacer()
                    Text(formatTimeMSS(totalDur))
                }
                .font(.system(size: 12, weight: .medium).monospacedDigit())
                .foregroundColor(.white.opacity(0.65))
            }

            HStack(spacing: 28) {
                Button {
                    engine.shuffle.toggle()
                } label: {
                    Image(systemName: "shuffle")
                        .font(.system(size: 18, weight: .semibold))
                        .foregroundColor(engine.shuffle ? ConvxTheme.accent : .white.opacity(0.65))
                }

                Button {
                    engine.prevTrack()
                } label: {
                    Image(systemName: "backward.fill")
                        .font(.system(size: 26))
                        .foregroundColor(.white)
                }

                Button {
                    engine.togglePlayPause()
                } label: {
                    ZStack {
                        Circle()
                            .fill(Color.white)
                            .frame(width: 66, height: 66)
                        if engine.isBuffering {
                            ProgressView()
                                .tint(.black)
                        } else {
                            Image(systemName: engine.isPlaying ? "pause.fill" : "play.fill")
                                .font(.system(size: 26, weight: .bold))
                                .foregroundColor(.black)
                        }
                    }
                }

                Button {
                    engine.nextTrack(fromAutoEnd: false)
                } label: {
                    Image(systemName: "forward.fill")
                        .font(.system(size: 26))
                        .foregroundColor(.white)
                }

                Button {
                    let all = RepeatMode.allCases
                    if let idx = all.firstIndex(of: engine.repeatMode) {
                        engine.repeatMode = all[(idx + 1) % all.count]
                    }
                } label: {
                    Image(systemName: engine.repeatMode == .one ? "repeat.1" : "repeat")
                        .font(.system(size: 18, weight: .semibold))
                        .foregroundColor(engine.repeatMode != .off ? ConvxTheme.accent : .white.opacity(0.65))
                }
            }

            HStack(spacing: 22) {
                Button {
                    library.toggleLike(song)
                } label: {
                    Image(systemName: library.isLiked(song.id) ? "heart.fill" : "heart")
                        .foregroundColor(library.isLiked(song.id) ? ConvxTheme.accent : .white.opacity(0.75))
                }

                Button {
                    Task {
                        if library.isOfflineSaved(song.id) {
                            library.removeOffline(songId: song.id)
                        } else {
                            _ = await library.downloadOffline(song: song, client: client)
                        }
                    }
                } label: {
                    Image(systemName: library.isOfflineSaved(song.id) ? "arrow.down.circle.fill" : "arrow.down.circle")
                        .foregroundColor(library.isOfflineSaved(song.id) ? .green : .white.opacity(0.75))
                }

                Button {
                    engine.stop()
                    dismiss()
                } label: {
                    Label("Parar", systemImage: "stop.circle")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundColor(.white.opacity(0.75))
                }
            }
            .font(.system(size: 19))
            .padding(.top, 4)
        }
    }
}
