import dns from 'node:dns/promises';
import net from 'node:net';
import { getYt, getYtmAlbum, getYtmPlaylist, upgradeThumb, type YtmTrack } from './musicProvider.ts';

export interface RawImportedTrack {
  index: number;
  title: string;
  artist: string;
  album?: string;
  durationSec?: number;
  artworkUrl?: string;
  videoId?: string;
  matchedTrack?: YtmTrack;
}

export interface ExtractedPlaylistResult {
  sourcePlatform: string;
  sourceUrl: string;
  title: string;
  subtitle: string;
  artworkUrl: string;
  totalFound: number;
  tracks: RawImportedTrack[];
}

export interface BatchMatchResult {
  index: number;
  matched: boolean;
  track?: YtmTrack;
  strategy?: string;
}

const MAX_PLAYLIST_TRACKS = 1000;
const FETCH_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9,es;q=0.8',
};

let scClientIdMemo: { id: string; fetchedAt: number } | null = null;

// ---------- SSRF & URL Validation ----------

function isPrivateOrBlockedIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '');
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(clean)) {
    const lower = clean.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) return true;
    return false;
  }
  return true;
}

async function assertSafeExternalUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('El enlace no tiene un formato de URL válido.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Solo se permiten enlaces http:// o https://');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    throw new Error('Dirección de red no permitida.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) {
      throw new Error('Dirección IP privada o reservada no permitida.');
    }
    return parsed;
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (!records.length || records.some((r) => isPrivateOrBlockedIp(r.address))) {
      throw new Error('El dominio apunta a una dirección privada no permitida.');
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('no permitida')) throw err;
    throw new Error('No se pudo resolver el dominio del enlace.');
  }

  return parsed;
}

async function safeFetch(
  rawUrl: string,
  options: RequestInit = {},
  maxRedirects = 4,
): Promise<{ response: Response; finalUrl: string }> {
  let currentUrl = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const safeUrl = await assertSafeExternalUrl(currentUrl);
    const res = await fetch(safeUrl.toString(), {
      ...options,
      redirect: 'manual',
      signal: options.signal ?? AbortSignal.timeout(12000),
      headers: {
        ...FETCH_HEADERS,
        ...(options.headers || {}),
      },
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) return { response: res, finalUrl: safeUrl.toString() };
      currentUrl = new URL(loc, safeUrl).toString();
      continue;
    }

    return { response: res, finalUrl: safeUrl.toString() };
  }
  throw new Error('Demasiadas redirecciones al abrir el enlace.');
}

function normalizeUserUrlInput(raw: string): string {
  const trimmed = raw.trim();
  if (/^spotify:(playlist|album):([a-zA-Z0-9]+)$/i.test(trimmed)) {
    const m = /^spotify:(playlist|album):([a-zA-Z0-9]+)$/i.exec(trimmed)!;
    return `https://open.spotify.com/${m[1].toLowerCase()}/${m[2]}`;
  }
  return trimmed;
}

// ---------- Helpers ----------

function cleanTrackTitle(s: string): string {
  return s
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\b(official\s*(music\s*)?video|official\s*audio|lyric\s*video|lyrics|visualizer|hd|4k|remastered|explicit)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeMatchText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\b(feat\.?|ft\.?|official|video|audio|lyric|lyrics|hd|4k|visualizer|explicit|topic)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenContainment(haystack: string, needle: string): number {
  const th = new Set(normalizeMatchText(haystack).split(' ').filter(Boolean));
  const tn = new Set(normalizeMatchText(needle).split(' ').filter(Boolean));
  if (th.size === 0 || tn.size === 0) return 0;
  let hit = 0;
  for (const w of tn) {
    if (th.has(w)) hit++;
  }
  return hit / tn.size;
}

const PENALIZED_MODIFIERS = [
  'nightcore',
  'sped up',
  'slowed',
  'reverb',
  '8d',
  'karaoke',
  'instrumental',
  'bootleg',
  'mashup',
  'chipmunk',
];

function hasUnwantedModifier(candidateTitle: string, targetTitle: string): boolean {
  const c = candidateTitle.toLowerCase();
  const t = targetTitle.toLowerCase();
  return PENALIZED_MODIFIERS.some((m) => c.includes(m) && !t.includes(m));
}

function isValidVideoId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{11}$/.test(id);
}

function textOf(val: unknown): string {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && val !== null) {
    if ('toString' in val && typeof (val as { toString: () => string }).toString === 'function') {
      const str = (val as { toString: () => string }).toString();
      if (str && str !== '[object Object]') return str;
    }
    if ('text' in val && typeof (val as { text?: unknown }).text === 'string') {
      return (val as { text: string }).text;
    }
  }
  return '';
}

function parseIsoDuration(iso?: string): number | undefined {
  if (!iso || typeof iso !== 'string') return undefined;
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(iso.trim());
  if (!m) return undefined;
  const sec = Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
  return sec > 0 ? sec : undefined;
}

// ---------- Spotify Extractor (100% paginated via Pathfinder + Embed fallback) ----------

const SPOTIFY_FETCH_PLAYLIST_HASH = '19ff1327c29e99c208c86d7a9d8f1929cfdf3d3202a0ff4253c821f1901aa94d';

async function extractSpotifyPlaylist(url: URL): Promise<ExtractedPlaylistResult> {
  const cleanPath = url.pathname.replace(/^\/intl-[a-z-]+/i, '');
  const m = /^\/(playlist|album)\/([a-zA-Z0-9]+)/.exec(cleanPath);
  if (!m) {
    throw new Error('Enlace de Spotify no compatible. Usa un enlace de playlist o álbum de Spotify.');
  }

  const kind = m[1].toLowerCase() as 'playlist' | 'album';
  const id = m[2];
  const embedUrl = `https://open.spotify.com/embed/${kind}/${id}`;
  const { response: embedRes } = await safeFetch(embedUrl);
  if (!embedRes.ok) {
    throw new Error('No se pudo leer la playlist de Spotify. Asegúrate de que sea pública.');
  }

  const html = await embedRes.text();
  const nextMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!nextMatch) {
    throw new Error('No se encontraron datos de canciones en el enlace de Spotify.');
  }

  const nextJson = JSON.parse(nextMatch[1]) as {
    props?: {
      pageProps?: {
        state?: {
          data?: {
            entity?: {
              name?: string;
              subtitle?: string;
              coverArt?: { sources?: Array<{ url?: string }> };
              trackList?: Array<{
                title?: string;
                subtitle?: string;
                duration?: number;
              }>;
            };
          };
          settings?: {
            session?: {
              accessToken?: string;
            };
          };
        };
      };
    };
  };

  const entity = nextJson?.props?.pageProps?.state?.data?.entity;
  const anonToken = nextJson?.props?.pageProps?.state?.settings?.session?.accessToken;

  let title = entity?.name || 'Spotify Playlist';
  let subtitle = entity?.subtitle ? `Spotify · ${entity.subtitle}` : 'Importada desde Spotify';
  let artworkUrl = entity?.coverArt?.sources?.[0]?.url || '';
  const tracks: RawImportedTrack[] = [];

  // Paginate full Spotify playlist via Pathfinder so 130+ / 500+ track playlists transport completely
  if (kind === 'playlist' && anonToken) {
    try {
      let offset = 0;
      let totalCount = Infinity;
      const limit = 100;

      while (offset < totalCount && tracks.length < MAX_PLAYLIST_TRACKS) {
        const variables = encodeURIComponent(
          JSON.stringify({
            uri: `spotify:playlist:${id}`,
            offset,
            limit,
            enableWatchFeedEntrypoint: false,
          }),
        );
        const extensions = encodeURIComponent(
          JSON.stringify({
            persistedQuery: { version: 1, sha256Hash: SPOTIFY_FETCH_PLAYLIST_HASH },
          }),
        );
        const pfUrl = `https://api-partner.spotify.com/pathfinder/v1/query?operationName=fetchPlaylist&variables=${variables}&extensions=${extensions}`;
        const pfRes = await fetch(pfUrl, {
          signal: AbortSignal.timeout(12000),
          headers: {
            ...FETCH_HEADERS,
            Authorization: `Bearer ${anonToken}`,
            'app-platform': 'WebPlayer',
          },
        });
        if (!pfRes.ok) break;

        const pfJson = (await pfRes.json()) as {
          data?: {
            playlistV2?: {
              name?: string;
              ownerV2?: { data?: { name?: string } };
              images?: { items?: Array<{ sources?: Array<{ url?: string }> }> };
              content?: {
                totalCount?: number;
                items?: Array<{
                  itemV2?: {
                    data?: {
                      __typename?: string;
                      name?: string;
                      trackDuration?: { totalMilliseconds?: number };
                      duration?: { totalMilliseconds?: number };
                      artists?: { items?: Array<{ profile?: { name?: string } }> };
                      albumOfTrack?: {
                        name?: string;
                        artists?: { items?: Array<{ profile?: { name?: string } }> };
                        coverArt?: { sources?: Array<{ url?: string }> };
                      };
                    };
                  };
                }>;
              };
            };
          };
        };

        const pv2 = pfJson?.data?.playlistV2;
        if (offset === 0 && pv2) {
          if (pv2.name) title = pv2.name;
          const owner = pv2.ownerV2?.data?.name;
          if (owner) subtitle = `Spotify · ${owner}`;
          const cover = pv2.images?.items?.[0]?.sources?.[0]?.url;
          if (cover) artworkUrl = cover;
        }

        const content = pv2?.content;
        if (!content || !Array.isArray(content.items) || content.items.length === 0) break;
        if (typeof content.totalCount === 'number') {
          totalCount = content.totalCount;
        }

        for (const row of content.items) {
          const tData = row?.itemV2?.data;
          if (!tData || (tData.__typename && tData.__typename !== 'Track')) continue;
          const tTitle = (tData.name || '').trim();
          if (!tTitle) continue;
          const artistItems = tData.artists?.items || tData.albumOfTrack?.artists?.items || [];
          const artist = artistItems
            .map((a) => a?.profile?.name)
            .filter(Boolean)
            .join(', ');
          const ms = tData.trackDuration?.totalMilliseconds ?? tData.duration?.totalMilliseconds ?? 0;
          const cover = tData.albumOfTrack?.coverArt?.sources?.[0]?.url || artworkUrl;

          tracks.push({
            index: tracks.length,
            title: tTitle,
            artist: artist || 'Unknown Artist',
            album: tData.albumOfTrack?.name || title,
            durationSec: ms > 0 ? Math.round(ms / 1000) : undefined,
            artworkUrl: cover,
          });
        }

        offset += content.items.length;
        if (content.items.length < limit && offset >= totalCount) break;
      }
    } catch {
      // fallback to embed trackList below if needed
    }
  }

  // Fallback to embed trackList (works for albums and <=100 playlists even if pathfinder fails)
  if (tracks.length === 0 && Array.isArray(entity?.trackList)) {
    for (const item of entity.trackList) {
      const tTitle = (item.title || '').trim();
      if (!tTitle) continue;
      tracks.push({
        index: tracks.length,
        title: tTitle,
        artist: (item.subtitle || '').replace(/\u00a0/g, ' ').trim() || 'Unknown Artist',
        album: title,
        durationSec: item.duration && item.duration > 0 ? Math.round(item.duration / 1000) : undefined,
        artworkUrl,
      });
    }
  }

  if (tracks.length === 0) {
    throw new Error('La playlist de Spotify está vacía o es privada.');
  }

  return {
    sourcePlatform: 'Spotify',
    sourceUrl: url.toString(),
    title,
    subtitle,
    artworkUrl: artworkUrl || '',
    totalFound: tracks.length,
    tracks: tracks.slice(0, MAX_PLAYLIST_TRACKS),
  };
}

// ---------- YouTube & YouTube Music Extractor (with full continuation) ----------

async function extractYouTubePlaylist(url: URL): Promise<ExtractedPlaylistResult> {
  let listId = url.searchParams.get('list') || '';
  if (!listId) {
    const m = /\/(playlist|browse)\/([a-zA-Z0-9_-]+)/.exec(url.pathname);
    if (m) listId = m[2];
  }
  if (!listId) {
    throw new Error('No se encontró un ID de playlist válido en el enlace de YouTube.');
  }

  // Album browse ID on YouTube Music
  if (listId.startsWith('MPRE')) {
    const alb = await getYtmAlbum(listId);
    const tracks: RawImportedTrack[] = alb.tracks.map((t, idx) => ({
      index: idx,
      title: t.title,
      artist: t.artist,
      album: t.album,
      durationSec: t.durationSec,
      artworkUrl: t.artworkUrl,
      videoId: t.videoId,
      matchedTrack: t,
    }));
    return {
      sourcePlatform: 'YouTube Music',
      sourceUrl: url.toString(),
      title: alb.title,
      subtitle: alb.subtitle || 'Álbum de YouTube Music',
      artworkUrl: alb.artworkUrl,
      totalFound: tracks.length,
      tracks,
    };
  }

  // Try standard YouTube Playlist API first (supports full continuation beyond 100 tracks!)
  try {
    const yt = await getYt();
    const ytListId = listId.startsWith('VL') ? listId.slice(2) : listId;
    let pl = await yt.getPlaylist(ytListId);
    const rawItems: unknown[] = [...(pl.items || [])];
    let guard = 0;
    while (pl.has_continuation && rawItems.length < MAX_PLAYLIST_TRACKS && guard < 15) {
      guard++;
      pl = await pl.getContinuation();
      if (pl.items?.length) rawItems.push(...pl.items);
      else break;
    }

    const title = pl.info?.title || 'YouTube Playlist';
    const subtitle = pl.info?.author?.name ? `YouTube · ${pl.info.author.name}` : 'Importada desde YouTube';
    const tracks: RawImportedTrack[] = [];
    const seenIds = new Set<string>();

    for (const raw of rawItems) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      const vid = String(item.id || item.content_id || item.video_id || '');
      if (!isValidVideoId(vid) || seenIds.has(vid)) continue;
      seenIds.add(vid);

      const meta = item.metadata as {
        title?: unknown;
        metadata?: {
          metadata_rows?: Array<{ metadata_parts?: Array<{ text?: unknown }> }>;
        };
      } | undefined;

      const tTitle =
        textOf(item.title) ||
        textOf(meta?.title) ||
        'Untitled Track';

      const authorObj = item.author as { name?: string; channel_id?: string } | undefined;
      const rowArtist = textOf(meta?.metadata?.metadata_rows?.[0]?.metadata_parts?.[0]?.text);
      const tArtist = (authorObj?.name || rowArtist || 'YouTube').replace(/\s*-\s*Topic$/i, '').trim();

      const durObj = item.duration as { seconds?: number } | undefined;
      const durationSec = typeof durObj?.seconds === 'number' && durObj.seconds > 0 ? Math.round(durObj.seconds) : 200;

      const thumbs = (item.thumbnails ||
        (item.content_image as { image?: Array<{ url?: string }> } | undefined)?.image) as
        | Array<{ url?: string }>
        | undefined;
      const thumbUrl =
        upgradeThumb(thumbs?.[0]?.url, 544) || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;

      const ytmTrack: YtmTrack = {
        id: `ytm-${vid}`,
        videoId: vid,
        title: tTitle,
        artist: tArtist,
        artistId: authorObj?.channel_id || `ytm-art-${vid}`,
        album: title,
        albumId: `ytm-alb-${vid}`,
        durationSec,
        artworkUrl: thumbUrl,
        source: 'ytm',
      };

      tracks.push({
        index: tracks.length,
        title: tTitle,
        artist: tArtist,
        album: title,
        durationSec,
        artworkUrl: thumbUrl,
        videoId: vid,
        matchedTrack: ytmTrack,
      });
    }

    if (tracks.length > 0) {
      return {
        sourcePlatform: url.hostname.includes('music.youtube') ? 'YouTube Music' : 'YouTube',
        sourceUrl: url.toString(),
        title,
        subtitle,
        artworkUrl: tracks[0]?.artworkUrl || '',
        totalFound: tracks.length,
        tracks: tracks.slice(0, MAX_PLAYLIST_TRACKS),
      };
    }
  } catch {
    // fallback to YTM browse playlist
  }

  const ytmBrowseId = listId.startsWith('VL') || listId.startsWith('RD') ? listId : `VL${listId}`;
  const ytmPl = await getYtmPlaylist(ytmBrowseId);
  const tracks: RawImportedTrack[] = ytmPl.tracks.map((t, idx) => ({
    index: idx,
    title: t.title,
    artist: t.artist,
    album: t.album,
    durationSec: t.durationSec,
    artworkUrl: t.artworkUrl,
    videoId: t.videoId,
    matchedTrack: t,
  }));

  if (tracks.length === 0) {
    throw new Error('No se pudieron extraer canciones de esta playlist de YouTube.');
  }

  return {
    sourcePlatform: 'YouTube Music',
    sourceUrl: url.toString(),
    title: ytmPl.title,
    subtitle: ytmPl.subtitle,
    artworkUrl: ytmPl.artworkUrl,
    totalFound: tracks.length,
    tracks,
  };
}

// ---------- Deezer Extractor ----------

async function extractDeezerPlaylist(url: URL): Promise<ExtractedPlaylistResult> {
  const m = /\/(playlist|album)\/(\d+)/i.exec(url.pathname);
  if (!m) {
    throw new Error('Enlace de Deezer no reconocido. Usa un enlace de playlist o álbum.');
  }
  const kind = m[1].toLowerCase();
  const id = m[2];
  const metaRes = await safeFetch(`https://api.deezer.com/${kind}/${id}`);
  if (!metaRes.response.ok) {
    throw new Error('No se pudo leer la playlist de Deezer.');
  }
  const meta = (await metaRes.response.json()) as {
    title?: string;
    cover_xl?: string;
    cover_big?: string;
    picture_xl?: string;
    picture_big?: string;
    creator?: { name?: string };
    artist?: { name?: string };
    tracks?: {
      data?: Array<{
        title?: string;
        duration?: number;
        artist?: { name?: string };
        album?: { title?: string; cover_big?: string };
      }>;
      next?: string;
    };
  };

  const tracks: RawImportedTrack[] = [];
  let nextUrl: string | undefined = `https://api.deezer.com/${kind}/${id}/tracks?limit=100`;
  const defaultCover = meta.picture_xl || meta.picture_big || meta.cover_xl || meta.cover_big || '';

  while (nextUrl && tracks.length < MAX_PLAYLIST_TRACKS) {
    const pageRes = await safeFetch(nextUrl);
    if (!pageRes.response.ok) break;
    const page = (await pageRes.response.json()) as {
      data?: Array<{
        title?: string;
        duration?: number;
        artist?: { name?: string };
        album?: { title?: string; cover_big?: string };
      }>;
      next?: string;
    };
    const items = page.data || [];
    if (items.length === 0) break;
    for (const item of items) {
      if (!item.title) continue;
      tracks.push({
        index: tracks.length,
        title: item.title,
        artist: item.artist?.name || meta.artist?.name || 'Unknown Artist',
        album: item.album?.title || meta.title || 'Deezer',
        durationSec: item.duration,
        artworkUrl: item.album?.cover_big || defaultCover,
      });
    }
    nextUrl = page.next;
  }

  if (tracks.length === 0) {
    throw new Error('La playlist de Deezer no tiene canciones visibles.');
  }

  return {
    sourcePlatform: 'Deezer',
    sourceUrl: url.toString(),
    title: meta.title || 'Deezer Playlist',
    subtitle: `Deezer · ${meta.creator?.name || meta.artist?.name || 'Playlist'}`,
    artworkUrl: defaultCover,
    totalFound: tracks.length,
    tracks,
  };
}

// ---------- Apple Music Extractor ----------

async function extractAppleMusicPlaylist(url: URL): Promise<ExtractedPlaylistResult> {
  const { response } = await safeFetch(url.toString());
  if (!response.ok) {
    throw new Error('No se pudo cargar la página de Apple Music.');
  }
  const html = await response.text();
  let title = 'Apple Music Playlist';
  let subtitle = 'Importada desde Apple Music';
  let artworkUrl = '';
  const tracks: RawImportedTrack[] = [];

  // Parse serialized-server-data for rich track + artist lockups
  const serMatch = html.match(/<script type="application\/json" id="serialized-server-data">([\s\S]*?)<\/script>/);
  if (serMatch) {
    try {
      const data = JSON.parse(serMatch[1]) as {
        data?: Array<{
          data?: {
            sections?: Array<{
              id?: string;
              itemKind?: string;
              items?: Array<{
                title?: string;
                artistName?: string;
                subtitleLinks?: Array<{ title?: string }>;
                tertiaryLinks?: Array<{ title?: string }>;
                duration?: number;
                artwork?: { dictionary?: { url?: string } };
              }>;
            }>;
          };
        }>;
      };
      const sections = data?.data?.[0]?.data?.sections || [];
      for (const sec of sections) {
        if (sec.id?.includes('header') && sec.items?.[0]) {
          const hdr = sec.items[0];
          if (hdr.title) title = hdr.title;
          const artTpl = hdr.artwork?.dictionary?.url;
          if (artTpl) {
            artworkUrl = artTpl.replace('{w}', '544').replace('{h}', '544').replace('{f}', 'jpg');
          }
        }
        if (sec.id?.includes('track-list') || sec.itemKind === 'trackLockup') {
          for (const item of sec.items || []) {
            if (!item.title) continue;
            const artist =
              item.artistName ||
              item.subtitleLinks?.map((l) => l.title).filter(Boolean).join(', ') ||
              'Unknown Artist';
            const album = item.tertiaryLinks?.[0]?.title || title;
            const itemArt = item.artwork?.dictionary?.url
              ? item.artwork.dictionary.url.replace('{w}', '544').replace('{h}', '544').replace('{f}', 'jpg')
              : artworkUrl;
            tracks.push({
              index: tracks.length,
              title: item.title,
              artist,
              album,
              durationSec: item.duration ? Math.round(item.duration / 1000) : undefined,
              artworkUrl: itemArt,
            });
          }
        }
      }
    } catch {
      // fall through to JSON-LD
    }
  }

  // Merge/fallback with MusicPlaylist JSON-LD
  if (tracks.length === 0) {
    const ldTags = html.match(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g) || [];
    for (const tag of ldTags) {
      try {
        const inner = tag.replace(/<script[^>]*>|<\/script>/g, '').trim();
        const obj = JSON.parse(inner) as {
          '@type'?: string;
          name?: string;
          image?: string;
          track?: Array<{
            name?: string;
            duration?: string;
            byArtist?: { name?: string } | Array<{ name?: string }>;
            audio?: { thumbnailUrl?: string };
          }>;
        };
        if (obj['@type'] === 'MusicPlaylist' || obj['@type'] === 'MusicAlbum') {
          if (obj.name) title = obj.name;
          if (typeof obj.image === 'string') artworkUrl = obj.image;
          for (const tr of obj.track || []) {
            if (!tr.name) continue;
            const by = Array.isArray(tr.byArtist)
              ? tr.byArtist.map((a) => a.name).filter(Boolean).join(', ')
              : tr.byArtist?.name;
            tracks.push({
              index: tracks.length,
              title: tr.name,
              artist: by || 'Apple Music',
              album: title,
              durationSec: parseIsoDuration(tr.duration),
              artworkUrl: tr.audio?.thumbnailUrl || artworkUrl,
            });
          }
        }
      } catch {
        // ignore invalid ld+json
      }
    }
  }

  if (tracks.length === 0) {
    throw new Error('No se encontraron canciones en este enlace de Apple Music.');
  }

  return {
    sourcePlatform: 'Apple Music',
    sourceUrl: url.toString(),
    title,
    subtitle,
    artworkUrl,
    totalFound: tracks.length,
    tracks: tracks.slice(0, MAX_PLAYLIST_TRACKS),
  };
}

// ---------- SoundCloud Extractor ----------

async function getSoundCloudClientId(): Promise<string | null> {
  if (scClientIdMemo && Date.now() - scClientIdMemo.fetchedAt < 6 * 3600 * 1000) {
    return scClientIdMemo.id;
  }
  try {
    const html = await fetch('https://soundcloud.com', {
      signal: AbortSignal.timeout(6000),
      headers: FETCH_HEADERS,
    }).then((r) => r.text());
    const scriptMatches = Array.from(
      html.matchAll(/https:\/\/a-v2\.sndcdn\.com\/assets\/[^"']+\.js/g),
    ).map((m) => m[0]);
    for (const sUrl of scriptMatches.slice(-6)) {
      const js = await fetch(sUrl, { signal: AbortSignal.timeout(6000) }).then((r) => r.text());
      const m = js.match(/client_id\s*:\s*"([a-zA-Z0-9]{20,40})"/);
      if (m) {
        scClientIdMemo = { id: m[1], fetchedAt: Date.now() };
        return m[1];
      }
    }
  } catch {
    // ignore
  }
  return null;
}

async function extractSoundCloudPlaylist(url: URL): Promise<ExtractedPlaylistResult> {
  const clientId = await getSoundCloudClientId();
  if (!clientId) {
    return extractGenericWebPlaylist(url, 'SoundCloud');
  }

  const resolveUrl = `https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(
    url.toString(),
  )}&client_id=${encodeURIComponent(clientId)}`;
  const res = await fetch(resolveUrl, { signal: AbortSignal.timeout(10000), headers: FETCH_HEADERS });
  if (!res.ok) {
    return extractGenericWebPlaylist(url, 'SoundCloud');
  }

  const data = (await res.json()) as {
    kind?: string;
    title?: string;
    artwork_url?: string;
    user?: { username?: string };
    tracks?: Array<{
      id: number;
      title?: string;
      duration?: number;
      artwork_url?: string;
      user?: { username?: string };
    }>;
  };

  if (!Array.isArray(data.tracks) || data.tracks.length === 0) {
    return extractGenericWebPlaylist(url, 'SoundCloud');
  }

  // Hydrate stub tracks (SoundCloud only populates the first ~5 tracks directly in playlist resolve)
  const fullMap = new Map<
    number,
    { id: number; title?: string; duration?: number; artwork_url?: string; user?: { username?: string } }
  >();
  const missingIds: number[] = [];
  for (const t of data.tracks.slice(0, MAX_PLAYLIST_TRACKS)) {
    if (t.title) fullMap.set(t.id, t);
    else if (t.id) missingIds.push(t.id);
  }

  for (let i = 0; i < missingIds.length; i += 50) {
    const chunk = missingIds.slice(i, i + 50);
    const batchUrl = `https://api-v2.soundcloud.com/tracks?ids=${chunk.join(',')}&client_id=${encodeURIComponent(clientId)}`;
    const bRes = await fetch(batchUrl, { signal: AbortSignal.timeout(10000), headers: FETCH_HEADERS }).catch(
      () => null,
    );
    if (bRes?.ok) {
      const hydrated = (await bRes.json()) as Array<{
        id: number;
        title?: string;
        duration?: number;
        artwork_url?: string;
        user?: { username?: string };
      }>;
      for (const h of hydrated) {
        if (h?.id) fullMap.set(h.id, h);
      }
    }
  }

  const defaultArt = (data.artwork_url || '').replace('-large', '-t500x500');
  const tracks: RawImportedTrack[] = [];
  for (const stub of data.tracks.slice(0, MAX_PLAYLIST_TRACKS)) {
    const t = fullMap.get(stub.id) || stub;
    if (!t.title) continue;
    tracks.push({
      index: tracks.length,
      title: t.title,
      artist: t.user?.username || data.user?.username || 'SoundCloud',
      album: data.title || 'SoundCloud Set',
      durationSec: t.duration ? Math.round(t.duration / 1000) : undefined,
      artworkUrl: (t.artwork_url || defaultArt || '').replace('-large', '-t500x500'),
    });
  }

  return {
    sourcePlatform: 'SoundCloud',
    sourceUrl: url.toString(),
    title: data.title || 'SoundCloud Playlist',
    subtitle: `SoundCloud · ${data.user?.username || 'Set'}`,
    artworkUrl: defaultArt,
    totalFound: tracks.length,
    tracks,
  };
}

// ---------- Generic Universal Web Playlist Extractor (Tidal, Amazon Music, Qobuz, Bandcamp, etc.) ----------

function walkForTracks(
  node: unknown,
  out: Array<{ title: string; artist: string; durationSec?: number }>,
  seen: Set<string>,
  depth = 0,
): void {
  if (!node || depth > 8 || out.length >= MAX_PLAYLIST_TRACKS) return;
  if (Array.isArray(node)) {
    for (const item of node) walkForTracks(item, out, seen, depth + 1);
    return;
  }
  if (typeof node !== 'object') return;
  const rec = node as Record<string, unknown>;

  const rawTitle =
    typeof rec.title === 'string'
      ? rec.title
      : typeof rec.trackName === 'string'
        ? rec.trackName
        : typeof rec.name === 'string' && (rec.byArtist || rec.artist || rec.artists || rec['@type'] === 'MusicRecording')
          ? rec.name
          : '';

  const artistField = rec.artist || rec.artistName || rec.byArtist || rec.artists;
  let artistName = '';
  if (typeof artistField === 'string') {
    artistName = artistField;
  } else if (Array.isArray(artistField)) {
    artistName = artistField
      .map((a) => (typeof a === 'string' ? a : typeof a === 'object' && a ? String((a as { name?: string }).name || '') : ''))
      .filter(Boolean)
      .join(', ');
  } else if (artistField && typeof artistField === 'object') {
    artistName = String((artistField as { name?: string }).name || '');
  }

  if (rawTitle && artistName && rawTitle.length < 180 && artistName.length < 140) {
    const key = `${rawTitle.toLowerCase()}::${artistName.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      const dur =
        typeof rec.duration === 'number'
          ? rec.duration > 1000
            ? Math.round(rec.duration / 1000)
            : rec.duration
          : typeof rec.duration === 'string'
            ? parseIsoDuration(rec.duration)
            : undefined;
      out.push({ title: rawTitle.trim(), artist: artistName.trim(), durationSec: dur });
    }
  }

  for (const val of Object.values(rec)) {
    if (val && typeof val === 'object') {
      walkForTracks(val, out, seen, depth + 1);
    }
  }
}

async function extractGenericWebPlaylist(
  url: URL,
  platformOverride?: string,
): Promise<ExtractedPlaylistResult> {
  const { response } = await safeFetch(url.toString());
  if (!response.ok) {
    throw new Error(`No se pudo acceder a la página (${response.status}).`);
  }
  const html = await response.text();

  const ogTitle =
    html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
    html.match(/<title>([^<]+)<\/title>/i)?.[1] ||
    'Playlist Importada';
  const ogImage =
    html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] || '';

  const found: Array<{ title: string; artist: string; durationSec?: number }> = [];
  const seen = new Set<string>();

  // Scan JSON-LD & __NEXT_DATA__ scripts
  const scripts = html.match(/<script[^>]*>([\s\S]*?)<\/script>/gi) || [];
  for (const s of scripts) {
    const inner = s.replace(/<script[^>]*>|<\/script>/gi, '').trim();
    if (!inner || inner.length > 2_000_000) continue;
    if (inner.startsWith('{') || inner.startsWith('[')) {
      try {
        const parsed = JSON.parse(inner);
        walkForTracks(parsed, found, seen);
      } catch {
        // ignore non-JSON scripts
      }
    }
  }

  // Fallback: meta[property="music:song"] or HTML title lines
  if (found.length === 0) {
    const songMetas = Array.from(
      html.matchAll(/<meta[^>]+name=["']twitter:data\d["'][^>]+content=["']([^"']+)["']/gi),
    );
    for (const sm of songMetas) {
      if (sm[1].includes(' - ')) {
        const [a, t] = sm[1].split(' - ');
        if (t) found.push({ title: t.trim(), artist: a.trim() });
      }
    }
  }

  if (found.length === 0) {
    throw new Error(
      'Esta página no expone su lista de canciones públicamente. Prueba hacer pública la playlist o pega la lista de canciones en texto.',
    );
  }

  const hostLabel = platformOverride || url.hostname.replace(/^www\./, '').split('.')[0];
  const formattedPlatform = hostLabel.charAt(0).toUpperCase() + hostLabel.slice(1);

  return {
    sourcePlatform: formattedPlatform,
    sourceUrl: url.toString(),
    title: ogTitle.replace(/\s*[|\-–]\s*(Spotify|TIDAL|Amazon Music|SoundCloud|Deezer).*$/i, '').trim() || 'Playlist Importada',
    subtitle: `Importada desde ${formattedPlatform}`,
    artworkUrl: ogImage,
    totalFound: found.length,
    tracks: found.slice(0, MAX_PLAYLIST_TRACKS).map((t, idx) => ({
      index: idx,
      title: t.title,
      artist: t.artist,
      durationSec: t.durationSec,
      artworkUrl: ogImage,
    })),
  };
}

// ---------- Main Extract Entrypoint ----------

export async function extractPlaylistFromUrl(rawInput: string): Promise<ExtractedPlaylistResult> {
  const normalized = normalizeUserUrlInput(rawInput);
  // First follow shortlinks safely so we detect final host (spotify.link -> open.spotify.com, etc.)
  const initialUrl = await assertSafeExternalUrl(normalized);
  const host = initialUrl.hostname.toLowerCase();

  let targetUrl = initialUrl;
  if (
    host === 'spotify.link' ||
    host === 'spoti.fi' ||
    host === 'on.soundcloud.com' ||
    host === 'deezer.page.link' ||
    host === 'lnk.to'
  ) {
    const { finalUrl } = await safeFetch(initialUrl.toString(), { method: 'GET' });
    targetUrl = new URL(finalUrl);
  }

  const finalHost = targetUrl.hostname.toLowerCase();

  if (finalHost.includes('spotify.com')) {
    return extractSpotifyPlaylist(targetUrl);
  }
  if (finalHost.includes('youtube.com') || finalHost === 'youtu.be') {
    return extractYouTubePlaylist(targetUrl);
  }
  if (finalHost.includes('deezer.com')) {
    return extractDeezerPlaylist(targetUrl);
  }
  if (finalHost.includes('music.apple.com')) {
    return extractAppleMusicPlaylist(targetUrl);
  }
  if (finalHost.includes('soundcloud.com')) {
    return extractSoundCloudPlaylist(targetUrl);
  }

  return extractGenericWebPlaylist(targetUrl);
}

// ---------- 4-Pass Multi-Strategy Track Matcher ("que no falte ni una") ----------

function toYtmTrackFromYoutubeSearch(
  raw: Record<string, unknown>,
  fallbackTitle: string,
  fallbackArtist: string,
  fallbackArt?: string,
): YtmTrack | null {
  const vid = String(raw.id || raw.video_id || '');
  if (!isValidVideoId(vid)) return null;
  const title = textOf(raw.title) || fallbackTitle;
  const author = (raw.author as { name?: string; id?: string } | undefined);
  const artist = (author?.name || fallbackArtist || 'YouTube').replace(/\s*-\s*Topic$/i, '').trim();
  const durObj = raw.duration as { seconds?: number } | undefined;
  const durationSec = typeof durObj?.seconds === 'number' && durObj.seconds > 0 ? Math.round(durObj.seconds) : 200;
  const thumbs = (raw.thumbnails || raw.best_thumbnail) as Array<{ url?: string }> | { url?: string } | undefined;
  const thumb = Array.isArray(thumbs)
    ? upgradeThumb(thumbs[0]?.url, 544)
    : upgradeThumb(thumbs?.url, 544);

  return {
    id: `ytm-${vid}`,
    videoId: vid,
    title,
    artist,
    artistId: author?.id || `ytm-art-${vid}`,
    album: 'YouTube Music',
    albumId: `ytm-alb-${vid}`,
    durationSec,
    artworkUrl: thumb || fallbackArt || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
    source: 'ytm',
  };
}

function parseYtmSearchSongCandidate(raw: unknown): YtmTrack | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const endpoint = r.endpoint as { payload?: { videoId?: string } } | undefined;
  const overlay = (r.overlay as { content?: { endpoint?: { payload?: { videoId?: string } } } } | undefined)?.content?.endpoint;
  const vid = String(r.video_id || endpoint?.payload?.videoId || overlay?.payload?.videoId || r.id || '');
  if (!isValidVideoId(vid)) return null;

  const flex = Array.isArray(r.flex_columns) ? r.flex_columns : [];
  const col0 = flex[0] as { title?: unknown } | undefined;
  const col1 = flex[1] as { title?: unknown } | undefined;
  const title = textOf(r.title) || textOf(r.name) || textOf(col0?.title);
  if (!title) return null;

  const artistsArr = (Array.isArray(r.artists) ? r.artists : Array.isArray(r.authors) ? r.authors : []) as Array<{
    name?: string;
    channel_id?: string;
  }>;
  const artist =
    artistsArr.map((a) => a?.name).filter(Boolean).join(', ') ||
    textOf(r.author) ||
    textOf(col1?.title).split('•')[0]?.trim() ||
    'YouTube Music';

  const durObj = r.duration as { seconds?: number } | undefined;
  const durationSec = typeof durObj?.seconds === 'number' && durObj.seconds > 0 ? Math.round(durObj.seconds) : 200;
  const thumbs = (r.thumbnails || (r.thumbnail as { contents?: Array<{ url?: string }> } | undefined)?.contents) as
    | Array<{ url?: string }>
    | undefined;
  const thumb = upgradeThumb(thumbs?.[thumbs.length - 1]?.url || thumbs?.[0]?.url, 544) || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;

  return {
    id: `ytm-${vid}`,
    videoId: vid,
    title,
    artist,
    artistId: artistsArr[0]?.channel_id || `ytm-art-${vid}`,
    album: 'YouTube Music',
    albumId: `ytm-alb-${vid}`,
    durationSec,
    artworkUrl: thumb,
    source: 'ytm',
  };
}

function scoreCandidate(cand: YtmTrack, target: RawImportedTrack): number {
  const tMatch = tokenContainment(cand.title, target.title);
  const aMatch = tokenContainment(`${cand.artist} ${cand.title}`, target.artist);
  let score = tMatch * 60 + aMatch * 40;

  if (target.durationSec && cand.durationSec) {
    const diff = Math.abs(target.durationSec - cand.durationSec);
    if (diff <= 5) score += 15;
    else if (diff <= 15) score += 8;
    else if (diff > 90) score -= 20;
  }

  if (hasUnwantedModifier(cand.title, target.title)) {
    score -= 35;
  }
  return score;
}

async function resolveSingleImportedTrack(target: RawImportedTrack): Promise<BatchMatchResult> {
  if (target.matchedTrack && isValidVideoId(target.matchedTrack.videoId)) {
    return { index: target.index, matched: true, track: target.matchedTrack, strategy: 'direct-id' };
  }

  const yt = await getYt();
  const cleanTitle = cleanTrackTitle(target.title) || target.title;
  const primaryArtist = target.artist.split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0]?.trim() || target.artist;
  const queryFull = `${primaryArtist} ${cleanTitle}`.trim();

  // Pass 1: YouTube Music song search
  try {
    const res1 = await yt.music.search(queryFull, { type: 'song' });
    const candidates: YtmTrack[] = [];
    for (const shelf of res1.contents || []) {
      for (const item of (shelf as { contents?: unknown[] }).contents || []) {
        const parsed = parseYtmSearchSongCandidate(item);
        if (parsed) candidates.push(parsed);
      }
    }
    if (candidates.length > 0) {
      candidates.sort((a, b) => scoreCandidate(b, target) - scoreCandidate(a, target));
      const best = candidates[0];
      if (scoreCandidate(best, target) >= 35 || candidates.length === 1) {
        return {
          index: target.index,
          matched: true,
          track: {
            ...best,
            artworkUrl: target.artworkUrl || best.artworkUrl,
          },
          strategy: 'ytm-song',
        };
      }
    }
  } catch {
    // proceed to pass 2
  }

  // Pass 2: YouTube Music general search (catches songs indexed as videos / community uploads)
  try {
    const res2 = await yt.music.search(queryFull);
    const candidates: YtmTrack[] = [];
    for (const shelf of res2.contents || []) {
      for (const item of (shelf as { contents?: unknown[] }).contents || []) {
        const parsed = parseYtmSearchSongCandidate(item);
        if (parsed) candidates.push(parsed);
      }
    }
    if (candidates.length > 0) {
      candidates.sort((a, b) => scoreCandidate(b, target) - scoreCandidate(a, target));
      const best = candidates[0];
      return {
        index: target.index,
        matched: true,
        track: {
          ...best,
          artworkUrl: target.artworkUrl || best.artworkUrl,
        },
        strategy: 'ytm-all',
      };
    }
  } catch {
    // proceed to pass 3
  }

  // Pass 3: Full YouTube video search (`artist + title`)
  try {
    const res3 = await yt.search(queryFull, { type: 'video' });
    const candidates: YtmTrack[] = [];
    for (const v of res3.videos || []) {
      const parsed = toYtmTrackFromYoutubeSearch(
        v as unknown as Record<string, unknown>,
        target.title,
        target.artist,
        target.artworkUrl,
      );
      if (parsed) candidates.push(parsed);
    }
    if (candidates.length > 0) {
      candidates.sort((a, b) => scoreCandidate(b, target) - scoreCandidate(a, target));
      return {
        index: target.index,
        matched: true,
        track: candidates[0],
        strategy: 'yt-video',
      };
    }
  } catch {
    // proceed to pass 4
  }

  // Pass 4: Last-resort title-only search so zero tracks are left behind
  try {
    const res4 = await yt.search(`${cleanTitle} audio`, { type: 'video' });
    for (const v of res4.videos || []) {
      const parsed = toYtmTrackFromYoutubeSearch(
        v as unknown as Record<string, unknown>,
        target.title,
        target.artist,
        target.artworkUrl,
      );
      if (parsed) {
        return {
          index: target.index,
          matched: true,
          track: parsed,
          strategy: 'yt-fallback',
        };
      }
    }
  } catch {
    // unmatched
  }

  return { index: target.index, matched: false };
}

export async function matchRawTracksBatch(rawTracks: RawImportedTrack[]): Promise<BatchMatchResult[]> {
  const safeSlice = rawTracks.slice(0, 20);
  const results: BatchMatchResult[] = new Array(safeSlice.length);
  let cursor = 0;
  const concurrency = 5;

  async function worker() {
    while (cursor < safeSlice.length) {
      const idx = cursor++;
      const item = safeSlice[idx];
      results[idx] = await resolveSingleImportedTrack(item);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, safeSlice.length) }, () => worker()));
  return results;
}
