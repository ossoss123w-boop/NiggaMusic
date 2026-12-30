import { ARTWORK_ASSETS } from '../data/catalog';
import { apiUrl } from '../lib/api-url';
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

async function parseJsonOrThrow<T>(res: Response, fallbackMsg: string): Promise<T> {
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/json')) {
    throw new Error('El servidor backend de música (/api) no está disponible en este dominio.');
  }
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data?.error || fallbackMsg);
  }
  return data;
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
  const res = await fetch(apiUrl('/api/ytm/home'));
  return parseJsonOrThrow<YtmHomeResponse>(res, 'Failed to load YouTube Music home');
}

export async function fetchYtmExplore(): Promise<YtmExploreResponse> {
  const res = await fetch(apiUrl('/api/ytm/explore'));
  return parseJsonOrThrow<YtmExploreResponse>(res, 'Failed to load YouTube Music explore');
}

const CLIENT_SEARCH_CACHE_TTL_MS = 3 * 60 * 1000;
const clientSearchCache = new Map<string, { data: YtmSearchResponse; at: number }>();
const inFlightSearches = new Map<string, Promise<YtmSearchResponse>>();
const clientSuggestCache = new Map<string, { data: string[]; at: number }>();

function combineSignals(external?: AbortSignal, timeoutMs = 11000): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Tiempo de espera agotado')), timeoutMs);
  const onAbort = () => controller.abort(external?.reason);
  if (external) {
    if (external.aborted) controller.abort(external.reason);
    else external.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      external?.removeEventListener('abort', onAbort);
    },
  };
}

export async function searchYtmCatalog(
  query: string,
  scope: 'all' | 'songs' | 'albums' | 'artists' | 'playlists' = 'all',
  externalSignal?: AbortSignal,
): Promise<YtmSearchResponse> {
  const normalized = query.trim();
  if (!normalized) return { songs: [], albums: [], artists: [], playlists: [] };

  const cacheKey = `${scope}::${normalized.toLowerCase()}`;
  const cached = clientSearchCache.get(cacheKey);
  if (cached && Date.now() - cached.at < CLIENT_SEARCH_CACHE_TTL_MS) {
    return cached.data;
  }

  const inflight = inFlightSearches.get(cacheKey);
  if (inflight && !externalSignal) {
    return inflight;
  }

  const params = new URLSearchParams({ q: normalized, scope });
  const { signal, cleanup } = combineSignals(externalSignal, 11000);
  const work = (async (): Promise<YtmSearchResponse> => {
    try {
      const res = await fetch(apiUrl(`/api/ytm/search?${params.toString()}`), { signal });
      const data = await parseJsonOrThrow<YtmSearchResponse>(res, 'YouTube Music search failed');
      if (data.songs.length > 0 || data.albums.length > 0 || data.artists.length > 0 || data.playlists.length > 0) {
        clientSearchCache.set(cacheKey, { data, at: Date.now() });
        if (clientSearchCache.size > 60) {
          const firstKey = clientSearchCache.keys().next().value;
          if (firstKey) clientSearchCache.delete(firstKey);
        }
      }
      return data;
    } finally {
      cleanup();
      if (!externalSignal) {
        inFlightSearches.delete(cacheKey);
      }
    }
  })();

  if (!externalSignal) {
    inFlightSearches.set(cacheKey, work);
  }
  return work;
}

export async function fetchYtmSuggestions(query: string, externalSignal?: AbortSignal): Promise<string[]> {
  const normalized = query.trim();
  if (!normalized) return [];

  const cacheKey = normalized.toLowerCase();
  const cached = clientSuggestCache.get(cacheKey);
  if (cached && Date.now() - cached.at < CLIENT_SEARCH_CACHE_TTL_MS) {
    return cached.data;
  }

  const params = new URLSearchParams({ q: normalized });
  const { signal, cleanup } = combineSignals(externalSignal, 5000);
  try {
    const res = await fetch(apiUrl(`/api/ytm/suggest?${params.toString()}`), { signal });
    if (!res.ok) return [];
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) return [];
    const data = (await res.json()) as { suggestions?: string[] };
    const list = data.suggestions || [];
    if (list.length > 0) {
      clientSuggestCache.set(cacheKey, { data: list, at: Date.now() });
      if (clientSuggestCache.size > 60) {
        const firstKey = clientSuggestCache.keys().next().value;
        if (firstKey) clientSuggestCache.delete(firstKey);
      }
    }
    return list;
  } catch {
    return [];
  } finally {
    cleanup();
  }
}

export async function fetchYtmAlbum(id: string): Promise<{
  id: string;
  title: string;
  subtitle: string;
  description: string;
  artworkUrl: string;
  tracks: YtmApiTrack[];
}> {
  const res = await fetch(apiUrl(`/api/ytm/album/${encodeURIComponent(id)}`));
  return parseJsonOrThrow(res, 'Failed to load album');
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
  const res = await fetch(apiUrl(`/api/ytm/artist/${encodeURIComponent(id)}`));
  return parseJsonOrThrow(res, 'Failed to load artist');
}

export async function fetchYtmPlaylist(id: string): Promise<{
  id: string;
  title: string;
  subtitle: string;
  artworkUrl: string;
  tracks: YtmApiTrack[];
}> {
  const res = await fetch(apiUrl(`/api/ytm/playlist/${encodeURIComponent(id)}`));
  return parseJsonOrThrow(res, 'Failed to load playlist');
}

export async function fetchYtmUpNext(videoId: string): Promise<YtmApiTrack[]> {
  const res = await fetch(apiUrl(`/api/ytm/upnext/${encodeURIComponent(videoId)}`));
  if (!res.ok) return [];
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/json')) return [];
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
  const res = await fetch(apiUrl(`/api/lyrics?${params.toString()}`));
  if (!res.ok) return { syncedLyrics: null, plainLyrics: null, source: 'none' };
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/json')) return { syncedLyrics: null, plainLyrics: null, source: 'none' };
  return res.json();
}

export async function prepareUpcomingTracks(songs: Song[]): Promise<void> {
  const targets = songs
    .filter((s) => Boolean(s.videoId))
    .slice(0, 3)
    .map((s) => ({
      videoId: s.videoId,
      title: s.title,
      artist: s.artist,
      durationSec: s.durationSec,
    }));
  if (targets.length === 0) return;
  try {
    await fetch(apiUrl('/api/music/prepare'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tracks: targets }),
    });
  } catch {
    // ignore background prepare failures
  }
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
  const res = await fetch(apiUrl(`/api/video/resolve?${params.toString()}`));
  if (!res.ok) {
    return { videoId: song.videoId || '', title: song.title, isMusicVideo: false };
  }
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/json')) {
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
  const res = await fetch(apiUrl('/api/playlist/extract'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  return parseJsonOrThrow<ExtractedPlaylistResponse>(res, 'No se pudo leer la playlist del enlace.');
}

export async function matchPlaylistTracksBatch(tracks: RawImportedTrack[]): Promise<BatchMatchItem[]> {
  const res = await fetch(apiUrl('/api/playlist/match-batch'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tracks }),
  });
  const data = await parseJsonOrThrow<{ results?: BatchMatchItem[] }>(res, 'Error buscando canciones.');
  return data.results || [];
}
