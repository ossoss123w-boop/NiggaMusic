import { Album, Artist, Playlist, Song } from '../types/music';

import artMidnightHorizon from '../assets/images/album_midnight_horizon_1798628734339.jpg';
import artGlassEchoes from '../assets/images/album_glass_echoes_1798628734755.jpg';
import artVelvetNocturne from '../assets/images/album_velvet_nocturne_1798628734236.jpg';
import artSolarDrift from '../assets/images/album_solar_drift_1798628734970.jpg';
import artCobaltReverie from '../assets/images/album_cobalt_reverie_1798628734676.jpg';
import artKineticPulse from '../assets/images/album_kinetic_pulse_1798628735142.jpg';

export const ARTWORK_ASSETS = {
  midnightHorizon: artMidnightHorizon,
  glassEchoes: artGlassEchoes,
  velvetNocturne: artVelvetNocturne,
  solarDrift: artSolarDrift,
  cobaltReverie: artCobaltReverie,
  kineticPulse: artKineticPulse,
};

export const INITIAL_ARTISTS: Artist[] = [
  {
    id: 'art-kairo',
    name: 'Kairo Vance',
    monthlyListeners: '4.8M monthly listeners',
    subscribers: '890K subscribers',
    artworkUrl: artMidnightHorizon,
    bio: 'Electronic producer and nocturnal sound designer blending analog modular basslines with twilight synth textures.',
    topSongIds: ['song-1', 'song-2'],
    albumIds: ['alb-1'],
  },
  {
    id: 'art-soren',
    name: 'Soren & The Glass',
    monthlyListeners: '2.1M monthly listeners',
    subscribers: '412K subscribers',
    artworkUrl: artGlassEchoes,
    bio: 'Nordic ambient-pop collective sculpting crystalline bell harmonics, tape loops, and spacious chamber acoustics.',
    topSongIds: ['song-3', 'song-4'],
    albumIds: ['alb-2'],
  },
  {
    id: 'art-mira',
    name: 'Mira Solis',
    monthlyListeners: '6.3M monthly listeners',
    subscribers: '1.2M subscribers',
    artworkUrl: artVelvetNocturne,
    bio: 'Alt-R&B vocalist and Rhodes keyboardist crafting rain-soaked late-night soul arrangements.',
    topSongIds: ['song-5', 'song-6'],
    albumIds: ['alb-3'],
  },
  {
    id: 'art-tala',
    name: 'Tala Dunes',
    monthlyListeners: '1.7M monthly listeners',
    subscribers: '295K subscribers',
    artworkUrl: artSolarDrift,
    bio: 'Desert-minimalist composer layering warm acoustic plucks with wide-open harmonic drones.',
    topSongIds: ['song-7', 'song-8'],
    albumIds: ['alb-4'],
  },
  {
    id: 'art-vesper',
    name: 'Vesper Tide',
    monthlyListeners: '3.4M monthly listeners',
    subscribers: '610K subscribers',
    artworkUrl: artCobaltReverie,
    bio: 'Coastal shoegaze and downtempo duo known for hypnotic ocean-swell progressions and deep sub bass.',
    topSongIds: ['song-9', 'song-10'],
    albumIds: ['alb-5'],
  },
  {
    id: 'art-monolith',
    name: 'Monolith Unit',
    monthlyListeners: '5.1M monthly listeners',
    subscribers: '940K subscribers',
    artworkUrl: artKineticPulse,
    bio: 'Precision percussive techno and breakbeat project engineered in Berlin for lossless spatial systems.',
    topSongIds: ['song-11', 'song-12'],
    albumIds: ['alb-6'],
  },
];

export const INITIAL_ALBUMS: Album[] = [
  {
    id: 'alb-1',
    title: 'Observatory Hours',
    artist: 'Kairo Vance',
    artistId: 'art-kairo',
    year: 2025,
    genre: 'Synthwave',
    artworkUrl: artMidnightHorizon,
    songIds: ['song-1', 'song-2'],
    description: 'Recorded inside a decommissioned mountain observatory at dusk, pairing warm analog pads with crisp pulse percussion.',
    lossless: true,
  },
  {
    id: 'alb-2',
    title: 'Refracted Silence',
    artist: 'Soren & The Glass',
    artistId: 'art-soren',
    year: 2026,
    genre: 'Ambient Pop',
    artworkUrl: artGlassEchoes,
    songIds: ['song-3', 'song-4'],
    description: 'Minimalist acoustic reflections built around glass-bell FM chimes and crystalline stereo imaging.',
    lossless: true,
  },
  {
    id: 'alb-3',
    title: 'City Rain & Amber',
    artist: 'Mira Solis',
    artistId: 'art-mira',
    year: 2025,
    genre: 'Alt R&B',
    artworkUrl: artVelvetNocturne,
    songIds: ['song-5', 'song-6'],
    description: 'Late-night Rhodes harmonies, soft tape saturation, and unhurried halftime grooves for midnight drives.',
    lossless: true,
  },
  {
    id: 'alb-4',
    title: 'Meridian Sand',
    artist: 'Tala Dunes',
    artistId: 'art-tala',
    year: 2024,
    genre: 'Organic House',
    artworkUrl: artSolarDrift,
    songIds: ['song-7', 'song-8'],
    description: 'Sunlit arpeggiated plucks drifting across shifting desert meters and warm low-pass swells.',
    lossless: false,
  },
  {
    id: 'alb-5',
    title: 'Basalt & Tide',
    artist: 'Vesper Tide',
    artistId: 'art-vesper',
    year: 2026,
    genre: 'Downtempo',
    artworkUrl: artCobaltReverie,
    songIds: ['song-9', 'song-10'],
    description: 'Deep sub-bass tides paired with wide spatial delay lines and nocturnal vocal-like synth choirs.',
    lossless: true,
  },
  {
    id: 'alb-6',
    title: 'Acoustic Baffle',
    artist: 'Monolith Unit',
    artistId: 'art-monolith',
    year: 2026,
    genre: 'Electronic',
    artworkUrl: artKineticPulse,
    songIds: ['song-11', 'song-12'],
    description: 'High-headroom kinetic rhythms tuned specifically for multi-band parametric equalization and club crossfades.',
    lossless: true,
  },
];

export const INITIAL_SONGS: Song[] = [
  {
    id: 'song-1',
    title: 'Crimson Observatory',
    artist: 'Kairo Vance',
    artistId: 'art-kairo',
    album: 'Observatory Hours',
    albumId: 'alb-1',
    durationSec: 214,
    artworkUrl: artMidnightHorizon,
    genre: 'Synthwave',
    moods: ['Energize', 'Commute'],
    year: 2025,
    lossless: true,
    codecLabel: 'FLAC 24-bit · 96 kHz',
    beatGrid: { bpm: 124, offsetSec: 0.12, confidence: 0.92 },
    synthPatch: {
      rootMidi: 57, // A3
      scaleIntervals: [0, 2, 3, 5, 7, 8, 10],
      progression: [0, 5, 3, 4],
      timbre: 'analog-pluck',
      drumGroove: 'four-on-floor',
    },
    lyricsLrc: `[00:02.00]<00:02.00>Red <00:03.10>horizon <00:04.20>over <00:05.00>concrete <00:06.10>stone
[00:08.00]<00:08.00>Signal <00:09.20>climbing <00:10.40>through <00:11.30>the <00:12.00>indigo <00:13.20>dome
[00:15.00]<00:15.00>Every <00:16.00>frequency <00:17.20>settles <00:18.10>into <00:19.00>focus
[00:21.00]<00:21.00>Hold <00:22.00>the <00:22.80>meridian <00:24.00>until <00:25.10>first <00:26.00>light
[00:29.00]<00:29.00>Static <00:30.20>fades <00:31.20>behind <00:32.30>the <00:33.10>ridge
[00:36.00]<00:36.00>Echoes <00:37.40>carried <00:38.50>on <00:39.20>the <00:40.00>night <00:41.00>wind`,
    playCount: 42,
  },
  {
    id: 'song-2',
    title: 'Twilight Telemetry',
    artist: 'Kairo Vance',
    artistId: 'art-kairo',
    album: 'Observatory Hours',
    albumId: 'alb-1',
    durationSec: 198,
    artworkUrl: artMidnightHorizon,
    genre: 'Synthwave',
    moods: ['Focus', 'Commute'],
    year: 2025,
    lossless: true,
    codecLabel: 'FLAC 24-bit · 96 kHz',
    beatGrid: { bpm: 126, offsetSec: 0.08, confidence: 0.89 },
    synthPatch: {
      rootMidi: 53, // F3
      scaleIntervals: [0, 2, 4, 5, 7, 9, 11],
      progression: [0, 4, 5, 3],
      timbre: 'warm-pad',
      drumGroove: 'four-on-floor',
    },
    lyricsLrc: `[00:02.50]<00:02.50>Distant <00:03.70>beacons <00:04.90>trace <00:05.80>the <00:06.60>valley
[00:09.00]<00:09.00>Warm <00:10.10>analog <00:11.40>drift <00:12.60>in <00:13.40>slow <00:14.20>motion
[00:17.00]<00:17.00>Keep <00:18.00>the <00:18.80>needle <00:19.90>steady <00:21.10>on <00:22.00>zero`,
    playCount: 28,
  },
  {
    id: 'song-3',
    title: 'Fluted Glass',
    artist: 'Soren & The Glass',
    artistId: 'art-soren',
    album: 'Refracted Silence',
    albumId: 'alb-2',
    durationSec: 232,
    artworkUrl: artGlassEchoes,
    genre: 'Ambient Pop',
    moods: ['Relax', 'Focus'],
    year: 2026,
    lossless: true,
    codecLabel: 'ALAC 24-bit · 48 kHz',
    beatGrid: { bpm: 92, offsetSec: 0.25, confidence: 0.84 },
    synthPatch: {
      rootMidi: 60, // C4
      scaleIntervals: [0, 2, 4, 7, 9],
      progression: [0, 3, 4, 1],
      timbre: 'glass-bell',
      drumGroove: 'ambient-pulse',
    },
    lyricsLrc: `[00:03.00]<00:03.00>Silver <00:04.30>light <00:05.40>splits <00:06.50>through <00:07.60>clear <00:08.50>crystal
[00:11.00]<00:11.00>Quiet <00:12.20>resonances <00:13.80>across <00:14.90>cold <00:15.80>slate
[00:19.00]<00:19.00>Breathe <00:20.40>between <00:21.70>the <00:22.60>notes <00:23.90>we <00:24.80>leave <00:25.70>behind`,
    playCount: 35,
  },
  {
    id: 'song-4',
    title: 'Prism Study No. 4',
    artist: 'Soren & The Glass',
    artistId: 'art-soren',
    album: 'Refracted Silence',
    albumId: 'alb-2',
    durationSec: 186,
    artworkUrl: artGlassEchoes,
    genre: 'Ambient Pop',
    moods: ['Focus', 'Relax'],
    year: 2026,
    lossless: true,
    codecLabel: 'ALAC 24-bit · 48 kHz',
    beatGrid: { bpm: 88, offsetSec: 0.1, confidence: 0.72 },
    synthPatch: {
      rootMidi: 62, // D4
      scaleIntervals: [0, 2, 3, 5, 7, 9, 10],
      progression: [0, 4, 2, 5],
      timbre: 'glass-bell',
      drumGroove: 'ambient-pulse',
    },
    lyricsLrc: `[00:02.00]<00:02.00>Parallel <00:03.50>lines <00:04.80>bending <00:06.20>in <00:07.00>still <00:08.00>air
[00:10.50]<00:10.50>Nothing <00:11.80>rushed, <00:13.00>nothing <00:14.20>lost <00:15.40>in <00:16.20>the <00:17.10>frame`,
    playCount: 19,
  },
  {
    id: 'song-5',
    title: 'Rain on Windshield',
    artist: 'Mira Solis',
    artistId: 'art-mira',
    album: 'City Rain & Amber',
    albumId: 'alb-3',
    durationSec: 224,
    artworkUrl: artVelvetNocturne,
    genre: 'Alt R&B',
    moods: ['Relax', 'Commute'],
    year: 2025,
    explicit: true,
    lossless: true,
    codecLabel: 'FLAC 24-bit · 48 kHz',
    beatGrid: { bpm: 78, offsetSec: 0.18, confidence: 0.86 },
    synthPatch: {
      rootMidi: 58, // Bb3
      scaleIntervals: [0, 2, 3, 5, 7, 8, 10],
      progression: [0, 3, 5, 4],
      timbre: 'rhodes-keys',
      drumGroove: 'halftime',
    },
    lyricsLrc: `[00:02.00]<00:02.00>Amber <00:03.20>streetlamps <00:04.50>blur <00:05.60>on <00:06.40>wet <00:07.30>glass
[00:09.50]<00:09.50>Engine <00:10.70>idling <00:12.00>past <00:13.00>the <00:13.80>corner <00:14.90>neon
[00:17.50]<00:17.50>Midnight <00:18.90>feels <00:19.80>gentler <00:21.10>when <00:22.00>the <00:22.80>avenue <00:24.00>empties
[00:26.50]<00:26.50>Let <00:27.40>the <00:28.10>wipers <00:29.20>keep <00:30.20>our <00:31.00>tempo <00:32.00>slow`,
    playCount: 54,
  },
  {
    id: 'song-6',
    title: 'Emerald Avenue',
    artist: 'Mira Solis',
    artistId: 'art-mira',
    album: 'City Rain & Amber',
    albumId: 'alb-3',
    durationSec: 205,
    artworkUrl: artVelvetNocturne,
    genre: 'Alt R&B',
    moods: ['Relax', 'Commute'],
    year: 2025,
    lossless: true,
    codecLabel: 'FLAC 24-bit · 48 kHz',
    beatGrid: { bpm: 82, offsetSec: 0.14, confidence: 0.81 },
    synthPatch: {
      rootMidi: 55, // G3
      scaleIntervals: [0, 3, 5, 7, 10],
      progression: [0, 2, 3, 4],
      timbre: 'rhodes-keys',
      drumGroove: 'halftime',
    },
    lyricsLrc: `[00:03.00]<00:03.00>Green <00:04.00>reflections <00:05.30>sliding <00:06.50>down <00:07.40>the <00:08.20>door
[00:10.50]<00:10.50>Warm <00:11.60>keys <00:12.80>humming <00:14.00>under <00:15.10>distant <00:16.20>rain`,
    playCount: 31,
  },
  {
    id: 'song-7',
    title: 'Golden Crest',
    artist: 'Tala Dunes',
    artistId: 'art-tala',
    album: 'Meridian Sand',
    albumId: 'alb-4',
    durationSec: 245,
    artworkUrl: artSolarDrift,
    genre: 'Organic House',
    moods: ['Focus', 'Energize'],
    year: 2024,
    lossless: false,
    codecLabel: 'AAC 256 kbps',
    beatGrid: { bpm: 118, offsetSec: 0.05, confidence: 0.91 },
    synthPatch: {
      rootMidi: 56, // Ab3
      scaleIntervals: [0, 2, 4, 6, 7, 9, 11],
      progression: [0, 1, 4, 3],
      timbre: 'analog-pluck',
      drumGroove: 'downtempo',
    },
    lyricsLrc: `[00:02.00]<00:02.00>Shadows <00:03.30>carving <00:04.50>curves <00:05.70>in <00:06.50>amber <00:07.60>sand
[00:10.00]<00:10.00>Heat <00:11.10>mirage <00:12.30>turning <00:13.50>slowly <00:14.80>gold`,
    playCount: 23,
  },
  {
    id: 'song-8',
    title: 'Terracotta Noon',
    artist: 'Tala Dunes',
    artistId: 'art-tala',
    album: 'Meridian Sand',
    albumId: 'alb-4',
    durationSec: 210,
    artworkUrl: artSolarDrift,
    genre: 'Organic House',
    moods: ['Relax', 'Focus'],
    year: 2024,
    lossless: false,
    codecLabel: 'AAC 256 kbps',
    beatGrid: { bpm: 116, offsetSec: 0.09, confidence: 0.85 },
    synthPatch: {
      rootMidi: 52, // E3
      scaleIntervals: [0, 1, 4, 5, 7, 8, 10],
      progression: [0, 3, 2, 1],
      timbre: 'warm-pad',
      drumGroove: 'downtempo',
    },
    lyricsLrc: `[00:02.00]<00:02.00>Wind <00:03.00>across <00:04.10>an <00:04.90>open <00:05.90>ridge
[00:08.50]<00:08.50>Sunlit <00:09.70>quiet <00:11.00>stretching <00:12.30>to <00:13.10>the <00:14.00>rim`,
    playCount: 16,
  },
  {
    id: 'song-9',
    title: 'Bioluminescent',
    artist: 'Vesper Tide',
    artistId: 'art-vesper',
    album: 'Basalt & Tide',
    albumId: 'alb-5',
    durationSec: 256,
    artworkUrl: artCobaltReverie,
    genre: 'Downtempo',
    moods: ['Relax', 'Focus'],
    year: 2026,
    lossless: true,
    codecLabel: 'FLAC 24-bit · 96 kHz',
    beatGrid: { bpm: 64, offsetSec: 0.22, confidence: 0.88 },
    synthPatch: {
      rootMidi: 50, // D3
      scaleIntervals: [0, 2, 3, 5, 7, 8, 10],
      progression: [0, 5, 6, 4],
      timbre: 'sub-pulse',
      drumGroove: 'downtempo',
    },
    lyricsLrc: `[00:02.50]<00:02.50>Cobalt <00:03.80>foam <00:04.90>over <00:06.00>black <00:07.10>basalt
[00:09.50]<00:09.50>Moonlight <00:10.90>pulling <00:12.10>every <00:13.20>wave <00:14.40>inward
[00:17.00]<00:17.00>Deep <00:18.20>water <00:19.40>glowing <00:20.70>in <00:21.50>the <00:22.40>dark`,
    playCount: 47,
  },
  {
    id: 'song-10',
    title: 'Sea Fog Nocturne',
    artist: 'Vesper Tide',
    artistId: 'art-vesper',
    album: 'Basalt & Tide',
    albumId: 'alb-5',
    durationSec: 229,
    artworkUrl: artCobaltReverie,
    genre: 'Downtempo',
    moods: ['Relax'],
    year: 2026,
    lossless: true,
    codecLabel: 'FLAC 24-bit · 96 kHz',
    beatGrid: { bpm: 96, offsetSec: 0.16, confidence: 0.78 },
    synthPatch: {
      rootMidi: 48, // C3
      scaleIntervals: [0, 2, 3, 5, 7, 10],
      progression: [0, 3, 4, 2],
      timbre: 'warm-pad',
      drumGroove: 'ambient-pulse',
    },
    lyricsLrc: `[00:02.00]<00:02.00>Mist <00:03.10>hanging <00:04.30>low <00:05.40>above <00:06.60>the <00:07.50>cove
[00:10.00]<00:10.00>Slow <00:11.20>currents <00:12.60>circling <00:14.00>the <00:15.00>shore`,
    playCount: 21,
  },
  {
    id: 'song-11',
    title: 'Tungsten Baffle',
    artist: 'Monolith Unit',
    artistId: 'art-monolith',
    album: 'Acoustic Baffle',
    albumId: 'alb-6',
    durationSec: 202,
    artworkUrl: artKineticPulse,
    genre: 'Electronic',
    moods: ['Workout', 'Energize'],
    year: 2026,
    lossless: true,
    codecLabel: 'FLAC 24-bit · 192 kHz',
    beatGrid: { bpm: 128, offsetSec: 0.04, confidence: 0.96 },
    synthPatch: {
      rootMidi: 45, // A2
      scaleIntervals: [0, 2, 3, 5, 7, 8, 10],
      progression: [0, 0, 3, 5],
      timbre: 'kinetic-lead',
      drumGroove: 'breakbeat',
    },
    lyricsLrc: `[00:01.50]<00:01.50>Brushed <00:02.40>steel <00:03.30>locked <00:04.20>to <00:05.00>one <00:05.80>twenty <00:06.70>eight
[00:08.50]<00:08.50>Sharp <00:09.50>beam <00:10.40>cutting <00:11.50>across <00:12.60>the <00:13.40>room
[00:15.50]<00:15.50>Sub <00:16.40>pressure <00:17.50>clean <00:18.50>from <00:19.40>wall <00:20.30>to <00:21.20>wall`,
    playCount: 61,
  },
  {
    id: 'song-12',
    title: 'Phase Lock 130',
    artist: 'Monolith Unit',
    artistId: 'art-monolith',
    album: 'Acoustic Baffle',
    albumId: 'alb-6',
    durationSec: 194,
    artworkUrl: artKineticPulse,
    genre: 'Electronic',
    moods: ['Workout', 'Energize', 'Commute'],
    year: 2026,
    lossless: true,
    codecLabel: 'FLAC 24-bit · 192 kHz',
    beatGrid: { bpm: 130, offsetSec: 0.03, confidence: 0.94 },
    synthPatch: {
      rootMidi: 47, // B2
      scaleIntervals: [0, 1, 3, 5, 7, 8, 10],
      progression: [0, 2, 4, 1],
      timbre: 'kinetic-lead',
      drumGroove: 'four-on-floor',
    },
    lyricsLrc: `[00:02.00]<00:02.00>Transient <00:03.20>snap <00:04.10>in <00:04.90>the <00:05.70>control <00:06.80>bay
[00:09.00]<00:09.00>Every <00:10.00>transient <00:11.20>aligned <00:12.40>for <00:13.30>the <00:14.20>blend`,
    playCount: 39,
  },
];

export const INITIAL_PLAYLISTS: Playlist[] = [
  {
    id: 'pl-midnight-glass',
    title: 'Midnight Glass',
    subtitle: 'Curated nocturnal synths & lossless R&B',
    artworkUrl: artMidnightHorizon,
    songIds: ['song-1', 'song-5', 'song-9', 'song-3'],
    pinned: true,
    updatedAt: Date.now() - 86400_000 * 2,
  },
  {
    id: 'pl-dj-warm-to-peak',
    title: 'Auto-DJ Tempo Arc',
    subtitle: 'Beat-matched 118–130 BPM progression',
    artworkUrl: artKineticPulse,
    songIds: ['song-7', 'song-1', 'song-2', 'song-11', 'song-12'],
    pinned: true,
    updatedAt: Date.now() - 86400_000,
  },
  {
    id: 'pl-focus-refraction',
    title: 'Refracted Focus',
    subtitle: 'Ambient prisms & desert minimalism',
    artworkUrl: artGlassEchoes,
    songIds: ['song-3', 'song-4', 'song-8', 'song-10'],
    pinned: false,
    updatedAt: Date.now() - 86400_000 * 5,
  },
];

export interface RadioStation {
  id: string;
  title: string;
  subtitle: string;
  artworkUrl: string;
  seedSongIds: string[];
}

export const RADIO_STATIONS: RadioStation[] = [
  {
    id: 'rad-nocturne',
    title: 'Convx Nocturne Radio',
    subtitle: 'Late-night R&B, downtempo & analog synths',
    artworkUrl: artVelvetNocturne,
    seedSongIds: ['song-5', 'song-6', 'song-9', 'song-1'],
  },
  {
    id: 'rad-kinetic',
    title: 'Kinetic Pulse Radio',
    subtitle: 'Tempo-locked club & electronic sessions',
    artworkUrl: artKineticPulse,
    seedSongIds: ['song-11', 'song-12', 'song-1', 'song-2', 'song-7'],
  },
  {
    id: 'rad-prism',
    title: 'Ambient Prism Radio',
    subtitle: 'Spacious acoustics for deep work',
    artworkUrl: artGlassEchoes,
    seedSongIds: ['song-3', 'song-4', 'song-8', 'song-10'],
  },
  {
    id: 'rad-coastal',
    title: 'Cobalt Coast Radio',
    subtitle: 'Oceanic tides & desert horizons',
    artworkUrl: artCobaltReverie,
    seedSongIds: ['song-9', 'song-10', 'song-7', 'song-8'],
  },
];
