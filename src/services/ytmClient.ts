import { ARTWORK_ASSETS } from '../data/catalog';
import { Song } from '../types/music';

export interface YtmApiTrack {
  id: string;
  videoId: string;
  title: string;
  artist: string;
  artistId: string;
  album: string;
  albumId: string;
  durationSec: number;
  artworkUrl: string;
  explicit?: boolean;
  source: 'ytm';
}

export interface YtmCardItem {
  type: 'song' | 'album' | 'playlist' | 'artist';
  id: string;
  browseId?: string;
  videoId?: string;
  title: string;
  subtitle: string;
  artworkUrl: string;
  durationSec?: number;
  artist?: string;
  artistId?: string;
}

export interface YtmSection {
  title: string;
  items: YtmCardItem[];
}

export interface YtmHomeResponse {
  sections: YtmSection[];
  quickPicks: YtmApiTrack[];
}

export interface YtmExploreResponse {
  trending: YtmApiTrack[];
  newReleases: YtmCardItem[];
  playlists: YtmCardItem[];
  moods: string[];
}

export interface YtmSearchResponse {
  songs: YtmApiTrack[];
  albums: YtmCardItem[];
  artists: YtmCardItem[];
  playlists: YtmCardItem[];
}

export function ytmTrackToSong(track: YtmApiTrack): Song {
  // Deterministic BPM estimate for Auto-DJ compatibility across online tracks
  let hash = 0;
  for (let i = 0; i < track.videoId.length; i++) {
    hash = (hash * 31 + track.videoId.charCodeAt(i)) | 0;
  }
  const bpm = 92 + (Math.abs(hash) % 42);

  return {
    id: track.id || `ytm-${track.videoId}`,
    videoId: track.videoId,
    source: 'ytm',
    title: track.title,
    artist: track.artist,
    artistId: track.artistId,
    album: track.album || 'YouTube Music',
    albumId: track.albumId,
    durationSec: track.durationSec > 0 ? track.durationSec : 200,
    artworkUrl: track.artworkUrl || ARTWORK_ASSETS.midnightHorizon,
    genre: 'YouTube Music',
    moods: ['All'],
    year: new Date().getFullYear(),
    explicit: track.explicit,
    lossless: false,
    codecLabel: 'YouTube Music · Hi-Quality Audio',
    beatGrid: { bpm, offsetSec: 0, confidence: 0.85 },
  };
}

export function ytmCardToSong(item: YtmCardItem): Song {
  const vid = item.videoId || item.id;
  return ytmTrackToSong({
    id: `ytm-${vid}`,
    videoId: vid,
    title: item.title,
    artist: item.artist || item.subtitle || 'YouTube Music',
    artistId: item.artistId || `ytm-art-${vid}`,
    album: 'YouTube Music',
    albumId: `ytm-alb-${vid}`,
    durationSec: item.durationSec || 200,
    artworkUrl: item.artworkUrl,
    source: 'ytm',
  });
}

export async function fetchYtmHome(): Promise<YtmHomeResponse> {
  const res = await fetch('/api/ytm/home');
  if (!res.ok) throw new Error('Failed to load YouTube Music home');
  return res.json();
}

export async function fetchYtmExplore(): Promise<YtmExploreResponse> {
  const res = await fetch('/api/ytm/explore');
  if (!res.ok) throw new Error('Failed to load YouTube Music explore');
  return res.json();
}

export async function searchYtmCatalog(
  query: string,
  scope: 'all' | 'songs' | 'albums' | 'artists' | 'playlists' = 'all',
): Promise<YtmSearchResponse> {
  const params = new URLSearchParams({ q: query, scope });
  const res = await fetch(`/api/ytm/search?${params.toString()}`);
  if (!res.ok) throw new Error('YouTube Music search failed');
  return res.json();
}

export async function fetchYtmSuggestions(query: string): Promise<string[]> {
  if (!query.trim()) return [];
  const params = new URLSearchParams({ q: query });
  const res = await fetch(`/api/ytm/suggest?${params.toString()}`);
  if (!res.ok) return [];
  const data = (await res.json()) as { suggestions?: string[] };
  return data.suggestions || [];
}

export async function fetchYtmAlbum(id: string): Promise<{
  id: string;
  title: string;
  subtitle: string;
  description: string;
  artworkUrl: string;
  tracks: YtmApiTrack[];
}> {
  const res = await fetch(`/api/ytm/album/${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error('Failed to load album');
  return res.json();
}

export async function fetchYtmArtist(id: string): Promise<{
  id: string;
  name: string;
  subscribers: string;
  bio: string;
  artworkUrl: string;
  topSongs: YtmApiTrack[];
  albums: YtmCardItem[];
}> {
  const res = await fetch(`/api/ytm/artist/${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error('Failed to load artist');
  return res.json();
}

export async function fetchYtmPlaylist(id: string): Promise<{
  id: string;
  title: string;
  subtitle: string;
  artworkUrl: string;
  tracks: YtmApiTrack[];
}> {
  const res = await fetch(`/api/ytm/playlist/${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error('Failed to load playlist');
  return res.json();
}

export async function fetchYtmUpNext(videoId: string): Promise<YtmApiTrack[]> {
  const res = await fetch(`/api/ytm/upnext/${encodeURIComponent(videoId)}`);
  if (!res.ok) return [];
  const data = (await res.json()) as { tracks?: YtmApiTrack[] };
  return data.tracks || [];
}

export async function fetchSyncedLyrics(song: Song): Promise<{
  syncedLyrics: string | null;
  plainLyrics: string | null;
  source: string;
}> {
  const params = new URLSearchParams({
    title: song.title,
    artist: song.artist,
    duration: String(Math.round(song.durationSec || 0)),
  });
  if (song.videoId) params.set('videoId', song.videoId);
  const res = await fetch(`/api/lyrics?${params.toString()}`);
  if (!res.ok) return { syncedLyrics: null, plainLyrics: null, source: 'none' };
  return res.json();
}

export function prepareUpcomingTracks(songs: Song[]): void {
  const targets = songs
    .filter((s) => Boolean(s.videoId))
    .slice(0, 2)
    .map((s) => ({
      videoId: s.videoId,
      title: s.title,
      artist: s.artist,
      durationSec: s.durationSec,
    }));
  if (targets.length === 0) return;
  fetch('/api/music/prepare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tracks: targets }),
  }).catch(() => {});
}

export async function fetchResolvedMusicVideo(song: Song): Promise<{
  videoId: string;
  title: string;
  isMusicVideo: boolean;
}> {
  const params = new URLSearchParams({
    title: song.title,
    artist: song.artist,
  });
  if (song.videoId) params.set('videoId', song.videoId);
  const res = await fetch(`/api/video/resolve?${params.toString()}`);
  if (!res.ok) {
    return { videoId: song.videoId || '', title: song.title, isMusicVideo: false };
  }
  return res.json();
}

export interface RawImportedTrack {
  index: number;
  title: string;
  artist: string;
  album?: string;
  durationSec?: number;
  artworkUrl?: string;
  videoId?: string;
  matchedTrack?: YtmApiTrack;
}

export interface ExtractedPlaylistResponse {
  sourcePlatform: string;
  sourceUrl: string;
  title: string;
  subtitle: string;
  artworkUrl: string;
  totalFound: number;
  tracks: RawImportedTrack[];
}

export interface BatchMatchItem {
  index: number;
  matched: boolean;
  track?: YtmApiTrack;
  strategy?: string;
}

export async function extractPlaylistFromLink(url: string): Promise<ExtractedPlaylistResponse> {
  const res = await fetch('/api/playlist/extract', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  const data = (await res.json()) as ExtractedPlaylistResponse & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'No se pudo leer la playlist del enlace.');
  }
  return data;
}

export async function matchPlaylistTracksBatch(tracks: RawImportedTrack[]): Promise<BatchMatchItem[]> {
  const res = await fetch('/api/playlist/match-batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tracks }),
  });
  const data = (await res.json()) as { results?: BatchMatchItem[]; error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Error buscando canciones.');
  }
  return data.results || [];
}

