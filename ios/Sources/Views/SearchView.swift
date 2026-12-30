import SwiftUI

struct SearchView: View {
    let client: BackendClient
    @EnvironmentObject private var engine: NativeAudioEngine
    @EnvironmentObject private var library: OfflineLibraryStore

    @State private var query: String = ""
    @State private var results: [Song] = []
    @State private var isSearching = false
    @State private var hasSearched = false

    var body: some View {
        NavigationStack {
            VStack(spacing: 12) {
                HStack(spacing: 10) {
                    Image(systemName: "magnifyingglass")
                        .foregroundColor(.white.opacity(0.6))
                    TextField("Buscar canciones, artistas…", text: $query)
                        .textInputAutocapitalization(.never)
                        .disableAutocorrection(true)
                        .foregroundColor(.white)
                        .submitLabel(.search)
                        .onSubmit {
                            Task { await performSearch() }
                        }
                    if !query.isEmpty {
                        Button {
                            query = ""
                            results = []
                            hasSearched = false
                        } label: {
                            Image(systemName: "xmark.circle.fill")
                                .foregroundColor(.white.opacity(0.5))
                        }
                    }
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 11)
                .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .stroke(ConvxTheme.subtleBorder, lineWidth: 1)
                )
                .padding(.horizontal, 16)
                .padding(.top, 10)

                ScrollView {
                    if isSearching {
                        ProgressView("Buscando…")
                            .tint(ConvxTheme.accent)
                            .frame(maxWidth: .infinity, minHeight: 200)
                    } else if results.isEmpty {
                        VStack(spacing: 10) {
                            Image(systemName: hasSearched ? "music.note.list" : "sparkle.magnifyingglass")
                                .font(.system(size: 36))
                                .foregroundColor(.white.opacity(0.35))
                            Text(hasSearched ? "No se encontraron canciones para \"\(query)\"" : "Busca cualquier canción o artista")
                                .font(.subheadline)
                                .foregroundColor(.white.opacity(0.55))
                        }
                        .frame(maxWidth: .infinity, minHeight: 260)
                    } else {
                        LazyVStack(spacing: 8) {
                            ForEach(results) { song in
                                SongRowView(
                                    song: song,
                                    isActive: engine.currentSong?.id == song.id,
                                    isPlaying: engine.isPlaying,
                                    isOffline: library.isOfflineSaved(song.id),
                                    isDownloading: library.downloadingIds.contains(song.id),
                                    onTap: {
                                        engine.playSong(song, queueContext: results)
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
                }
                .padding(.bottom, 120)
            }
            .background(ConvxTheme.background.ignoresSafeArea())
            .navigationTitle("Buscar")
            .navigationBarTitleDisplayMode(.inline)
        }
    }

    private func performSearch() async {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        isSearching = true
        hasSearched = true
        do {
            let res = try await client.search(query: trimmed, scope: "songs")
            self.results = res.songs.map { $0.toSong() }
        } catch {
            self.results = []
        }
        isSearching = false
    }
}
