import AVFoundation
import Foundation
import MediaPlayer
import UIKit

@MainActor
final class NativeAudioEngine: ObservableObject {
    @Published private(set) var queue: [Song] = []
    @Published private(set) var queueIndex: Int = 0
    @Published private(set) var isPlaying: Bool = false
    @Published private(set) var isBuffering: Bool = false
    @Published private(set) var currentTimeSec: Double = 0
    @Published private(set) var durationSec: Double = 0
    @Published var repeatMode: RepeatMode = .all {
        didSet { persistSnapshot() }
    }
    @Published var shuffle: Bool = false {
        didSet { persistSnapshot() }
    }
    @Published private(set) var currentLyrics: [LyricLine] = []
    @Published private(set) var plainLyrics: String?
    @Published private(set) var statusBanner: String?

    var currentSong: Song? {
        guard queue.indices.contains(queueIndex) else { return nil }
        return queue[queueIndex]
    }

    let client: BackendClient
    let library: OfflineLibraryStore

    private let player = AVPlayer()
    private var timeObserverToken: Any?
    private var itemEndObserver: NSObjectProtocol?
    private var interruptionObserver: NSObjectProtocol?
    private var routeObserver: NSObjectProtocol?
    private var backgroundObserver: NSObjectProtocol?
    private var itemStatusObservation: NSKeyValueObservation?
    private var itemKeepUpObservation: NSKeyValueObservation?

    private var playGeneration: Int = 0
    private var wasPlayingBeforeInterruption = false
    private var artworkCache: [String: UIImage] = [:]
    private var prebufferingIds: Set<String> = []
    private var lastSnapshotSaveAt: Date = .distantPast
    private var pendingResumeSeekSec: Double = 0

    init(client: BackendClient, library: OfflineLibraryStore) {
        self.client = client
        self.library = library
        self.player.automaticallyWaitsToMinimizeStalling = true
        self.player.actionAtItemEnd = .none

        configureAudioSession()
        setupRemoteCommands()
        setupObservers()
        restoreLastSnapshotIfAvailable()
    }

    deinit {
        if let token = timeObserverToken {
            player.removeTimeObserver(token)
        }
        [itemEndObserver, interruptionObserver, routeObserver, backgroundObserver]
            .compactMap { $0 }
            .forEach { NotificationCenter.default.removeObserver($0) }
    }

    func configureAudioSession() {
        let session = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(.playback, mode: .default, policy: .longFormAudio, options: [])
            try session.setActive(true)
        } catch {
            try? session.setCategory(.playback, mode: .default)
            try? session.setActive(true)
        }
    }

    func playSong(_ song: Song, queueContext: [Song]? = nil) {
        let nextQueue: [Song]
        if let queueContext, !queueContext.isEmpty {
            nextQueue = queueContext
        } else {
            nextQueue = [song]
        }

        self.queue = nextQueue
        self.queueIndex = nextQueue.firstIndex(where: { $0.id == song.id }) ?? 0
        self.library.rememberSong(song)
        startCurrentTrack(startAtSec: 0, autoPlay: true)

        if nextQueue.count <= 2 {
            Task {
                let upNext = await client.fetchUpNext(videoId: song.effectiveVideoId)
                guard !upNext.isEmpty, self.currentSong?.id == song.id else { return }
                let existingIds = Set(self.queue.map { $0.id })
                let additions = upNext.filter { !existingIds.contains($0.id) }
                if !additions.isEmpty {
                    self.queue.append(contentsOf: additions)
                    self.persistSnapshot()
                    self.prebufferUpcomingTracks()
                }
            }
        }
    }

    func togglePlayPause() {
        if isPlaying {
            pause()
        } else {
            resume()
        }
    }

    func pause() {
        isPlaying = false
        player.pause()
        updateNowPlayingInfo()
        persistSnapshot()
    }

    func stop() {
        playGeneration += 1
        isPlaying = false
        isBuffering = false
        player.pause()
        player.replaceCurrentItem(with: nil)
        currentTimeSec = 0
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
        MPNowPlayingInfoCenter.default().playbackState = .stopped
        persistSnapshot()
    }

    func resume() {
        guard let song = currentSong else { return }
        configureAudioSession()
        if player.currentItem == nil {
            startCurrentTrack(startAtSec: max(0, pendingResumeSeekSec > 0 ? pendingResumeSeekSec : currentTimeSec), autoPlay: true)
            pendingResumeSeekSec = 0
            return
        }
        isPlaying = true
        player.play()
        updateNowPlayingInfo(for: song)
    }

    func seek(to seconds: Double) {
        let clamped = max(0, min(seconds, max(durationSec, currentSong?.durationSec ?? 200)))
        currentTimeSec = clamped
        let cmTime = CMTime(seconds: clamped, preferredTimescale: 600)
        player.seek(to: cmTime, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.updateNowPlayingInfo()
            }
        }
    }

    func nextTrack(fromAutoEnd: Bool = false) {
        guard !queue.isEmpty else { return }
        if fromAutoEnd && repeatMode == .one {
            seek(to: 0)
            configureAudioSession()
            isPlaying = true
            player.play()
            updateNowPlayingInfo()
            return
        }

        if let nextIdx = computeNextIndex() {
            queueIndex = nextIdx
            startCurrentTrack(startAtSec: 0, autoPlay: true)
        } else {
            pause()
            seek(to: 0)
        }
    }

    func prevTrack() {
        if currentTimeSec > 3 {
            seek(to: 0)
            return
        }
        guard !queue.isEmpty else { return }
        queueIndex = (queueIndex - 1 + queue.count) % queue.count
        startCurrentTrack(startAtSec: 0, autoPlay: true)
    }

    func addToQueue(_ song: Song) {
        guard !queue.contains(where: { $0.id == song.id }) else { return }
        queue.append(song)
        persistSnapshot()
        prebufferUpcomingTracks()
        showTemporaryStatus("Añadida a la cola: \(song.title)")
    }

    func playNext(_ song: Song) {
        queue.removeAll { $0.id == song.id && queue[queueIndex].id != song.id }
        let insertIdx = min(queue.count, queueIndex + 1)
        if queue.indices.contains(queueIndex), queue[queueIndex].id == song.id { return }
        queue.insert(song, at: insertIdx)
        persistSnapshot()
        prebufferUpcomingTracks()
        showTemporaryStatus("Sonará a continuación: \(song.title)")
    }

    func moveQueueItem(from source: IndexSet, to destination: Int) {
        let activeId = currentSong?.id
        queue.move(fromOffsets: source, toOffset: destination)
        if let activeId, let newIdx = queue.firstIndex(where: { $0.id == activeId }) {
            queueIndex = newIdx
        }
        persistSnapshot()
        prebufferUpcomingTracks()
    }

    func clearUpcomingQueue() {
        guard let active = currentSong else { return }
        queue = [active]
        queueIndex = 0
        persistSnapshot()
    }

    private func computeNextIndex() -> Int? {
        guard !queue.isEmpty else { return nil }
        if repeatMode == .one { return queueIndex }
        if shuffle && queue.count > 1 {
            let candidates = queue.indices.filter { $0 != queueIndex }
            return candidates.randomElement()
        }
        if queueIndex + 1 < queue.count {
            return queueIndex + 1
        }
        if repeatMode == .all {
            return 0
        }
        return nil
    }

    private func startCurrentTrack(startAtSec: Double, autoPlay: Bool) {
        guard let song = currentSong else { return }
        let gen = playGeneration + 1
        playGeneration = gen
        currentTimeSec = startAtSec
        durationSec = song.durationSec
        currentLyrics = []
        plainLyrics = nil
        isBuffering = true
        isPlaying = autoPlay

        configureAudioSession()
        updateNowPlayingInfo(for: song)
        persistSnapshot()
        loadLyrics(for: song)

        let bgTask = UIApplication.shared.beginBackgroundTask(withName: "ConvxLoadTrack")
        Task {
            defer {
                if bgTask != .invalid {
                    UIApplication.shared.endBackgroundTask(bgTask)
                }
            }
            let assetURL = await resolvePlayableAssetURL(for: song)
            guard self.playGeneration == gen else { return }

            guard let assetURL else {
                self.isBuffering = false
                self.showTemporaryStatus("Pista no disponible, saltando…")
                if autoPlay && self.queue.count > 1 {
                    self.nextTrack(fromAutoEnd: true)
                } else {
                    self.isPlaying = false
                }
                return
            }

            let asset = AVURLAsset(url: assetURL)
            let item = AVPlayerItem(asset: asset)
            item.preferredForwardBufferDuration = 12
            self.observePlayerItem(item, generation: gen)

            self.player.replaceCurrentItem(with: item)
            if startAtSec > 0.5 {
                let cm = CMTime(seconds: startAtSec, preferredTimescale: 600)
                await self.player.seek(to: cm, toleranceBefore: .zero, toleranceAfter: .zero)
            }
            if autoPlay {
                self.configureAudioSession()
                self.player.play()
                self.isPlaying = true
            }
            self.updateNowPlayingInfo(for: song)
            self.prebufferUpcomingTracks()
            self.expandRadioIfNeeded()
        }
    }

    private func resolvePlayableAssetURL(for song: Song) async -> URL? {
        if let offline = library.offlineFileURL(forSongId: song.id) {
            return offline
        }
        if let prebuffered = library.prebufferedFileURL(forVideoId: song.effectiveVideoId) {
            return prebuffered
        }
        let resolved = await client.resolveTrack(song)
        if resolved?.ready == true, let streamUrl = client.streamURL(for: song, relativeOverride: resolved?.streamUrl) {
            return streamUrl
        }
        return nil
    }

    private func prebufferUpcomingTracks() {
        guard !queue.isEmpty else { return }
        var upcoming: [Song] = []
        for offset in 1...4 {
            let idx = queueIndex + offset
            if idx < queue.count {
                upcoming.append(queue[idx])
            } else if repeatMode == .all && queue.count > 1 {
                upcoming.append(queue[idx % queue.count])
            }
        }

        Task {
            var downloadedCount = 0
            for song in upcoming {
                if downloadedCount >= 2 { break }
                if library.isOfflineSaved(song.id) || library.prebufferedFileURL(forVideoId: song.effectiveVideoId) != nil {
                    downloadedCount += 1
                    continue
                }
                let vid = song.effectiveVideoId
                if prebufferingIds.contains(vid) { continue }
                prebufferingIds.insert(vid)
                defer { prebufferingIds.remove(vid) }

                let resolved = await client.resolveTrack(song)
                if resolved?.ready == true,
                   let streamURL = client.streamURL(for: song, relativeOverride: resolved?.streamUrl),
                   let (data, ext) = try? await client.downloadAudioData(from: streamURL),
                   library.savePrebufferedAudio(data: data, ext: ext, videoId: vid) != nil {
                    downloadedCount += 1
                }
            }
        }
    }

    private func expandRadioIfNeeded() {
        guard repeatMode == .off, queueIndex >= max(0, queue.count - 2), let active = currentSong else { return }
        Task {
            let upNext = await client.fetchUpNext(videoId: active.effectiveVideoId)
            guard !upNext.isEmpty else { return }
            let existing = Set(self.queue.map { $0.id })
            let newOnes = upNext.filter { !existing.contains($0.id) }
            if !newOnes.isEmpty {
                self.queue.append(contentsOf: newOnes)
                self.persistSnapshot()
                self.prebufferUpcomingTracks()
            }
        }
    }

    private func observePlayerItem(_ item: AVPlayerItem, generation: Int) {
        itemStatusObservation = item.observe(\.status, options: [.new]) { [weak self] playerItem, _ in
            Task { @MainActor [weak self] in
                guard let self, self.playGeneration == generation else { return }
                switch playerItem.status {
                case .readyToPlay:
                    self.isBuffering = false
                    let dur = playerItem.duration.seconds
                    if dur.isFinite && dur > 0 {
                        self.durationSec = dur
                    }
                    self.updateNowPlayingInfo()
                case .failed:
                    self.isBuffering = false
                    self.showTemporaryStatus("Error cargando audio, avanzando…")
                    if self.queue.count > 1 && self.isPlaying {
                        self.nextTrack(fromAutoEnd: true)
                    } else {
                        self.isPlaying = false
                    }
                default:
                    break
                }
            }
        }

        itemKeepUpObservation = item.observe(\.isPlaybackLikelyToKeepUp, options: [.new]) { [weak self] playerItem, _ in
            Task { @MainActor [weak self] in
                guard let self, self.playGeneration == generation else { return }
                self.isBuffering = !playerItem.isPlaybackLikelyToKeepUp && self.isPlaying
            }
        }
    }

    private func setupObservers() {
        let interval = CMTime(seconds: 0.5, preferredTimescale: 600)
        timeObserverToken = player.addPeriodicTimeObserver(forInterval: interval, queue: .main) { [weak self] cmTime in
            Task { @MainActor [weak self] in
                guard let self else { return }
                let sec = cmTime.seconds
                if sec.isFinite && sec >= 0 {
                    self.currentTimeSec = sec
                }
                if let itemDur = self.player.currentItem?.duration.seconds, itemDur.isFinite && itemDur > 0 {
                    self.durationSec = itemDur
                }
                if Date().timeIntervalSince(self.lastSnapshotSaveAt) > 6 {
                    self.persistSnapshot()
                }
            }
        }

        itemEndObserver = NotificationCenter.default.addObserver(
            forName: .AVPlayerItemDidPlayToEndTime,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            Task { @MainActor [weak self] in
                guard let self else { return }
                let bgTask = UIApplication.shared.beginBackgroundTask(withName: "ConvxEndTransition")
                self.nextTrack(fromAutoEnd: true)
                if bgTask != .invalid {
                    UIApplication.shared.endBackgroundTask(bgTask)
                }
            }
        }

        interruptionObserver = NotificationCenter.default.addObserver(
            forName: AVAudioSession.interruptionNotification,
            object: nil,
            queue: .main
        ) { [weak self] note in
            let typeRaw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
            let optsRaw = note.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt
            Task { @MainActor [weak self] in
                guard let self, let typeRaw, let type = AVAudioSession.InterruptionType(rawValue: typeRaw) else { return }
                if type == .began {
                    self.wasPlayingBeforeInterruption = self.isPlaying
                    self.isPlaying = false
                    self.updateNowPlayingInfo()
                } else if type == .ended {
                    let opts = AVAudioSession.InterruptionOptions(rawValue: optsRaw ?? 0)
                    if opts.contains(.shouldResume) || self.wasPlayingBeforeInterruption {
                        self.wasPlayingBeforeInterruption = false
                        self.configureAudioSession()
                        self.isPlaying = true
                        self.player.play()
                        self.updateNowPlayingInfo()
                    }
                }
            }
        }

        routeObserver = NotificationCenter.default.addObserver(
            forName: AVAudioSession.routeChangeNotification,
            object: nil,
            queue: .main
        ) { [weak self] note in
            let reasonRaw = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
            Task { @MainActor [weak self] in
                guard let self, let reasonRaw,
                      let reason = AVAudioSession.RouteChangeReason(rawValue: reasonRaw) else { return }
                if reason == .oldDeviceUnavailable {
                    self.pause()
                }
            }
        }

        backgroundObserver = NotificationCenter.default.addObserver(
            forName: UIApplication.didEnterBackgroundNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.persistSnapshot()
            }
        }
    }

    private func setupRemoteCommands() {
        UIApplication.shared.beginReceivingRemoteControlEvents()
        let cmd = MPRemoteCommandCenter.shared()

        cmd.playCommand.isEnabled = true
        cmd.playCommand.addTarget { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.resume()
            }
            return .success
        }

        cmd.pauseCommand.isEnabled = true
        cmd.pauseCommand.addTarget { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.pause()
            }
            return .success
        }

        cmd.togglePlayPauseCommand.isEnabled = true
        cmd.togglePlayPauseCommand.addTarget { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.togglePlayPause()
            }
            return .success
        }

        cmd.nextTrackCommand.isEnabled = true
        cmd.nextTrackCommand.addTarget { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.nextTrack(fromAutoEnd: false)
            }
            return .success
        }

        cmd.previousTrackCommand.isEnabled = true
        cmd.previousTrackCommand.addTarget { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.prevTrack()
            }
            return .success
        }

        cmd.changePlaybackPositionCommand.isEnabled = true
        cmd.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let posEvent = event as? MPChangePlaybackPositionCommandEvent else {
                return .commandFailed
            }
            let pos = posEvent.positionTime
            Task { @MainActor [weak self] in
                self?.seek(to: pos)
            }
            return .success
        }
    }

    private func updateNowPlayingInfo(for explicitSong: Song? = nil) {
        guard let song = explicitSong ?? currentSong else { return }
        let dur = durationSec > 0 ? durationSec : song.durationSec
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: song.title,
            MPMediaItemPropertyArtist: song.artist,
            MPMediaItemPropertyAlbumTitle: song.album == "NGAF" ? "NGAF" : "\(song.album) · NGAF",
            MPMediaItemPropertyPlaybackDuration: dur,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: currentTimeSec,
            MPNowPlayingInfoPropertyPlaybackRate: isPlaying ? 1.0 : 0.0,
            MPNowPlayingInfoPropertyMediaType: MPNowPlayingInfoMediaType.audio.rawValue
        ]

        if let cached = artworkCache[song.artworkUrl] {
            info[MPMediaItemPropertyArtwork] = MPMediaItemArtwork(boundsSize: cached.size) { _ in cached }
            MPNowPlayingInfoCenter.default().nowPlayingInfo = info
            MPNowPlayingInfoCenter.default().playbackState = isPlaying ? .playing : .paused
            return
        }

        if let fallbackBadge = UIImage(named: "BrandBadge") {
            info[MPMediaItemPropertyArtwork] = MPMediaItemArtwork(boundsSize: fallbackBadge.size) { _ in fallbackBadge }
        }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
        MPNowPlayingInfoCenter.default().playbackState = isPlaying ? .playing : .paused

        guard !song.artworkUrl.isEmpty, let artURL = URL(string: song.artworkUrl) else { return }
        let targetId = song.id
        Task {
            guard let (data, _) = try? await URLSession.shared.data(from: artURL),
                  let cover = UIImage(data: data) else { return }
            let composited = renderBrandedArtwork(cover: cover)
            self.artworkCache[song.artworkUrl] = composited
            if self.artworkCache.count > 40, let firstKey = self.artworkCache.keys.first {
                self.artworkCache.removeValue(forKey: firstKey)
            }
            guard self.currentSong?.id == targetId else { return }
            self.updateNowPlayingInfo(for: song)
        }
    }

    private func renderBrandedArtwork(cover: UIImage) -> UIImage {
        let size = CGSize(width: 256, height: 256)
        let renderer = UIGraphicsImageRenderer(size: size)
        return renderer.image { ctx in
            let cg = ctx.cgContext
            let aspect = max(size.width / cover.size.width, size.height / cover.size.height)
            let drawSize = CGSize(width: cover.size.width * aspect, height: cover.size.height * aspect)
            let drawOrigin = CGPoint(x: (size.width - drawSize.width) / 2, y: (size.height - drawSize.height) / 2)
            cover.draw(in: CGRect(origin: drawOrigin, size: drawSize))

            if let badge = UIImage(named: "BrandBadge") {
                let badgeSize: CGFloat = 54
                let rect = CGRect(x: size.width - badgeSize - 11, y: size.height - badgeSize - 11, width: badgeSize, height: badgeSize)
                let path = UIBezierPath(roundedRect: rect, cornerRadius: 12)
                cg.saveGState()
                cg.setShadow(offset: CGSize(width: 0, height: 2), blur: 8, color: UIColor.black.withAlphaComponent(0.75).cgColor)
                UIColor(red: 0.035, green: 0.035, blue: 0.043, alpha: 1).setFill()
                path.fill()
                cg.restoreGState()

                cg.saveGState()
                path.addClip()
                badge.draw(in: rect.insetBy(dx: 3, dy: 3))
                cg.restoreGState()

                UIColor(red: 0.98, green: 0.176, blue: 0.282, alpha: 0.92).setStroke()
                path.lineWidth = 2
                path.stroke()
            }
        }
    }

    private func loadLyrics(for song: Song) {
        let targetId = song.id
        Task {
            guard let res = await client.fetchLyrics(for: song), self.currentSong?.id == targetId else { return }
            if let synced = res.syncedLyrics, !synced.isEmpty {
                self.currentLyrics = LrcParser.parse(synced)
            } else {
                self.currentLyrics = []
            }
            self.plainLyrics = res.plainLyrics
        }
    }

    private func persistSnapshot() {
        lastSnapshotSaveAt = Date()
        guard !queue.isEmpty else { return }
        let snap = SavedPlaybackSnapshot(
            queue: Array(queue.prefix(60)),
            queueIndex: min(queueIndex, max(0, queue.count - 1)),
            positionSec: currentTimeSec,
            repeatMode: repeatMode,
            shuffle: shuffle
        )
        library.savePlaybackSnapshot(snap)
    }

    private func restoreLastSnapshotIfAvailable() {
        guard let snap = library.loadPlaybackSnapshot(), !snap.queue.isEmpty else { return }
        self.queue = snap.queue
        self.queueIndex = min(max(0, snap.queueIndex), snap.queue.count - 1)
        self.repeatMode = snap.repeatMode
        self.shuffle = snap.shuffle
        self.currentTimeSec = snap.positionSec
        self.pendingResumeSeekSec = snap.positionSec
        if let song = currentSong {
            self.durationSec = song.durationSec
            updateNowPlayingInfo(for: song)
            loadLyrics(for: song)
        }
    }

    private func showTemporaryStatus(_ message: String) {
        statusBanner = message
        Task {
            try? await Task.sleep(nanoseconds: 2_600_000_000)
            if self.statusBanner == message {
                self.statusBanner = nil
            }
        }
    }
}
