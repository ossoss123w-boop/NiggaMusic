import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Album,
  AppSettings,
  Artist,
  DetailRoute,
  DjMixPlan,
  EQProfile,
  ListenEvent,
  ListenRoomState,
  NavTab,
  NowPlayingMode,
  Playlist,
  RepeatMode,
  Song,
  WallpaperConfig,
} from '../types/music';
import {
  INITIAL_ALBUMS,
  INITIAL_ARTISTS,
  INITIAL_PLAYLISTS,
  INITIAL_SONGS,
} from '../data/catalog';
import { BUILTIN_EQ_PROFILES } from '../utils/eqPresets';
import { ConvxAudioEngine } from '../audio/AudioEngine';
import { planDjMix } from '../utils/djPlanner';
import {
  fetchSyncedLyrics,
  fetchYtmExplore,
  fetchYtmHome,
  fetchYtmUpNext,
  searchYtmCatalog,
  YtmExploreResponse,
  YtmHomeResponse,
  ytmTrackToSong,
} from '../services/ytmClient';
import {
  buildTasteDiscoveryQueries,
  buildUserTasteProfile,
  rankTracksByTaste,
  scoreTrackForTaste,
  UserTasteProfile,
} from '../utils/tasteAlgorithm';
import {
  clearAllOfflineTracks,
  HydratedOfflineTrack,
  loadAllOfflineTracks,
  removeOfflineTrack,
  saveSongOffline,
} from '../services/offlineStore';

const SETTINGS_STORAGE_KEY = 'convx_settings_v1';
const LIBRARY_STORAGE_KEY = 'convx_library_v1';

const isIosDevice =
  typeof navigator !== 'undefined' &&
  (/iPhone|iPad|iPod/i.test(navigator.userAgent || '') ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

const isTouchDevice =
  typeof window !== 'undefined' &&
  ((typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) ||
    isIosDevice ||
    /Android/i.test(navigator.userAgent || ''));

export const DEFAULT_HOME_SECTIONS = [
  { id: 'hero', label: 'Featured Card', visible: true },
  { id: 'top_picks', label: 'Top Picks for You', visible: true },
  { id: 'quick_picks', label: 'Quick Picks', visible: true },
  { id: 'new_releases', label: 'New Release Albums', visible: true },
  { id: 'playlists', label: 'Your Playlists', visible: true },
  { id: 'wrapped', label: 'Wrapped 2025', visible: true },
];

export const DEFAULT_SETTINGS: AppSettings = {
  themeMode: 'dark',
  pureBlack: false,
  accentColor: '#FA2D48',
  appFont: 'sf-pro',
  useChillaxDisplay: true,
  glass: {
    enabled: true,
    style: 'liquid',
    blurPx: 24,
    saturation: 1.6,
    tintOpacity: 0.72,
    lensStrength: 0.65,
  },
  wallpaper: {
    kind: 'none',
    presetId: 'nocturno',
    imageUrl: '',
    blurPx: 14,
    dimOpacity: 0.45,
  },
  buttonOpacity: 0.14,
  animeClipId: 'naruto-kurama',
  animeLyricsOverlay: true,
  videoLyricsOverlay: true,
  lyricsFont: 'outfit',
  playerLook: 'squared',
  playerBackground: 'live-mesh',
  crossfadeEnabled: true,
  crossfadeDurationSec: 5,
  autoDjEnabled: true,
  spatialAudioEnabled: false,
  bitPerfectEnabled: false,
  backgroundSafeAudio: isTouchDevice,
  eqEnabled: true,
  activeEqProfileId: 'convx-signature',
  miniPlayerWaveform: true,
  miniPlayerMultiIcon: false,
  hideVolumeBar: false,
  oneTapLyrics: true,
  lyricsBlurInactive: true,
  lyricsAnimationStyle: 'convx-fluid',
  lyricsRomanization: false,
  lyricsOffsetMs: 0,
  lyricsTextSize: 'standard',
  showMoodFilters: true,
  showWrappedCard: true,
  localOnlyMode: false,
  autoplaySimilar: true,
  preventDuplicatesInQueue: true,
  homeSections: DEFAULT_HOME_SECTIONS,
};

interface PersistedLibrary {
  playlists: Playlist[];
  likedSongIds: string[];
  savedAlbumIds: string[];
  subscribedArtistIds: string[];
  searchHistory: string[];
  listenHistory: ListenEvent[];
  customEqProfiles: EQProfile[];
  savedRemoteSongs: Song[];
}

const DEFAULT_PERSISTED_LIBRARY: PersistedLibrary = {
  playlists: INITIAL_PLAYLISTS,
  likedSongIds: ['song-1', 'song-5', 'song-9', 'song-11'],
  savedAlbumIds: ['alb-1', 'alb-3', 'alb-6'],
  subscribedArtistIds: ['art-kairo', 'art-mira'],
  searchHistory: ['The Weeknd', 'Bad Bunny', 'Rosalía', 'Daft Punk'],
  listenHistory: [
    { id: 'ev-1', songId: 'song-11', playedAt: Date.now() - 1000 * 60 * 35, listenedSec: 202 },
    { id: 'ev-2', songId: 'song-5', playedAt: Date.now() - 1000 * 60 * 120, listenedSec: 224 },
    { id: 'ev-3', songId: 'song-1', playedAt: Date.now() - 1000 * 60 * 60 * 26, listenedSec: 214 },
    { id: 'ev-4', songId: 'song-9', playedAt: Date.now() - 1000 * 60 * 60 * 50, listenedSec: 256 },
  ],
  customEqProfiles: [],
  savedRemoteSongs: [],
};

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return fallback;
  }
}

interface MusicContextValue {
  // Navigation
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  detailRoute: DetailRoute;
  setDetailRoute: (route: DetailRoute) => void;
  nowPlayingOpen: boolean;
  setNowPlayingOpen: (open: boolean) => void;
  nowPlayingMode: NowPlayingMode;
  setNowPlayingMode: (mode: NowPlayingMode) => void;
  wallpaperDialogOpen: boolean;
  setWallpaperDialogOpen: (open: boolean) => void;
  eqModalOpen: boolean;
  setEqModalOpen: (open: boolean) => void;
  wrappedOpen: boolean;
  setWrappedOpen: (open: boolean) => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (c: boolean) => void;

  // Catalog + Local songs
  songs: Song[];
  albums: Album[];
  artists: Artist[];
  playlists: Playlist[];
  likedSongIds: string[];
  savedAlbumIds: string[];
  subscribedArtistIds: string[];
  searchHistory: string[];
  listenHistory: ListenEvent[];

  // Playback
  currentSong: Song | null;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTimeSec: number;
  queue: Song[];
  queueIndex: number;
  shuffle: boolean;
  repeat: RepeatMode;
  playbackRate: number;
  volume: number;
  sleepTimerSec: number | null;
  activeDjPlan: DjMixPlan | null;

  // Remote YouTube Music Feeds & Search Sync
  remoteHome: YtmHomeResponse | null;
  remoteExplore: YtmExploreResponse | null;
  remoteLoading: boolean;
  refreshRemoteFeeds: () => void;
  pendingSearchQuery: string;
  setPendingSearchQuery: (q: string) => void;
  registerSongs: (items: Song[]) => void;

  // Personalized Taste Algorithm
  tasteProfile: UserTasteProfile;
  personalizedSongs: Song[];
  personalizedLoading: boolean;
  refreshPersonalizedFeed: (force?: boolean) => void;

  // Playback controls
  playSong: (song: Song, queueContext?: Song[]) => void;
  togglePlayPause: () => void;
  stopPlayback: () => void;
  nextTrack: (fromAutoEnd?: boolean) => void;
  prevTrack: () => void;
  seek: (sec: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  setPlaybackRate: (rate: number) => void;
  setVolume: (vol: number) => void;
  setSleepTimerMinutes: (minutes: number | null) => void;
  playNextInQueue: (song: Song) => void;
  addToQueue: (song: Song) => void;
  removeFromQueue: (index: number) => void;
  moveQueueItem: (from: number, to: number) => void;
  clearQueue: () => void;
  startRadioFromSong: (song: Song) => void;
  getSpectrumData: (target: Uint8Array<ArrayBuffer>) => boolean;

  // Library actions
  toggleLikeSong: (songId: string) => void;
  toggleSaveAlbum: (albumId: string) => void;
  toggleSubscribeArtist: (artistId: string) => void;
  createPlaylist: (title: string, subtitle?: string, initialSongIds?: string[]) => Playlist;
  importPlaylistWithSongs: (
    title: string,
    subtitle: string,
    importedSongs: Song[],
    artworkUrl?: string,
  ) => Playlist;
  deletePlaylist: (playlistId: string) => void;
  togglePinPlaylist: (playlistId: string) => void;
  addSongToPlaylist: (playlistId: string, songId: string) => void;
  removeSongFromPlaylist: (playlistId: string, songId: string) => void;
  importLocalFiles: (files: FileList | File[]) => void;
  addSearchQuery: (q: string) => void;
  clearSearchHistory: () => void;

  // Offline Storage & Playback
  offlineSongs: Song[];
  offlineSongIds: string[];
  downloadingOfflineIds: string[];
  offlineTotalBytes: number;
  saveSongOfflineAction: (song: Song) => Promise<boolean>;
  removeSongOfflineAction: (songId: string) => Promise<void>;
  toggleSongOffline: (song: Song) => Promise<void>;
  saveBatchSongsOffline: (list: Song[]) => Promise<{ saved: number; failed: number }>;
  clearAllOfflineAction: () => Promise<void>;

  // Settings & EQ
  settings: AppSettings;
  updateSettings: (patch: Partial<AppSettings>) => void;
  updateGlassSettings: (patch: Partial<AppSettings['glass']>) => void;
  updateWallpaperSettings: (patch: Partial<WallpaperConfig>) => void;
  resetAllSettings: () => void;
  allEqProfiles: EQProfile[];
  activeEqProfile: EQProfile;
  updateCustomEqBands: (bands: EQProfile['bands'], preamp?: number) => void;
  saveCustomEqProfile: (name: string, profile: EQProfile) => void;
  importEqProfile: (profile: EQProfile) => void;
  deleteCustomEqProfile: (id: string) => void;
  exportBackupJson: () => string;
  importBackupJson: (raw: string) => void;

  // Listen Together
  room: ListenRoomState;
  setRoomUsername: (name: string) => void;
  createRoom: () => void;
  joinRoom: (code: string) => void;
  leaveRoom: () => void;
  setRoomControlMode: (mode: 'owner' | 'everyone') => void;
  toggleCollaborativeQueue: () => void;
  suggestSongToRoom: (song: Song) => void;
  approveRoomSuggestion: (id: string) => void;
  rejectRoomSuggestion: (id: string) => void;

  // Song context menu & Toast
  contextSong: Song | null;
  setContextSong: (song: Song | null) => void;
  toastMessage: string | null;
  showToast: (msg: string) => void;
}

const MusicContext = createContext<MusicContextValue | null>(null);

export const MusicProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [detailRoute, setDetailRoute] = useState<DetailRoute>(null);
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [nowPlayingMode, setNowPlayingMode] = useState<NowPlayingMode>('cover');
  const [wallpaperDialogOpen, setWallpaperDialogOpen] = useState(false);
  const [eqModalOpen, setEqModalOpen] = useState(false);
  const [wrappedOpen, setWrappedOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const [settings, setSettings] = useState<AppSettings>(() => {
    const loaded = loadJson<AppSettings>(SETTINGS_STORAGE_KEY, DEFAULT_SETTINGS);
    return {
      ...DEFAULT_SETTINGS,
      ...loaded,
      themeMode: 'dark',
      backgroundSafeAudio: isIosDevice ? true : (loaded.backgroundSafeAudio ?? DEFAULT_SETTINGS.backgroundSafeAudio),
      glass: { ...DEFAULT_SETTINGS.glass, ...(loaded.glass || {}) },
      wallpaper: { ...DEFAULT_SETTINGS.wallpaper, ...(loaded.wallpaper || {}) },
    };
  });
  const [library, setLibrary] = useState<PersistedLibrary>(() =>
    loadJson<PersistedLibrary>(LIBRARY_STORAGE_KEY, DEFAULT_PERSISTED_LIBRARY),
  );
  const [localSongs, setLocalSongs] = useState<Song[]>([]);
  const [offlineMap, setOfflineMap] = useState<Record<string, HydratedOfflineTrack>>({});
  const [downloadingOfflineIds, setDownloadingOfflineIds] = useState<string[]>([]);
  const [remoteSongMap, setRemoteSongMap] = useState<Record<string, Song>>(() => {
    const map: Record<string, Song> = {};
    for (const s of loadJson<PersistedLibrary>(LIBRARY_STORAGE_KEY, DEFAULT_PERSISTED_LIBRARY).savedRemoteSongs || []) {
      if (!s.videoId || /^[a-zA-Z0-9_-]{11}$/.test(s.videoId)) {
        map[s.id] = s;
      }
    }
    return map;
  });

  const [remoteHome, setRemoteHome] = useState<YtmHomeResponse | null>(null);
  const [remoteExplore, setRemoteExplore] = useState<YtmExploreResponse | null>(null);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [pendingSearchQuery, setPendingSearchQuery] = useState('');
  const [personalizedRawSongs, setPersonalizedRawSongs] = useState<Song[]>([]);
  const [personalizedLoading, setPersonalizedLoading] = useState(false);

  const registerSongs = useCallback((items: Song[]) => {
    if (items.length === 0) return;
    setRemoteSongMap((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const s of items) {
        if (s.videoId && !next[s.id]) {
          next[s.id] = s;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  const offlineSongs = useMemo(
    () => Object.values(offlineMap).sort((a, b) => b.savedAt - a.savedAt).map((h) => h.song),
    [offlineMap],
  );
  const offlineSongIds = useMemo(() => Object.keys(offlineMap), [offlineMap]);
  const offlineTotalBytes = useMemo(
    () => Object.values(offlineMap).reduce((sum, item) => sum + item.sizeBytes, 0),
    [offlineMap],
  );

  const songs = useMemo(() => {
    const remoteArr = Object.values(remoteSongMap);
    const seen = new Set<string>();
    const combined: Song[] = [];
    for (const s of [...localSongs, ...offlineSongs, ...remoteArr, ...INITIAL_SONGS]) {
      if (!seen.has(s.id)) {
        seen.add(s.id);
        const off = offlineMap[s.id];
        if (off) {
          combined.push({
            ...s,
            localObjectUrl: off.audioObjectUrl,
            artworkUrl: off.artworkObjectUrl || s.artworkUrl,
            lyricsLrc: s.lyricsLrc || off.song.lyricsLrc,
            isOfflineSaved: true,
            offlineSizeBytes: off.sizeBytes,
          });
        } else {
          combined.push(s);
        }
      }
    }
    return combined;
  }, [localSongs, offlineSongs, offlineMap, remoteSongMap]);

  const [queue, setQueue] = useState<Song[]>(INITIAL_SONGS.slice(0, 6));
  const [queueIndex, setQueueIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [shuffle, setShuffle] = useState(false);
  const [shuffleSeed, setShuffleSeed] = useState(1);
  const [repeat, setRepeat] = useState<RepeatMode>('all');
  const [playbackRate, setPlaybackRate] = useState(1.0);
  const [volume, setVolume] = useState(0.85);
  const [sleepTimerSec, setSleepTimerSec] = useState<number | null>(null);
  const [activeDjPlan, setActiveDjPlan] = useState<DjMixPlan | null>(null);

  const [contextSong, setContextSong] = useState<Song | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 2600);
  }, []);

  const currentSong = queue[queueIndex] ?? null;

  // All EQ profiles
  const allEqProfiles = useMemo(
    () => [...BUILTIN_EQ_PROFILES, ...library.customEqProfiles],
    [library.customEqProfiles],
  );
  const activeEqProfile = useMemo(
    () => allEqProfiles.find((p) => p.id === settings.activeEqProfileId) ?? BUILTIN_EQ_PROFILES[0],
    [allEqProfiles, settings.activeEqProfileId],
  );

  // Persist settings & library
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // ignore storage quota errors
    }
  }, [settings]);

  useEffect(() => {
    try {
      localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(library));
    } catch {
      // ignore storage quota errors
    }
  }, [library]);

  // Apply permanent dark theme, wallpaper state, transparency tokens, fonts, and glass tokens to documentElement
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('dark');
    root.classList.toggle('pure-black', settings.pureBlack);
    root.classList.toggle('has-wallpaper', settings.wallpaper.kind !== 'none');

    root.style.setProperty('--convx-accent', settings.accentColor);

    const fontMap: Record<AppSettings['appFont'], string> = {
      'sf-pro': '"SF Pro Text", -apple-system, BlinkMacSystemFont, sans-serif',
      'plus-jakarta': '"Plus Jakarta Sans", -apple-system, sans-serif',
      outfit: '"Outfit", -apple-system, sans-serif',
      'google-sans': '"Google Sans Flex", "Sans Flex", sans-serif',
      'dm-sans': '"DM Sans", -apple-system, sans-serif',
      figtree: '"Figtree", -apple-system, sans-serif',
      system: 'system-ui, -apple-system, BlinkMacSystemFont, sans-serif',
    };
    root.style.setProperty('--convx-font-app', fontMap[settings.appFont]);
    root.style.setProperty(
      '--convx-font-display',
      settings.useChillaxDisplay ? '"Chillax", "Plus Jakarta Sans", sans-serif' : fontMap[settings.appFont],
    );

    const clampedBtnAlpha = Math.max(0.03, Math.min(0.65, settings.buttonOpacity));
    const clampedGlassAlpha = Math.max(0.12, Math.min(0.95, settings.glass.tintOpacity));
    const cardAlpha =
      settings.wallpaper.kind !== 'none'
        ? Math.max(0.28, Math.min(0.94, settings.glass.tintOpacity))
        : 0.92;

    root.style.setProperty('--convx-btn-alpha', `${clampedBtnAlpha}`);
    root.style.setProperty('--convx-glass-alpha', `${clampedGlassAlpha}`);
    root.style.setProperty('--convx-card-opacity', `${cardAlpha}`);

    if (settings.glass.enabled) {
      const blur = settings.glass.style === 'transparent' ? 0 : settings.glass.blurPx;
      root.style.setProperty('--convx-glass-blur', `${blur}px`);
      root.style.setProperty('--convx-glass-sat', `${settings.glass.saturation}`);
    } else {
      root.style.setProperty('--convx-glass-blur', '0px');
      root.style.setProperty('--convx-glass-sat', '1');
    }
  }, [settings]);

  // Fetch live YouTube Music Home & Explore on boot (skip when offline)
  const refreshRemoteFeeds = useCallback(() => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setRemoteLoading(false);
      return;
    }
    setRemoteLoading(true);
    Promise.all([
      fetchYtmHome().then((home) => {
        setRemoteHome(home);
        const qp = home.quickPicks.map(ytmTrackToSong);
        registerSongs(qp);
        if (qp.length > 0) {
          setQueue((prev) => {
            // Only replace initial seed queue if user hasn't started playing yet
            const isDefaultSeed = prev.length > 0 && prev.every((s) => s.id.startsWith('song-'));
            return isDefaultSeed && !isPlaying ? qp.slice(0, 12) : prev;
          });
        }
      }).catch(() => {}),
      fetchYtmExplore().then((exp) => {
        setRemoteExplore(exp);
        registerSongs(exp.trending.map(ytmTrackToSong));
      }).catch(() => {}),
    ]).finally(() => setRemoteLoading(false));
  }, [registerSongs, isPlaying]);

  useEffect(() => {
    refreshRemoteFeeds();
    const onOnline = () => refreshRemoteFeeds();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Web Audio Engine ref + refs for synchronous background callbacks
  const queueIndexRef = useRef(queueIndex);
  useEffect(() => {
    queueIndexRef.current = queueIndex;
  }, [queueIndex]);
  const activeListenRef = useRef<{ eventId: string; songId: string; maxSec: number } | null>(null);
  const nextTrackRef = useRef<(fromAutoEnd?: boolean) => void>(() => {});
  const prevTrackRef = useRef<() => void>(() => {});
  const togglePlayRef = useRef<(forcePlay?: boolean) => void>(() => {});
  const stopPlaybackRef = useRef<() => void>(() => {});
  const seekRef = useRef<(sec: number) => void>(() => {});
  const autoAdvancedRef = useRef<(nextSong: Song) => void>(() => {});
  const speedResetTimerRef = useRef<number | null>(null);
  const autoDjRateActiveRef = useRef(false);
  const engineRef = useRef<ConvxAudioEngine | null>(null);

  if (!engineRef.current) {
    engineRef.current = new ConvxAudioEngine(
      {
        eqEnabled: settings.eqEnabled,
        eqProfile: activeEqProfile,
        spatialEnabled: settings.spatialAudioEnabled,
        bitPerfect: settings.bitPerfectEnabled,
        backgroundSafeAudio: settings.backgroundSafeAudio,
        volume,
        playbackRate,
      },
      {
        onTimeUpdate: (sec, realDurationSec) => {
          setCurrentTimeSec(sec);
          if (activeListenRef.current && sec > activeListenRef.current.maxSec) {
            activeListenRef.current.maxSec = sec;
          }
          if (realDurationSec && Number.isFinite(realDurationSec) && realDurationSec > 5) {
            const activeIdx = queueIndexRef.current;
            setQueue((prev) => {
              const target = prev[activeIdx];
              if (!target || Math.abs(target.durationSec - realDurationSec) <= 3) return prev;
              return prev.map((item, idx) =>
                idx === activeIdx ? { ...item, durationSec: Math.round(realDurationSec) } : item,
              );
            });
          }
        },
        onTrackEnded: () => nextTrackRef.current(true),
        onAutoAdvanced: (nextSong) => autoAdvancedRef.current(nextSong),
        onPlayStateChange: (playing) => setIsPlaying(playing),
        onBufferingChange: (b) => setIsBuffering(b),
        onError: (msg) => showToast(msg),
        mediaActions: {
          onPlay: () => togglePlayRef.current(true),
          onPause: () => togglePlayRef.current(false),
          onStop: () => stopPlaybackRef.current(),
          onNext: () => nextTrackRef.current(false),
          onPrev: () => prevTrackRef.current(),
          onSeek: (sec) => seekRef.current(sec),
        },
      },
    );
  }

  useEffect(() => {
    engineRef.current?.applyDsp({
      eqEnabled: settings.eqEnabled,
      eqProfile: activeEqProfile,
      spatialEnabled: settings.spatialAudioEnabled,
      bitPerfect: settings.bitPerfectEnabled,
      backgroundSafeAudio: settings.backgroundSafeAudio,
      volume,
      playbackRate,
    });
    engineRef.current?.setCrossfadeLookaheadSec(
      settings.crossfadeEnabled ? settings.crossfadeDurationSec : 0,
    );
  }, [
    settings.eqEnabled,
    activeEqProfile,
    settings.spatialAudioEnabled,
    settings.bitPerfectEnabled,
    settings.backgroundSafeAudio,
    settings.crossfadeEnabled,
    settings.crossfadeDurationSec,
    volume,
    playbackRate,
  ]);

  useEffect(() => {
    return () => {
      if (speedResetTimerRef.current !== null) {
        window.clearTimeout(speedResetTimerRef.current);
        speedResetTimerRef.current = null;
      }
      engineRef.current?.destroy();
    };
  }, []);

  // Sleep timer countdown
  useEffect(() => {
    if (sleepTimerSec === null) return;
    const id = window.setInterval(() => {
      setSleepTimerSec((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          engineRef.current?.pause();
          setIsPlaying(false);
          showToast('Sleep timer paused playback');
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [sleepTimerSec, showToast]);

  // Listen Together BroadcastChannel
  const [room, setRoom] = useState<ListenRoomState>({
    roomCode: null,
    role: null,
    username: 'Listener',
    controlMode: 'everyone',
    collaborativeQueue: true,
    participants: [],
    pendingSuggestions: [],
    logs: [],
  });
  const channelRef = useRef<BroadcastChannel | null>(null);

  const broadcastRoomEvent = useCallback((type: string, payload: unknown) => {
    channelRef.current?.postMessage({ type, payload });
  }, []);

  const flushActiveListenSeconds = useCallback(() => {
    const active = activeListenRef.current;
    if (!active || active.maxSec < 1) return;
    const rounded = Math.round(active.maxSec);
    setLibrary((prev) => ({
      ...prev,
      listenHistory: prev.listenHistory.map((ev) =>
        ev.id === active.eventId ? { ...ev, listenedSec: Math.max(ev.listenedSec, rounded) } : ev,
      ),
    }));
  }, []);

  const recordListen = useCallback((song: Song) => {
    const prevActive = activeListenRef.current;
    const prevRounded = prevActive && prevActive.maxSec >= 1 ? Math.round(prevActive.maxSec) : 0;
    const eventId = `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    activeListenRef.current = { eventId, songId: song.id, maxSec: 0 };

    setLibrary((prev) => {
      const updatedHistory =
        prevActive && prevRounded > 0
          ? prev.listenHistory.map((ev) =>
              ev.id === prevActive.eventId
                ? { ...ev, listenedSec: Math.max(ev.listenedSec, prevRounded) }
                : ev,
            )
          : prev.listenHistory;

      const nextRemote = song.videoId
        ? [song, ...(prev.savedRemoteSongs || []).filter((s) => s.id !== song.id)].slice(0, 160)
        : prev.savedRemoteSongs || [];
      return {
        ...prev,
        savedRemoteSongs: nextRemote,
        listenHistory: [
          { id: eventId, songId: song.id, playedAt: Date.now(), listenedSec: 0 },
          ...updatedHistory,
        ].slice(0, 120),
      };
    });
  }, []);

  const tasteProfile = useMemo(
    () =>
      buildUserTasteProfile({
        songs,
        artists: INITIAL_ARTISTS,
        playlists: library.playlists,
        likedSongIds: library.likedSongIds,
        subscribedArtistIds: library.subscribedArtistIds,
        searchHistory: library.searchHistory,
        listenHistory: library.listenHistory,
      }),
    [
      songs,
      library.playlists,
      library.likedSongIds,
      library.subscribedArtistIds,
      library.searchHistory,
      library.listenHistory,
    ],
  );

  const lastTasteSigRef = useRef<string>('');
  const refreshPersonalizedFeed = useCallback(
    (force = false) => {
      if (settings.localOnlyMode || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        setPersonalizedLoading(false);
        return;
      }
      if (!force && lastTasteSigRef.current === tasteProfile.signature) {
        return;
      }
      lastTasteSigRef.current = tasteProfile.signature;
      const queries = buildTasteDiscoveryQueries(tasteProfile).slice(0, 2);
      if (queries.length === 0) return;

      setPersonalizedLoading(true);
      Promise.all(queries.map((q) => searchYtmCatalog(q, 'songs').catch(() => null)))
        .then((responses) => {
          const collected: Song[] = [];
          const seen = new Set<string>();
          for (const res of responses) {
            if (!res?.songs) continue;
            for (const track of res.songs) {
              const s = ytmTrackToSong(track);
              if (!seen.has(s.id)) {
                seen.add(s.id);
                collected.push(s);
              }
            }
          }
          if (collected.length > 0) {
            registerSongs(collected);
            setPersonalizedRawSongs((prev) => {
              const merged = [...collected, ...prev.filter((p) => !seen.has(p.id))];
              return merged.slice(0, 80);
            });
          }
        })
        .finally(() => setPersonalizedLoading(false));
    },
    [settings.localOnlyMode, tasteProfile, registerSongs],
  );

  useEffect(() => {
    if (settings.localOnlyMode || activeTab === 'search') return;
    const delay = lastTasteSigRef.current ? 1100 : 350;
    const timer = window.setTimeout(() => {
      refreshPersonalizedFeed(false);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [tasteProfile.signature, settings.localOnlyMode, activeTab, refreshPersonalizedFeed]);

  const personalizedSongs = useMemo(() => {
    const remoteQuickPicks = (remoteHome?.quickPicks || []).map(ytmTrackToSong);
    const remoteTrending = (remoteExplore?.trending || []).map(ytmTrackToSong);
    const candidateBase = settings.localOnlyMode
      ? songs.filter((s) => s.isLocal)
      : [...personalizedRawSongs, ...remoteQuickPicks, ...remoteTrending, ...songs];

    const pool =
      tasteProfile.hasPersonalSignals && !settings.localOnlyMode
        ? candidateBase.filter((s) => !s.id.startsWith('song-') || candidateBase.length < 10)
        : candidateBase;

    return rankTracksByTaste(pool.length > 0 ? pool : candidateBase, tasteProfile, {
      limit: 24,
      maxPerArtist: 3,
      strictLanguageFilter: true,
    });
  }, [personalizedRawSongs, remoteHome, remoteExplore, songs, settings.localOnlyMode, tasteProfile]);

  // Fetch synced lyrics automatically for the active track
  useEffect(() => {
    if (!currentSong || currentSong.lyricsLrc || currentSong.isLocal) return;
    let cancelled = false;
    fetchSyncedLyrics(currentSong)
      .then((res) => {
        if (cancelled) return;
        const lrc = res.syncedLyrics || res.plainLyrics;
        if (!lrc) return;
        setQueue((prev) =>
          prev.map((s) => (s.id === currentSong.id ? { ...s, lyricsLrc: lrc } : s)),
        );
        setRemoteSongMap((prev) =>
          prev[currentSong.id] ? { ...prev, [currentSong.id]: { ...prev[currentSong.id], lyricsLrc: lrc } } : prev,
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentSong]);

  const resolveEffectiveSong = useCallback(
    (song: Song): Song => {
      const off = offlineMap[song.id];
      if (!off) return song;
      return {
        ...song,
        localObjectUrl: off.audioObjectUrl,
        artworkUrl: off.artworkObjectUrl || song.artworkUrl,
        lyricsLrc: song.lyricsLrc || off.song.lyricsLrc,
        isOfflineSaved: true,
        offlineSizeBytes: off.sizeBytes,
      };
    },
    [offlineMap],
  );

  // Compute deterministic upcoming index (respects shuffle, repeat, and offline availability)
  const plannedNextIdx = useMemo(() => {
    if (queue.length === 0) return -1;
    if (repeat === 'one') return queueIndex;

    const isPlayableNow = (s: Song) =>
      typeof navigator === 'undefined' ||
      navigator.onLine ||
      Boolean(s.localObjectUrl || offlineMap[s.id] || s.isLocal || !s.videoId);

    if (shuffle && queue.length > 1) {
      const candidates = queue
        .map((s, i) => ({ s, i }))
        .filter(({ s, i }) => i !== queueIndex && isPlayableNow(s))
        .map(({ i }) => i);
      if (candidates.length > 0) {
        const hash = Math.abs((shuffleSeed * 2654435761 + queueIndex * 31) | 0);
        return candidates[hash % candidates.length];
      }
    }

    let idx = queueIndex + 1;
    while (idx < queue.length && !isPlayableNow(queue[idx])) {
      idx++;
    }
    if (idx < queue.length) return idx;
    if (repeat === 'all') {
      const firstPlayable = queue.findIndex(isPlayableNow);
      return firstPlayable >= 0 ? firstPlayable : 0;
    }
    return -1;
  }, [queue, queueIndex, repeat, shuffle, shuffleSeed, offlineMap]);

  // Proactively expand Up Next radio before reaching the end of the queue in background
  const upNextFetchedForIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      !currentSong?.videoId ||
      repeat !== 'off' ||
      !settings.autoplaySimilar ||
      typeof navigator === 'undefined' ||
      !navigator.onLine
    ) {
      return;
    }
    if (queueIndex < Math.max(0, queue.length - 2)) return;
    if (upNextFetchedForIdRef.current === currentSong.id) return;
    upNextFetchedForIdRef.current = currentSong.id;

    let cancelled = false;
    fetchYtmUpNext(currentSong.videoId)
      .then((upNext) => {
        if (cancelled || upNext.length === 0) return;
        const converted = upNext.map(ytmTrackToSong);
        registerSongs(converted);
        const tasteOrdered = rankTracksByTaste(converted, tasteProfile, {
          limit: converted.length,
          maxPerArtist: 3,
          strictLanguageFilter: tasteProfile.isStrictSingleLanguage,
        });
        setQueue((curr) => {
          const existingIds = new Set(curr.map((c) => c.id));
          const additions = tasteOrdered.filter((c) => !existingIds.has(c.id));
          return additions.length > 0 ? [...curr, ...additions] : curr;
        });
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [currentSong, queueIndex, queue.length, repeat, settings.autoplaySimilar, registerSongs, tasteProfile]);

  // Pre-resolve the next 3 upcoming tracks via /api/resolve?id=... before `ended`
  useEffect(() => {
    if (!currentSong || queue.length === 0) {
      engineRef.current?.preloadNext(null, null, null);
      return;
    }

    const pickOffsetFrom = (startIdx: number, offset: number): Song | null => {
      if (startIdx < 0 || queue.length === 0) return null;
      if (repeat === 'one') return queue[startIdx] ?? null;
      const idx = startIdx + offset;
      if (idx < queue.length) return queue[idx];
      if (repeat === 'all' && queue.length > 1) return queue[idx % queue.length];
      return null;
    };

    const rawNext = plannedNextIdx >= 0 ? queue[plannedNextIdx] : null;
    const rawAfter = plannedNextIdx >= 0 ? pickOffsetFrom(plannedNextIdx, 1) : null;
    const rawThird = plannedNextIdx >= 0 ? pickOffsetFrom(plannedNextIdx, 2) : null;

    const nextCandidate = rawNext ? resolveEffectiveSong(rawNext) : null;
    const afterNext = rawAfter ? resolveEffectiveSong(rawAfter) : null;
    const thirdNext = rawThird ? resolveEffectiveSong(rawThird) : null;

    engineRef.current?.preloadNext(nextCandidate, afterNext, thirdNext);
  }, [currentSong, queue, plannedNextIdx, repeat, resolveEffectiveSong]);

  // Handle synchronous background auto-advance triggered directly by AudioEngine deck handoff
  useEffect(() => {
    autoAdvancedRef.current = (advancedSong: Song) => {
      setCurrentTimeSec(0);
      setIsPlaying(true);
      setShuffleSeed((s) => s + 1);
      if (repeat !== 'one') {
        if (plannedNextIdx >= 0 && queue[plannedNextIdx]?.id === advancedSong.id) {
          setQueueIndex(plannedNextIdx);
        } else {
          const nextIdx = queue.findIndex((s, i) => i > queueIndex && s.id === advancedSong.id);
          const fallbackIdx = nextIdx >= 0 ? nextIdx : queue.findIndex((s) => s.id === advancedSong.id);
          if (fallbackIdx >= 0) {
            setQueueIndex(fallbackIdx);
          }
        }
      }
      recordListen(advancedSong);
    };
  }, [queue, queueIndex, plannedNextIdx, repeat, recordListen]);

  // Hydrate saved offline tracks from IndexedDB on boot
  useEffect(() => {
    let active = true;
    loadAllOfflineTracks().then((list) => {
      if (!active || list.length === 0) return;
      const map: Record<string, HydratedOfflineTrack> = {};
      for (const item of list) {
        map[item.id] = item;
      }
      setOfflineMap(map);

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setQueue((prev) => {
          const isSeed = prev.length > 0 && prev.every((s) => s.id.startsWith('song-'));
          return isSeed ? list.map((h) => h.song) : prev;
        });
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const startSongInternal = useCallback(
    (song: Song, crossfadeSec = 0, speedAdjustment = 1.0) => {
      const effective = resolveEffectiveSong(song);
      if (
        typeof navigator !== 'undefined' &&
        !navigator.onLine &&
        effective.videoId &&
        !effective.localObjectUrl &&
        !effective.isLocal
      ) {
        showToast('Sin conexión: guarda esta canción en offline cuando tengas internet');
        setIsPlaying(false);
        return;
      }
      setCurrentTimeSec(0);
      setIsPlaying(true);
      if (speedResetTimerRef.current !== null) {
        window.clearTimeout(speedResetTimerRef.current);
        speedResetTimerRef.current = null;
      }
      if (speedAdjustment !== 1.0) {
        autoDjRateActiveRef.current = true;
        setPlaybackRate(Number(speedAdjustment.toFixed(3)));
        speedResetTimerRef.current = window.setTimeout(() => {
          speedResetTimerRef.current = null;
          autoDjRateActiveRef.current = false;
          setPlaybackRate(1.0);
        }, Math.max(2500, crossfadeSec * 1000));
      } else if (autoDjRateActiveRef.current) {
        autoDjRateActiveRef.current = false;
        setPlaybackRate(1.0);
      }
      engineRef.current?.loadAndPlay(effective, 0, crossfadeSec);
      recordListen(effective);
    },
    [resolveEffectiveSong, recordListen, showToast],
  );

  const playSong = useCallback(
    (song: Song, queueContext?: Song[]) => {
      const effective = resolveEffectiveSong(song);
      if (
        typeof navigator !== 'undefined' &&
        !navigator.onLine &&
        effective.videoId &&
        !effective.localObjectUrl &&
        !effective.isLocal
      ) {
        showToast('Sin internet solo se reproducen las canciones guardadas en offline');
        return;
      }

      registerSongs([effective, ...(queueContext || [])]);
      const baseQueue =
        queueContext && queueContext.length > 0
          ? queueContext.map(resolveEffectiveSong)
          : [
              effective,
              ...songs
                .filter((s) => s.id !== effective.id && (effective.videoId ? Boolean(s.videoId) : true))
                .slice(0, 7),
            ];
      const nextQueue =
        typeof navigator !== 'undefined' && !navigator.onLine
          ? baseQueue.filter((s) => Boolean(s.localObjectUrl || s.isLocal || !s.videoId))
          : baseQueue;
      const finalQueue = nextQueue.length > 0 ? nextQueue : [effective];
      const idx = finalQueue.findIndex((s) => s.id === effective.id);
      const resolvedIdx = idx >= 0 ? idx : 0;
      setQueue(finalQueue);
      setQueueIndex(resolvedIdx);
      setActiveDjPlan(null);
      startSongInternal(effective, 0, 1.0);

      // Auto-expand YouTube Music Up Next radio when playing an online track without a multi-track context
      if (
        typeof navigator !== 'undefined' &&
        navigator.onLine &&
        effective.videoId &&
        (!queueContext || queueContext.length <= 2) &&
        settings.autoplaySimilar
      ) {
        fetchYtmUpNext(effective.videoId)
          .then((upNext) => {
            if (upNext.length === 0) return;
            const converted = upNext.map(ytmTrackToSong);
            registerSongs(converted);
            const ranked = rankTracksByTaste(converted, tasteProfile, {
              limit: converted.length,
              maxPerArtist: 3,
              strictLanguageFilter: tasteProfile.isStrictSingleLanguage,
            });
            setQueue((curr) => {
              if (curr[0]?.id !== effective.id) return curr;
              const existingIds = new Set(curr.map((c) => c.id));
              return [...curr, ...ranked.filter((c) => !existingIds.has(c.id))];
            });
          })
          .catch(() => {});
      }

      if (room.roomCode && (room.role === 'host' || room.controlMode === 'everyone')) {
        broadcastRoomEvent('PLAY_SONG', { roomCode: room.roomCode, songId: effective.id, by: room.username });
      }
    },
    [songs, resolveEffectiveSong, registerSongs, settings.autoplaySimilar, startSongInternal, room, broadcastRoomEvent, showToast, tasteProfile],
  );

  const nextTrack = useCallback(
    (fromAutoEnd = false) => {
      if (queue.length === 0) return;
      if (fromAutoEnd && repeat === 'one') {
        const current = queue[queueIndex];
        if (current) startSongInternal(current, 0, 1.0);
        return;
      }

      const isPlayableNow = (s: Song) =>
        typeof navigator === 'undefined' ||
        navigator.onLine ||
        Boolean(s.localObjectUrl || offlineMap[s.id] || s.isLocal || !s.videoId);

      let nextIdx = plannedNextIdx;
      if (nextIdx < 0) {
        if (settings.autoplaySimilar) {
          const unseen = [...personalizedSongs, ...songs].filter(
            (s) => !queue.some((q) => q.id === s.id) && isPlayableNow(s),
          );
          const smartPicks = rankTracksByTaste(unseen, tasteProfile, {
            limit: 4,
            maxPerArtist: 2,
            strictLanguageFilter: true,
          });
          if (smartPicks.length > 0) {
            const added = smartPicks[0];
            setQueue((prev) => [...prev, added]);
            nextIdx = queue.length;
          } else {
            const firstPlayable = queue.findIndex(isPlayableNow);
            nextIdx = firstPlayable >= 0 ? firstPlayable : 0;
          }
        } else {
          setIsPlaying(false);
          return;
        }
      }
      setShuffleSeed((s) => s + 1);

      const outgoing = queue[queueIndex];
      const incoming = queue[nextIdx] ?? songs.find(isPlayableNow) ?? songs[0];
      setQueueIndex(nextIdx);

      if (settings.crossfadeEnabled && outgoing && incoming) {
        if (settings.autoDjEnabled) {
          const plan = planDjMix(outgoing.beatGrid, incoming.beatGrid, settings.crossfadeDurationSec);
          const safeSpeed = isIosDevice || settings.backgroundSafeAudio ? 1.0 : plan.incomingSpeedAdjustment;
          setActiveDjPlan({ ...plan, incomingSpeedAdjustment: safeSpeed });
          startSongInternal(incoming, plan.crossfadeSec, safeSpeed);
        } else {
          const plainPlan: DjMixPlan = {
            tier: 'PLAIN_CROSSFADE',
            incomingSpeedAdjustment: 1.0,
            crossfadeSec: settings.crossfadeDurationSec,
            reason: `${settings.crossfadeDurationSec}s crossfade`,
          };
          setActiveDjPlan(plainPlan);
          startSongInternal(incoming, settings.crossfadeDurationSec, 1.0);
        }
      } else {
        setActiveDjPlan(null);
        if (incoming) startSongInternal(incoming, 0, 1.0);
      }
    },
    [
      queue,
      queueIndex,
      plannedNextIdx,
      repeat,
      settings.autoplaySimilar,
      settings.crossfadeEnabled,
      settings.autoDjEnabled,
      settings.crossfadeDurationSec,
      settings.backgroundSafeAudio,
      songs,
      personalizedSongs,
      tasteProfile,
      offlineMap,
      startSongInternal,
    ],
  );

  useEffect(() => {
    nextTrackRef.current = nextTrack;
  }, [nextTrack]);

  const prevTrack = useCallback(() => {
    if (currentTimeSec > 3) {
      engineRef.current?.seek(0);
      setCurrentTimeSec(0);
      return;
    }
    if (queue.length === 0) return;
    const prevIdx = (queueIndex - 1 + queue.length) % queue.length;
    setQueueIndex(prevIdx);
    setActiveDjPlan(null);
    startSongInternal(queue[prevIdx], 0, 1.0);
  }, [currentTimeSec, queue, queueIndex, startSongInternal]);

  useEffect(() => {
    prevTrackRef.current = prevTrack;
  }, [prevTrack]);

  const togglePlayPause = useCallback(
    (forceState?: boolean) => {
      const wantPlay = typeof forceState === 'boolean' ? forceState : !isPlaying;
      if (!currentSong) {
        if (songs.length > 0) playSong(songs[0]);
        return;
      }
      if (!wantPlay) {
        flushActiveListenSeconds();
        engineRef.current?.pause();
        setIsPlaying(false);
      } else if (currentTimeSec === 0) {
        startSongInternal(currentSong, 0, 1.0);
      } else {
        engineRef.current?.resume();
        setIsPlaying(true);
      }
      if (room.roomCode && (room.role === 'host' || room.controlMode === 'everyone')) {
        broadcastRoomEvent('TOGGLE_PLAY', { roomCode: room.roomCode, isPlaying: wantPlay, by: room.username });
      }
    },
    [currentSong, songs, playSong, isPlaying, currentTimeSec, startSongInternal, flushActiveListenSeconds, room, broadcastRoomEvent],
  );

  useEffect(() => {
    togglePlayRef.current = (forcePlay) => togglePlayPause(forcePlay);
  }, [togglePlayPause]);

  const stopPlayback = useCallback(() => {
    flushActiveListenSeconds();
    if (speedResetTimerRef.current !== null) {
      window.clearTimeout(speedResetTimerRef.current);
      speedResetTimerRef.current = null;
    }
    autoDjRateActiveRef.current = false;
    void engineRef.current?.stop();
    setIsPlaying(false);
    setIsBuffering(false);
    setCurrentTimeSec(0);
    setActiveDjPlan(null);
    showToast('Reproducción detenida');
    if (room.roomCode && (room.role === 'host' || room.controlMode === 'everyone')) {
      broadcastRoomEvent('TOGGLE_PLAY', { roomCode: room.roomCode, isPlaying: false, by: room.username });
    }
  }, [flushActiveListenSeconds, showToast, room, broadcastRoomEvent]);

  useEffect(() => {
    stopPlaybackRef.current = stopPlayback;
  }, [stopPlayback]);

  const seek = useCallback((sec: number) => {
    engineRef.current?.seek(sec);
    setCurrentTimeSec(sec);
  }, []);

  useEffect(() => {
    seekRef.current = seek;
  }, [seek]);

  const toggleShuffle = useCallback(() => setShuffle((s) => !s), []);
  const cycleRepeat = useCallback(
    () => setRepeat((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off')),
    [],
  );

  const setSleepTimerMinutes = useCallback(
    (minutes: number | null) => {
      if (minutes === null) {
        setSleepTimerSec(null);
        showToast('Sleep timer cleared');
      } else {
        setSleepTimerSec(minutes * 60);
        showToast(`Sleep timer set for ${minutes} min`);
      }
    },
    [showToast],
  );

  const playNextInQueue = useCallback(
    (song: Song) => {
      setQueue((prev) => {
        const filtered = settings.preventDuplicatesInQueue
          ? prev.filter((item, idx) => idx === queueIndex || item.id !== song.id)
          : [...prev];
        const insertAt = Math.min(filtered.length, queueIndex + 1);
        const next = [...filtered];
        next.splice(insertAt, 0, song);
        return next;
      });
      showToast(`Playing "${song.title}" next`);
    },
    [queueIndex, settings.preventDuplicatesInQueue, showToast],
  );

  const addToQueue = useCallback(
    (song: Song) => {
      setQueue((prev) => {
        const filtered = settings.preventDuplicatesInQueue
          ? prev.filter((item, idx) => idx === queueIndex || item.id !== song.id)
          : [...prev];
        return [...filtered, song];
      });
      showToast(`Added "${song.title}" to queue`);
    },
    [queueIndex, settings.preventDuplicatesInQueue, showToast],
  );

  const removeFromQueue = useCallback(
    (index: number) => {
      setQueue((prev) => {
        if (index === queueIndex || prev.length <= 1) return prev;
        const next = prev.filter((_, i) => i !== index);
        if (index < queueIndex) setQueueIndex((q) => Math.max(0, q - 1));
        return next;
      });
    },
    [queueIndex],
  );

  const moveQueueItem = useCallback(
    (from: number, to: number) => {
      if (from === to) return;
      setQueue((prev) => {
        const next = [...prev];
        const [moved] = next.splice(from, 1);
        next.splice(to, 0, moved);
        if (from === queueIndex) setQueueIndex(to);
        else if (from < queueIndex && to >= queueIndex) setQueueIndex((q) => q - 1);
        else if (from > queueIndex && to <= queueIndex) setQueueIndex((q) => q + 1);
        return next;
      });
    },
    [queueIndex],
  );

  const clearQueue = useCallback(() => {
    if (!currentSong) return;
    setQueue([currentSong]);
    setQueueIndex(0);
    showToast('Cleared upcoming queue');
  }, [currentSong, showToast]);

  const startRadioFromSong = useCallback(
    (song: Song) => {
      if (song.videoId) {
        playSong(song, [song]);
        fetchYtmUpNext(song.videoId)
          .then((upNext) => {
            const converted = upNext.map(ytmTrackToSong);
            if (converted.length > 0) {
              registerSongs(converted);
              const ranked = rankTracksByTaste(converted, tasteProfile, {
                limit: converted.length,
                maxPerArtist: 3,
                strictLanguageFilter: tasteProfile.isStrictSingleLanguage,
              });
              setQueue([song, ...ranked]);
            }
          })
          .catch(() => {});
        showToast(`Started YouTube Music radio from "${song.title}"`);
        return;
      }

      const similar = songs
        .filter((s) => s.id !== song.id)
        .sort((a, b) => {
          const scoreA =
            (a.genre === song.genre ? 20 : 0) +
            Math.max(0, 10 - Math.abs(a.beatGrid.bpm - song.beatGrid.bpm) / 4) +
            scoreTrackForTaste(a, tasteProfile) * 0.4;
          const scoreB =
            (b.genre === song.genre ? 20 : 0) +
            Math.max(0, 10 - Math.abs(b.beatGrid.bpm - song.beatGrid.bpm) / 4) +
            scoreTrackForTaste(b, tasteProfile) * 0.4;
          return scoreB - scoreA;
        });
      playSong(song, [song, ...similar]);
      showToast(`Started radio from "${song.title}"`);
    },
    [songs, registerSongs, playSong, showToast, tasteProfile],
  );

  const getSpectrumData = useCallback((target: Uint8Array<ArrayBuffer>) => {
    return engineRef.current?.getSpectrumData(target) ?? false;
  }, []);

  // Library actions
  const toggleLikeSong = useCallback(
    (songId: string) => {
      const songObj = songs.find((s) => s.id === songId);
      setLibrary((prev) => {
        const exists = prev.likedSongIds.includes(songId);
        const likedSongIds = exists
          ? prev.likedSongIds.filter((id) => id !== songId)
          : [songId, ...prev.likedSongIds];
        const savedRemoteSongs =
          songObj?.videoId && !exists
            ? [songObj, ...(prev.savedRemoteSongs || []).filter((s) => s.id !== songId)].slice(0, 120)
            : prev.savedRemoteSongs || [];
        showToast(exists ? 'Removed from Liked Songs' : 'Added to Liked Songs');
        return { ...prev, likedSongIds, savedRemoteSongs };
      });
    },
    [songs, showToast],
  );

  const toggleSaveAlbum = useCallback(
    (albumId: string) => {
      setLibrary((prev) => {
        const exists = prev.savedAlbumIds.includes(albumId);
        const savedAlbumIds = exists
          ? prev.savedAlbumIds.filter((id) => id !== albumId)
          : [albumId, ...prev.savedAlbumIds];
        showToast(exists ? 'Removed album from Library' : 'Saved album to Library');
        return { ...prev, savedAlbumIds };
      });
    },
    [showToast],
  );

  const toggleSubscribeArtist = useCallback(
    (artistId: string) => {
      setLibrary((prev) => {
        const exists = prev.subscribedArtistIds.includes(artistId);
        const subscribedArtistIds = exists
          ? prev.subscribedArtistIds.filter((id) => id !== artistId)
          : [artistId, ...prev.subscribedArtistIds];
        showToast(exists ? 'Unsubscribed from artist' : 'Subscribed to artist');
        return { ...prev, subscribedArtistIds };
      });
    },
    [showToast],
  );

  const createPlaylist = useCallback(
    (title: string, subtitle = 'Personal Playlist', initialSongIds: string[] = []): Playlist => {
      const firstSong = songs.find((s) => s.id === initialSongIds[0]);
      const created: Playlist = {
        id: `pl-${Date.now()}`,
        title: title.trim() || 'Untitled Playlist',
        subtitle,
        artworkUrl: firstSong?.artworkUrl ?? INITIAL_SONGS[0].artworkUrl,
        songIds: initialSongIds,
        pinned: false,
        updatedAt: Date.now(),
      };
      setLibrary((prev) => ({
        ...prev,
        playlists: [created, ...prev.playlists],
      }));
      showToast(`Created playlist "${created.title}"`);
      return created;
    },
    [songs, showToast],
  );

  const importPlaylistWithSongs = useCallback(
    (title: string, subtitle: string, importedSongs: Song[], artworkUrl?: string): Playlist => {
      registerSongs(importedSongs);
      const uniqueIds = Array.from(new Set(importedSongs.map((s) => s.id)));
      const cover = artworkUrl || importedSongs[0]?.artworkUrl || INITIAL_SONGS[0].artworkUrl;
      const created: Playlist = {
        id: `pl-${Date.now()}`,
        title: title.trim() || 'Imported Playlist',
        subtitle: subtitle.trim() || 'Imported Playlist',
        artworkUrl: cover,
        songIds: uniqueIds,
        pinned: false,
        updatedAt: Date.now(),
      };

      setLibrary((prev) => {
        const remoteOnly = importedSongs.filter((s) => Boolean(s.videoId));
        const seen = new Set(remoteOnly.map((s) => s.id));
        const mergedRemote = [
          ...remoteOnly,
          ...(prev.savedRemoteSongs || []).filter((s) => !seen.has(s.id)),
        ].slice(0, 2000);

        return {
          ...prev,
          playlists: [created, ...prev.playlists],
          savedRemoteSongs: mergedRemote,
        };
      });

      showToast(`Playlist "${created.title}" importada (${uniqueIds.length} canciones)`);
      return created;
    },
    [registerSongs, showToast],
  );

  const deletePlaylist = useCallback(
    (playlistId: string) => {
      setLibrary((prev) => ({
        ...prev,
        playlists: prev.playlists.filter((p) => p.id !== playlistId),
      }));
      setDetailRoute((curr) => (curr?.type === 'playlist' && curr.id === playlistId ? null : curr));
      showToast('Playlist deleted');
    },
    [showToast],
  );

  const togglePinPlaylist = useCallback((playlistId: string) => {
    setLibrary((prev) => ({
      ...prev,
      playlists: prev.playlists.map((p) => (p.id === playlistId ? { ...p, pinned: !p.pinned } : p)),
    }));
  }, []);

  const addSongToPlaylist = useCallback(
    (playlistId: string, songId: string) => {
      const songObj = songs.find((s) => s.id === songId);
      setLibrary((prev) => {
        const nextRemote =
          songObj?.videoId
            ? [songObj, ...(prev.savedRemoteSongs || []).filter((s) => s.id !== songObj.id)].slice(0, 2000)
            : prev.savedRemoteSongs || [];
        return {
          ...prev,
          savedRemoteSongs: nextRemote,
          playlists: prev.playlists.map((p) => {
            if (p.id !== playlistId) return p;
            if (p.songIds.includes(songId)) return p;
            return {
              ...p,
              songIds: [...p.songIds, songId],
              artworkUrl: p.songIds.length === 0 && songObj ? songObj.artworkUrl : p.artworkUrl,
              updatedAt: Date.now(),
            };
          }),
        };
      });
      showToast('Added song to playlist');
    },
    [songs, showToast],
  );

  const removeSongFromPlaylist = useCallback((playlistId: string, songId: string) => {
    setLibrary((prev) => ({
      ...prev,
      playlists: prev.playlists.map((p) =>
        p.id === playlistId
          ? { ...p, songIds: p.songIds.filter((id) => id !== songId), updatedAt: Date.now() }
          : p,
      ),
    }));
  }, []);

  const importLocalFiles = useCallback(
    (files: FileList | File[]) => {
      const list = Array.from(files).filter((f) => f.type.startsWith('audio/') || /\.(mp3|flac|wav|m4a|ogg|aac)$/i.test(f.name));
      if (list.length === 0) {
        showToast('No supported audio files selected');
        return;
      }

      list.forEach((file, idx) => {
        const objectUrl = URL.createObjectURL(file);
        const cleanName = file.name.replace(/\.[^/.]+$/, '');
        const parts = cleanName.split(' - ');
        const artistName = parts.length > 1 ? parts[0].trim() : 'Local File';
        const trackTitle = parts.length > 1 ? parts.slice(1).join(' - ').trim() : cleanName;
        const ext = file.name.split('.').pop()?.toUpperCase() || 'AUDIO';

        const tempAudio = new Audio(objectUrl);
        tempAudio.addEventListener('loadedmetadata', () => {
          const durationSec = Number.isFinite(tempAudio.duration) ? Math.round(tempAudio.duration) : 180;
          const newSong: Song = {
            id: `local-${Date.now()}-${idx}`,
            title: trackTitle,
            artist: artistName,
            artistId: 'art-kairo',
            album: 'On This Device',
            albumId: 'alb-local',
            durationSec,
            artworkUrl: INITIAL_SONGS[idx % INITIAL_SONGS.length].artworkUrl,
            genre: 'Local Audio',
            moods: ['All'],
            year: new Date().getFullYear(),
            lossless: ext === 'FLAC' || ext === 'WAV',
            codecLabel: `${ext} · Local`,
            beatGrid: { bpm: 120, offsetSec: 0, confidence: 0.5 },
            localObjectUrl: objectUrl,
            isLocal: true,
          };
          setLocalSongs((prev) => [newSong, ...prev]);
        });
      });

      showToast(`Imported ${list.length} local audio ${list.length === 1 ? 'file' : 'files'}`);
    },
    [showToast],
  );

  const addSearchQuery = useCallback((q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setLibrary((prev) => ({
      ...prev,
      searchHistory: [trimmed, ...prev.searchHistory.filter((item) => item !== trimmed)].slice(0, 12),
    }));
  }, []);

  const clearSearchHistory = useCallback(() => {
    setLibrary((prev) => ({ ...prev, searchHistory: [] }));
  }, []);

  // Offline Download & Cache Actions
  const saveSongOfflineAction = useCallback(
    async (song: Song): Promise<boolean> => {
      if (offlineMap[song.id]) {
        showToast(`"${song.title}" ya está guardada en offline`);
        return true;
      }
      if (!song.videoId && !song.localObjectUrl && !song.streamUrl) {
        showToast('Esta pista incorporada ya funciona sin internet');
        return true;
      }
      setDownloadingOfflineIds((prev) => (prev.includes(song.id) ? prev : [...prev, song.id]));
      try {
        const hydrated = await saveSongOffline(song);
        setOfflineMap((prev) => ({ ...prev, [song.id]: hydrated }));
        setQueue((prev) =>
          prev.map((q) =>
            q.id === song.id
              ? {
                  ...q,
                  localObjectUrl: hydrated.audioObjectUrl,
                  artworkUrl: hydrated.artworkObjectUrl || q.artworkUrl,
                  lyricsLrc: q.lyricsLrc || hydrated.song.lyricsLrc,
                  isOfflineSaved: true,
                  offlineSizeBytes: hydrated.sizeBytes,
                }
              : q,
          ),
        );
        showToast(`"${song.title}" guardada para escuchar sin internet`);
        return true;
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'No se pudo guardar en offline');
        return false;
      } finally {
        setDownloadingOfflineIds((prev) => prev.filter((id) => id !== song.id));
      }
    },
    [offlineMap, showToast],
  );

  const removeSongOfflineAction = useCallback(
    async (songId: string) => {
      const existing = offlineMap[songId];
      await removeOfflineTrack(songId).catch(() => {});
      if (existing?.audioObjectUrl) URL.revokeObjectURL(existing.audioObjectUrl);
      if (existing?.artworkObjectUrl) URL.revokeObjectURL(existing.artworkObjectUrl);

      setOfflineMap((prev) => {
        const next = { ...prev };
        delete next[songId];
        return next;
      });
      setQueue((prev) =>
        prev.map((q) =>
          q.id === songId
            ? { ...q, localObjectUrl: undefined, isOfflineSaved: false, offlineSizeBytes: undefined }
            : q,
        ),
      );
      showToast('Eliminada del almacenamiento offline');
    },
    [offlineMap, showToast],
  );

  const toggleSongOffline = useCallback(
    async (song: Song) => {
      if (offlineMap[song.id]) {
        await removeSongOfflineAction(song.id);
      } else {
        await saveSongOfflineAction(song);
      }
    },
    [offlineMap, removeSongOfflineAction, saveSongOfflineAction],
  );

  const saveBatchSongsOffline = useCallback(
    async (list: Song[]): Promise<{ saved: number; failed: number }> => {
      const targets = list.filter(
        (s) => !offlineMap[s.id] && Boolean(s.videoId || s.streamUrl || s.localObjectUrl),
      );
      if (targets.length === 0) {
        showToast('Todas estas canciones ya están guardadas en offline');
        return { saved: 0, failed: 0 };
      }

      showToast(`Descargando ${targets.length} canciones para uso offline…`);
      let saved = 0;
      let failed = 0;

      for (let i = 0; i < targets.length; i += 3) {
        const chunk = targets.slice(i, i + 3);
        const results = await Promise.all(chunk.map((s) => saveSongOfflineAction(s)));
        for (const ok of results) {
          if (ok) saved++;
          else failed++;
        }
      }

      showToast(
        failed === 0
          ? `${saved} canciones guardadas para escuchar sin datos`
          : `${saved} guardadas · ${failed} no disponibles`,
      );
      return { saved, failed };
    },
    [offlineMap, saveSongOfflineAction, showToast],
  );

  const clearAllOfflineAction = useCallback(async () => {
    for (const item of Object.values(offlineMap)) {
      if (item.audioObjectUrl) URL.revokeObjectURL(item.audioObjectUrl);
      if (item.artworkObjectUrl) URL.revokeObjectURL(item.artworkObjectUrl);
    }
    await clearAllOfflineTracks().catch(() => {});
    setOfflineMap({});
    setQueue((prev) =>
      prev.map((q) => ({ ...q, localObjectUrl: undefined, isOfflineSaved: false, offlineSizeBytes: undefined })),
    );
    showToast('Almacenamiento offline limpiado');
  }, [offlineMap, showToast]);

  // Settings & EQ
  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch, themeMode: 'dark' }));
  }, []);

  const updateGlassSettings = useCallback((patch: Partial<AppSettings['glass']>) => {
    setSettings((prev) => ({ ...prev, glass: { ...prev.glass, ...patch } }));
  }, []);

  const updateWallpaperSettings = useCallback((patch: Partial<WallpaperConfig>) => {
    setSettings((prev) => ({ ...prev, wallpaper: { ...prev.wallpaper, ...patch } }));
  }, []);

  const resetAllSettings = useCallback(() => {
    setSettings(DEFAULT_SETTINGS);
    showToast('Settings reset to defaults');
  }, [showToast]);

  const updateCustomEqBands = useCallback(
    (bands: EQProfile['bands'], preamp?: number) => {
      const current = activeEqProfile;
      const customId = current.category === 'Custom' ? current.id : 'custom-live';
      const nextProfile: EQProfile = {
        id: customId,
        name: current.category === 'Custom' ? current.name : 'Custom Tuning',
        category: 'Custom',
        preamp: preamp ?? current.preamp,
        bands,
      };
      setLibrary((prev) => {
        const exists = prev.customEqProfiles.some((p) => p.id === customId);
        return {
          ...prev,
          customEqProfiles: exists
            ? prev.customEqProfiles.map((p) => (p.id === customId ? nextProfile : p))
            : [...prev.customEqProfiles, nextProfile],
        };
      });
      setSettings((prev) => ({ ...prev, activeEqProfileId: customId, eqEnabled: true }));
    },
    [activeEqProfile],
  );

  const saveCustomEqProfile = useCallback(
    (name: string, profile: EQProfile) => {
      const saved: EQProfile = {
        ...profile,
        id: `custom-${Date.now()}`,
        name: name.trim() || 'Custom Preset',
        category: 'Custom',
      };
      setLibrary((prev) => ({
        ...prev,
        customEqProfiles: [...prev.customEqProfiles, saved],
      }));
      setSettings((prev) => ({ ...prev, activeEqProfileId: saved.id, eqEnabled: true }));
      showToast(`Saved EQ preset "${saved.name}"`);
    },
    [showToast],
  );

  const importEqProfile = useCallback(
    (profile: EQProfile) => {
      setLibrary((prev) => ({
        ...prev,
        customEqProfiles: [...prev.customEqProfiles, profile],
      }));
      setSettings((prev) => ({ ...prev, activeEqProfileId: profile.id, eqEnabled: true }));
      showToast(`Imported preset "${profile.name}"`);
    },
    [showToast],
  );

  const deleteCustomEqProfile = useCallback(
    (id: string) => {
      setLibrary((prev) => ({
        ...prev,
        customEqProfiles: prev.customEqProfiles.filter((p) => p.id !== id),
      }));
      if (settings.activeEqProfileId === id) {
        setSettings((prev) => ({ ...prev, activeEqProfileId: 'flat' }));
      }
      showToast('Deleted EQ preset');
    },
    [settings.activeEqProfileId, showToast],
  );

  const exportBackupJson = useCallback(() => {
    return JSON.stringify({ version: 1, settings, library }, null, 2);
  }, [settings, library]);

  const importBackupJson = useCallback(
    (raw: string) => {
      try {
        const parsed = JSON.parse(raw);
      if (parsed.settings) {
        setSettings({
          ...DEFAULT_SETTINGS,
          ...parsed.settings,
          themeMode: 'dark',
          glass: { ...DEFAULT_SETTINGS.glass, ...(parsed.settings.glass || {}) },
          wallpaper: { ...DEFAULT_SETTINGS.wallpaper, ...(parsed.settings.wallpaper || {}) },
        });
      }
      if (parsed.library) setLibrary({ ...DEFAULT_PERSISTED_LIBRARY, ...parsed.library });
      showToast('Backup restored successfully');
      } catch {
        showToast('Invalid backup file');
      }
    },
    [showToast],
  );

  // Listen Together BroadcastChannel wiring
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel('convx-listen-together');
    channelRef.current = ch;

    ch.onmessage = (event) => {
      const { type, payload } = event.data || {};
      if (!payload) return;
      setRoom((curr) => {
        if (!curr.roomCode || payload.roomCode !== curr.roomCode) return curr;
        if (type === 'JOIN_PING') {
          const participants = Array.from(new Set([...curr.participants, payload.username]));
          return {
            ...curr,
            participants,
            logs: [`${payload.username} joined the room`, ...curr.logs].slice(0, 20),
          };
        }
        if (type === 'PLAY_SONG') {
          const found = songs.find((s) => s.id === payload.songId);
          if (found) {
            setQueue((prev) => (prev.some((s) => s.id === found.id) ? prev : [found, ...prev]));
            startSongInternal(found, 0, 1.0);
          }
          return {
            ...curr,
            logs: [`${payload.by} played ${found?.title ?? 'a track'}`, ...curr.logs].slice(0, 20),
          };
        }
        if (type === 'SUGGEST_SONG') {
          return {
            ...curr,
            pendingSuggestions: [
              ...curr.pendingSuggestions,
              { id: `sug-${Date.now()}`, by: payload.by, songId: payload.songId },
            ],
            logs: [`${payload.by} suggested a track`, ...curr.logs].slice(0, 20),
          };
        }
        return curr;
      });
    };

    return () => ch.close();
  }, [songs, startSongInternal]);

  const setRoomUsername = useCallback((username: string) => {
    setRoom((prev) => ({ ...prev, username }));
  }, []);

  const createRoom = useCallback(() => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
    setRoom((prev) => ({
      ...prev,
      roomCode: code,
      role: 'host',
      participants: [prev.username || 'Host'],
      pendingSuggestions: [],
      logs: [`Created room ${code}`],
    }));
    showToast(`Room ${code} created`);
  }, [showToast]);

  const joinRoom = useCallback(
    (code: string) => {
      const clean = code.trim().toUpperCase();
      if (clean.length < 4) {
        showToast('Enter a valid room code');
        return;
      }
      setRoom((prev) => {
        const name = prev.username || 'Guest';
        broadcastRoomEvent('JOIN_PING', { roomCode: clean, username: name });
        return {
          ...prev,
          roomCode: clean,
          role: 'guest',
          participants: [name, 'Host'],
          logs: [`Joined room ${clean}`, ...prev.logs].slice(0, 20),
        };
      });
      showToast(`Joined room ${clean}`);
    },
    [broadcastRoomEvent, showToast],
  );

  const leaveRoom = useCallback(() => {
    setRoom((prev) => ({
      ...prev,
      roomCode: null,
      role: null,
      participants: [],
      pendingSuggestions: [],
      logs: [],
    }));
    showToast('Left listening room');
  }, [showToast]);

  const setRoomControlMode = useCallback((controlMode: 'owner' | 'everyone') => {
    setRoom((prev) => ({ ...prev, controlMode }));
  }, []);

  const toggleCollaborativeQueue = useCallback(() => {
    setRoom((prev) => ({ ...prev, collaborativeQueue: !prev.collaborativeQueue }));
  }, []);

  const suggestSongToRoom = useCallback(
    (song: Song) => {
      if (!room.roomCode) return;
      if (room.collaborativeQueue) {
        addToQueue(song);
        broadcastRoomEvent('PLAY_SONG', { roomCode: room.roomCode, songId: song.id, by: room.username });
      } else {
        setRoom((prev) => ({
          ...prev,
          pendingSuggestions: [
            ...prev.pendingSuggestions,
            { id: `sug-${Date.now()}`, by: prev.username, songId: song.id },
          ],
        }));
        broadcastRoomEvent('SUGGEST_SONG', { roomCode: room.roomCode, songId: song.id, by: room.username });
        showToast(`Suggested "${song.title}" to host`);
      }
    },
    [room, addToQueue, broadcastRoomEvent, showToast],
  );

  const approveRoomSuggestion = useCallback(
    (id: string) => {
      const target = room.pendingSuggestions.find((s) => s.id === id);
      if (target) {
        const song = songs.find((s) => s.id === target.songId);
        if (song) addToQueue(song);
      }
      setRoom((prev) => ({
        ...prev,
        pendingSuggestions: prev.pendingSuggestions.filter((s) => s.id !== id),
      }));
    },
    [room.pendingSuggestions, songs, addToQueue],
  );

  const rejectRoomSuggestion = useCallback((id: string) => {
    setRoom((prev) => ({
      ...prev,
      pendingSuggestions: prev.pendingSuggestions.filter((s) => s.id !== id),
    }));
  }, []);

  return (
    <MusicContext.Provider
      value={{
        activeTab,
        setActiveTab,
        detailRoute,
        setDetailRoute,
        nowPlayingOpen,
        setNowPlayingOpen,
        nowPlayingMode,
        setNowPlayingMode,
        wallpaperDialogOpen,
        setWallpaperDialogOpen,
        eqModalOpen,
        setEqModalOpen,
        wrappedOpen,
        setWrappedOpen,
        sidebarCollapsed,
        setSidebarCollapsed,
        songs,
        albums: INITIAL_ALBUMS,
        artists: INITIAL_ARTISTS,
        playlists: library.playlists,
        likedSongIds: library.likedSongIds,
        savedAlbumIds: library.savedAlbumIds,
        subscribedArtistIds: library.subscribedArtistIds,
        searchHistory: library.searchHistory,
        listenHistory: library.listenHistory,
        currentSong,
        isPlaying,
        isBuffering,
        currentTimeSec,
        queue,
        queueIndex,
        shuffle,
        repeat,
        playbackRate,
        volume,
        sleepTimerSec,
        activeDjPlan,
        remoteHome,
        remoteExplore,
        remoteLoading,
        refreshRemoteFeeds,
        pendingSearchQuery,
        setPendingSearchQuery,
        registerSongs,
        tasteProfile,
        personalizedSongs,
        personalizedLoading,
        refreshPersonalizedFeed,
        playSong,
        togglePlayPause: () => togglePlayPause(),
        stopPlayback,
        nextTrack,
        prevTrack,
        seek,
        toggleShuffle,
        cycleRepeat,
        setPlaybackRate,
        setVolume,
        setSleepTimerMinutes,
        playNextInQueue,
        addToQueue,
        removeFromQueue,
        moveQueueItem,
        clearQueue,
        startRadioFromSong,
        getSpectrumData,
        toggleLikeSong,
        toggleSaveAlbum,
        toggleSubscribeArtist,
        createPlaylist,
        importPlaylistWithSongs,
        deletePlaylist,
        togglePinPlaylist,
        addSongToPlaylist,
        removeSongFromPlaylist,
        importLocalFiles,
        addSearchQuery,
        clearSearchHistory,
        offlineSongs,
        offlineSongIds,
        downloadingOfflineIds,
        offlineTotalBytes,
        saveSongOfflineAction,
        removeSongOfflineAction,
        toggleSongOffline,
        saveBatchSongsOffline,
        clearAllOfflineAction,
        settings,
        updateSettings,
        updateGlassSettings,
        updateWallpaperSettings,
        resetAllSettings,
        allEqProfiles,
        activeEqProfile,
        updateCustomEqBands,
        saveCustomEqProfile,
        importEqProfile,
        deleteCustomEqProfile,
        exportBackupJson,
        importBackupJson,
        room,
        setRoomUsername,
        createRoom,
        joinRoom,
        leaveRoom,
        setRoomControlMode,
        toggleCollaborativeQueue,
        suggestSongToRoom,
        approveRoomSuggestion,
        rejectRoomSuggestion,
        contextSong,
        setContextSong,
        toastMessage,
        showToast,
      }}
    >
      {children}
    </MusicContext.Provider>
  );
};

export function useMusic(): MusicContextValue {
  const ctx = useContext(MusicContext);
  if (!ctx) throw new Error('useMusic must be used inside MusicProvider');
  return ctx;
}
