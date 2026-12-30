import Foundation

enum RepeatMode: String, Codable, CaseIterable {
    case off
    case all
    case one

    var label: String {
        switch self {
        case .off: return "No repetir"
        case .all: return "Repetir cola"
        case .one: return "Repetir pista"
        }
    }
}

struct Song: Identifiable, Codable, Hashable {
    let id: String
    let videoId: String
    let title: String
    let artist: String
    let artistId: String?
    let album: String
    let albumId: String?
    let durationSec: Double
    let artworkUrl: String
    let explicit: Bool?

    var effectiveVideoId: String {
        videoId.isEmpty ? id : videoId
    }

    init(
        id: String,
        videoId: String,
        title: String,
        artist: String,
        artistId: String? = nil,
        album: String = "YouTube Music",
        albumId: String? = nil,
        durationSec: Double = 200,
        artworkUrl: String = "",
        explicit: Bool? = nil
    ) {
        self.id = id
        self.videoId = videoId
        self.title = title
        self.artist = artist
        self.artistId = artistId
        self.album = album
        self.albumId = albumId
        self.durationSec = durationSec > 0 ? durationSec : 200
        self.artworkUrl = artworkUrl
        self.explicit = explicit
    }
}

struct YtmApiTrack: Codable {
    let id: String
    let videoId: String
    let title: String
    let artist: String
    let artistId: String?
    let album: String?
    let albumId: String?
    let durationSec: Double?
    let artworkUrl: String?
    let explicit: Bool?

    func toSong() -> Song {
        Song(
            id: id.isEmpty ? "ytm-\(videoId)" : id,
            videoId: videoId,
            title: title,
            artist: artist,
            artistId: artistId,
            album: (album?.isEmpty == false ? album! : "YouTube Music"),
            albumId: albumId,
            durationSec: durationSec ?? 200,
            artworkUrl: artworkUrl ?? "",
            explicit: explicit
        )
    }
}

struct YtmCardItem: Identifiable, Codable, Hashable {
    let type: String
    let id: String
    let browseId: String?
    let videoId: String?
    let title: String
    let subtitle: String
    let artworkUrl: String
    let durationSec: Double?
    let artist: String?
    let artistId: String?

    func toSong() -> Song? {
        guard let vid = videoId, !vid.isEmpty else { return nil }
        return Song(
            id: "ytm-\(vid)",
            videoId: vid,
            title: title,
            artist: artist ?? subtitle,
            artistId: artistId,
            album: "YouTube Music",
            durationSec: durationSec ?? 200,
            artworkUrl: artworkUrl
        )
    }
}

struct YtmSection: Identifiable, Codable {
    var id: String { title }
    let title: String
    let items: [YtmCardItem]
}

struct YtmHomeResponse: Codable {
    let sections: [YtmSection]
    let quickPicks: [YtmApiTrack]
}

struct YtmExploreResponse: Codable {
    let trending: [YtmApiTrack]
    let newReleases: [YtmCardItem]
    let playlists: [YtmCardItem]
    let moods: [String]
}

struct YtmSearchResponse: Codable {
    let songs: [YtmApiTrack]
    let albums: [YtmCardItem]
    let artists: [YtmCardItem]
    let playlists: [YtmCardItem]
}

struct YtmUpNextResponse: Codable {
    let tracks: [YtmApiTrack]
}

struct YtmPlaylistResponse: Codable {
    let id: String
    let title: String
    let subtitle: String
    let artworkUrl: String
    let tracks: [YtmApiTrack]
}

struct YtmAlbumResponse: Codable {
    let id: String
    let title: String
    let subtitle: String
    let description: String?
    let artworkUrl: String
    let tracks: [YtmApiTrack]
}

struct ResolveResponse: Codable {
    let ok: Bool?
    let ready: Bool?
    let streamUrl: String?
    let resolvedVideoId: String?
    let provider: String?
    let isPreview: Bool?
}

struct LyricsResponse: Codable {
    let syncedLyrics: String?
    let plainLyrics: String?
    let source: String?
}

struct LyricLine: Identifiable, Hashable {
    let id = UUID()
    let timeSec: Double
    let text: String
}

enum LrcParser {
    static func parse(_ raw: String) -> [LyricLine] {
        let lines = raw.components(separatedBy: .newlines)
        var parsed: [LyricLine] = []
        let pattern = #"\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]"#
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return [] }

        for line in lines {
            let nsLine = line as NSString
            let matches = regex.matches(in: line, range: NSRange(location: 0, length: nsLine.length))
            guard !matches.isEmpty else { continue }
            let lastRange = matches.last!.range
            let lyricText = nsLine.substring(from: lastRange.location + lastRange.length)
                .trimmingCharacters(in: .whitespacesAndNewlines)
            if lyricText.isEmpty { continue }

            for match in matches {
                let minStr = nsLine.substring(with: match.range(at: 1))
                let secStr = nsLine.substring(with: match.range(at: 2))
                let msRange = match.range(at: 3)
                var fracSec = 0.0
                if msRange.location != NSNotFound {
                    let fracRaw = nsLine.substring(with: msRange)
                    let div: Double = fracRaw.count == 3 ? 1000.0 : (fracRaw.count == 2 ? 100.0 : 10.0)
                    fracSec = (Double(fracRaw) ?? 0) / div
                }
                let time = (Double(minStr) ?? 0) * 60.0 + (Double(secStr) ?? 0) + fracSec
                parsed.append(LyricLine(timeSec: time, text: lyricText))
            }
        }
        return parsed.sorted { $0.timeSec < $1.timeSec }
    }
}

struct OfflineTrackRecord: Codable, Hashable {
    let song: Song
    let fileName: String
    let sizeBytes: Int64
    let savedAt: Date
}

struct SavedPlaybackSnapshot: Codable {
    let queue: [Song]
    let queueIndex: Int
    let positionSec: Double
    let repeatMode: RepeatMode
    let shuffle: Bool
}

func formatTimeMSS(_ seconds: Double) -> String {
    guard seconds.isFinite, seconds >= 0 else { return "0:00" }
    let total = Int(seconds.rounded(.down))
    let mins = total / 60
    let secs = total % 60
    return String(format: "%d:%02d", mins, secs)
}
