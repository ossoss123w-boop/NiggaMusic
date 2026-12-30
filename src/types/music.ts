export type ScreenRoute =
  | 'home'
  | 'search'
  | 'radio'
  | 'library'
  | 'explore'
  | 'equalizer'
  | 'history'
  | 'stats'
  | 'recognition'
  | 'settings';

export type LibrarySubView =
  | 'root'
  | 'playlists'
  | 'artists'
  | 'albums'
  | 'songs'
  | 'local'
  | 'liked'
  | 'top'
  | 'playlist_detail'
  | 'album_detail'
  | 'artist_detail';

export type PlayerViewTab = 'cover' | 'lyrics' | 'queue';

export type RepeatMode = 'off' | 'all' | 'one';

export type ThemeMode = 'dark' | 'light';

export interface LyricLine {
  timeSec: number;
  text: string;
  translation?: string;
}

export interface SynthSpec {
  bpm: number;
  rootMidi: number;
  scale: number[];
  chords: number[][];
  waveform: 'sine' | 'triangle' | 'sawtooth';
  padCutoff: number;
  mood: 'chill' | 'upbeat' | 'ambient' | 'focus' | 'electronic';
}

export interface Song {
  id: string;
  title: string;
  artist: string;
  artistId: string;
  album: string;
  albumId: string;
  durationSec: number;
  thumbnailUrl?: string;
  genre: string;
  year: number;
  bpm: number;
  musicalKey: string;
  quality: '24-bit / 96kHz FLAC' | '16-bit / 44.1kHz ALAC' | 'Lossless' | '320 kbps AAC' | 'Local Audio';
  provider?: 'innertube' | 'piped' | 'audius' | 'local' | 'synth';
  palette: [string, string, string];
  artworkSvgSeed: number;
  lyrics?: LyricLine[];
  synth?: SynthSpec;
  audioUrl?: string;
  isLocal?: boolean;
}

export interface Album {
  id: string;
  title: string;
  artist: string;
  artistId: string;
  year: number;
  genre: string;
  thumbnailUrl?: string;
  palette: [string, string, string];
  artworkSvgSeed: number;
  songIds: string[];
}

export interface Artist {
  id: string;
  name: string;
  genre: string;
  monthlyListeners: string;
  bio: string;
  thumbnailUrl?: string;
  palette: [string, string, string];
  artworkSvgSeed: number;
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  songIds: string[];
  palette: [string, string, string];
  artworkSvgSeed: number;
  pinned?: boolean;
  isSystem?: boolean;
}

export interface EqBand {
  freq: number;
  label: string;
  gain: number;
}

export interface EqProfile {
  id: string;
  name: string;
  bands: number[];
  preamp: number;
  isCustom?: boolean;
}

export interface PlayEvent {
  id: string;
  songId: string;
  playedAt: number;
  durationListenedSec: number;
}

export interface AppSettings {
  themeMode: ThemeMode;
  pureBlack: boolean;
  accentColor: string;
  liquidGlass: boolean;
  sidebarCollapsed: boolean;
  localOnlyMode: boolean;
  crossfadeSec: number;
  lyricsFontSize: 'sm' | 'md' | 'lg';
  lyricsAlign: 'left' | 'center';
  showUpNextInPlayer: boolean;
  spatialAudio: boolean;
  autoRadioQueue: boolean;
}
