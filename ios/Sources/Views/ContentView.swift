import SwiftUI

struct ContentView: View {
    let client: BackendClient
    @EnvironmentObject private var engine: NativeAudioEngine
    @EnvironmentObject private var library: OfflineLibraryStore
    @State private var selectedTab: Int = 0
    @State private var showNowPlaying = false

    var body: some View {
        ZStack(alignment: .bottom) {
            TabView(selection: $selectedTab) {
                HomeView(client: client)
                    .tabItem {
                        Label("Inicio", systemImage: "house.fill")
                    }
                    .tag(0)

                SearchView(client: client)
                    .tabItem {
                        Label("Buscar", systemImage: "magnifyingglass")
                    }
                    .tag(1)

                LibraryView(client: client)
                    .tabItem {
                        Label("Biblioteca", systemImage: "music.note.list")
                    }
                    .tag(2)

                SettingsView(client: client)
                    .tabItem {
                        Label("Ajustes", systemImage: "gearshape.fill")
                    }
                    .tag(3)
            }

            if let song = engine.currentSong {
                miniPlayerBar(song: song)
                    .padding(.horizontal, 12)
                    .padding(.bottom, 56)
            }

            if let status = engine.statusBanner {
                Text(status)
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundColor(.white)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 8)
                    .background(Color.black.opacity(0.85), in: Capsule())
                    .padding(.bottom, 130)
            }
        }
        .sheet(isPresented: $showNowPlaying) {
            NowPlayingSheet(client: client)
                .environmentObject(engine)
                .environmentObject(library)
        }
    }

    private func miniPlayerBar(song: Song) -> some View {
        HStack(spacing: 12) {
            RemoteArtworkImage(urlString: song.artworkUrl, cornerRadius: 10)
                .frame(width: 44, height: 44)

            VStack(alignment: .leading, spacing: 2) {
                Text(song.title)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundColor(.white)
                    .lineLimit(1)
                HStack(spacing: 6) {
                    Text(song.artist)
                        .lineLimit(1)
                    Text("·")
                    Text("\(formatTimeMSS(engine.currentTimeSec)) / \(formatTimeMSS(engine.durationSec > 0 ? engine.durationSec : song.durationSec))")
                        .monospacedDigit()
                }
                .font(.system(size: 11, weight: .medium))
                .foregroundColor(.white.opacity(0.65))
            }

            Spacer()

            Button {
                engine.togglePlayPause()
            } label: {
                if engine.isBuffering {
                    ProgressView()
                        .tint(.white)
                        .frame(width: 32, height: 32)
                } else {
                    Image(systemName: engine.isPlaying ? "pause.fill" : "play.fill")
                        .font(.system(size: 18, weight: .bold))
                        .foregroundColor(.white)
                        .frame(width: 32, height: 32)
                }
            }

            Button {
                engine.nextTrack(fromAutoEnd: false)
            } label: {
                Image(systemName: "forward.fill")
                    .font(.system(size: 16))
                    .foregroundColor(.white.opacity(0.85))
                    .frame(width: 28, height: 32)
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 18, style: .continuous)
                .stroke(Color.white.opacity(0.14), lineWidth: 1)
        )
        .shadow(color: .black.opacity(0.45), radius: 14, y: 6)
        .contentShape(Rectangle())
        .onTapGesture {
            showNowPlaying = true
        }
    }
}
