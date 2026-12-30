import SwiftUI

struct HomeView: View {
    let client: BackendClient
    @EnvironmentObject private var engine: NativeAudioEngine
    @EnvironmentObject private var library: OfflineLibraryStore

    @State private var quickPicks: [Song] = []
    @State private var trending: [Song] = []
    @State private var sections: [YtmSection] = []
    @State private var isLoading = true
    @State private var errorText: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    headerBanner

                    if isLoading && quickPicks.isEmpty {
                        ProgressView("Cargando catálogo…")
                            .tint(ConvxTheme.accent)
                            .frame(maxWidth: .infinity, minHeight: 220)
                    } else if let errorText, quickPicks.isEmpty {
                        VStack(spacing: 12) {
                            Image(systemName: "wifi.exclamationmark")
                                .font(.system(size: 34))
                                .foregroundColor(ConvxTheme.accent)
                            Text(errorText)
                                .font(.subheadline)
                                .foregroundColor(.white.opacity(0.7))
                                .multilineTextAlignment(.center)
                            Button("Reintentar") {
                                Task { await loadFeeds() }
                            }
                            .buttonStyle(.borderedProminent)
                            .tint(ConvxTheme.accent)
                        }
                        .frame(maxWidth: .infinity)
                        .padding(24)
                    } else {
                        if !quickPicks.isEmpty {
                            sectionHeader("Selección rápida", subtitle: "Toca cualquier pista para reproducir")
                            LazyVStack(spacing: 8) {
                                ForEach(quickPicks.prefix(10)) { song in
                                    SongRowView(
                                        song: song,
                                        isActive: engine.currentSong?.id == song.id,
                                        isPlaying: engine.isPlaying,
                                        isOffline: library.isOfflineSaved(song.id),
                                        isDownloading: library.downloadingIds.contains(song.id),
                                        onTap: {
                                            engine.playSong(song, queueContext: quickPicks)
                                        },
                                        onDownloadTap: {
                                            Task {
                                                if library.isOfflineSaved(song.id) {
                                                    library.removeOffline(songId: song.id)
                                                } else {
                                                    _ = await library.downloadOffline(song: song, client: client)
                                                }
                                            }
                                        },
                                        onQueueNext: {
                                            engine.playNext(song)
                                        }
                                    )
                                }
                            }
                            .padding(.horizontal, 16)
                        }

                        if !trending.isEmpty {
                            sectionHeader("Tendencias", subtitle: "Audio nativo en segundo plano")
                            ScrollView(.horizontal, showsIndicators: false) {
                                LazyHStack(spacing: 14) {
                                    ForEach(trending.prefix(14)) { song in
                                        Button {
                                            engine.playSong(song, queueContext: trending)
                                        } label: {
                                            VStack(alignment: .leading, spacing: 6) {
                                                RemoteArtworkImage(urlString: song.artworkUrl, cornerRadius: 14)
                                                    .frame(width: 146, height: 146)
                                                Text(song.title)
                                                    .font(.system(size: 14, weight: .semibold))
                                                    .foregroundColor(.white)
                                                    .lineLimit(1)
                                                Text(song.artist)
                                                    .font(.system(size: 12))
                                                    .foregroundColor(.white.opacity(0.6))
                                                    .lineLimit(1)
                                            }
                                            .frame(width: 146, alignment: .leading)
                                        }
                                        .buttonStyle(.plain)
                                    }
                                }
                                .padding(.horizontal, 16)
                            }
                        }

                        ForEach(sections) { sec in
                            let playable = sec.items.compactMap { $0.toSong() }
                            if !playable.isEmpty {
                                sectionHeader(sec.title, subtitle: nil)
                                ScrollView(.horizontal, showsIndicators: false) {
                                    LazyHStack(spacing: 14) {
                                        ForEach(playable.prefix(12)) { song in
                                            Button {
                                                engine.playSong(song, queueContext: playable)
                                            } label: {
                                                VStack(alignment: .leading, spacing: 6) {
                                                    RemoteArtworkImage(urlString: song.artworkUrl, cornerRadius: 14)
                                                        .frame(width: 140, height: 140)
                                                    Text(song.title)
                                                        .font(.system(size: 13, weight: .semibold))
                                                        .foregroundColor(.white)
                                                        .lineLimit(1)
                                                    Text(song.artist)
                                                        .font(.system(size: 12))
                                                        .foregroundColor(.white.opacity(0.6))
                                                        .lineLimit(1)
                                                }
                                                .frame(width: 140, alignment: .leading)
                                            }
                                            .buttonStyle(.plain)
                                        }
                                    }
                                    .padding(.horizontal, 16)
                                }
                            }
                        }
                    }
                }
                .padding(.bottom, 140)
            }
            .background(ConvxTheme.background.ignoresSafeArea())
            .navigationBarHidden(true)
            .refreshable {
                await loadFeeds()
            }
            .task {
                if quickPicks.isEmpty {
                    await loadFeeds()
                }
            }
        }
    }

    private var headerBanner: some View {
        HStack(spacing: 12) {
            Image("BrandBadge")
                .resizable()
                .scaledToFit()
                .frame(width: 38, height: 38)
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 10, style: .continuous)
                        .stroke(ConvxTheme.accent.opacity(0.6), lineWidth: 1)
                )

            VStack(alignment: .leading, spacing: 2) {
                Text("NGAF")
                    .font(.system(size: 26, weight: .heavy, design: .rounded))
                    .foregroundColor(.white)
                Text("Reproducción nativa iOS en segundo plano")
                    .font(.system(size: 12, weight: .medium))
                    .foregroundColor(.white.opacity(0.58))
            }

            Spacer()

            Button {
                Task { await loadFeeds() }
            } label: {
                Image(systemName: "arrow.clockwise")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundColor(.white.opacity(0.85))
                    .padding(10)
                    .background(.ultraThinMaterial, in: Circle())
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 10)
    }

    private func sectionHeader(_ title: String, subtitle: String?) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title)
                .font(.system(size: 20, weight: .bold))
                .foregroundColor(.white)
            if let subtitle {
                Text(subtitle)
                    .font(.system(size: 12))
                    .foregroundColor(.white.opacity(0.55))
            }
        }
        .padding(.horizontal, 16)
    }

    private func loadFeeds() async {
        isLoading = true
        errorText = nil
        do {
            async let homeTask = client.fetchHome()
            async let exploreTask = client.fetchExplore()
            let (home, explore) = try await (homeTask, exploreTask)
            self.quickPicks = home.quickPicks.map { $0.toSong() }
            self.sections = home.sections
            self.trending = explore.trending.map { $0.toSong() }
        } catch {
            self.errorText = "No se pudo conectar con el servidor de música. Revisa tu conexión o la URL en Ajustes."
        }
        isLoading = false
    }
}
