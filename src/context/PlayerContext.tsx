import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { audioEngine } from '../audio/AudioEngine';
import { ALBUMS, ARTISTS, DEFAULT_EQ_PROFILES, INITIAL_PLAYLISTS, SONGS } from '../data/catalog';
import {
  Album,
  AppSettings,
  Artist,
  EqProfile,
  LyricLine,
  PlayEvent,
  PlayerViewTab,
  Playlist,
  RepeatMode,
  Song,
} from '../types/music';

const STORAGE_KEYS = {
  SETTINGS: 'convx_settings_v1',
  LIKED: 'convx_liked_v1',
  PLAYLISTS: 'convx_playlists_v1',
  HISTORY: 'convx_history_v1',
  SEARCH_HISTORY: 'convx_search_history_v1',
  EQ_PROFILES: 'convx_eq_profiles_v1',
  ACTIVE_EQ: 'convx_active_eq_v1',
  ONLINE_CACHE: 'convx_online_cache_v1',
};

const DEFAULT_SETTINGS: AppSettings = {
  themeMode: 'dark',
  pureBlack: false,
  accentColor: '#FF453A',
  liquidGlass: true,
  sidebarCollapsed: false,
  localOnlyMode: false,
  crossfadeSec: 3,
  lyricsFontSize: 'md',
  lyricsAlign: 'left',
  showUpNextInPlayer: true,
  spatialAudio: false,
  autoRadioQueue: true,
};

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function dtoToSong(dto: Record<string, unknown>): Song {
  const palette = Array.isArray(dto.palette) && dto.palette.length === 3
    ? (dto.palette as [string, string, string])
    : (['#182B49', '#38BDF8', '#0C192C'] as [string, string, string]);

  return {
    id: String(dto.id),
    title: String(dto.title ?? 'Untitled'),
    artist: String(dto.artist ?? 'YouTube Music'),
    artistId: String(dto.artistId ?? 'yt_art'),
    album: String(dto.album ?? 'YouTube Music'),
    albumId: String(dto.albumId ?? 'yt_alb'),
    durationSec: Number(dto.durationSec) || 200,
    thumbnailUrl: typeof dto.thumbnailUrl === 'string' && dto.thumbnailUrl ? dto.thumbnailUrl : undefined,
    genre: String(dto.genre ?? 'Music'),
    year: Number(dto.year) || new Date().getFullYear(),
    bpm: 112,
    musicalKey: 'Auto',
    quality: (dto.quality as Song['quality']) || '320 kbps AAC',
    provider: (dto.provider as Song['provider']) || 'innertube',
    palette,
    artworkSvgSeed: Number(dto.artworkSvgSeed) || 128,
  };
}

interface PlayerContextValue {
  // Catalog + user library
  allSongs: Song[];
  localSongs: Song[];
  onlineQuickPicks: Song[];
  onlineTrending: Song[];
  homeLoading: boolean;
  musicSource: string;
  albums: Album[];
  artists: Artist[];
  playlists: Playlist[];
  likedIds: string[];
  history: PlayEvent[];
  searchHistory: string[];

  // Playback state
  currentSong: Song | null;
  queue: Song[];
  queueIndex: number;
  isPlaying: boolean;
  currentTimeSec: number;
  volume: number;
  playbackRate: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  sleepTimerMin: number | null;
  playerExpanded: boolean;
  playerTab: PlayerViewTab;

  // EQ state
  eqProfiles: EqProfile[];
  activeEqId: string;
  activeEq: EqProfile;

  // Settings
  settings: AppSettings;

  // Live Engine actions
  searchOnline: (query: string) => Promise<{ tracks: Song[]; source: string }>;
  startRadioFromTrack: (song: Song) => Promise<void>;
  refreshHomeFeed: () => Promise<void>;

  // Playback actions
  playSong: (song: Song, customQueue?: Song[]) => void;
  togglePlayPause: () => void;
  nextTrack: () => void;
  prevTrack: () => void;
  seek: (sec: number) => void;
  setVolume: (vol: number) => void;
  setPlaybackRate: (rate: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  setSleepTimer: (mins: number | null) => void;
  setPlayerExpanded: (expanded: boolean) => void;
  setPlayerTab: (tab: PlayerViewTab) => void;
  addToQueueNext: (song: Song) => void;
  addToQueueEnd: (song: Song) => void;
  removeFromQueue: (index: number) => void;
  jumpToQueueIndex: (index: number) => void;

  // Library actions
  toggleLike: (songId: string) => void;
  isLiked: (songId: string) => boolean;
  createPlaylist: (name: string, description?: string, initialSongIds?: string[]) => Playlist;
  addSongToPlaylist: (playlistId: string, songId: string) => void;
  removeSongFromPlaylist: (playlistId: string, songId: string) => void;
  togglePinPlaylist: (playlistId: string) => void;
  deletePlaylist: (playlistId: string) => void;
  importLocalFiles: (files: FileList | File[]) => Song[];

  // Search & History
  addSearchHistory: (query: string) => void;
  clearSearchHistory: () => void;
  clearListenHistory: () => void;

  // EQ actions
  selectEqProfile: (id: string) => void;
  updateCustomEqBand: (bandIdx: number, gainDb: number) => void;
  updateCustomPreamp: (preampDb: number) => void;
  saveEqProfile: (name: string) => void;
  deleteEqProfile: (id: string) => void;

  // Settings actions
  updateSettings: (patch: Partial<AppSettings>) => void;
  resetAllData: () => void;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

export const PlayerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [settings, setSettings] = useState<AppSettings>(() => ({
    ...DEFAULT_SETTINGS,
    ...loadJson<Partial<AppSettings>>(STORAGE_KEYS.SETTINGS, {}),
  }));
  const [likedIds, setLikedIds] = useState<string[]>(() =>
    loadJson(STORAGE_KEYS.LIKED, ['s1', 's3', 's5', 's9'])
  );
  const [playlists, setPlaylists] = useState<Playlist[]>(() =>
    loadJson(STORAGE_KEYS.PLAYLISTS, INITIAL_PLAYLISTS)
  );
  const [history, setHistory] = useState<PlayEvent[]>(() =>
    loadJson(STORAGE_KEYS.HISTORY, [
      { id: 'h1', songId: 's1', playedAt: Date.now() - 3600_000 * 5, durationListenedSec: 204 },
      { id: 'h2', songId: 's3', playedAt: Date.now() - 3600_000 * 3, durationListenedSec: 218 },
      { id: 'h3', songId: 's5', playedAt: Date.now() - 3600_000 * 1, durationListenedSec: 164 },
    ])
  );
  const [searchHistory, setSearchHistory] = useState<string[]>(() =>
    loadJson(STORAGE_KEYS.SEARCH_HISTORY, ['Daft Punk', 'Fred again', 'Bad Bunny'])
  );
  const [eqProfiles, setEqProfiles] = useState<EqProfile[]>(() =>
    loadJson(STORAGE_KEYS.EQ_PROFILES, DEFAULT_EQ_PROFILES)
  );
  const [activeEqId, setActiveEqId] = useState<string>(() =>
    loadJson(STORAGE_KEYS.ACTIVE_EQ, 'flat')
  );

  const [localSongs, setLocalSongs] = useState<Song[]>([]);
  const [knownOnlineSongs, setKnownOnlineSongs] = useState<Song[]>(() =>
    loadJson<Song[]>(STORAGE_KEYS.ONLINE_CACHE, [])
  );
  const [onlineQuickPicks, setOnlineQuickPicks] = useState<Song[]>([]);
  const [onlineTrending, setOnlineTrending] = useState<Song[]>([]);
  const [homeLoading, setHomeLoading] = useState<boolean>(true);
  const [musicSource, setMusicSource] = useState<string>('innertube');

  const [queue, setQueue] = useState<Song[]>(SONGS);
  const [queueIndex, setQueueIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [volume, setVolumeState] = useState(0.82);
  const [playbackRate, setPlaybackRateState] = useState(1.0);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('all');
  const [sleepTimerMin, setSleepTimerMin] = useState<number | null>(null);
  const [playerExpanded, setPlayerExpanded] = useState(false);
  const [playerTab, setPlayerTab] = useState<PlayerViewTab>('cover');

  const hasInteractedRef = useRef(false);
  const consecutiveErrorsRef = useRef(0);
  const fetchedUpNextForRef = useRef<Set<string>>(new Set());
  const lyricsInFlightRef = useRef<Set<string>>(new Set());
  const failedVideoIdsRef = useRef<Set<string>>(new Set());
  const altCacheRef = useRef<Map<string, Song[]>>(new Map());
  const altRetryCountRef = useRef<Map<string, number>>(new Map());

  const rememberOnlineSongs = useCallback((tracks: Song[]) => {
    if (tracks.length === 0) return;
    setKnownOnlineSongs((prev) => {
      const map = new Map<string, Song>();
      for (const t of tracks) map.set(t.id, t);
      for (const p of prev) {
        if (!map.has(p.id)) map.set(p.id, p);
      }
      return Array.from(map.values()).slice(0, 120);
    });
  }, []);

  const allSongs = useMemo(() => {
    if (settings.localOnlyMode) return localSongs;
    const map = new Map<string, Song>();
    for (const s of localSongs) map.set(s.id, s);
    for (const s of onlineQuickPicks) map.set(s.id, s);
    for (const s of onlineTrending) map.set(s.id, s);
    for (const s of knownOnlineSongs) {
      if (!map.has(s.id)) map.set(s.id, s);
    }
    for (const s of SONGS) {
      if (!map.has(s.id)) map.set(s.id, s);
    }
    return Array.from(map.values());
  }, [localSongs, onlineQuickPicks, onlineTrending, knownOnlineSongs, settings.localOnlyMode]);

  const currentSong = queue[queueIndex] ?? allSongs[0] ?? null;

  const activeEq = useMemo(
    () => eqProfiles.find((p) => p.id === activeEqId) ?? eqProfiles[0],
    [eqProfiles, activeEqId]
  );

  // Persist states
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
  }, [settings]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.LIKED, JSON.stringify(likedIds));
  }, [likedIds]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.PLAYLISTS, JSON.stringify(playlists));
  }, [playlists]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(history.slice(0, 120)));
  }, [history]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.SEARCH_HISTORY, JSON.stringify(searchHistory.slice(0, 16)));
  }, [searchHistory]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.EQ_PROFILES, JSON.stringify(eqProfiles));
  }, [eqProfiles]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.ACTIVE_EQ, JSON.stringify(activeEqId));
  }, [activeEqId]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.ONLINE_CACHE, JSON.stringify(knownOnlineSongs.slice(0, 80)));
  }, [knownOnlineSongs]);

  // Sync HTML theme classes & accent color CSS var
  useEffect(() => {
    const html = document.documentElement;
    html.classList.remove('dark', 'light', 'pure-black');
    html.classList.add(settings.themeMode);
    if (settings.themeMode === 'dark' && settings.pureBlack) {
      html.classList.add('pure-black');
    }
    html.style.setProperty('--convx-accent', settings.accentColor);
  }, [settings.themeMode, settings.pureBlack, settings.accentColor]);

  // Sync EQ & spatial audio to engine
  useEffect(() => {
    if (activeEq) {
      audioEngine.setEqBands(activeEq.bands, activeEq.preamp);
    }
  }, [activeEq]);

  useEffect(() => {
    audioEngine.setSpatialAudio(settings.spatialAudio);
  }, [settings.spatialAudio]);

  // Sleep timer countdown
  useEffect(() => {
    if (sleepTimerMin === null) return;
    const id = window.setTimeout(() => {
      audioEngine.pause();
      setIsPlaying(false);
      setSleepTimerMin(null);
    }, sleepTimerMin * 60_000);
    return () => window.clearTimeout(id);
  }, [sleepTimerMin]);

  const refreshHomeFeed = useCallback(async () => {
    if (settings.localOnlyMode) {
      setHomeLoading(false);
      return;
    }
    setHomeLoading(true);
    try {
      const res = await fetch('/api/music/home');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        quickPicks?: Record<string, unknown>[];
        trending?: Record<string, unknown>[];
        source?: string;
      };
      const picks = (data.quickPicks ?? []).map(dtoToSong);
      const trending = (data.trending ?? []).map(dtoToSong);
      if (picks.length > 0) setOnlineQuickPicks(picks);
      if (trending.length > 0) setOnlineTrending(trending);
      if (data.source) setMusicSource(data.source);
      rememberOnlineSongs([...picks, ...trending]);

      if (!hasInteractedRef.current && picks.length > 0) {
        const merged = [...picks, ...trending.filter((t) => !picks.some((p) => p.id === t.id))];
        setQueue(merged);
        setQueueIndex(0);
        audioEngine.loadSong(merged[0], false);
      }
    } catch {
      // Keep local fallback catalog seamlessly
    } finally {
      setHomeLoading(false);
    }
  }, [settings.localOnlyMode, rememberOnlineSongs]);

  useEffect(() => {
    void refreshHomeFeed();
  }, [refreshHomeFeed]);

  const searchOnline = useCallback(
    async (query: string): Promise<{ tracks: Song[]; source: string }> => {
      const q = query.trim();
      if (!q || settings.localOnlyMode) return { tracks: [], source: 'local' };
      try {
        const res = await fetch(`/api/music/search?q=${encodeURIComponent(q)}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as {
          tracks?: Record<string, unknown>[];
          source?: string;
        };
        const tracks = (data.tracks ?? []).map(dtoToSong);
        rememberOnlineSongs(tracks);
        if (data.source && data.source !== 'empty') {
          setMusicSource(data.source);
        }
        return { tracks, source: data.source || 'innertube' };
      } catch {
        return { tracks: [], source: 'offline' };
      }
    },
    [settings.localOnlyMode, rememberOnlineSongs]
  );

  const attachLyricsIfMissing = useCallback((song: Song) => {
    if (song.lyrics && song.lyrics.length > 0) return;
    if (lyricsInFlightRef.current.has(song.id)) return;
    lyricsInFlightRef.current.add(song.id);

    const params = new URLSearchParams({
      track: song.title,
      artist: song.artist,
      duration: String(song.durationSec || 200),
    });

    fetch(`/api/lyrics?${params.toString()}`)
      .then((r) => (r.ok ? r.json() : { lines: [] }))
      .then((data: { lines?: LyricLine[] }) => {
        const lines = data.lines ?? [];
        if (lines.length === 0) return;
        setQueue((prev) =>
          prev.map((item) => (item.id === song.id ? { ...item, lyrics: lines } : item))
        );
        setKnownOnlineSongs((prev) =>
          prev.map((item) => (item.id === song.id ? { ...item, lyrics: lines } : item))
        );
      })
      .catch(() => {})
      .finally(() => {
        lyricsInFlightRef.current.delete(song.id);
      });
  }, []);

  const appendRelatedUpNext = useCallback(
    async (seedSong: Song) => {
      if (settings.localOnlyMode || !settings.autoRadioQueue) return;
      if (seedSong.isLocal || seedSong.provider === 'synth' || seedSong.provider === 'local') return;
      if (fetchedUpNextForRef.current.has(seedSong.id)) return;
      fetchedUpNextForRef.current.add(seedSong.id);

      try {
        const res = await fetch(`/api/music/upnext/${encodeURIComponent(seedSong.id)}`);
        if (!res.ok) return;
        const data = (await res.json()) as {
          tracks?: Record<string, unknown>[];
          source?: string;
        };
        const related = (data.tracks ?? []).map(dtoToSong);
        if (related.length === 0) return;
        rememberOnlineSongs(related);
        setQueue((prev) => {
          const existingIds = new Set(prev.map((s) => s.id));
          const fresh = related.filter((s) => !existingIds.has(s.id));
          return fresh.length > 0 ? [...prev, ...fresh] : prev;
        });
      } catch {
        // ignore network errors
      }
    },
    [settings.localOnlyMode, settings.autoRadioQueue, rememberOnlineSongs]
  );

  const recordPlayEvent = useCallback((song: Song) => {
    setHistory((prev) => [
      {
        id: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        songId: song.id,
        playedAt: Date.now(),
        durationListenedSec: Math.round(song.durationSec * 0.85),
      },
      ...prev,
    ]);
  }, []);

  const queueRef = useRef(queue);
  const queueIdxRef = useRef(queueIndex);
  const repeatRef = useRef(repeatMode);
  const shuffleRef = useRef(shuffle);
  const currentTimeRef = useRef(currentTimeSec);
  queueRef.current = queue;
  queueIdxRef.current = queueIndex;
  repeatRef.current = repeatMode;
  shuffleRef.current = shuffle;
  currentTimeRef.current = currentTimeSec;

  const activateTrack = useCallback(
    (song: Song, autoplay = true) => {
      audioEngine.loadSong(song, autoplay);
      if (autoplay) {
        recordPlayEvent(song);
      }
      attachLyricsIfMissing(song);
    },
    [recordPlayEvent, attachLyricsIfMissing]
  );

  const playSongAt = useCallback(
    (song: Song, newQueue: Song[], index: number) => {
      hasInteractedRef.current = true;
      consecutiveErrorsRef.current = 0;
      setQueue(newQueue);
      setQueueIndex(index);
      setIsPlaying(true);
      setCurrentTimeSec(0);
      activateTrack(song, true);
    },
    [activateTrack]
  );

  const nextTrack = useCallback(() => {
    const q = queueRef.current;
    if (q.length === 0) return;
    hasInteractedRef.current = true;
    const idx = queueIdxRef.current;
    let nextIdx = idx + 1;
    if (shuffleRef.current && q.length > 1) {
      do {
        nextIdx = Math.floor(Math.random() * q.length);
      } while (nextIdx === idx);
    } else if (nextIdx >= q.length) {
      if (repeatRef.current === 'all') {
        nextIdx = 0;
      } else {
        audioEngine.pause();
        setIsPlaying(false);
        return;
      }
    }
    const target = q[nextIdx];
    setQueueIndex(nextIdx);
    setIsPlaying(true);
    setCurrentTimeSec(0);
    activateTrack(target, true);

    // Keep infinite radio flowing smoothly in background near end of queue
    if (nextIdx >= q.length - 2) {
      void appendRelatedUpNext(target);
    }
  }, [activateTrack, appendRelatedUpNext]);

  const prevTrack = useCallback(() => {
    const q = queueRef.current;
    if (q.length === 0) return;
    hasInteractedRef.current = true;
    if (currentTimeRef.current > 4) {
      audioEngine.seek(0);
      setCurrentTimeSec(0);
      return;
    }
    const prevIdx = (queueIdxRef.current - 1 + q.length) % q.length;
    const target = q[prevIdx];
    setQueueIndex(prevIdx);
    setIsPlaying(true);
    setCurrentTimeSec(0);
    activateTrack(target, true);
  }, [activateTrack]);

  // Pre-warm next track N+1 before current track ends so background transitions are instant
  useEffect(() => {
    if (!currentSong || queue.length <= 1) return;
    const nextIdx = (queueIndex + 1) % queue.length;
    const nextSong = queue[nextIdx];
    if (!nextSong || nextSong.id === currentSong.id) return;

    const nearEnd = currentSong.durationSec > 0 && currentTimeSec >= Math.max(5, currentSong.durationSec - 25);
    if (nearEnd || currentTimeSec === 0) {
      audioEngine.preloadTrack(nextSong);
    }
  }, [currentSong, currentTimeSec, queue, queueIndex]);

  useEffect(() => {
    audioEngine.setCallbacks({
      onTimeUpdate: (sec) => {
        consecutiveErrorsRef.current = 0;
        setCurrentTimeSec(sec);
      },
      onDurationUpdate: (durSec) => {
        const current = queueRef.current[queueIdxRef.current];
        if (!current || Math.abs(current.durationSec - durSec) <= 2) return;
        setQueue((prev) =>
          prev.map((item) => (item.id === current.id ? { ...item, durationSec: durSec } : item))
        );
      },
      onEnded: () => {
        if (repeatRef.current === 'one' && queueRef.current[queueIdxRef.current]) {
          audioEngine.seek(0);
          audioEngine.play();
        } else {
          nextTrack();
        }
      },
      onNextAction: () => nextTrack(),
      onPrevAction: () => prevTrack(),
      onPlayStateChange: (playing) => setIsPlaying(playing),
      onStreamError: (failedSong) => {
        failedVideoIdsRef.current.add(failedSong.id);
        const songKey = `${failedSong.title.toLowerCase()}::${failedSong.artist.toLowerCase()}`;
        const retries = altRetryCountRef.current.get(songKey) ?? 0;

        if (
          retries < 3 &&
          (failedSong.provider === 'innertube' || failedSong.provider === 'piped')
        ) {
          altRetryCountRef.current.set(songKey, retries + 1);
          const tryAlternative = async () => {
            try {
              let candidates = altCacheRef.current.get(songKey);
              if (!candidates) {
                const params = new URLSearchParams({
                  title: failedSong.title,
                  artist: failedSong.artist,
                });
                const res = await fetch(
                  `/api/music/alternatives/${encodeURIComponent(failedSong.id)}?${params.toString()}`
                );
                if (res.ok) {
                  const data = (await res.json()) as { tracks?: Record<string, unknown>[] };
                  candidates = (data.tracks ?? []).map(dtoToSong);
                  altCacheRef.current.set(songKey, candidates);
                }
              }

              const nextAlt = (candidates ?? []).find(
                (c) => !failedVideoIdsRef.current.has(c.id)
              );
              if (nextAlt) {
                const swapped: Song = {
                  ...nextAlt,
                  title: failedSong.title,
                  artist: failedSong.artist,
                  thumbnailUrl: failedSong.thumbnailUrl || nextAlt.thumbnailUrl,
                  lyrics: failedSong.lyrics,
                };
                rememberOnlineSongs([swapped]);
                setQueue((prev) =>
                  prev.map((item, idx) => (idx === queueIdxRef.current ? swapped : item))
                );
                audioEngine.loadSong(swapped, true);
                return;
              }
            } catch {
              // fall through to nextTrack
            }

            consecutiveErrorsRef.current += 1;
            if (consecutiveErrorsRef.current <= 3 && queueRef.current.length > 1) {
              nextTrack();
            } else {
              setIsPlaying(false);
            }
          };
          void tryAlternative();
          return;
        }

        consecutiveErrorsRef.current += 1;
        if (consecutiveErrorsRef.current <= 3 && queueRef.current.length > 1) {
          nextTrack();
        } else {
          setIsPlaying(false);
        }
      },
    });
  }, [nextTrack, prevTrack, rememberOnlineSongs]);

  // Initial load without autoplay (if user didn't already interact before home feed loads)
  useEffect(() => {
    if (SONGS[0] && !hasInteractedRef.current) {
      audioEngine.loadSong(SONGS[0], false);
    }
  }, []);

  const playSong = useCallback(
    (song: Song, customQueue?: Song[]) => {
      rememberOnlineSongs([song]);
      if (customQueue && customQueue.length > 0) {
        rememberOnlineSongs(customQueue);
        const idx = customQueue.findIndex((s) => s.id === song.id);
        if (idx === -1) {
          playSongAt(song, [song, ...customQueue], 0);
        } else {
          playSongAt(song, customQueue, idx);
        }
        if (customQueue.length <= 2) {
          void appendRelatedUpNext(song);
        }
        return;
      }

      // If no explicit queue & autoRadioQueue is enabled for online songs, seed queue + fetch related Up Next
      if (
        settings.autoRadioQueue &&
        !settings.localOnlyMode &&
        (song.provider === 'innertube' || song.provider === 'piped' || song.provider === 'audius')
      ) {
        playSongAt(song, [song], 0);
        void appendRelatedUpNext(song);
        return;
      }

      const idx = allSongs.findIndex((s) => s.id === song.id);
      if (idx === -1) {
        playSongAt(song, [song, ...allSongs], 0);
      } else {
        playSongAt(song, allSongs, idx);
      }
    },
    [allSongs, playSongAt, rememberOnlineSongs, appendRelatedUpNext, settings.autoRadioQueue, settings.localOnlyMode]
  );

  const startRadioFromTrack = useCallback(
    async (song: Song) => {
      rememberOnlineSongs([song]);
      playSongAt(song, [song], 0);
      fetchedUpNextForRef.current.delete(song.id);
      await appendRelatedUpNext(song);
    },
    [playSongAt, rememberOnlineSongs, appendRelatedUpNext]
  );

  const togglePlayPause = useCallback(() => {
    if (!currentSong) return;
    hasInteractedRef.current = true;
    if (isPlaying) {
      audioEngine.pause();
      setIsPlaying(false);
    } else {
      audioEngine.play();
      setIsPlaying(true);
    }
  }, [currentSong, isPlaying]);

  const seek = useCallback((sec: number) => {
    audioEngine.seek(sec);
    setCurrentTimeSec(sec);
  }, []);

  const setVolume = useCallback((vol: number) => {
    setVolumeState(vol);
    audioEngine.setVolume(vol);
  }, []);

  const setPlaybackRate = useCallback((rate: number) => {
    setPlaybackRateState(rate);
    audioEngine.setPlaybackRate(rate);
  }, []);

  const toggleShuffle = useCallback(() => setShuffle((s) => !s), []);
  const cycleRepeat = useCallback(
    () => setRepeatMode((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off')),
    []
  );

  const addToQueueNext = useCallback((song: Song) => {
    rememberOnlineSongs([song]);
    setQueue((q) => {
      const next = [...q];
      next.splice(queueIdxRef.current + 1, 0, song);
      return next;
    });
  }, [rememberOnlineSongs]);

  const addToQueueEnd = useCallback((song: Song) => {
    rememberOnlineSongs([song]);
    setQueue((q) => [...q, song]);
  }, [rememberOnlineSongs]);

  const removeFromQueue = useCallback((index: number) => {
    setQueue((q) => {
      if (q.length <= 1) return q;
      const next = q.filter((_, i) => i !== index);
      if (index < queueIdxRef.current) {
        setQueueIndex((i) => Math.max(0, i - 1));
      } else if (index === queueIdxRef.current) {
        const clamped = Math.min(index, next.length - 1);
        setQueueIndex(clamped);
        activateTrack(next[clamped], isPlaying);
      }
      return next;
    });
  }, [isPlaying, activateTrack]);

  const jumpToQueueIndex = useCallback(
    (index: number) => {
      const song = queue[index];
      if (!song) return;
      hasInteractedRef.current = true;
      consecutiveErrorsRef.current = 0;
      setQueueIndex(index);
      setIsPlaying(true);
      setCurrentTimeSec(0);
      activateTrack(song, true);
    },
    [queue, activateTrack]
  );

  const toggleLike = useCallback((songId: string) => {
    setLikedIds((prev) =>
      prev.includes(songId) ? prev.filter((id) => id !== songId) : [songId, ...prev]
    );
  }, []);

  const isLiked = useCallback((songId: string) => likedIds.includes(songId), [likedIds]);

  const createPlaylist = useCallback(
    (name: string, description = 'Custom Convx Playlist', initialSongIds: string[] = []): Playlist => {
      const palettes: [string, string, string][] = [
        ['#1E293B', '#38BDF8', '#0F172A'],
        ['#4A1942', '#F472B6', '#210A1E'],
        ['#1B3B36', '#34D399', '#0B1D1A'],
        ['#4C1D1D', '#FF453A', '#1E0909'],
      ];
      const pl: Playlist = {
        id: `pl_${Date.now()}`,
        name: name.trim() || 'Untitled Playlist',
        description,
        songIds: initialSongIds,
        palette: palettes[Math.floor(Math.random() * palettes.length)],
        artworkSvgSeed: Math.floor(Math.random() * 900) + 100,
        pinned: false,
      };
      setPlaylists((prev) => [pl, ...prev]);
      return pl;
    },
    []
  );

  const addSongToPlaylist = useCallback((playlistId: string, songId: string) => {
    setPlaylists((prev) =>
      prev.map((pl) =>
        pl.id === playlistId && !pl.songIds.includes(songId)
          ? { ...pl, songIds: [...pl.songIds, songId] }
          : pl
      )
    );
  }, []);

  const removeSongFromPlaylist = useCallback((playlistId: string, songId: string) => {
    setPlaylists((prev) =>
      prev.map((pl) =>
        pl.id === playlistId ? { ...pl, songIds: pl.songIds.filter((id) => id !== songId) } : pl
      )
    );
  }, []);

  const togglePinPlaylist = useCallback((playlistId: string) => {
    setPlaylists((prev) =>
      prev.map((pl) => (pl.id === playlistId ? { ...pl, pinned: !pl.pinned } : pl))
    );
  }, []);

  const deletePlaylist = useCallback((playlistId: string) => {
    setPlaylists((prev) => prev.filter((pl) => pl.id !== playlistId));
  }, []);

  const importLocalFiles = useCallback((files: FileList | File[]): Song[] => {
    const imported: Song[] = [];
    const arr = Array.from(files);
    const localPalettes: [string, string, string][] = [
      ['#1F2937', '#60A5FA', '#111827'],
      ['#3B1D38', '#F472B6', '#1B0D1A'],
      ['#1D3B32', '#34D399', '#0B1D17'],
    ];

    arr.forEach((file, idx) => {
      if (!file.type.startsWith('audio/') && !/\.(mp3|wav|flac|m4a|ogg|aac|opus)$/i.test(file.name)) {
        return;
      }
      const cleanName = file.name.replace(/\.[^/.]+$/, '');
      const parts = cleanName.split(' - ');
      const artist = parts.length > 1 ? parts[0].trim() : 'Local Library';
      const title = parts.length > 1 ? parts.slice(1).join(' - ').trim() : cleanName;
      const url = URL.createObjectURL(file);

      const newSong: Song = {
        id: `local_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        title,
        artist,
        artistId: 'art_local',
        album: 'Local Audio Files',
        albumId: 'alb_local',
        durationSec: 180,
        genre: 'Local',
        year: new Date().getFullYear(),
        bpm: 100,
        musicalKey: 'Auto',
        quality: 'Local Audio',
        provider: 'local',
        palette: localPalettes[idx % localPalettes.length],
        artworkSvgSeed: 800 + idx,
        audioUrl: url,
        isLocal: true,
      };

      const probe = new Audio(url);
      probe.addEventListener('loadedmetadata', () => {
        if (isFinite(probe.duration) && probe.duration > 0) {
          setLocalSongs((prev) =>
            prev.map((s) =>
              s.id === newSong.id ? { ...s, durationSec: Math.round(probe.duration) } : s
            )
          );
          setQueue((prev) =>
            prev.map((s) =>
              s.id === newSong.id ? { ...s, durationSec: Math.round(probe.duration) } : s
            )
          );
        }
      });

      imported.push(newSong);
    });

    if (imported.length > 0) {
      setLocalSongs((prev) => [...imported, ...prev]);
    }
    return imported;
  }, []);

  const addSearchHistory = useCallback((q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setSearchHistory((prev) => [trimmed, ...prev.filter((x) => x.toLowerCase() !== trimmed.toLowerCase())]);
  }, []);

  const clearSearchHistory = useCallback(() => setSearchHistory([]), []);
  const clearListenHistory = useCallback(() => setHistory([]), []);

  const selectEqProfile = useCallback((id: string) => setActiveEqId(id), []);

  const updateCustomEqBand = useCallback(
    (bandIdx: number, gainDb: number) => {
      setEqProfiles((prev) => {
        const current = prev.find((p) => p.id === activeEqId);
        if (current && current.isCustom) {
          return prev.map((p) =>
            p.id === activeEqId
              ? { ...p, bands: p.bands.map((g, i) => (i === bandIdx ? gainDb : g)) }
              : p
          );
        }
        const baseBands = current ? [...current.bands] : new Array(10).fill(0);
        baseBands[bandIdx] = gainDb;
        const existingCustom = prev.find((p) => p.id === 'custom_live');
        if (existingCustom) {
          setActiveEqId('custom_live');
          return prev.map((p) => (p.id === 'custom_live' ? { ...p, bands: baseBands } : p));
        }
        const customProfile: EqProfile = {
          id: 'custom_live',
          name: 'Custom Tune',
          bands: baseBands,
          preamp: current?.preamp ?? 0,
          isCustom: true,
        };
        setActiveEqId('custom_live');
        return [customProfile, ...prev];
      });
    },
    [activeEqId]
  );

  const updateCustomPreamp = useCallback(
    (preampDb: number) => {
      setEqProfiles((prev) =>
        prev.map((p) => (p.id === activeEqId ? { ...p, preamp: preampDb } : p))
      );
    },
    [activeEqId]
  );

  const saveEqProfile = useCallback(
    (name: string) => {
      const current = activeEq;
      const newProfile: EqProfile = {
        id: `eq_${Date.now()}`,
        name: name.trim() || 'Custom Profile',
        bands: [...current.bands],
        preamp: current.preamp,
        isCustom: true,
      };
      setEqProfiles((prev) => [newProfile, ...prev]);
      setActiveEqId(newProfile.id);
    },
    [activeEq]
  );

  const deleteEqProfile = useCallback(
    (id: string) => {
      setEqProfiles((prev) => prev.filter((p) => p.id !== id));
      if (activeEqId === id) setActiveEqId('flat');
    },
    [activeEqId]
  );

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const resetAllData = useCallback(() => {
    Object.values(STORAGE_KEYS).forEach((k) => localStorage.removeItem(k));
    setSettings(DEFAULT_SETTINGS);
    setLikedIds(['s1', 's3', 's5', 's9']);
    setPlaylists(INITIAL_PLAYLISTS);
    setHistory([]);
    setSearchHistory([]);
    setEqProfiles(DEFAULT_EQ_PROFILES);
    setActiveEqId('flat');
  }, []);

  return (
    <PlayerContext.Provider
      value={{
        allSongs,
        localSongs,
        onlineQuickPicks,
        onlineTrending,
        homeLoading,
        musicSource,
        albums: ALBUMS,
        artists: ARTISTS,
        playlists,
        likedIds,
        history,
        searchHistory,
        currentSong,
        queue,
        queueIndex,
        isPlaying,
        currentTimeSec,
        volume,
        playbackRate,
        shuffle,
        repeatMode,
        sleepTimerMin,
        playerExpanded,
        playerTab,
        eqProfiles,
        activeEqId,
        activeEq,
        settings,
        searchOnline,
        startRadioFromTrack,
        refreshHomeFeed,
        playSong,
        togglePlayPause,
        nextTrack,
        prevTrack,
        seek,
        setVolume,
        setPlaybackRate,
        toggleShuffle,
        cycleRepeat,
        setSleepTimer: setSleepTimerMin,
        setPlayerExpanded,
        setPlayerTab,
        addToQueueNext,
        addToQueueEnd,
        removeFromQueue,
        jumpToQueueIndex,
        toggleLike,
        isLiked,
        createPlaylist,
        addSongToPlaylist,
        removeSongFromPlaylist,
        togglePinPlaylist,
        deletePlaylist,
        importLocalFiles,
        addSearchHistory,
        clearSearchHistory,
        clearListenHistory,
        selectEqProfile,
        updateCustomEqBand,
        updateCustomPreamp,
        saveEqProfile,
        deleteEqProfile,
        updateSettings,
        resetAllData,
      }}
    >
      {children}
    </PlayerContext.Provider>
  );
};

export function usePlayer() {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer must be used inside PlayerProvider');
  return ctx;
}
