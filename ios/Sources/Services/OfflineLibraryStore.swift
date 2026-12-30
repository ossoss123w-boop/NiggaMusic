import Foundation

@MainActor
final class OfflineLibraryStore: ObservableObject {
    @Published private(set) var offlineRecords: [String: OfflineTrackRecord] = [:]
    @Published private(set) var likedSongIds: Set<String> = []
    @Published private(set) var savedSongs: [Song] = []
    @Published private(set) var downloadingIds: Set<String> = []

    private let fm = FileManager.default
    private let stateURL: URL
    private let snapshotURL: URL
    private let offlineAudioDir: URL
    private let prebufferDir: URL

    struct PersistedLibraryState: Codable {
        var offlineRecords: [String: OfflineTrackRecord]
        var likedSongIds: [String]
        var savedSongs: [Song]
    }

    init() {
        let docs = fm.urls(for: .documentDirectory, in: .userDomainMask).first!
        let caches = fm.urls(for: .cachesDirectory, in: .userDomainMask).first!
        self.stateURL = docs.appendingPathComponent("convx_library_state.json")
        self.snapshotURL = docs.appendingPathComponent("convx_playback_snapshot.json")
        self.offlineAudioDir = docs.appendingPathComponent("OfflineAudio", isDirectory: true)
        self.prebufferDir = caches.appendingPathComponent("ConvxPrebuffer", isDirectory: true)

        try? fm.createDirectory(at: offlineAudioDir, withIntermediateDirectories: true)
        try? fm.createDirectory(at: prebufferDir, withIntermediateDirectories: true)
        load()
    }

    var totalOfflineBytes: Int64 {
        offlineRecords.values.reduce(0) { $0 + $1.sizeBytes }
    }

    var offlineSongsSorted: [Song] {
        offlineRecords.values
            .sorted { $0.savedAt > $1.savedAt }
            .map { $0.song }
    }

    func isLiked(_ songId: String) -> Bool {
        likedSongIds.contains(songId)
    }

    func toggleLike(_ song: Song) {
        if likedSongIds.contains(song.id) {
            likedSongIds.remove(song.id)
        } else {
            likedSongIds.insert(song.id)
            rememberSong(song)
        }
        save()
    }

    func rememberSong(_ song: Song) {
        savedSongs.removeAll { $0.id == song.id }
        savedSongs.insert(song, at: 0)
        if savedSongs.count > 200 {
            savedSongs = Array(savedSongs.prefix(200))
        }
        save()
    }

    func isOfflineSaved(_ songId: String) -> Bool {
        offlineFileURL(forSongId: songId) != nil
    }

    func offlineFileURL(forSongId songId: String) -> URL? {
        guard let record = offlineRecords[songId] else { return nil }
        let fileURL = offlineAudioDir.appendingPathComponent(record.fileName)
        return fm.fileExists(atPath: fileURL.path) ? fileURL : nil
    }

    func downloadOffline(song: Song, client: BackendClient) async -> Bool {
        if isOfflineSaved(song.id) { return true }
        if downloadingIds.contains(song.id) { return false }

        downloadingIds.insert(song.id)
        defer { downloadingIds.remove(song.id) }

        let resolved = await client.resolveTrack(song)
        guard let streamURL = client.streamURL(for: song, relativeOverride: resolved?.streamUrl) else {
            return false
        }

        do {
            let (data, ext) = try await client.downloadAudioData(from: streamURL)
            let safeId = song.id.replacingOccurrences(of: "[^a-zA-Z0-9_-]", with: "_", options: .regularExpression)
            let fileName = "\(safeId).\(ext)"
            let dest = offlineAudioDir.appendingPathComponent(fileName)
            try data.write(to: dest, options: .atomic)

            let record = OfflineTrackRecord(
                song: song,
                fileName: fileName,
                sizeBytes: Int64(data.count),
                savedAt: Date()
            )
            offlineRecords[song.id] = record
            rememberSong(song)
            save()
            return true
        } catch {
            return false
        }
    }

    func removeOffline(songId: String) {
        if let record = offlineRecords.removeValue(forKey: songId) {
            let fileURL = offlineAudioDir.appendingPathComponent(record.fileName)
            try? fm.removeItem(at: fileURL)
            save()
        }
    }

    func clearAllOffline() {
        for record in offlineRecords.values {
            let fileURL = offlineAudioDir.appendingPathComponent(record.fileName)
            try? fm.removeItem(at: fileURL)
        }
        offlineRecords.removeAll()
        save()
    }

    // MARK: - Prebuffer Disk Cache (makes background next-track swaps instantaneous)

    func prebufferedFileURL(forVideoId videoId: String) -> URL? {
        for ext in ["m4a", "mp3"] {
            let url = prebufferDir.appendingPathComponent("\(safeCacheKey(videoId)).\(ext)")
            if fm.fileExists(atPath: url.path) {
                return url
            }
        }
        return nil
    }

    func savePrebufferedAudio(data: Data, ext: String, videoId: String) -> URL? {
        let dest = prebufferDir.appendingPathComponent("\(safeCacheKey(videoId)).\(ext)")
        do {
            try data.write(to: dest, options: .atomic)
            prunePrebufferCache()
            return dest
        } catch {
            return nil
        }
    }

    func clearPrebufferCache() {
        if let files = try? fm.contentsOfDirectory(at: prebufferDir, includingPropertiesForKeys: nil) {
            for f in files {
                try? fm.removeItem(at: f)
            }
        }
    }

    private func prunePrebufferCache() {
        let maxBytes: Int64 = 55 * 1024 * 1024
        guard let urls = try? fm.contentsOfDirectory(
            at: prebufferDir,
            includingPropertiesForKeys: [.fileSizeKey, .contentModificationDateKey]
        ) else { return }

        var entries: [(url: URL, size: Int64, date: Date)] = []
        var total: Int64 = 0
        for u in urls {
            let vals = try? u.resourceValues(forKeys: [.fileSizeKey, .contentModificationDateKey])
            let sz = Int64(vals?.fileSize ?? 0)
            let dt = vals?.contentModificationDate ?? Date.distantPast
            total += sz
            entries.append((u, sz, dt))
        }
        if total <= maxBytes { return }

        for entry in entries.sorted(by: { $0.date < $1.date }) {
            if total <= maxBytes * 3 / 4 { break }
            try? fm.removeItem(at: entry.url)
            total -= entry.size
        }
    }

    private func safeCacheKey(_ raw: String) -> String {
        raw.replacingOccurrences(of: "[^a-zA-Z0-9_-]", with: "_", options: .regularExpression)
    }

    // MARK: - Playback State Snapshot (survives weeks of closed app)

    func savePlaybackSnapshot(_ snapshot: SavedPlaybackSnapshot) {
        if let data = try? JSONEncoder().encode(snapshot) {
            try? data.write(to: snapshotURL, options: .atomic)
        }
    }

    func loadPlaybackSnapshot() -> SavedPlaybackSnapshot? {
        guard let data = try? Data(contentsOf: snapshotURL) else { return nil }
        return try? JSONDecoder().decode(SavedPlaybackSnapshot.self, from: data)
    }

    private func load() {
        guard let data = try? Data(contentsOf: stateURL),
              let state = try? JSONDecoder().decode(PersistedLibraryState.self, from: data) else {
            return
        }
        self.offlineRecords = state.offlineRecords
        self.likedSongIds = Set(state.likedSongIds)
        self.savedSongs = state.savedSongs
    }

    private func save() {
        let state = PersistedLibraryState(
            offlineRecords: offlineRecords,
            likedSongIds: Array(likedSongIds),
            savedSongs: savedSongs
        )
        if let data = try? JSONEncoder().encode(state) {
            try? data.write(to: stateURL, options: .atomic)
        }
    }
}
