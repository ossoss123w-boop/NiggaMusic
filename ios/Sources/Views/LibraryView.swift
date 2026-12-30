import SwiftUI

struct LibraryView: View {
    let client: BackendClient
    @EnvironmentObject private var engine: NativeAudioEngine
    @EnvironmentObject private var library: OfflineLibraryStore

    @State private var selectedFilter: Int = 0

    var body: some View {
        NavigationStack {
            VStack(spacing: 14) {
                Picker("Biblioteca", selection: $selectedFilter) {
                    Text("Offline (\(library.offlineRecords.count))").tag(0)
                    Text("Favoritas (\(library.likedSongIds.count))").tag(1)
                    Text("Recientes").tag(2)
                }
                .pickerStyle(.segmented)
                .padding(.horizontal, 16)
                .padding(.top, 8)

                ScrollView {
                    let list = filteredSongs
                    if list.isEmpty {
                        VStack(spacing: 10) {
                            Image(systemName: selectedFilter == 0 ? "arrow.down.circle" : "heart")
                                .font(.system(size: 36))
                                .foregroundColor(.white.opacity(0.35))
                            Text(selectedFilter == 0 ? "Descarga canciones para escucharlas sin internet" : "Aún no hay canciones aquí")
                                .font(.subheadline)
                                .foregroundColor(.white.opacity(0.55))
                                .multilineTextAlignment(.center)
                        }
                        .frame(maxWidth: .infinity, minHeight: 260)
                        .padding(.horizontal, 24)
                    } else {
                        LazyVStack(spacing: 8) {
                            ForEach(list) { song in
                                SongRowView(
                                    song: song,
                                    isActive: engine.currentSong?.id == song.id,
                                    isPlaying: engine.isPlaying,
                                    isOffline: library.isOfflineSaved(song.id),
                                    isDownloading: library.downloadingIds.contains(song.id),
                                    onTap: {
                                        engine.playSong(song, queueContext: list)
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
            .navigationTitle("Biblioteca")
            .navigationBarTitleDisplayMode(.inline)
        }
    }

    private var filteredSongs: [Song] {
        switch selectedFilter {
        case 0:
            return library.offlineSongsSorted
        case 1:
            return library.savedSongs.filter { library.isLiked($0.id) }
        default:
            return library.savedSongs
        }
    }
}
