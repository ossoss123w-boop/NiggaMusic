import Foundation

final class BackendClient: @unchecked Sendable {
    static let defaultBaseURL = "https://ais-pre-e4uuwtqgsgum3zorjj7x4l-27575594929.europe-west2.run.app"
    private static let baseURLKey = "convx_backend_base_url"

    private let session: URLSession

    init() {
        let config = URLSessionConfiguration.default
        config.waitsForConnectivity = true
        config.timeoutIntervalForRequest = 18
        config.timeoutIntervalForResource = 60
        config.requestCachePolicy = .returnCacheDataElseLoad
        self.session = URLSession(configuration: config)
    }

    var baseURLString: String {
        get {
            let stored = UserDefaults.standard.string(forKey: Self.baseURLKey)?
                .trimmingCharacters(in: .whitespacesAndNewlines)
            if let stored, !stored.isEmpty {
                return stored.hasSuffix("/") ? String(stored.dropLast()) : stored
            }
            return Self.defaultBaseURL
        }
        set {
            let clean = newValue.trimmingCharacters(in: .whitespacesAndNewlines)
            let normalized = clean.hasSuffix("/") ? String(clean.dropLast()) : clean
            UserDefaults.standard.set(normalized.isEmpty ? Self.defaultBaseURL : normalized, forKey: Self.baseURLKey)
        }
    }

    func buildURL(path: String, queryItems: [URLQueryItem] = []) -> URL? {
        let prefix = baseURLString
        let normalizedPath = path.hasPrefix("/") ? path : "/\(path)"
        guard var components = URLComponents(string: "\(prefix)\(normalizedPath)") else { return nil }
        if !queryItems.isEmpty {
            components.queryItems = queryItems
        }
        return components.url
    }

    func testHealth() async -> Bool {
        guard let url = buildURL(path: "/api/health") else { return false }
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 8)
        req.httpMethod = "GET"
        do {
            let (_, resp) = try await session.data(for: req)
            return (resp as? HTTPURLResponse)?.statusCode == 200
        } catch {
            return false
        }
    }

    func fetchHome() async throws -> YtmHomeResponse {
        guard let url = buildURL(path: "/api/ytm/home") else {
            throw URLError(.badURL)
        }
        let req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        let (data, resp) = try await session.data(for: req)
        try validateHttpResponse(resp)
        return try JSONDecoder().decode(YtmHomeResponse.self, from: data)
    }

    func fetchExplore() async throws -> YtmExploreResponse {
        guard let url = buildURL(path: "/api/ytm/explore") else {
            throw URLError(.badURL)
        }
        let req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        let (data, resp) = try await session.data(for: req)
        try validateHttpResponse(resp)
        return try JSONDecoder().decode(YtmExploreResponse.self, from: data)
    }

    func search(query: String, scope: String = "all") async throws -> YtmSearchResponse {
        guard let url = buildURL(
            path: "/api/ytm/search",
            queryItems: [
                URLQueryItem(name: "q", value: query),
                URLQueryItem(name: "scope", value: scope)
            ]
        ) else {
            throw URLError(.badURL)
        }
        let req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 14)
        let (data, resp) = try await session.data(for: req)
        try validateHttpResponse(resp)
        return try JSONDecoder().decode(YtmSearchResponse.self, from: data)
    }

    func fetchUpNext(videoId: String) async -> [Song] {
        guard let url = buildURL(path: "/api/ytm/upnext/\(videoId)") else { return [] }
        do {
            let (data, resp) = try await session.data(from: url)
            try validateHttpResponse(resp)
            let decoded = try JSONDecoder().decode(YtmUpNextResponse.self, from: data)
            return decoded.tracks.map { $0.toSong() }
        } catch {
            return []
        }
    }

    func fetchPlaylist(browseId: String) async throws -> YtmPlaylistResponse {
        guard let url = buildURL(path: "/api/ytm/playlist/\(browseId)") else {
            throw URLError(.badURL)
        }
        let (data, resp) = try await session.data(from: url)
        try validateHttpResponse(resp)
        return try JSONDecoder().decode(YtmPlaylistResponse.self, from: data)
    }

    func fetchAlbum(browseId: String) async throws -> YtmAlbumResponse {
        guard let url = buildURL(path: "/api/ytm/album/\(browseId)") else {
            throw URLError(.badURL)
        }
        let (data, resp) = try await session.data(from: url)
        try validateHttpResponse(resp)
        return try JSONDecoder().decode(YtmAlbumResponse.self, from: data)
    }

    func resolveTrack(_ song: Song) async -> ResolveResponse? {
        let items = [
            URLQueryItem(name: "id", value: song.effectiveVideoId),
            URLQueryItem(name: "title", value: song.title),
            URLQueryItem(name: "artist", value: song.artist),
            URLQueryItem(name: "duration", value: String(Int(song.durationSec.rounded())))
        ]
        guard let url = buildURL(path: "/api/resolve", queryItems: items) else { return nil }
        let req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 18)
        do {
            let (data, resp) = try await session.data(for: req)
            try validateHttpResponse(resp)
            return try JSONDecoder().decode(ResolveResponse.self, from: data)
        } catch {
            return nil
        }
    }

    func streamURL(for song: Song, relativeOverride: String? = nil) -> URL? {
        if let relativeOverride, !relativeOverride.isEmpty {
            if relativeOverride.hasPrefix("http://") || relativeOverride.hasPrefix("https://") {
                return URL(string: relativeOverride)
            }
            return URL(string: "\(baseURLString)\(relativeOverride.hasPrefix("/") ? relativeOverride : "/\(relativeOverride)")")
        }
        let items = [
            URLQueryItem(name: "id", value: song.effectiveVideoId),
            URLQueryItem(name: "title", value: song.title),
            URLQueryItem(name: "artist", value: song.artist),
            URLQueryItem(name: "duration", value: String(Int(song.durationSec.rounded())))
        ]
        return buildURL(path: "/api/stream", queryItems: items)
    }

    func fetchLyrics(for song: Song) async -> LyricsResponse? {
        let items = [
            URLQueryItem(name: "title", value: song.title),
            URLQueryItem(name: "artist", value: song.artist),
            URLQueryItem(name: "videoId", value: song.effectiveVideoId),
            URLQueryItem(name: "duration", value: String(Int(song.durationSec.rounded())))
        ]
        guard let url = buildURL(path: "/api/lyrics", queryItems: items) else { return nil }
        do {
            let (data, resp) = try await session.data(from: url)
            try validateHttpResponse(resp)
            return try JSONDecoder().decode(LyricsResponse.self, from: data)
        } catch {
            return nil
        }
    }

    func downloadAudioData(from streamURL: URL) async throws -> (data: Data, fileExtension: String) {
        let req = URLRequest(url: streamURL, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 45)
        let (data, resp) = try await session.data(for: req)
        try validateHttpResponse(resp)
        guard data.count >= 8192 else {
            throw URLError(.cannotDecodeContentData)
        }
        let contentType = (resp as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Type")?.lowercased() ?? ""
        let ext = contentType.contains("mpeg") ? "mp3" : "m4a"
        return (data, ext)
    }

    private func validateHttpResponse(_ response: URLResponse) throws {
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw URLError(.badServerResponse)
        }
    }
}
