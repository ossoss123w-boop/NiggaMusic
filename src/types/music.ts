export type NavTab = 'home' | 'explore' | 'library' | 'radio' | 'together' | 'recognize' | 'search' | 'stats' | 'settings';

export type MoodFilter = 'All' | 'Energize' | 'Relax' | 'Focus' | 'Workout' | 'Commute';

export type ThemeMode = 'dark';

export type AppFontChoice =
  | 'sf-pro'
  | 'plus-jakarta'
  | 'outfit'
  | 'google-sans'
  | 'dm-sans'
  | 'figtree'
  | 'system';

export type LyricsFontChoice =
  | 'sf-pro'
  | 'outfit'
  | 'dm-sans'
  | 'figtree'
  | 'plus-jakarta'
  | 'google-sans'
  | 'bricolage'
  | 'urbanist'
  | 'chillax'
  | 'playfair'
  | 'fraunces'
  | 'bebas'
  | 'oswald'
  | 'caveat'
  | 'editorial-serif'
  | 'mono';

export type NowPlayingMode = 'cover' | 'lyrics' | 'video' | 'anime' | 'queue';

export type WallpaperPresetId = 'bruma' | 'nocturno' | 'brasa' | 'niebla' | 'marea';

export type WallpaperKind = 'none' | 'preset' | 'url' | 'upload';

export interface WallpaperConfig {
  kind: WallpaperKind;
  presetId: WallpaperPresetId;
  imageUrl: string;
  blurPx: number;
  dimOpacity: number;
}

export type AnimeClipId =
  | 'naruto-kurama'
  | 'berserk'
  | 'yami-sukehiro'
  | 'rock-lee'
  | 'goku-ultra-instinct'
  | 'gojo-hollow'
  | 'zoro-asura'
  | 'sung-jinwoo';

export type GlassStyle = 'liquid' | 'blur' | 'transparent';

export type PlayerLook = 'squared' | 'card' | 'vinyl' | 'clover';

export type PlayerBackgroundStyle = 'live-mesh' | 'gradient' | 'solid';

export type LyricsAnimationStyle = 'convx-fluid' | 'apple-music' | 'karaoke' | 'glow' | 'none';

export type RepeatMode = 'off' | 'all' | 'one';

export type DetailRoute =
  | { type: 'album'; id: string; remote?: boolean; title?: string; artworkUrl?: string }
  | { type: 'artist'; id: string; remote?: boolean; title?: string; artworkUrl?: string }
  | { type: 'playlist'; id: string; remote?: boolean; title?: string; artworkUrl?: string }
  | null;

export interface WordTimestamp {
  word: string;
  startTime: number; // seconds
  endTime: number; // seconds
}

export interface LyricLine {
  timeMs: number;
  text: string;
  romanized?: string;
  translated?: string;
  words?: WordTimestamp[];
}

export interface BeatGrid {
  bpm: number;
  offsetSec: number;
  confidence: number; // 0..1
}

export type DjMixTier = 'FULL_DJ' | 'SMART_CROSSFADE' | 'PLAIN_CROSSFADE';

export interface DjMixPlan {
  tier: DjMixTier;
  incomingSpeedAdjustment: number;
  crossfadeSec: number;
  reason: string;
}

export interface SynthPatch {
  rootMidi: number;
  scaleIntervals: number[];
  progression: number[];
  timbre: 'warm-pad' | 'analog-pluck' | 'rhodes-keys' | 'sub-pulse' | 'glass-bell' | 'kinetic-lead';
  drumGroove: 'four-on-floor' | 'halftime' | 'downtempo' | 'ambient-pulse' | 'breakbeat';
}

export interface Song {
  id: string;
  videoId?: string;
  streamUrl?: string;
  source?: 'ytm' | 'catalog' | 'local';
  title: string;
  artist: string;
  artistId: string;
  album: string;
  albumId: string;
  durationSec: number;
  artworkUrl: string;
  genre: string;
  moods: MoodFilter[];
  year: number;
  explicit?: boolean;
  lossless?: boolean;
  codecLabel: string;
  beatGrid: BeatGrid;
  synthPatch?: SynthPatch;
  localObjectUrl?: string;
  isLocal?: boolean;
  isOfflineSaved?: boolean;
  offlineSizeBytes?: number;
  lyricsLrc?: string;
  playCount?: number;
}

export interface Album {
  id: string;
  title: string;
  artist: string;
  artistId: string;
  year: number;
  genre: string;
  artworkUrl: string;
  songIds: string[];
  description: string;
  lossless?: boolean;
}

export interface Artist {
  id: string;
  name: string;
  monthlyListeners: string;
  subscribers: string;
  artworkUrl: string;
  bio: string;
  topSongIds: string[];
  albumIds: string[];
}

export interface Playlist {
  id: string;
  title: string;
  subtitle: string;
  artworkUrl: string;
  songIds: string[];
  pinned?: boolean;
  isAuto?: boolean;
  updatedAt: number;
}

export interface ParametricEQBand {
  frequency: number; // Hz
  gain: number; // dB (-12..+12)
  q: number;
}

export interface EQProfile {
  id: string;
  name: string;
  category: 'Convx' | 'Dolby Atmos' | 'Dirac Audio' | 'Acoustic' | 'Custom';
  preamp: number; // dB
  bands: ParametricEQBand[];
}

export interface GlassEffectConfig {
  enabled: boolean;
  style: GlassStyle;
  blurPx: number;
  saturation: number;
  tintOpacity: number;
  lensStrength: number;
}

export interface HomeSectionConfig {
  id: string;
  label: string;
  visible: boolean;
}

export interface AppSettings {
  themeMode: ThemeMode;
  pureBlack: boolean;
  accentColor: string;
  appFont: AppFontChoice;
  useChillaxDisplay: boolean;
  glass: GlassEffectConfig;
  wallpaper: WallpaperConfig;
  buttonOpacity: number;
  animeClipId: AnimeClipId;
  animeLyricsOverlay: boolean;
  videoLyricsOverlay: boolean;
  lyricsFont: LyricsFontChoice;
  playerLook: PlayerLook;
  playerBackground: PlayerBackgroundStyle;
  crossfadeEnabled: boolean;
  crossfadeDurationSec: number;
  autoDjEnabled: boolean;
  spatialAudioEnabled: boolean;
  bitPerfectEnabled: boolean;
  backgroundSafeAudio: boolean;
  eqEnabled: boolean;
  activeEqProfileId: string;
  miniPlayerWaveform: boolean;
  miniPlayerMultiIcon: boolean;
  hideVolumeBar: boolean;
  oneTapLyrics: boolean;
  lyricsBlurInactive: boolean;
  lyricsAnimationStyle: LyricsAnimationStyle;
  lyricsRomanization: boolean;
  lyricsOffsetMs: number;
  lyricsTextSize: 'compact' | 'standard' | 'large';
  showMoodFilters: boolean;
  showWrappedCard: boolean;
  localOnlyMode: boolean;
  autoplaySimilar: boolean;
  preventDuplicatesInQueue: boolean;
  homeSections: HomeSectionConfig[];
}

export interface ListenEvent {
  id: string;
  songId: string;
  playedAt: number;
  listenedSec: number;
}

export interface ListenRoomState {
  roomCode: string | null;
  role: 'host' | 'guest' | null;
  username: string;
  controlMode: 'owner' | 'everyone';
  collaborativeQueue: boolean;
  participants: string[];
  pendingSuggestions: { id: string; by: string; songId: string }[];
  logs: string[];
}
