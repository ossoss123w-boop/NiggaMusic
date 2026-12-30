import { Innertube } from 'youtubei.js/cf-worker';

interface AssetsBinding {
  fetch(request: Request): Promise<Response>;
}

interface Env {
  ASSETS?: AssetsBinding;
  YT_COOKIE?: string;
  YTM_COOKIE?: string;
  YT_PO_TOKEN?: string;
  YT_VISITOR_DATA?: string;
}

interface YtmTrack {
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

interface YtmCardItem {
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

interface YtmSection {
  title: string;
  items: YtmCardItem[];
}

interface RawImportedTrack {
  index: number;
  title: string;
  artist: string;
  album?: string;
  durationSec?: number;
  artworkUrl?: string;
  videoId?: string;
  matchedTrack?: YtmTrack;
}

interface ExtractedPlaylistResult {
  sourcePlatform: string;
  sourceUrl: string;
  title: string;
  subtitle: string;
  artworkUrl: string;
  totalFound: number;
  tracks: RawImportedTrack[];
}

interface BatchMatchResult {
  index: number;
  matched: boolean;
  track?: YtmTrack;
  strategy?: string;
}

interface ResolvedStreamTarget {
  url: string;
  mimeType: string;
  provider: string;
  isPreview: boolean;
  resolvedAt: number;
  hlsSegments?: string[];
}

const MAX_PLAYLIST_TRACKS = 1000;
const STREAM_TTL_MS = 25 * 60 * 1000;
const FETCH_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9,es;q=0.8',
};

let ytClientPromise: Promise<Innertube> | null = null;
let ytPlayerClientPromise: Promise<Innertube> | null = null;
let ytPlayerClientCreatedAt = 0;
let scClientIdCache: { id: string; fetchedAt: number } | null = null;
let ytDirectBlockedUntil = 0;
let ytConsecutiveLoginBlocks = 0;
let pipedBlockedUntil = 0;
let workerRuntimeEnv: Env = {};

const homeFeedCache: { data: { sections: YtmSection[]; quickPicks: YtmTrack[] } | null; at: number } = {
  data: null,
  at: 0,
};

const exploreFeedCache: {
  data: {
    trending: YtmTrack[];
    newReleases: YtmCardItem[];
    playlists: YtmCardItem[];
    moods: string[];
  } | null;
  at: number;
} = {
  data: null,
  at: 0,
};

const videoCache = new Map<string, { videoId: string; title: string; isMusicVideo: boolean; at: number }>();
const streamCache = new Map<string, ResolvedStreamTarget>();
const inFlightStreams = new Map<string, Promise<ResolvedStreamTarget | null>>();

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 10000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function getYt(): Promise<Innertube> {
  if (!ytClientPromise) {
    const cookie = (workerRuntimeEnv.YTM_COOKIE || workerRuntimeEnv.YT_COOKIE || '').trim() || undefined;
    ytClientPromise = Innertube.create({
      retrieve_player: false,
      generate_session_locally: true,
      ...(cookie ? { cookie } : {}),
    }).catch((err) => {
      ytClientPromise = null;
      throw err;
    });
  }
  return ytClientPromise;
}

function getPlayerYt(forceFresh = false): Promise<Innertube> {
  const stale = Date.now() - ytPlayerClientCreatedAt > 15 * 60 * 1000;
  if (!ytPlayerClientPromise || forceFresh || stale) {
    const cookie = (workerRuntimeEnv.YTM_COOKIE || workerRuntimeEnv.YT_COOKIE || '').trim() || undefined;
    const poToken = (workerRuntimeEnv.YT_PO_TOKEN || '').trim() || undefined;
    const visitorData = (workerRuntimeEnv.YT_VISITOR_DATA || '').trim() || undefined;
    ytPlayerClientCreatedAt = Date.now();
    ytPlayerClientPromise = Innertube.create({
      retrieve_player: true,
      generate_session_locally: true,
      ...(cookie ? { cookie } : {}),
      ...(poToken ? { po_token: poToken } : {}),
      ...(visitorData ? { visitor_data: visitorData } : {}),
    }).catch((err) => {
      ytPlayerClientPromise = null;
      throw err;
    });
  }
  return ytPlayerClientPromise;
}

function corsHeaders(request: Request): Headers {
  const headers = new Headers();
  const origin = request.headers.get('origin');
  if (origin) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Vary', 'Origin');
  } else {
    headers.set('Access-Control-Allow-Origin', '*');
  }
  headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type, Range');
  headers.set(
    'Access-Control-Expose-Headers',
    'Content-Range, Accept-Ranges, Content-Length, X-Convx-Provider, X-Convx-Preview',
  );
  return headers;
}

function jsonResponse(request: Request, body: unknown, status = 200): Response {
  const headers = corsHeaders(request);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  return new Response(JSON.stringify(body), { status, headers });
}

// ---------- Text & Track Helpers ----------

function upgradeThumb(url?: string, size = 544): string {
  if (!url || typeof url !== 'string') return '';
  if (!url.startsWith('https://') && !url.startsWith('http://')) return '';
  if (url.includes('googleusercontent.com') || url.includes('ggpht.com')) {
    return url.replace(/=w\d+-h\d+[^&\s]*/, `=w${size}-h${size}-l90-rj`);
  }
  return url;
}

function pickThumb(item: unknown, size = 544): string {
  const rec = item as Record<string, unknown> | undefined;
  if (!rec) return '';
  const thumbs = (rec.thumbnails || rec.thumbnail) as
    | Array<{ url?: string }>
    | { contents?: Array<{ url?: string }> }
    | undefined;
  if (Array.isArray(thumbs) && thumbs.length > 0) {
    return upgradeThumb(thumbs[thumbs.length - 1]?.url || thumbs[0]?.url, size);
  }
  if (thumbs && typeof thumbs === 'object' && Array.isArray((thumbs as { contents?: Array<{ url?: string }> }).contents)) {
    const arr = (thumbs as { contents: Array<{ url?: string }> }).contents;
    return upgradeThumb(arr[arr.length - 1]?.url || arr[0]?.url, size);
  }
  return '';
}

function textOf(val: unknown): string {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && val !== null) {
    if ('text' in val) {
      const t = (val as { text?: unknown }).text;
      if (typeof t === 'string') return t;
    }
    if ('title' in val) {
      return textOf((val as { title?: unknown }).title);
    }
    if ('toString' in val && typeof (val as { toString: () => string }).toString === 'function') {
      const str = (val as { toString: () => string }).toString();
      if (str && str !== '[object Object]') return str;
    }
  }
  return '';
}

function normalizeText(s: string): string {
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

const MODIFIER_WORDS = [
  'nightcore',
  'sped up',
  'speed up',
  'slowed',
  'slow down',
  'reverb',
  '8d',
  'karaoke',
  'instrumental',
  'remix',
  'bootleg',
  'mashup',
  'cover',
  'remake',
  'bass boosted',
  'bassboost',
  'live',
  'en vivo',
  'directo',
  'acapella',
  'a capella',
  'chipmunk',
  'edit',
  'pitched',
  'pitch',
  'flip',
  'type beat',
  'free dl',
  'freestyle',
  'unreleased',
  'leak',
  'tiktok',
  'tik tok',
  'version',
  'extended',
  'loop',
  'parody',
  'parodia',
  'tutorial',
  'reaction',
  'reaccion',
  'snippet',
  'preview',
  'teaser',
  '1 hour',
  'tribute',
  'slow',
  'fast',
  'acoustic',
  'demo',
  'dj',
];

const COMPACT_MODIFIERS = [
  'spedup',
  'speedup',
  'nightcore',
  'slowed',
  'bassboost',
  '8daudio',
  'typebeat',
  'chipmunk',
];

function normalizeModifierText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function hasUnwantedModifier(
  candidateTitle: string,
  targetTitle: string,
  candidateUser = '',
  targetArtist = '',
): boolean {
  const cTitle = normalizeModifierText(candidateTitle);
  const cUser = normalizeModifierText(candidateUser);
  const tNorm = normalizeModifierText(`${targetTitle} ${targetArtist}`);

  for (const w of MODIFIER_WORDS) {
    const rx = new RegExp(`\\b${w.replace(/\s+/g, '\\s+')}\\b`, 'i');
    if (rx.test(tNorm)) continue;
    if (rx.test(cTitle)) return true;
    if (
      cUser &&
      w !== 'live' &&
      w !== 'version' &&
      w !== 'extended' &&
      w !== 'demo' &&
      w !== 'dj' &&
      w !== 'slow' &&
      w !== 'fast' &&
      rx.test(cUser)
    ) {
      return true;
    }
  }

  const cCompact = `${cTitle} ${cUser}`.replace(/[^a-z0-9]/g, '');
  const tCompact = tNorm.replace(/[^a-z0-9]/g, '');
  return COMPACT_MODIFIERS.some((w) => cCompact.includes(w) && !tCompact.includes(w));
}

function splitArtists(artist: string): string[] {
  return artist
    .split(/,|&|\bfeat\.?\b|\bft\.?\b|\bx\b|\//i)
    .map((s) => s.trim())
    .filter(Boolean);
}

function hasValidArtistMatch(candidateCombined: string, targetArtist: string): { matched: boolean; score: number } {
  const parts = splitArtists(targetArtist);
  const primary = parts[0] || targetArtist.trim();
  const normPrimary = normalizeText(primary);
  if (
    !normPrimary ||
    normPrimary === 'unknown artist' ||
    normPrimary === 'youtube music' ||
    normPrimary === 'various artists'
  ) {
    return { matched: true, score: 0.5 };
  }

  let bestScore = tokenContainment(candidateCombined, primary);
  for (const p of parts) {
    bestScore = Math.max(bestScore, tokenContainment(candidateCombined, p));
  }
  return { matched: bestScore >= 0.5, score: bestScore };
}

function tokenOverlap(a: string, b: string): number {
  const ta = new Set(normalizeText(a).split(' ').filter(Boolean));
  const tb = new Set(normalizeText(b).split(' ').filter(Boolean));
  if (ta.size === 0 || tb.size === 0) return 0;
  let hit = 0;
  for (const w of ta) {
    if (tb.has(w)) hit++;
  }
  return hit / Math.max(ta.size, tb.size);
}

function tokenContainment(haystack: string, needle: string): number {
  const th = new Set(normalizeText(haystack).split(' ').filter(Boolean));
  const tn = new Set(normalizeText(needle).split(' ').filter(Boolean));
  if (th.size === 0 || tn.size === 0) return 0;
  let hit = 0;
  for (const w of tn) {
    if (th.has(w)) hit++;
  }
  return hit / tn.size;
}

function isBrowseId(id: string): boolean {
  return (
    id.startsWith('VL') ||
    id.startsWith('PL') ||
    id.startsWith('MPRE') ||
    id.startsWith('UC') ||
    id.startsWith('OLAK') ||
    id.startsWith('RD')
  );
}

function isValidVideoId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{11}$/.test(id) && !isBrowseId(id);
}

function parseDurationText(txt: string): number | null {
  const m = txt.match(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/);
  if (!m) return null;
  if (m[3]) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  return Number(m[1]) * 60 + Number(m[2]);
}

function extractFlexInfo(r: Record<string, unknown>): {
  title: string;
  subtitle: string;
  runs: Array<{
    text?: string;
    endpoint?: {
      payload?: {
        browseId?: string;
        videoId?: string;
        browseEndpointContextSupportedConfigs?: { browseEndpointContextMusicConfig?: { pageType?: string } };
      };
    };
  }>;
} {
  const flex = Array.isArray(r.flex_columns) ? r.flex_columns : [];
  const col0 = flex[0] as { title?: unknown } | undefined;
  const col1 = flex[1] as {
    title?: {
      text?: string;
      runs?: Array<{
        text?: string;
        endpoint?: {
          payload?: {
            browseId?: string;
            videoId?: string;
            browseEndpointContextSupportedConfigs?: { browseEndpointContextMusicConfig?: { pageType?: string } };
          };
        };
      }>;
    };
  } | undefined;
  const title = textOf(r.title) || textOf(r.name) || textOf(col0?.title);
  const subtitle = textOf(r.subtitle) || textOf(col1?.title);
  const runs = Array.isArray(col1?.title?.runs) ? col1.title.runs : [];
  return { title, subtitle, runs };
}

function parseYtmTrack(raw: unknown, fallbackArtist?: string, fallbackArtistId?: string): YtmTrack | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const itemType = String(r.item_type || '');
  if (itemType === 'album' || itemType === 'artist' || itemType === 'playlist') return null;

  const endpoint = r.endpoint as { payload?: { videoId?: string; browseId?: string } } | undefined;
  const overlayEndpoint = (r.overlay as { content?: { endpoint?: { payload?: { videoId?: string } } } } | undefined)?.content?.endpoint;
  const onTap = r.on_tap as { payload?: { videoId?: string } } | undefined;

  const rawId = String(r.video_id || endpoint?.payload?.videoId || overlayEndpoint?.payload?.videoId || onTap?.payload?.videoId || r.id || '');
  if (!isValidVideoId(rawId)) return null;
  const videoId = rawId;

  const flex = extractFlexInfo(r);
  const title = flex.title || 'Untitled';
  const artistsArr = (Array.isArray(r.artists) ? r.artists : Array.isArray(r.authors) ? r.authors : []) as Array<{
    name?: string;
    channel_id?: string;
    endpoint?: { payload?: { browseId?: string } };
  }>;

  let artistNames = artistsArr.map((a) => a?.name).filter(Boolean).join(', ') || textOf(r.author);
  let primaryArtistId = artistsArr[0]?.channel_id || artistsArr[0]?.endpoint?.payload?.browseId || '';

  if (!artistNames && flex.runs.length > 0) {
    const artistRuns = flex.runs.filter((run) => {
      const pt = run.endpoint?.payload?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType || '';
      const bid = run.endpoint?.payload?.browseId || '';
      return pt.includes('ARTIST') || bid.startsWith('UC');
    });
    if (artistRuns.length > 0) {
      artistNames = artistRuns.map((x) => x.text).filter(Boolean).join(', ');
      primaryArtistId = artistRuns[0]?.endpoint?.payload?.browseId || '';
    } else {
      const cleanParts = flex.subtitle
        .split('•')
        .map((p) => p.trim())
        .filter((p) => p && !/^(song|video|views|plays|\d+:\d+)/i.test(p) && !/^\d[\d.,]*[KMB]?\s*(views|plays)/i.test(p));
      if (cleanParts.length > 0) artistNames = cleanParts[0];
    }
  }
  if (!artistNames && fallbackArtist) {
    artistNames = fallbackArtist;
    if (!primaryArtistId && fallbackArtistId) primaryArtistId = fallbackArtistId;
  }
  if (!artistNames) artistNames = 'Unknown Artist';

  const artistId = primaryArtistId || `ytm-art-${normalizeText(artistNames).replace(/\s+/g, '-')}`;

  const albumObj = r.album as { id?: string; name?: string; endpoint?: { payload?: { browseId?: string } } } | undefined;
  const albumName = albumObj?.name || 'Single';
  const albumId = albumObj?.id || albumObj?.endpoint?.payload?.browseId || `ytm-alb-${videoId}`;

  const dur = r.duration as { seconds?: number; text?: string } | number | undefined;
  let durationSec = 200;
  if (typeof dur === 'number' && dur > 0) durationSec = Math.round(dur);
  else if (dur && typeof dur === 'object' && typeof dur.seconds === 'number' && dur.seconds > 0) {
    durationSec = Math.round(dur.seconds);
  } else {
    const parsedDur =
      parseDurationText(flex.subtitle) ||
      parseDurationText(textOf((r.fixed_columns as Array<{ title?: unknown }> | undefined)?.[0]?.title));
    if (parsedDur && parsedDur > 0) durationSec = parsedDur;
  }

  const badges = Array.isArray(r.badges) ? r.badges : [];
  const explicit = badges.some((b) => JSON.stringify(b).toLowerCase().includes('explicit'));

  return {
    id: `ytm-${videoId}`,
    videoId,
    title,
    artist: artistNames,
    artistId,
    album: albumName,
    albumId,
    durationSec,
    artworkUrl: pickThumb(r, 544) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    explicit,
    source: 'ytm',
  };
}

function parseYtmCard(raw: unknown): YtmCardItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = String(r.id || r.video_id || '');
  const flex = extractFlexInfo(r);
  const title = flex.title;
  if (!title) return null;

  const titleObj = r.title as {
    endpoint?: {
      payload?: {
        browseId?: string;
        videoId?: string;
        browseEndpointContextSupportedConfigs?: { browseEndpointContextMusicConfig?: { pageType?: string } };
      };
    };
  } | undefined;
  const endpoint = (r.endpoint || r.on_tap || titleObj?.endpoint) as {
    payload?: {
      browseId?: string;
      videoId?: string;
      browseEndpointContextSupportedConfigs?: { browseEndpointContextMusicConfig?: { pageType?: string } };
    };
  } | undefined;

  const pageType = endpoint?.payload?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType || '';
  const browseId = endpoint?.payload?.browseId || (isBrowseId(id) ? id : undefined);
  const candidateVideoId =
    endpoint?.payload?.videoId ||
    (typeof r.video_id === 'string' && isValidVideoId(r.video_id) ? r.video_id : undefined) ||
    (!browseId && isValidVideoId(id) ? id : undefined);

  let type: YtmCardItem['type'] = 'playlist';
  if (r.item_type === 'artist' || pageType.includes('ARTIST') || (browseId && browseId.startsWith('UC'))) {
    type = 'artist';
  } else if (r.item_type === 'album' || pageType.includes('ALBUM') || (browseId && browseId.startsWith('MPRE'))) {
    type = 'album';
  } else if (r.item_type === 'playlist' || pageType.includes('PLAYLIST') || (browseId && (browseId.startsWith('VL') || browseId.startsWith('PL')))) {
    type = 'playlist';
  } else if (candidateVideoId || r.item_type === 'song' || r.item_type === 'video') {
    type = 'song';
  }

  const artistsArr = (Array.isArray(r.artists) ? r.artists : Array.isArray(r.authors) ? r.authors : []) as Array<{
    name?: string;
    channel_id?: string;
  }>;
  const subtitle =
    flex.subtitle ||
    artistsArr.map((a) => a?.name).filter(Boolean).join(', ') ||
    textOf(r.views) ||
    '';

  const dur = r.duration as { seconds?: number } | undefined;

  return {
    type,
    id: browseId || candidateVideoId || id || `${type}-${normalizeText(title)}`,
    browseId,
    videoId: candidateVideoId,
    title,
    subtitle,
    artworkUrl: pickThumb(r, 544),
    durationSec: dur?.seconds,
    artist: artistsArr[0]?.name || subtitle.split('•')[0]?.trim(),
    artistId: artistsArr[0]?.channel_id,
  };
}

function toYtmTrackFromYoutubeSearch(
  raw: Record<string, unknown>,
  fallbackTitle: string,
  fallbackArtist: string,
  fallbackArt?: string,
): YtmTrack | null {
  const vid = String(raw.id || raw.video_id || '');
  if (!isValidVideoId(vid)) return null;
  const title = textOf(raw.title) || fallbackTitle;
  const author = raw.author as { name?: string; id?: string } | undefined;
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

// ---------- Fast Direct WEB_REMIX Search & Suggestions ----------

const YTM_SEARCH_CACHE_TTL_MS = 2 * 60 * 1000;
const ytmSearchCache = new Map<
  string,
  { data: { songs: YtmTrack[]; albums: YtmCardItem[]; artists: YtmCardItem[]; playlists: YtmCardItem[] }; at: number }
>();

const YTM_SCOPE_PARAMS: Record<'songs' | 'albums' | 'artists' | 'playlists', string> = {
  songs: 'EgWKAQIIAWoQEAMQBBAJEAoQBRAREBAQFQ==',
  albums: 'EgWKAQIYAWoQEAMQBBAJEAoQBRAREBAQFQ==',
  artists: 'EgWKAQIgAWoQEAMQBBAJEAoQBRAREBAQFQ==',
  playlists: 'EgWKAQIoAWoQEAMQBBAJEAoQBRAREBAQFQ==',
};

interface RawRun {
  text?: string;
  navigationEndpoint?: {
    watchEndpoint?: { videoId?: string };
    browseEndpoint?: {
      browseId?: string;
      browseEndpointContextSupportedConfigs?: {
        browseEndpointContextMusicConfig?: { pageType?: string };
      };
    };
  };
}

function rawRunsText(runs?: RawRun[]): string {
  return Array.isArray(runs) ? runs.map((r) => r.text || '').join('').trim() : '';
}

function rawPickThumb(node: Record<string, unknown> | undefined, size = 544): string {
  const thumbs = (
    (node?.thumbnail as { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: Array<{ url?: string }> } } } | undefined)
      ?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
    (node?.thumbnail as { thumbnails?: Array<{ url?: string }> } | undefined)?.thumbnails
  );
  if (Array.isArray(thumbs) && thumbs.length > 0) {
    return upgradeThumb(thumbs[thumbs.length - 1]?.url || thumbs[0]?.url, size);
  }
  return '';
}

function parseRawFlexRenderer(
  raw: Record<string, unknown>,
  fallbackArtist?: string,
  fallbackArtistId?: string,
): { track: YtmTrack | null; card: YtmCardItem | null } {
  const flexCols = Array.isArray(raw.flexColumns) ? raw.flexColumns : [];
  const col0Runs = (flexCols[0] as { musicResponsiveListItemFlexColumnRenderer?: { text?: { runs?: RawRun[] } } } | undefined)
    ?.musicResponsiveListItemFlexColumnRenderer?.text?.runs;
  const col1Runs = (flexCols[1] as { musicResponsiveListItemFlexColumnRenderer?: { text?: { runs?: RawRun[] } } } | undefined)
    ?.musicResponsiveListItemFlexColumnRenderer?.text?.runs;

  const title = rawRunsText(col0Runs);
  if (!title) return { track: null, card: null };

  const subtitle = rawRunsText(col1Runs);
  const navEp = raw.navigationEndpoint as RawRun['navigationEndpoint'] | undefined;
  const col0Ep = col0Runs?.[0]?.navigationEndpoint;
  const overlayEp = (
    raw.overlay as {
      musicItemThumbnailOverlayRenderer?: {
        content?: { musicPlayButtonRenderer?: { playNavigationEndpoint?: RawRun['navigationEndpoint'] } };
      };
    } | undefined
  )?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint;

  const browseEp = navEp?.browseEndpoint || col0Ep?.browseEndpoint;
  const browseId = browseEp?.browseId;
  const pageType = browseEp?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType || '';

  const rawVid =
    (raw.playlistItemData as { videoId?: string } | undefined)?.videoId ||
    col0Ep?.watchEndpoint?.videoId ||
    navEp?.watchEndpoint?.videoId ||
    overlayEp?.watchEndpoint?.videoId ||
    '';

  const artworkUrl = rawPickThumb(raw, 544);

  if (browseId && isBrowseId(browseId) && !isValidVideoId(rawVid)) {
    let type: YtmCardItem['type'] = 'playlist';
    if (pageType.includes('ARTIST') || browseId.startsWith('UC')) type = 'artist';
    else if (pageType.includes('ALBUM') || browseId.startsWith('MPRE') || browseId.startsWith('OLAK')) type = 'album';
    else if (pageType.includes('PLAYLIST') || browseId.startsWith('VL') || browseId.startsWith('PL')) type = 'playlist';

    const artistRuns = (col1Runs || []).filter((r) => {
      const pt = r.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType || '';
      const bid = r.navigationEndpoint?.browseEndpoint?.browseId || '';
      return pt.includes('ARTIST') || bid.startsWith('UC');
    });

    return {
      track: null,
      card: {
        type,
        id: browseId,
        browseId,
        title,
        subtitle,
        artworkUrl,
        artist: artistRuns[0]?.text || subtitle.split('•').find((p) => !/^(album|single|ep|playlist)$/i.test(p.trim()))?.trim(),
        artistId: artistRuns[0]?.navigationEndpoint?.browseEndpoint?.browseId,
      },
    };
  }

  if (!isValidVideoId(rawVid)) return { track: null, card: null };

  const artistRuns = (col1Runs || []).filter((r) => {
    const pt = r.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType || '';
    const bid = r.navigationEndpoint?.browseEndpoint?.browseId || '';
    return pt.includes('ARTIST') || bid.startsWith('UC');
  });

  let artistNames = artistRuns.map((r) => r.text).filter(Boolean).join(', ');
  let artistId = artistRuns[0]?.navigationEndpoint?.browseEndpoint?.browseId || '';

  if (!artistNames && subtitle) {
    const parts = subtitle
      .split('•')
      .map((p) => p.trim())
      .filter(
        (p) =>
          p &&
          !/^(song|video|episode|podcast|\d+:\d+)/i.test(p) &&
          !/^\d[\d.,]*[KMB]?\s*(views|plays)/i.test(p),
      );
    if (parts.length > 0) artistNames = parts[0];
  }
  if (!artistNames && fallbackArtist) {
    artistNames = fallbackArtist;
    if (!artistId && fallbackArtistId) artistId = fallbackArtistId;
  }
  if (!artistNames) artistNames = 'Unknown Artist';

  const albumRun = (col1Runs || []).find((r) => {
    const pt = r.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType || '';
    const bid = r.navigationEndpoint?.browseEndpoint?.browseId || '';
    return pt.includes('ALBUM') || bid.startsWith('MPRE');
  });

  const fixedCols = Array.isArray(raw.fixedColumns) ? raw.fixedColumns : [];
  const fixedText = rawRunsText(
    (fixedCols[0] as { musicResponsiveListItemFixedColumnRenderer?: { text?: { runs?: RawRun[] } } } | undefined)
      ?.musicResponsiveListItemFixedColumnRenderer?.text?.runs,
  );
  const durationSec = parseDurationText(subtitle) || parseDurationText(fixedText) || 200;

  const badges = Array.isArray(raw.badges) ? raw.badges : [];
  const explicit = badges.some(
    (b) => (b as { musicInlineBadgeRenderer?: { icon?: { iconType?: string } } })?.musicInlineBadgeRenderer?.icon?.iconType === 'MUSIC_EXPLICIT_BADGE',
  );

  return {
    track: {
      id: `ytm-${rawVid}`,
      videoId: rawVid,
      title,
      artist: artistNames,
      artistId: artistId || `ytm-art-${normalizeText(artistNames).replace(/\s+/g, '-')}`,
      album: albumRun?.text || 'Single',
      albumId: albumRun?.navigationEndpoint?.browseEndpoint?.browseId || `ytm-alb-${rawVid}`,
      durationSec,
      artworkUrl: artworkUrl || `https://i.ytimg.com/vi/${rawVid}/hqdefault.jpg`,
      explicit,
      source: 'ytm',
    },
    card: null,
  };
}

let ytmSearchBlockedUntil = 0;

function cleanPipedThumb(rawUrl?: string, size = 544): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  try {
    const u = new URL(rawUrl);
    const host = u.searchParams.get('host');
    if (host && (host.endsWith('googleusercontent.com') || host.endsWith('ggpht.com') || host.endsWith('ytimg.com'))) {
      u.searchParams.delete('host');
      const qs = u.searchParams.toString();
      return upgradeThumb(`https://${host}${u.pathname}${qs ? `?${qs}` : ''}`, size);
    }
  } catch {
    // ignore malformed url
  }
  return upgradeThumb(rawUrl, size);
}

interface SearchBucket {
  songs: YtmTrack[];
  albums: YtmCardItem[];
  artists: YtmCardItem[];
  playlists: YtmCardItem[];
}

async function fetchPipedFilter(
  query: string,
  filter: 'music_songs' | 'music_albums' | 'music_artists' | 'music_playlists',
): Promise<Array<Record<string, unknown>>> {
  const instances = ['https://api.piped.private.coffee', 'https://pipedapi.leptons.xyz'];
  for (const base of instances) {
    try {
      const res = await fetchWithTimeout(
        `${base}/search?q=${encodeURIComponent(query)}&filter=${filter}`,
        { headers: { Accept: 'application/json' } },
        2800,
      );
      if (!res.ok) continue;
      const data = (await res.json()) as { items?: Array<Record<string, unknown>> };
      if (Array.isArray(data.items) && data.items.length > 0) {
        return data.items;
      }
    } catch {
      // try next instance
    }
  }
  return [];
}

async function searchPipedCatalog(
  query: string,
  scope: 'all' | 'songs' | 'albums' | 'artists' | 'playlists',
): Promise<SearchBucket> {
  const songs: YtmTrack[] = [];
  const albums: YtmCardItem[] = [];
  const artists: YtmCardItem[] = [];
  const playlists: YtmCardItem[] = [];

  const filters: Array<'music_songs' | 'music_albums' | 'music_artists' | 'music_playlists'> =
    scope === 'all'
      ? ['music_songs', 'music_artists', 'music_albums']
      : scope === 'songs'
        ? ['music_songs']
        : scope === 'albums'
          ? ['music_albums']
          : scope === 'artists'
            ? ['music_artists']
            : ['music_playlists'];

  const settled = await Promise.all(filters.map((f) => fetchPipedFilter(query, f)));
  filters.forEach((f, idx) => {
    const items = settled[idx] || [];
    for (const item of items) {
      const urlStr = String(item.url || '');
      const title = String(item.title || item.name || '').trim();
      if (!title) continue;
      const thumb = cleanPipedThumb(typeof item.thumbnail === 'string' ? item.thumbnail : '', 544);

      if (f === 'music_songs') {
        const vm = /[?&]v=([a-zA-Z0-9_-]{11})/.exec(urlStr);
        const vid = vm?.[1] || '';
        if (!isValidVideoId(vid) || songs.some((s) => s.videoId === vid)) continue;
        const artistName = String(item.uploaderName || 'YouTube Music').trim();
        const uploaderUrl = String(item.uploaderUrl || '');
        const cm = /\/channel\/([a-zA-Z0-9_-]+)/.exec(uploaderUrl);
        const dur = typeof item.duration === 'number' && item.duration > 0 ? Math.round(item.duration) : 200;
        songs.push({
          id: `ytm-${vid}`,
          videoId: vid,
          title,
          artist: artistName,
          artistId: cm?.[1] || `ytm-art-${normalizeText(artistName).replace(/\s+/g, '-')}`,
          album: 'YouTube Music',
          albumId: `ytm-alb-${vid}`,
          durationSec: dur,
          artworkUrl: thumb || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
          source: 'ytm',
        });
      } else if (f === 'music_artists') {
        const cm = /\/channel\/([a-zA-Z0-9_-]+)/.exec(urlStr);
        const browseId = cm?.[1];
        if (!browseId || artists.some((a) => a.id === browseId)) continue;
        const subs = typeof item.subscribers === 'number' && item.subscribers > 0
          ? `Artist · ${(item.subscribers / 1_000_000 >= 1 ? `${(item.subscribers / 1_000_000).toFixed(1)}M` : `${Math.round(item.subscribers / 1_000)}K`)} subscribers`
          : 'YouTube Music Artist';
        artists.push({
          type: 'artist',
          id: browseId,
          browseId,
          title,
          subtitle: subs,
          artworkUrl: thumb,
          artist: title,
          artistId: browseId,
        });
      } else if (f === 'music_albums' || f === 'music_playlists') {
        const pm = /[?&]list=([a-zA-Z0-9_-]+)/.exec(urlStr);
        const listId = pm?.[1];
        if (!listId) continue;
        const cardType: YtmCardItem['type'] = f === 'music_albums' ? 'album' : 'playlist';
        const targetArr = cardType === 'album' ? albums : playlists;
        if (targetArr.some((x) => x.id === listId)) continue;
        const uploaderName = String(item.uploaderName || '').trim();
        targetArr.push({
          type: cardType,
          id: listId,
          browseId: listId,
          title,
          subtitle: uploaderName ? `${cardType === 'album' ? 'Album' : 'Playlist'} • ${uploaderName}` : cardType === 'album' ? 'Album' : 'Playlist',
          artworkUrl: thumb,
          artist: uploaderName || undefined,
        });
      }
    }
  });

  return { songs, albums, artists, playlists };
}

async function searchDeezerCatalog(
  query: string,
  scope: 'all' | 'songs' | 'albums' | 'artists' | 'playlists',
): Promise<SearchBucket> {
  const songs: YtmTrack[] = [];
  const albums: YtmCardItem[] = [];
  const artists: YtmCardItem[] = [];
  const playlists: YtmCardItem[] = [];

  const fetchDz = async (path: string) => {
    try {
      const res = await fetchWithTimeout(`https://api.deezer.com${path}`, { headers: { Accept: 'application/json' } }, 2400);
      if (!res.ok) return [] as Array<Record<string, unknown>>;
      const json = (await res.json()) as { data?: Array<Record<string, unknown>> };
      return Array.isArray(json.data) ? json.data : [];
    } catch {
      return [] as Array<Record<string, unknown>>;
    }
  };

  const qEnc = encodeURIComponent(query);
  const [trackRows, artistRows, albumRows, playlistRows] = await Promise.all([
    scope === 'all' || scope === 'songs' ? fetchDz(`/search?q=${qEnc}&limit=18`) : Promise.resolve([]),
    scope === 'all' || scope === 'artists' ? fetchDz(`/search/artist?q=${qEnc}&limit=10`) : Promise.resolve([]),
    scope === 'all' || scope === 'albums' ? fetchDz(`/search/album?q=${qEnc}&limit=12`) : Promise.resolve([]),
    scope === 'all' || scope === 'playlists' ? fetchDz(`/search/playlist?q=${qEnc}&limit=10`) : Promise.resolve([]),
  ]);

  for (const row of trackRows) {
    const idNum = row.id;
    const title = String(row.title || '').trim();
    if (!idNum || !title) continue;
    const artistObj = row.artist as { id?: number; name?: string } | undefined;
    const albumObj = row.album as { id?: number; title?: string; cover_xl?: string; cover_big?: string; cover_medium?: string } | undefined;
    const art = albumObj?.cover_xl || albumObj?.cover_big || albumObj?.cover_medium || '';
    const dur = typeof row.duration === 'number' && row.duration > 0 ? Math.round(row.duration) : 200;
    const vid = `dz-${idNum}`;
    songs.push({
      id: vid,
      videoId: vid,
      title,
      artist: String(artistObj?.name || 'Artist').trim(),
      artistId: artistObj?.id ? `dz-art-${artistObj.id}` : `ytm-art-${normalizeText(String(artistObj?.name || 'artist')).replace(/\s+/g, '-')}`,
      album: String(albumObj?.title || 'Single').trim(),
      albumId: albumObj?.id ? `dz-alb-${albumObj.id}` : `ytm-alb-${vid}`,
      durationSec: dur,
      artworkUrl: art,
      explicit: Boolean(row.explicit_lyrics),
      source: 'ytm',
    });
  }

  for (const row of artistRows) {
    const idNum = row.id;
    const name = String(row.name || '').trim();
    if (!idNum || !name) continue;
    const browseId = `dz-art-${idNum}`;
    const art = String(row.picture_xl || row.picture_big || row.picture_medium || '');
    const fans = typeof row.nb_fan === 'number' && row.nb_fan > 0 ? `${Math.round(row.nb_fan / 1000)}K fans` : 'Artist';
    artists.push({
      type: 'artist',
      id: browseId,
      browseId,
      title: name,
      subtitle: fans,
      artworkUrl: art,
      artist: name,
      artistId: browseId,
    });
  }

  for (const row of albumRows) {
    const idNum = row.id;
    const title = String(row.title || '').trim();
    if (!idNum || !title) continue;
    const artistObj = row.artist as { id?: number; name?: string } | undefined;
    const browseId = `dz-alb-${idNum}`;
    const art = String(row.cover_xl || row.cover_big || row.cover_medium || '');
    albums.push({
      type: 'album',
      id: browseId,
      browseId,
      title,
      subtitle: artistObj?.name ? `Album • ${artistObj.name}` : 'Album',
      artworkUrl: art,
      artist: artistObj?.name,
      artistId: artistObj?.id ? `dz-art-${artistObj.id}` : undefined,
    });
  }

  for (const row of playlistRows) {
    const idNum = row.id;
    const title = String(row.title || '').trim();
    if (!idNum || !title) continue;
    const userObj = row.user as { name?: string } | undefined;
    const browseId = `dz-pl-${idNum}`;
    const art = String(row.picture_xl || row.picture_big || row.picture_medium || '');
    const nbTracks = typeof row.nb_tracks === 'number' ? `${row.nb_tracks} songs` : 'Playlist';
    playlists.push({
      type: 'playlist',
      id: browseId,
      browseId,
      title,
      subtitle: userObj?.name ? `${nbTracks} • ${userObj.name}` : nbTracks,
      artworkUrl: art,
      artist: userObj?.name,
    });
  }

  return { songs, albums, artists, playlists };
}

async function fetchYtmWebRemixSearch(query: string, params?: string): Promise<Record<string, unknown> | null> {
  const payload: Record<string, unknown> = {
    context: {
      client: {
        clientName: 'WEB_REMIX',
        clientVersion: '1.20241127.01.00',
        hl: 'en',
        gl: 'US',
      },
    },
    query,
  };
  if (params) payload.params = params;

  try {
    const res = await fetchWithTimeout(
      'https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: '*/*',
          'User-Agent': FETCH_HEADERS['User-Agent'],
          'X-Youtube-Client-Name': '67',
          'X-Youtube-Client-Version': '1.20241127.01.00',
          Origin: 'https://music.youtube.com',
          Referer: 'https://music.youtube.com/',
        },
        body: JSON.stringify(payload),
      },
      2200,
    );
    if (!res.ok) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function parseDurationSimple(text: string): number {
  const parts = String(text || '')
    .trim()
    .split(':')
    .map((n) => Number(n));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

async function searchYouTubeVideosDirect(query: string): Promise<YtmTrack[]> {
  const clean = query.trim();
  if (!clean) return [];
  try {
    const res = await fetchWithTimeout(
      'https://www.youtube.com/youtubei/v1/search?prettyPrint=false',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': FETCH_HEADERS['User-Agent'],
        },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'WEB',
              clientVersion: '2.20241126.01.00',
              hl: 'en',
              gl: 'US',
            },
          },
          query: clean,
          params: 'EgIQAQ%3D%3D',
        }),
      },
      3000,
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      contents?: {
        twoColumnSearchResultsRenderer?: {
          primaryContents?: {
            sectionListRenderer?: {
              contents?: Array<{
                itemSectionRenderer?: {
                  contents?: Array<{
                    videoRenderer?: {
                      videoId?: string;
                      title?: { runs?: Array<{ text?: string }> };
                      ownerText?: {
                        runs?: Array<{ text?: string; navigationEndpoint?: { browseEndpoint?: { browseId?: string } } }>;
                      };
                      lengthText?: { simpleText?: string };
                      thumbnail?: { thumbnails?: Array<{ url?: string }> };
                    };
                  }>;
                };
              }>;
            };
          };
        };
      };
    };

    const sections = data.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
    const out: YtmTrack[] = [];
    for (const sec of sections) {
      for (const item of sec.itemSectionRenderer?.contents || []) {
        const vr = item.videoRenderer;
        const vid = vr?.videoId || '';
        if (!isValidVideoId(vid)) continue;
        const title = (vr?.title?.runs || []).map((r) => r.text || '').join('').trim();
        if (!title) continue;
        const ownerRun = vr?.ownerText?.runs?.[0];
        const author =
          (vr?.ownerText?.runs || []).map((r) => r.text || '').join('').replace(/\s*-\s*Topic$/i, '').trim() ||
          'YouTube Music';
        const durSec = parseDurationSimple(vr?.lengthText?.simpleText || '');
        if (durSec > 1800) continue;
        const thumbs = vr?.thumbnail?.thumbnails || [];
        const art =
          upgradeThumb(thumbs[thumbs.length - 1]?.url || thumbs[0]?.url, 544) ||
          `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
        out.push({
          id: `ytm-${vid}`,
          videoId: vid,
          title,
          artist: author,
          artistId: ownerRun?.navigationEndpoint?.browseEndpoint?.browseId || `ytm-art-${vid}`,
          album: 'YouTube Music',
          albumId: `ytm-alb-${vid}`,
          durationSec: durSec > 0 ? durSec : 200,
          artworkUrl: art,
          source: 'ytm',
        });
        if (out.length >= 16) return out;
      }
    }
    return out;
  } catch {
    return [];
  }
}

async function searchYtm(query: string, scope: 'all' | 'songs' | 'albums' | 'artists' | 'playlists' = 'all') {
  const cleanQuery = query.trim();
  if (!cleanQuery) return { songs: [], albums: [], artists: [], playlists: [] };

  const cacheKey = `${scope}::${cleanQuery.toLowerCase()}`;
  const cached = ytmSearchCache.get(cacheKey);
  if (cached && Date.now() - cached.at < YTM_SEARCH_CACHE_TTL_MS) {
    return cached.data;
  }

  const songs: YtmTrack[] = [];
  const albums: YtmCardItem[] = [];
  const artists: YtmCardItem[] = [];
  const playlists: YtmCardItem[] = [];

  const addTrack = (t: YtmTrack | null) => {
    if (t && !songs.some((s) => s.videoId === t.videoId)) songs.push(t);
  };
  const addCard = (c: YtmCardItem | null) => {
    if (!c) return;
    if (c.type === 'album' && !albums.some((a) => a.id === c.id)) albums.push(c);
    else if (c.type === 'artist' && !artists.some((a) => a.id === c.id)) artists.push(c);
    else if (c.type === 'playlist' && !playlists.some((p) => p.id === c.id)) playlists.push(c);
  };

  const ingestRawSearchJson = (
    doc: Record<string, unknown> | null,
    expectedType?: YtmCardItem['type'],
  ) => {
    if (!doc) return;
    const tabs = (doc.contents as { tabbedSearchResultsRenderer?: { tabs?: Array<{ tabRenderer?: { content?: { sectionListRenderer?: { contents?: unknown[] } } } }> } } | undefined)
      ?.tabbedSearchResultsRenderer?.tabs;
    const sections = tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents;
    if (!Array.isArray(sections)) return;

    const handleListRenderer = (item: Record<string, unknown>, fbArtist?: string, fbArtistId?: string) => {
      const parsed = parseRawFlexRenderer(item, fbArtist, fbArtistId);
      if (parsed.track) {
        addTrack(parsed.track);
      } else if (parsed.card) {
        addCard(expectedType ? { ...parsed.card, type: expectedType } : parsed.card);
      }
    };

    for (const sec of sections) {
      if (!sec || typeof sec !== 'object') continue;
      const s = sec as Record<string, unknown>;

      if (s.musicCardShelfRenderer && typeof s.musicCardShelfRenderer === 'object') {
        const card = s.musicCardShelfRenderer as Record<string, unknown>;
        const titleRuns = (card.title as { runs?: RawRun[] } | undefined)?.runs;
        const subRuns = (card.subtitle as { runs?: RawRun[] } | undefined)?.runs;
        const cardTitle = rawRunsText(titleRuns);
        const cardSub = rawRunsText(subRuns);
        const ep = (card.onTap || titleRuns?.[0]?.navigationEndpoint) as RawRun['navigationEndpoint'] | undefined;
        const topVid = ep?.watchEndpoint?.videoId;
        const topBrowse = ep?.browseEndpoint;
        const topPageType = topBrowse?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType || '';
        const cardArt = rawPickThumb(card, 544);

        let fbArtist: string | undefined;
        let fbArtistId: string | undefined;

        if (topVid && isValidVideoId(topVid) && cardTitle) {
          const artistRuns = (subRuns || []).filter((r) => {
            const pt = r.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType || '';
            const bid = r.navigationEndpoint?.browseEndpoint?.browseId || '';
            return pt.includes('ARTIST') || bid.startsWith('UC');
          });
          let cardArtist = artistRuns.map((r) => r.text).filter(Boolean).join(', ');
          if (!cardArtist && cardSub) {
            cardArtist =
              cardSub
                .split('•')
                .map((p) => p.trim())
                .find((p) => p && !/^(song|video|\d+:\d+)/i.test(p) && !/^\d[\d.,]*[KMB]?\s*(views|plays)/i.test(p)) || '';
          }
          addTrack({
            id: `ytm-${topVid}`,
            videoId: topVid,
            title: cardTitle,
            artist: cardArtist || 'YouTube Music',
            artistId: artistRuns[0]?.navigationEndpoint?.browseEndpoint?.browseId || `ytm-art-${topVid}`,
            album: 'Single',
            albumId: `ytm-alb-${topVid}`,
            durationSec: parseDurationText(cardSub) || 200,
            artworkUrl: cardArt || `https://i.ytimg.com/vi/${topVid}/hqdefault.jpg`,
            source: 'ytm',
          });
        } else if (topBrowse?.browseId && cardTitle) {
          let cardType: YtmCardItem['type'] = 'playlist';
          if (topPageType.includes('ARTIST') || topBrowse.browseId.startsWith('UC')) {
            cardType = 'artist';
            fbArtist = cardTitle;
            fbArtistId = topBrowse.browseId;
          } else if (topPageType.includes('ALBUM') || topBrowse.browseId.startsWith('MPRE')) {
            cardType = 'album';
          }
          addCard({
            type: cardType,
            id: topBrowse.browseId,
            browseId: topBrowse.browseId,
            title: cardTitle,
            subtitle: cardSub,
            artworkUrl: cardArt,
            artist: cardType === 'artist' ? cardTitle : undefined,
            artistId: cardType === 'artist' ? topBrowse.browseId : undefined,
          });
        }

        if (Array.isArray(card.contents)) {
          for (const sub of card.contents) {
            const list = (sub as { musicResponsiveListItemRenderer?: Record<string, unknown> })?.musicResponsiveListItemRenderer;
            if (list) handleListRenderer(list, fbArtist, fbArtistId);
          }
        }
      }

      if (s.musicShelfRenderer && typeof s.musicShelfRenderer === 'object') {
        const shelf = s.musicShelfRenderer as { contents?: unknown[] };
        for (const sub of shelf.contents || []) {
          const list = (sub as { musicResponsiveListItemRenderer?: Record<string, unknown> })?.musicResponsiveListItemRenderer;
          if (list) handleListRenderer(list);
        }
      }

      if (s.itemSectionRenderer && typeof s.itemSectionRenderer === 'object') {
        const isec = s.itemSectionRenderer as { contents?: unknown[] };
        for (const sub of isec.contents || []) {
          const list = (sub as { musicResponsiveListItemRenderer?: Record<string, unknown> })?.musicResponsiveListItemRenderer;
          if (list) handleListRenderer(list);
        }
      }
    }
  };

  const tryYtmDirect = async (): Promise<SearchBucket | null> => {
    if (Date.now() < ytmSearchBlockedUntil) return null;
    const localSongs: YtmTrack[] = [];
    const localAlbums: YtmCardItem[] = [];
    const localArtists: YtmCardItem[] = [];
    const localPlaylists: YtmCardItem[] = [];

    const addLocalTrack = (t: YtmTrack | null) => {
      if (t && !localSongs.some((s) => s.videoId === t.videoId)) localSongs.push(t);
    };
    const addLocalCard = (c: YtmCardItem | null) => {
      if (!c) return;
      if (c.type === 'album' && !localAlbums.some((a) => a.id === c.id)) localAlbums.push(c);
      else if (c.type === 'artist' && !localArtists.some((a) => a.id === c.id)) localArtists.push(c);
      else if (c.type === 'playlist' && !localPlaylists.some((p) => p.id === c.id)) localPlaylists.push(c);
    };

    const ingestIntoLocal = (doc: Record<string, unknown> | null, expectedType?: YtmCardItem['type']) => {
      if (!doc) return;
      const tabs = (doc.contents as { tabbedSearchResultsRenderer?: { tabs?: Array<{ tabRenderer?: { content?: { sectionListRenderer?: { contents?: unknown[] } } } }> } } | undefined)
        ?.tabbedSearchResultsRenderer?.tabs;
      const sections = tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents;
      if (!Array.isArray(sections)) return;

      const handleList = (item: Record<string, unknown>, fbArtist?: string, fbArtistId?: string) => {
        const parsed = parseRawFlexRenderer(item, fbArtist, fbArtistId);
        if (parsed.track) addLocalTrack(parsed.track);
        else if (parsed.card) addLocalCard(expectedType ? { ...parsed.card, type: expectedType } : parsed.card);
      };

      for (const sec of sections) {
        if (!sec || typeof sec !== 'object') continue;
        const s = sec as Record<string, unknown>;
        if (s.musicCardShelfRenderer && typeof s.musicCardShelfRenderer === 'object') {
          const card = s.musicCardShelfRenderer as Record<string, unknown>;
          const titleRuns = (card.title as { runs?: RawRun[] } | undefined)?.runs;
          const subRuns = (card.subtitle as { runs?: RawRun[] } | undefined)?.runs;
          const cardTitle = rawRunsText(titleRuns);
          const cardSub = rawRunsText(subRuns);
          const ep = (card.onTap || titleRuns?.[0]?.navigationEndpoint) as RawRun['navigationEndpoint'] | undefined;
          const topVid = ep?.watchEndpoint?.videoId;
          const topBrowse = ep?.browseEndpoint;
          const topPageType = topBrowse?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType || '';
          const cardArt = rawPickThumb(card, 544);
          let fbArtist: string | undefined;
          let fbArtistId: string | undefined;
          if (topVid && isValidVideoId(topVid) && cardTitle) {
            const artistRuns = (subRuns || []).filter((r) => {
              const pt = r.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType || '';
              const bid = r.navigationEndpoint?.browseEndpoint?.browseId || '';
              return pt.includes('ARTIST') || bid.startsWith('UC');
            });
            let cardArtist = artistRuns.map((r) => r.text).filter(Boolean).join(', ');
            if (!cardArtist && cardSub) {
              cardArtist = cardSub.split('•').map((p) => p.trim()).find((p) => p && !/^(song|video|\d+:\d+)/i.test(p) && !/^\d[\d.,]*[KMB]?\s*(views|plays)/i.test(p)) || '';
            }
            addLocalTrack({
              id: `ytm-${topVid}`,
              videoId: topVid,
              title: cardTitle,
              artist: cardArtist || 'YouTube Music',
              artistId: artistRuns[0]?.navigationEndpoint?.browseEndpoint?.browseId || `ytm-art-${topVid}`,
              album: 'Single',
              albumId: `ytm-alb-${topVid}`,
              durationSec: parseDurationText(cardSub) || 200,
              artworkUrl: cardArt || `https://i.ytimg.com/vi/${topVid}/hqdefault.jpg`,
              source: 'ytm',
            });
          } else if (topBrowse?.browseId && cardTitle) {
            let cardType: YtmCardItem['type'] = 'playlist';
            if (topPageType.includes('ARTIST') || topBrowse.browseId.startsWith('UC')) {
              cardType = 'artist';
              fbArtist = cardTitle;
              fbArtistId = topBrowse.browseId;
            } else if (topPageType.includes('ALBUM') || topBrowse.browseId.startsWith('MPRE')) {
              cardType = 'album';
            }
            addLocalCard({
              type: cardType,
              id: topBrowse.browseId,
              browseId: topBrowse.browseId,
              title: cardTitle,
              subtitle: cardSub,
              artworkUrl: cardArt,
              artist: cardType === 'artist' ? cardTitle : undefined,
              artistId: cardType === 'artist' ? topBrowse.browseId : undefined,
            });
          }
          if (Array.isArray(card.contents)) {
            for (const sub of card.contents) {
              const list = (sub as { musicResponsiveListItemRenderer?: Record<string, unknown> })?.musicResponsiveListItemRenderer;
              if (list) handleList(list, fbArtist, fbArtistId);
            }
          }
        }
        if (s.musicShelfRenderer && typeof s.musicShelfRenderer === 'object') {
          const shelf = s.musicShelfRenderer as { contents?: unknown[] };
          for (const sub of shelf.contents || []) {
            const list = (sub as { musicResponsiveListItemRenderer?: Record<string, unknown> })?.musicResponsiveListItemRenderer;
            if (list) handleList(list);
          }
        }
        if (s.itemSectionRenderer && typeof s.itemSectionRenderer === 'object') {
          const isec = s.itemSectionRenderer as { contents?: unknown[] };
          for (const sub of isec.contents || []) {
            const list = (sub as { musicResponsiveListItemRenderer?: Record<string, unknown> })?.musicResponsiveListItemRenderer;
            if (list) handleList(list);
          }
        }
      }
    };

    if (scope === 'all') {
      const [allDoc, songsDoc] = await Promise.all([
        fetchYtmWebRemixSearch(cleanQuery),
        fetchYtmWebRemixSearch(cleanQuery, YTM_SCOPE_PARAMS.songs),
      ]);
      ingestIntoLocal(allDoc);
      ingestIntoLocal(songsDoc);
    } else {
      const doc = await fetchYtmWebRemixSearch(cleanQuery, YTM_SCOPE_PARAMS[scope]);
      const expectedType =
        scope === 'albums' ? 'album' : scope === 'artists' ? 'artist' : scope === 'playlists' ? 'playlist' : undefined;
      ingestIntoLocal(doc, expectedType);
    }

    if (localSongs.length === 0 && localAlbums.length === 0 && localArtists.length === 0 && localPlaylists.length === 0) {
      return null;
    }
    return { songs: localSongs, albums: localAlbums, artists: localArtists, playlists: localPlaylists };
  };

  // Start resilient direct YouTube + Piped + Deezer searches immediately in parallel alongside fast YTM check
  const ytDirectPromise =
    scope === 'all' || scope === 'songs'
      ? searchYouTubeVideosDirect(cleanQuery).catch((): YtmTrack[] => [])
      : Promise.resolve([] as YtmTrack[]);
  const pipedPromise = searchPipedCatalog(cleanQuery, scope).catch((): SearchBucket => ({ songs: [], albums: [], artists: [], playlists: [] }));
  const deezerPromise = searchDeezerCatalog(cleanQuery, scope).catch((): SearchBucket => ({ songs: [], albums: [], artists: [], playlists: [] }));

  let directResult: SearchBucket | null = null;
  if (Date.now() >= ytmSearchBlockedUntil) {
    directResult = await Promise.race([
      tryYtmDirect(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 3200)),
    ]);
    if (!directResult) {
      // YTM is being tarpitted/slow in this edge region — bypass it for 3 minutes
      ytmSearchBlockedUntil = Date.now() + 3 * 60 * 1000;
    }
  }

  if (directResult) {
    if ((scope === 'all' || scope === 'songs') && directResult.songs.length === 0) {
      const ytFallbackSongs = await ytDirectPromise;
      for (const t of ytFallbackSongs) {
        if (!directResult.songs.some((s) => s.videoId === t.videoId)) {
          directResult.songs.push(t);
        }
      }
    }
    const result = directResult;
    ytmSearchCache.set(cacheKey, { data: result, at: Date.now() });
    if (ytmSearchCache.size > 100) {
      const firstKey = ytmSearchCache.keys().next().value;
      if (firstKey) ytmSearchCache.delete(firstKey);
    }
    return result;
  }

  const [ytDirectSongs, piped, deezer] = await Promise.all([ytDirectPromise, pipedPromise, deezerPromise]);

  // Merge direct YouTube (always real 11-char IDs) + Piped + Deezer (only if YouTube/Piped found nothing)
  const normQ = normalizeText(cleanQuery);
  const trackKeys = new Set<string>();
  const trackMatchScore = (t: YtmTrack): number => {
    const nt = normalizeText(t.title);
    const na = normalizeText(t.artist);
    let score = isValidVideoId(t.videoId) ? 4 : 0;
    if (nt === normQ) score += 20;
    else if (nt.startsWith(normQ)) score += 12;
    else if (nt.includes(normQ)) score += 7;
    if (na === normQ) score += 10;
    else if (na.includes(normQ)) score += 5;
    score += tokenContainment(`${t.title} ${t.artist}`, cleanQuery) * 6;
    return score;
  };

  for (const t of [...piped.songs, ...ytDirectSongs]) {
    const tk = `${normalizeText(t.title)}::${normalizeText(t.artist.split(',')[0] || t.artist)}`;
    trackKeys.add(tk);
    addTrack(t);
  }
  if (songs.length === 0) {
    for (const t of deezer.songs) {
      const tk = `${normalizeText(t.title)}::${normalizeText(t.artist.split(',')[0] || t.artist)}`;
      if (!trackKeys.has(tk)) {
        trackKeys.add(tk);
        addTrack(t);
      }
    }
  }
  songs.sort((a, b) => trackMatchScore(b) - trackMatchScore(a));

  const seenArtistNames = new Set<string>();
  for (const a of piped.artists) {
    seenArtistNames.add(normalizeText(a.title));
    addCard(a);
  }
  for (const a of deezer.artists) {
    if (!seenArtistNames.has(normalizeText(a.title))) {
      seenArtistNames.add(normalizeText(a.title));
      addCard(a);
    }
  }

  const seenAlbumNames = new Set<string>();
  for (const alb of deezer.albums) {
    seenAlbumNames.add(normalizeText(alb.title));
    addCard(alb);
  }
  for (const alb of piped.albums) {
    if (!seenAlbumNames.has(normalizeText(alb.title))) {
      seenAlbumNames.add(normalizeText(alb.title));
      addCard(alb);
    }
  }

  for (const pl of [...piped.playlists, ...deezer.playlists]) {
    addCard(pl);
  }

  // Last-resort fallback via youtubei.js only if all three providers returned nothing for songs
  if ((scope === 'all' || scope === 'songs') && songs.length === 0) {
    try {
      const yt = await getYt();
      const ytRes = await Promise.race([
        yt.search(cleanQuery, { type: 'video' }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
      ]);
      for (const v of ytRes?.videos || []) {
        addTrack(toYtmTrackFromYoutubeSearch(v as unknown as Record<string, unknown>, cleanQuery, 'YouTube'));
      }
    } catch {
      // ignore fallback error
    }
  }

  const result = { songs, albums, artists, playlists };
  if (songs.length > 0 || albums.length > 0 || artists.length > 0 || playlists.length > 0) {
    ytmSearchCache.set(cacheKey, { data: result, at: Date.now() });
    if (ytmSearchCache.size > 100) {
      const firstKey = ytmSearchCache.keys().next().value;
      if (firstKey) ytmSearchCache.delete(firstKey);
    }
  }
  return result;
}

async function getYtmSuggestions(query: string): Promise<string[]> {
  const clean = query.trim();
  if (!clean) return [];
  try {
    const res = await fetchWithTimeout(
      'https://music.youtube.com/youtubei/v1/music/get_search_suggestions?prettyPrint=false',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': FETCH_HEADERS['User-Agent'],
          Origin: 'https://music.youtube.com',
          Referer: 'https://music.youtube.com/',
        },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'WEB_REMIX',
              clientVersion: '1.20241127.01.00',
              hl: 'en',
              gl: 'US',
            },
          },
          input: clean,
        }),
      },
      4000,
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      contents?: Array<{
        searchSuggestionsSectionRenderer?: {
          contents?: Array<{
            searchSuggestionRenderer?: {
              suggestion?: { runs?: RawRun[] };
            };
          }>;
        };
      }>;
    };
    const out: string[] = [];
    for (const sec of data.contents || []) {
      for (const item of sec.searchSuggestionsSectionRenderer?.contents || []) {
        const txt = rawRunsText(item.searchSuggestionRenderer?.suggestion?.runs);
        if (txt && !out.includes(txt)) out.push(txt);
      }
    }
    return out.slice(0, 8);
  } catch {
    return [];
  }
}

async function getYtmHome(): Promise<{ sections: YtmSection[]; quickPicks: YtmTrack[] }> {
  const now = Date.now();
  if (homeFeedCache.data && now - homeFeedCache.at < 5 * 60 * 1000) {
    return homeFeedCache.data;
  }

  const sections: YtmSection[] = [];
  const quickPicks: YtmTrack[] = [];

  try {
    const yt = await getYt();
    const feed = await yt.music.getHomeFeed();
    for (const sec of feed.sections || []) {
      const title = textOf((sec as { header?: { title?: unknown } }).header?.title) || 'Listen Again';
      const items: YtmCardItem[] = [];
      for (const raw of (sec as { contents?: unknown[] }).contents || []) {
        const track = parseYtmTrack(raw);
        if (track && quickPicks.length < 16 && !quickPicks.some((q) => q.videoId === track.videoId)) {
          quickPicks.push(track);
        }
        const card = parseYtmCard(raw);
        if (card) items.push(card);
      }
      if (items.length > 0) {
        sections.push({ title, items: items.slice(0, 12) });
      }
    }
  } catch {
    // Fallback to search-seeded Quick Picks below
  }

  if (quickPicks.length < 12) {
    const topHits = await searchYtm('Global Top Songs', 'songs').catch(() => ({ songs: [] as YtmTrack[] }));
    for (const s of topHits.songs) {
      if (!quickPicks.some((q) => q.videoId === s.videoId)) quickPicks.push(s);
    }
  }

  const data = { sections, quickPicks: quickPicks.slice(0, 16) };
  if (data.quickPicks.length > 0 || data.sections.length > 0) {
    homeFeedCache.data = data;
    homeFeedCache.at = now;
  }
  return data;
}

async function getYtmExplore() {
  const now = Date.now();
  if (exploreFeedCache.data && now - exploreFeedCache.at < 5 * 60 * 1000) {
    return exploreFeedCache.data;
  }

  const trending: YtmTrack[] = [];
  const newReleases: YtmCardItem[] = [];
  const playlists: YtmCardItem[] = [];
  const moods: string[] = [];

  try {
    const yt = await getYt();
    const exp = await yt.music.getExplore();
    for (const sec of exp.sections || []) {
      const header = textOf((sec as { header?: { title?: unknown } }).header?.title).toLowerCase();
      for (const raw of (sec as { contents?: unknown[] }).contents || []) {
        const rec = raw as Record<string, unknown>;
        if (rec.type === 'MusicNavigationButton') {
          const label = textOf(rec.button_text);
          if (label && moods.length < 20) moods.push(label);
          continue;
        }
        if (header.includes('trending') || rec.type === 'MusicResponsiveListItem') {
          const t = parseYtmTrack(rec);
          if (t && !trending.some((x) => x.videoId === t.videoId)) trending.push(t);
        } else {
          const c = parseYtmCard(rec);
          if (c) {
            if (c.type === 'album') newReleases.push(c);
            else playlists.push(c);
          }
        }
      }
    }
  } catch {
    // Fallback below
  }

  if (trending.length === 0) {
    const fallback = await searchYtm('Trending Music', 'songs').catch(() => ({ songs: [] as YtmTrack[] }));
    trending.push(...fallback.songs);
  }

  const data = {
    trending: trending.slice(0, 20),
    newReleases: newReleases.slice(0, 18),
    playlists: playlists.slice(0, 12),
    moods,
  };
  exploreFeedCache.data = data;
  exploreFeedCache.at = now;
  return data;
}

async function getYtmAlbum(browseId: string) {
  if (browseId.startsWith('dz-alb-')) {
    const dzId = browseId.slice('dz-alb-'.length);
    const res = await fetchWithTimeout(`https://api.deezer.com/album/${encodeURIComponent(dzId)}`, {}, 5000);
    if (!res.ok) throw new Error('Album not found');
    const alb = (await res.json()) as {
      title?: string;
      release_date?: string;
      cover_xl?: string;
      cover_big?: string;
      artist?: { id?: number; name?: string };
      tracks?: { data?: Array<{ id?: number; title?: string; duration?: number; explicit_lyrics?: boolean; artist?: { id?: number; name?: string } }> };
    };
    const title = alb.title || 'Album';
    const art = alb.cover_xl || alb.cover_big || '';
    const artistName = alb.artist?.name || 'Artist';
    const rawTracks: YtmTrack[] = (alb.tracks?.data || [])
      .filter((t) => t.id && t.title)
      .map((t) => ({
        id: `dz-${t.id}`,
        videoId: `dz-${t.id}`,
        title: String(t.title),
        artist: t.artist?.name || artistName,
        artistId: t.artist?.id ? `dz-art-${t.artist.id}` : alb.artist?.id ? `dz-art-${alb.artist.id}` : browseId,
        album: title,
        albumId: browseId,
        durationSec: typeof t.duration === 'number' && t.duration > 0 ? Math.round(t.duration) : 200,
        artworkUrl: art,
        explicit: Boolean(t.explicit_lyrics),
        source: 'ytm',
      }));

    // Pre-resolve YouTube videoIds for album tracks in parallel so clicking tracks starts immediately
    const tracks = await Promise.all(
      rawTracks.slice(0, 20).map(async (tr) => {
        const ytVid = await resolveYouTubeVideoId({
          videoId: tr.videoId,
          title: tr.title,
          artist: tr.artist,
        }).catch(() => '');
        return isValidVideoId(ytVid) ? { ...tr, id: `ytm-${ytVid}`, videoId: ytVid } : tr;
      }),
    );
    if (rawTracks.length > 20) {
      tracks.push(...rawTracks.slice(20));
    }

    return {
      id: browseId,
      title,
      subtitle: `${artistName}${alb.release_date ? ` · ${alb.release_date.slice(0, 4)}` : ''}`,
      description: `${title} by ${artistName}`,
      artworkUrl: art,
      tracks,
    };
  }

  if (browseId.startsWith('OLAK')) {
    const yt = await getYt();
    let title = 'Album';
    let subtitle = 'Album';
    const tracks: YtmTrack[] = [];

    try {
      const ytmPl = await yt.music.getPlaylist(`VL${browseId}`);
      const hdr = ytmPl.header as { title?: unknown; subtitle?: unknown } | undefined;
      title = textOf(hdr?.title) || title;
      subtitle = textOf(hdr?.subtitle) || subtitle;
      const art = pickThumb(hdr, 544);
      for (const raw of ytmPl.items || []) {
        const parsed = parseYtmTrack(raw);
        if (parsed) {
          tracks.push({
            ...parsed,
            album: title,
            albumId: browseId,
            artworkUrl: parsed.artworkUrl || art,
          });
        }
      }
    } catch {
      // try standard getPlaylist below
    }

    if (tracks.length === 0) {
      const pl = await yt.getPlaylist(browseId);
      title = pl.info?.title?.replace(/^Album\s*[-–]\s*/i, '').trim() || title;
      subtitle = pl.info?.author?.name ? `Album · ${pl.info.author.name}` : subtitle;
      for (const raw of pl.items || []) {
        const item = raw as unknown as Record<string, unknown>;
        const vid = String(item.id || item.video_id || '');
        if (!isValidVideoId(vid)) continue;
        const author = item.author as { name?: string; channel_id?: string } | undefined;
        const dur = item.duration as { seconds?: number } | undefined;
        const thumbs = item.thumbnails as Array<{ url?: string }> | undefined;
        tracks.push({
          id: `ytm-${vid}`,
          videoId: vid,
          title: textOf(item.title) || 'Track',
          artist: (author?.name || pl.info?.author?.name || 'Artist').replace(/\s*-\s*Topic$/i, '').trim(),
          artistId: author?.channel_id || `ytm-art-${vid}`,
          album: title,
          albumId: browseId,
          durationSec: typeof dur?.seconds === 'number' && dur.seconds > 0 ? Math.round(dur.seconds) : 200,
          artworkUrl: upgradeThumb(thumbs?.[0]?.url, 544) || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
          source: 'ytm',
        });
      }
    } else if (title === 'Album') {
      const pl = await yt.getPlaylist(browseId).catch(() => null);
      if (pl?.info?.title) {
        title = pl.info.title.replace(/^Album\s*[-–]\s*/i, '').trim() || title;
        for (const tr of tracks) tr.album = title;
      }
    }

    return {
      id: browseId,
      title,
      subtitle,
      description: subtitle,
      artworkUrl: tracks[0]?.artworkUrl || '',
      tracks,
    };
  }

  const yt = await getYt();
  const alb = await yt.music.getAlbum(browseId);
  const title = textOf(alb.header?.title) || 'Album';
  const subtitle = textOf(alb.header?.subtitle);
  const artworkUrl = pickThumb(alb.header, 544);
  const tracks: YtmTrack[] = [];
  for (const raw of alb.contents || []) {
    const parsed = parseYtmTrack(raw);
    if (parsed) {
      tracks.push({
        ...parsed,
        album: title,
        albumId: browseId,
        artworkUrl: parsed.artworkUrl || artworkUrl,
      });
    }
  }
  return {
    id: browseId,
    title,
    subtitle,
    description: textOf(alb.header?.description) || subtitle,
    artworkUrl: artworkUrl || tracks[0]?.artworkUrl || '',
    tracks,
  };
}

async function getYtmArtist(browseId: string) {
  if (browseId.startsWith('dz-art-')) {
    const dzId = browseId.slice('dz-art-'.length);
    const [artRes, topRes, albRes] = await Promise.all([
      fetchWithTimeout(`https://api.deezer.com/artist/${encodeURIComponent(dzId)}`, {}, 5000),
      fetchWithTimeout(`https://api.deezer.com/artist/${encodeURIComponent(dzId)}/top?limit=25`, {}, 5000),
      fetchWithTimeout(`https://api.deezer.com/artist/${encodeURIComponent(dzId)}/albums?limit=20`, {}, 5000),
    ]);
    if (!artRes.ok) throw new Error('Artist not found');
    const art = (await artRes.json()) as { name?: string; nb_fan?: number; picture_xl?: string; picture_big?: string };
    const topJson = topRes.ok ? ((await topRes.json()) as { data?: Array<Record<string, unknown>> }) : { data: [] };
    const albJson = albRes.ok ? ((await albRes.json()) as { data?: Array<Record<string, unknown>> }) : { data: [] };
    const name = art.name || 'Artist';
    const artUrl = art.picture_xl || art.picture_big || '';
    const topSongs: YtmTrack[] = (topJson.data || [])
      .filter((t) => t.id && t.title)
      .map((t) => {
        const albObj = t.album as { id?: number; title?: string; cover_xl?: string; cover_big?: string } | undefined;
        return {
          id: `dz-${t.id}`,
          videoId: `dz-${t.id}`,
          title: String(t.title),
          artist: name,
          artistId: browseId,
          album: String(albObj?.title || 'Single'),
          albumId: albObj?.id ? `dz-alb-${albObj.id}` : `dz-alb-${t.id}`,
          durationSec: typeof t.duration === 'number' && t.duration > 0 ? Math.round(t.duration) : 200,
          artworkUrl: albObj?.cover_xl || albObj?.cover_big || artUrl,
          explicit: Boolean(t.explicit_lyrics),
          source: 'ytm',
        };
      });
    const albums: YtmCardItem[] = (albJson.data || [])
      .filter((a) => a.id && a.title)
      .map((a) => ({
        type: 'album' as const,
        id: `dz-alb-${a.id}`,
        browseId: `dz-alb-${a.id}`,
        title: String(a.title),
        subtitle: a.release_date ? `Album · ${String(a.release_date).slice(0, 4)}` : 'Album',
        artworkUrl: String(a.cover_xl || a.cover_big || artUrl),
        artist: name,
        artistId: browseId,
      }));
    return {
      id: browseId,
      name,
      subscribers: art.nb_fan ? `${Math.round(art.nb_fan / 1000)}K fans` : 'Artist',
      bio: `${name} catalog`,
      artworkUrl: artUrl || topSongs[0]?.artworkUrl || '',
      topSongs,
      albums,
    };
  }

  const yt = await getYt();
  const art = await yt.music.getArtist(browseId);
  const artHeader = art.header as {
    title?: unknown;
    subtitle?: unknown;
    description?: unknown;
    subscription_button?: { subscribe_accessibility_label?: unknown };
  } | undefined;
  const name = textOf(artHeader?.title) || 'Artist';
  const subscribers =
    textOf(artHeader?.subscription_button?.subscribe_accessibility_label) ||
    textOf(artHeader?.subtitle) ||
    'YouTube Music Artist';
  const artworkUrl = pickThumb(artHeader, 544);
  const description = textOf(artHeader?.description);

  const topSongs: YtmTrack[] = [];
  const albums: YtmCardItem[] = [];

  for (const sec of art.sections || []) {
    const header = textOf((sec as { header?: { title?: unknown } }).header?.title).toLowerCase();
    for (const raw of (sec as { contents?: unknown[] }).contents || []) {
      const rec = raw as Record<string, unknown>;
      if (rec.type === 'MusicResponsiveListItem' || rec.item_type === 'song') {
        const t = parseYtmTrack(rec);
        if (t) topSongs.push({ ...t, artist: t.artist || name, artistId: browseId });
      } else if (header.includes('album') || header.includes('single')) {
        const c = parseYtmCard(rec);
        if (c) albums.push({ ...c, type: 'album' });
      }
    }
  }

  return {
    id: browseId,
    name,
    subscribers,
    bio: description || `${name} on YouTube Music`,
    artworkUrl: artworkUrl || topSongs[0]?.artworkUrl || '',
    topSongs,
    albums,
  };
}

async function getYtmPlaylist(browseId: string) {
  if (browseId.startsWith('dz-pl-')) {
    const dzId = browseId.slice('dz-pl-'.length);
    const res = await fetchWithTimeout(`https://api.deezer.com/playlist/${encodeURIComponent(dzId)}`, {}, 5000);
    if (!res.ok) throw new Error('Playlist not found');
    const pl = (await res.json()) as {
      title?: string;
      picture_xl?: string;
      picture_big?: string;
      creator?: { name?: string };
      tracks?: { data?: Array<Record<string, unknown>> };
    };
    const title = pl.title || 'Playlist';
    const art = pl.picture_xl || pl.picture_big || '';
    const tracks: YtmTrack[] = (pl.tracks?.data || [])
      .filter((t) => t.id && t.title)
      .map((t) => {
        const artistObj = t.artist as { id?: number; name?: string } | undefined;
        const albObj = t.album as { id?: number; title?: string; cover_xl?: string; cover_big?: string } | undefined;
        return {
          id: `dz-${t.id}`,
          videoId: `dz-${t.id}`,
          title: String(t.title),
          artist: String(artistObj?.name || 'Artist'),
          artistId: artistObj?.id ? `dz-art-${artistObj.id}` : browseId,
          album: String(albObj?.title || 'Single'),
          albumId: albObj?.id ? `dz-alb-${albObj.id}` : browseId,
          durationSec: typeof t.duration === 'number' && t.duration > 0 ? Math.round(t.duration) : 200,
          artworkUrl: albObj?.cover_xl || albObj?.cover_big || art,
          explicit: Boolean(t.explicit_lyrics),
          source: 'ytm',
        };
      });
    return {
      id: browseId,
      title,
      subtitle: pl.creator?.name ? `Playlist · ${pl.creator.name}` : 'Playlist',
      artworkUrl: art || tracks[0]?.artworkUrl || '',
      tracks,
    };
  }

  const yt = await getYt();
  const pl = await yt.music.getPlaylist(browseId);
  const plHeader = pl.header as { title?: unknown; subtitle?: unknown } | undefined;
  const title = textOf(plHeader?.title) || 'Playlist';
  const subtitle = textOf(plHeader?.subtitle) || 'YouTube Music Playlist';
  const artworkUrl = pickThumb(plHeader, 544);
  const tracks: YtmTrack[] = [];
  for (const raw of pl.items || []) {
    const t = parseYtmTrack(raw);
    if (t) tracks.push(t);
  }
  return {
    id: browseId,
    title,
    subtitle,
    artworkUrl: artworkUrl || tracks[0]?.artworkUrl || '',
    tracks,
  };
}

async function getYtmUpNext(videoId: string): Promise<YtmTrack[]> {
  if (!isValidVideoId(videoId)) return [];
  const yt = await getYt();
  const up = await yt.music.getUpNext(videoId);
  const out: YtmTrack[] = [];
  for (const item of up.contents || []) {
    const parsed = parseYtmTrack(item);
    if (parsed && parsed.videoId !== videoId && !out.some((x) => x.videoId === parsed.videoId)) {
      out.push(parsed);
    }
  }
  return out.slice(0, 30);
}

// ---------- Lyrics & Music Video ----------

async function getSyncedLyrics(params: {
  title: string;
  artist: string;
  videoId?: string;
  durationSec?: number;
}): Promise<{ syncedLyrics: string | null; plainLyrics: string | null; source: string }> {
  const cleanTitle = params.title.replace(/\([^)]*\)|\[[^\]]*\]/g, '').trim();
  const cleanArtist = params.artist.split(',')[0]?.trim() || params.artist;

  try {
    const q = new URLSearchParams({ track_name: cleanTitle, artist_name: cleanArtist });
    if (params.durationSec && params.durationSec > 0) {
      q.set('duration', String(Math.round(params.durationSec)));
    }
    const r = await fetchWithTimeout(`https://lrclib.net/api/get?${q.toString()}`, {
      headers: { 'User-Agent': 'NGAFMusicWeb/1.4' },
    }, 4500);
    if (r.ok) {
      const data = (await r.json()) as { syncedLyrics?: string; plainLyrics?: string };
      if (data.syncedLyrics || data.plainLyrics) {
        return {
          syncedLyrics: data.syncedLyrics || null,
          plainLyrics: data.plainLyrics || null,
          source: 'LRCLIB',
        };
      }
    }
  } catch {
    // try search
  }

  try {
    const q = new URLSearchParams({ q: `${cleanArtist} ${cleanTitle}` });
    const r = await fetchWithTimeout(`https://lrclib.net/api/search?${q.toString()}`, {
      headers: { 'User-Agent': 'NGAFMusicWeb/1.4' },
    }, 4500);
    if (r.ok) {
      const arr = (await r.json()) as Array<{ syncedLyrics?: string; plainLyrics?: string }>;
      const match = arr.find((x) => Boolean(x.syncedLyrics)) || arr[0];
      if (match) {
        return {
          syncedLyrics: match.syncedLyrics || null,
          plainLyrics: match.plainLyrics || null,
          source: 'LRCLIB',
        };
      }
    }
  } catch {
    // fallback
  }

  if (params.videoId) {
    try {
      const yt = await getYt();
      const lyr = await yt.music.getLyrics(params.videoId);
      const text = textOf((lyr as { description?: unknown })?.description);
      if (text) {
        return { syncedLyrics: null, plainLyrics: text, source: 'YouTube Music' };
      }
    } catch {
      // ignore
    }
  }

  return { syncedLyrics: null, plainLyrics: null, source: 'none' };
}

async function resolveMusicVideo(params: {
  title: string;
  artist: string;
  fallbackVideoId?: string;
}): Promise<{ videoId: string; title: string; isMusicVideo: boolean }> {
  const cleanTitle = params.title.replace(/\([^)]*\)|\[[^\]]*\]/g, '').trim();
  const cleanArtist = (params.artist.split(',')[0] || params.artist).trim();
  const cacheKey = `${cleanArtist.toLowerCase()}::${cleanTitle.toLowerCase()}::${params.fallbackVideoId || ''}`;

  const cached = videoCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 30 * 60 * 1000) {
    return { videoId: cached.videoId, title: cached.title, isMusicVideo: cached.isMusicVideo };
  }

  try {
    const yt = await getYt();
    const query = `${cleanArtist} ${cleanTitle} official music video`;
    const search = await yt.search(query, { type: 'video' });
    const videos = (search.videos || []) as Array<{
      id?: string;
      video_id?: string;
      title?: { text?: string };
      duration?: { seconds?: number };
    }>;

    const mvRegex = /\b(official\s+(music\s+)?video|videoclip|m\/v|visualizer)\b/i;
    const banRegex = /\b(reaction|reacci[oó]n|tutorial|cover|karaoke|8d|nightcore|sped up|slowed|interview|1\s*hour)\b/i;

    let chosen: { videoId: string; title: string; isMusicVideo: boolean } | null = null;
    for (const v of videos.slice(0, 8)) {
      const vid = String(v.id || v.video_id || '');
      const t = v.title?.text || '';
      if (!/^[a-zA-Z0-9_-]{11}$/.test(vid)) continue;
      if (banRegex.test(t)) continue;
      const dur = v.duration?.seconds || 0;
      if (dur > 600 || (dur > 0 && dur < 45)) continue;
      if (mvRegex.test(t)) {
        chosen = { videoId: vid, title: t, isMusicVideo: true };
        break;
      }
      if (!chosen) {
        chosen = { videoId: vid, title: t, isMusicVideo: false };
      }
    }

    if (chosen) {
      videoCache.set(cacheKey, { ...chosen, at: Date.now() });
      return chosen;
    }
  } catch {
    // fallback below
  }

  const fb = params.fallbackVideoId && /^[a-zA-Z0-9_-]{11}$/.test(params.fallbackVideoId)
    ? params.fallbackVideoId
    : '';
  return { videoId: fb, title: params.title, isMusicVideo: false };
}

// ---------- Multi-Source Audio Stream Resolver (Worker Proxy) ----------

function isPrivateIpLiteral(host: string): boolean {
  const clean = host.replace(/^\[|\]$/g, '').replace(/^::ffff:/i, '').toLowerCase();
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(clean)) {
    const parts = clean.split('.').map(Number);
    if (parts.some((n) => Number.isNaN(n) || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (clean.includes(':')) {
    if (clean === '::1' || clean === '::') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80')) return true;
  }
  return false;
}

function assertSafeExternalUrl(rawUrl: string): URL {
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
    host.endsWith('.localhost') ||
    isPrivateIpLiteral(host)
  ) {
    throw new Error('Dirección de red no permitida.');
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
    const safeUrl = assertSafeExternalUrl(currentUrl);
    const res = await fetchWithTimeout(
      safeUrl.toString(),
      {
        ...options,
        redirect: 'manual',
        headers: {
          ...FETCH_HEADERS,
          ...(options.headers || {}),
        },
      },
      12000,
    );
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

async function getSoundCloudClientId(forceRefresh = false): Promise<string | null> {
  if (!forceRefresh && scClientIdCache && Date.now() - scClientIdCache.fetchedAt < 6 * 3600 * 1000) {
    return scClientIdCache.id;
  }
  try {
    const html = await fetchWithTimeout('https://soundcloud.com', { headers: FETCH_HEADERS }, 6000).then((r) =>
      r.text(),
    );
    const scriptUrls = Array.from(html.matchAll(/https:\/\/a-v2\.sndcdn\.com\/assets\/[^"']+\.js/g)).map((m) => m[0]);
    for (const sUrl of scriptUrls.slice(-6)) {
      const js = await fetchWithTimeout(sUrl, {}, 6000).then((r) => r.text());
      const m = js.match(/client_id\s*:\s*"([a-zA-Z0-9]{20,40})"/);
      if (m) {
        scClientIdCache = { id: m[1], fetchedAt: Date.now() };
        return m[1];
      }
    }
  } catch {
    // ignore
  }
  return scClientIdCache?.id || null;
}

async function probeStreamUrl(url: string): Promise<boolean> {
  try {
    const res = await fetchWithTimeout(
      url,
      {
        method: 'GET',
        headers: {
          Range: 'bytes=0-1',
          'User-Agent': FETCH_HEADERS['User-Agent'],
        },
      },
      5000,
    );
    res.body?.cancel().catch(() => {});
    return res.ok || res.status === 206;
  } catch {
    return false;
  }
}

async function fetchInnerTubeVisitorData(): Promise<string> {
  const configured = (workerRuntimeEnv.YT_VISITOR_DATA || '').trim();
  if (configured) return configured;
  try {
    const r = await fetchWithTimeout(
      'https://www.youtube.com/youtubei/v1/visitor_id?prettyPrint=false',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'com.google.android.youtube/19.44.38 (Linux; U; Android 14) gzip',
        },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'ANDROID',
              clientVersion: '19.44.38',
              hl: 'en',
              gl: 'US',
            },
          },
        }),
      },
      2500,
    );
    if (r.ok) {
      const j = (await r.json()) as { responseContext?: { visitorData?: string } };
      if (j.responseContext?.visitorData) return j.responseContext.visitorData;
    }
  } catch {
    // ignore
  }
  return '';
}

async function tryInnerTubeRestPlayerUrl(videoId: string): Promise<ResolvedStreamTarget | null> {
  const visitorData = await fetchInnerTubeVisitorData();
  const cookie = (workerRuntimeEnv.YTM_COOKIE || workerRuntimeEnv.YT_COOKIE || '').trim();
  const poToken = (workerRuntimeEnv.YT_PO_TOKEN || '').trim();

  const clients: Array<{
    name: string;
    version: string;
    ua: string;
    extra?: Record<string, unknown>;
  }> = [
    {
      name: 'ANDROID',
      version: '19.44.38',
      ua: 'com.google.android.youtube/19.44.38 (Linux; U; Android 14) gzip',
      extra: { androidSdkVersion: 34, osName: 'Android', osVersion: '14' },
    },
    {
      name: 'ANDROID_MUSIC',
      version: '7.29.52',
      ua: 'com.google.android.apps.youtube.music/7.29.52 (Linux; U; Android 14) gzip',
      extra: { androidSdkVersion: 34, osName: 'Android', osVersion: '14' },
    },
  ];

  for (const c of clients) {
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'User-Agent': c.ua,
      };
      if (cookie) headers.Cookie = cookie;
      if (visitorData) headers['X-Goog-Visitor-Id'] = visitorData;

      const body: Record<string, unknown> = {
        videoId,
        context: {
          client: {
            clientName: c.name,
            clientVersion: c.version,
            hl: 'en',
            gl: 'US',
            ...(visitorData ? { visitorData } : {}),
            ...(c.extra || {}),
          },
        },
        contentCheckOk: true,
        racyCheckOk: true,
      };
      if (poToken) {
        body.serviceIntegrityDimensions = { poToken };
      }

      const res = await fetchWithTimeout(
        'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
        {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
        },
        2600,
      );
      if (!res.ok) continue;
      const json = (await res.json()) as {
        playabilityStatus?: { status?: string };
        streamingData?: {
          adaptiveFormats?: Array<{ url?: string; mimeType?: string; bitrate?: number }>;
        };
      };
      if (json.playabilityStatus?.status !== 'OK') continue;

      const audioFormats = (json.streamingData?.adaptiveFormats || [])
        .filter((f) => f.url && f.mimeType?.startsWith('audio/'))
        .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
      const preferred = audioFormats.find((f) => f.mimeType?.includes('mp4')) || audioFormats[0];
      if (!preferred?.url) continue;

      if (await probeStreamUrl(preferred.url)) {
        const isMp4 = Boolean(preferred.mimeType?.includes('mp4'));
        return {
          url: preferred.url,
          mimeType: isMp4 ? 'audio/mp4' : 'audio/webm',
          provider: `YouTube Music InnerTube (${c.name})`,
          isPreview: false,
          resolvedAt: Date.now(),
        };
      }
    } catch {
      // try next client
    }
  }
  return null;
}

async function tryYoutubeDirectUrl(videoId: string): Promise<ResolvedStreamTarget | null> {
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return null;

  const hasAuthHints = Boolean(
    (workerRuntimeEnv.YTM_COOKIE || workerRuntimeEnv.YT_COOKIE || workerRuntimeEnv.YT_PO_TOKEN || '').trim(),
  );
  if (!hasAuthHints && Date.now() < ytDirectBlockedUntil) return null;

  let sawLoginBlock = false;
  try {
    const yt = await Promise.race([
      getPlayerYt(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2600)),
    ]);
    if (yt) {
      for (const client of ['ANDROID', 'ANDROID_VR'] as const) {
        try {
          const info = await Promise.race([
            yt.getBasicInfo(videoId, { client }),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 2400)),
          ]);
          if (!info) continue;
          if (info.playability_status?.status !== 'OK') {
            if (info.playability_status?.status === 'LOGIN_REQUIRED') sawLoginBlock = true;
            continue;
          }
          const fmts = (info.streaming_data?.adaptive_formats || [])
            .filter((f) => f.has_audio && !f.has_video)
            .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
          if (fmts.length === 0) continue;
          const preferred = fmts.find((f) => f.mime_type?.includes('mp4')) || fmts[0];
          const streamUrl =
            (typeof preferred.url === 'string' && preferred.url.startsWith('http') ? preferred.url : '') ||
            (await preferred.decipher(yt.session.player).catch(() => ''));
          if (streamUrl && (await probeStreamUrl(streamUrl))) {
            ytConsecutiveLoginBlocks = 0;
            ytDirectBlockedUntil = 0;
            const isMp4 = Boolean(preferred.mime_type?.includes('mp4'));
            return {
              url: streamUrl,
              mimeType: isMp4 ? 'audio/mp4' : 'audio/webm',
              provider: 'YouTube Music Direct',
              isPreview: false,
              resolvedAt: Date.now(),
            };
          }
        } catch {
          // try next client
        }
      }
    }
  } catch {
    ytPlayerClientPromise = null;
  }

  const restResolved = await tryInnerTubeRestPlayerUrl(videoId);
  if (restResolved) {
    ytConsecutiveLoginBlocks = 0;
    ytDirectBlockedUntil = 0;
    return restResolved;
  }

  if (sawLoginBlock && !hasAuthHints) {
    ytConsecutiveLoginBlocks += 1;
    if (ytConsecutiveLoginBlocks >= 2) {
      ytDirectBlockedUntil = Date.now() + 5 * 60 * 1000;
      ytPlayerClientPromise = null;
    }
  }
  return null;
}

async function tryPipedFallback(videoId: string): Promise<ResolvedStreamTarget | null> {
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return null;
  if (Date.now() < pipedBlockedUntil) return null;
  const instances = [
    'https://pipedapi.kavin.rocks',
    'https://pipedapi.adminforge.de',
    'https://api.piped.private.coffee',
  ];
  try {
    const result = await Promise.any(
      instances.map(async (base) => {
        const r = await fetchWithTimeout(`${base}/streams/${videoId}`, {}, 2500);
        if (!r.ok) throw new Error('Piped unavailable');
        const data = (await r.json()) as {
          audioStreams?: Array<{ url?: string; mimeType?: string; bitrate?: number }>;
        };
        const streams = (data.audioStreams || [])
          .filter((s) => s.url && s.url.startsWith('http'))
          .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
        const chosen = streams.find((s) => s.mimeType?.includes('mp4')) || streams[0];
        if (chosen?.url && (await probeStreamUrl(chosen.url))) {
          return {
            url: chosen.url,
            mimeType: chosen.mimeType?.split(';')[0] || 'audio/mp4',
            provider: 'YouTube Music Proxy',
            isPreview: false,
            resolvedAt: Date.now(),
          } satisfies ResolvedStreamTarget;
        }
        throw new Error('No playable stream');
      }),
    );
    return result;
  } catch {
    pipedBlockedUntil = Date.now() + 5 * 60 * 1000;
    return null;
  }
}

async function tryJioSaavn(title: string, artist: string, durationSec: number): Promise<ResolvedStreamTarget | null> {
  try {
    const q = `${normalizeText(title)} ${normalizeText(splitArtists(artist)[0] || artist)}`.trim();
    const res = await fetchWithTimeout(
      `https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(q)}&limit=8`,
      {},
      6000,
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      data?: {
        results?: Array<{
          name?: string;
          duration?: number;
          artists?: { primary?: Array<{ name?: string }> };
          downloadUrl?: Array<{ quality?: string; url?: string }>;
        }>;
      };
    };

    const items = json.data?.results || [];
    let bestUrl = '';
    let bestScore = -1;

    for (const item of items) {
      const candTitle = item.name || '';
      const candArtist = (item.artists?.primary || []).map((a) => a.name).join(' ');
      if (hasUnwantedModifier(candTitle, title, candArtist, artist)) continue;

      const tContain = tokenContainment(candTitle, title);
      const tOverlap = tokenOverlap(candTitle, title);
      const artistCheck = hasValidArtistMatch(`${candArtist} ${candTitle}`, artist);
      if (tContain < 0.75 || tOverlap < 0.5 || !artistCheck.matched) continue;

      const candDur = Number(item.duration || 0);
      const durDiff = durationSec > 0 && candDur > 0 ? Math.abs(candDur - durationSec) : 0;
      const maxAllowedDiff = durationSec > 0 ? Math.max(7, Math.round(durationSec * 0.05)) : 20;
      if (durationSec > 0 && candDur > 0 && durDiff > maxAllowedDiff) continue;

      const score = tOverlap * 2 + artistCheck.score * 1.5 - durDiff * 0.02;
      const dl = item.downloadUrl?.[item.downloadUrl.length - 1]?.url;
      if (dl && score > bestScore) {
        bestScore = score;
        bestUrl = dl;
      }
    }

    if (bestUrl && bestScore >= 1.5) {
      return {
        url: bestUrl,
        mimeType: 'audio/mp4',
        provider: 'JioSaavn 320k',
        isPreview: false,
        resolvedAt: Date.now(),
      };
    }
  } catch {
    // ignore
  }
  return null;
}

interface ScTrack {
  title?: string;
  duration?: number;
  policy?: string;
  user?: { username?: string; verified?: boolean };
  media?: {
    transcodings?: Array<{
      url?: string;
      format?: { protocol?: string; mime_type?: string };
    }>;
  };
}

function parseHlsMp4Playlist(m3u8Text: string): string[] | null {
  const initMatch = m3u8Text.match(/#EXT-X-MAP:URI="([^"]+)"/);
  const initUrl = initMatch?.[1];
  const segments = m3u8Text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => Boolean(line) && !line.startsWith('#') && line.startsWith('http'));
  if (!initUrl || segments.length === 0) return null;
  // Keep total Worker subrequests safely below Cloudflare's 50-subrequest cap
  if (segments.length > 36) return null;
  return [initUrl, ...segments];
}

async function trySoundCloud(title: string, artist: string, durationSec: number): Promise<ResolvedStreamTarget | null> {
  const clientId = await getSoundCloudClientId();
  if (!clientId) return null;

  const cleanArtist = splitArtists(artist)[0] || artist.trim();
  const queries = [`${cleanArtist} ${title}`.trim(), `${title} ${cleanArtist}`.trim()];
  const allCandidates: ScTrack[] = [];

  for (const q of queries) {
    try {
      const r = await fetchWithTimeout(
        `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(q)}&client_id=${clientId}&limit=15`,
        {},
        6500,
      );
      if (r.status === 401 || r.status === 403) {
        await getSoundCloudClientId(true);
        continue;
      }
      if (!r.ok) continue;
      const data = (await r.json()) as { collection?: ScTrack[] };
      for (const item of data.collection || []) {
        allCandidates.push(item);
      }
      if (allCandidates.length >= 15) break;
    } catch {
      // ignore
    }
  }

  let referenceDurationSec = durationSec > 0 ? durationSec : 0;
  if (referenceDurationSec === 0) {
    for (const track of allCandidates) {
      const dur = Math.round((track.duration || 0) / 1000);
      if (dur <= 35) continue;
      const candTitle = track.title || '';
      const candUser = track.user?.username || '';
      if (
        !hasUnwantedModifier(candTitle, title, candUser, artist) &&
        tokenContainment(candTitle, title) >= 0.8 &&
        normalizeText(candUser) === normalizeText(cleanArtist)
      ) {
        referenceDurationSec = dur;
        break;
      }
    }
  }

  const scored = allCandidates
    .map((track) => {
      const transcodings = track.media?.transcodings || [];
      const progressive = transcodings.find((tr) => tr.format?.protocol === 'progressive' && tr.url);
      const hlsMp4 = transcodings.find(
        (tr) => tr.format?.protocol === 'hls' && tr.format?.mime_type?.includes('mp4') && tr.url,
      );
      const chosen = progressive || hlsMp4;
      if (!chosen?.url) return null;

      const candTitle = track.title || '';
      const candUser = track.user?.username || '';
      const combined = `${candUser} ${candTitle}`;
      const dur = Math.round((track.duration || 0) / 1000);
      if (track.policy === 'SNIP' || dur <= 35) return null;

      if (hasUnwantedModifier(candTitle, title, candUser, artist)) return null;

      const tContain = tokenContainment(candTitle, title);
      if (tContain < 0.75) return null;

      const artistCheck = hasValidArtistMatch(combined, artist);
      if (!artistCheck.matched) return null;

      const titleOverlap = tokenOverlap(candTitle, `${cleanArtist} ${title}`);
      if (titleOverlap < 0.35 && tokenOverlap(candTitle, title) < 0.5) return null;

      if (referenceDurationSec > 0) {
        const maxAllowedDiff = Math.max(7, Math.round(referenceDurationSec * 0.04));
        if (Math.abs(dur - referenceDurationSec) > maxAllowedDiff) return null;
      }

      let score = tContain * 3.0 + artistCheck.score * 2.5 + tokenOverlap(candTitle, title) * 1.4;
      if (referenceDurationSec > 0) {
        const diff = Math.abs(dur - referenceDurationSec);
        score += Math.max(0, 2.5 - diff * 0.25);
      }

      const normUser = normalizeText(candUser);
      const normArtist = normalizeText(cleanArtist);
      if (normArtist && normUser && (normUser === normArtist || normUser.includes(normArtist))) {
        score += 1.5;
      }
      if (track.user?.verified) {
        score += 0.6;
      }

      return { chosen, score, isHls: chosen.format?.protocol === 'hls' };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
    .sort((a, b) => b.score - a.score);

  for (const cand of scored.slice(0, 3)) {
    try {
      const streamMeta = (await fetchWithTimeout(
        `${cand.chosen.url}?client_id=${clientId}`,
        {},
        5000,
      ).then((r) => r.json())) as { url?: string };
      if (!streamMeta?.url) continue;

      if (!cand.isHls) {
        return {
          url: streamMeta.url,
          mimeType: 'audio/mpeg',
          provider: 'SoundCloud Full',
          isPreview: false,
          resolvedAt: Date.now(),
        };
      }

      const m3u8Text = await fetchWithTimeout(streamMeta.url, {}, 5000).then((r) => (r.ok ? r.text() : ''));
      const hlsSegments = parseHlsMp4Playlist(m3u8Text);
      if (hlsSegments) {
        return {
          url: streamMeta.url,
          mimeType: 'audio/mp4',
          provider: 'SoundCloud Full',
          isPreview: false,
          resolvedAt: Date.now(),
          hlsSegments,
        };
      }
    } catch {
      // try next
    }
  }

  return null;
}

async function tryDeezerOrItunesFallback(title: string, artist: string): Promise<ResolvedStreamTarget | null> {
  const cleanArtist = splitArtists(artist)[0] || artist.trim();
  const q = `${title} ${cleanArtist}`.trim();
  try {
    const r = await fetchWithTimeout(`https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=8`, {}, 5000);
    if (r.ok) {
      const j = (await r.json()) as {
        data?: Array<{ title?: string; preview?: string; artist?: { name?: string } }>;
      };
      const match = j.data?.find(
        (d) =>
          Boolean(d.preview) &&
          !hasUnwantedModifier(d.title || '', title, d.artist?.name || '', artist) &&
          tokenContainment(d.title || '', title) >= 0.65 &&
          hasValidArtistMatch(`${d.artist?.name || ''} ${d.title || ''}`, artist).matched,
      );
      if (match?.preview) {
        return {
          url: match.preview,
          mimeType: 'audio/mpeg',
          provider: 'Deezer Preview',
          isPreview: true,
          resolvedAt: Date.now(),
        };
      }
    }
  } catch {
    // ignore
  }

  try {
    const r = await fetchWithTimeout(
      `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&limit=8`,
      {},
      5000,
    );
    if (r.ok) {
      const j = (await r.json()) as {
        results?: Array<{ trackName?: string; artistName?: string; previewUrl?: string }>;
      };
      const match = j.results?.find(
        (d) =>
          Boolean(d.previewUrl) &&
          !hasUnwantedModifier(d.trackName || '', title, d.artistName || '', artist) &&
          tokenContainment(d.trackName || '', title) >= 0.65 &&
          hasValidArtistMatch(`${d.artistName || ''} ${d.trackName || ''}`, artist).matched,
      );
      if (match?.previewUrl) {
        return {
          url: match.previewUrl,
          mimeType: 'audio/mp4',
          provider: 'Apple Preview',
          isPreview: true,
          resolvedAt: Date.now(),
        };
      }
    }
  } catch {
    // ignore
  }

  return null;
}

function makeTrackCacheKey(videoId: string, title: string, artist: string): string {
  if (videoId && /^[a-zA-Z0-9_-]{6,32}$/.test(videoId)) {
    return videoId;
  }
  return `${title.toLowerCase().trim()}::${artist.toLowerCase().trim()}`;
}

const resolvedVideoIdCache = new Map<string, { videoId: string; at: number }>();

async function resolveYouTubeVideoId(params: {
  videoId: string;
  title: string;
  artist: string;
}): Promise<string> {
  if (isValidVideoId(params.videoId)) return params.videoId;
  if (!params.title) return '';

  const cleanArtist = splitArtists(params.artist)[0] || params.artist.trim();
  const cacheKey = `${params.title.toLowerCase().trim()}::${cleanArtist.toLowerCase().trim()}`;
  const cached = resolvedVideoIdCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 30 * 60 * 1000) {
    return cached.videoId;
  }

  const q = `${cleanArtist} ${params.title}`.trim();
  try {
    const [ytmAll, ytDirect] = await Promise.all([
      searchYtm(q, 'all').catch(() => ({ songs: [] as YtmTrack[] })),
      searchYouTubeVideosDirect(q).catch(() => [] as YtmTrack[]),
    ]);

    const pool = [...ytmAll.songs, ...ytDirect].filter((s) => isValidVideoId(s.videoId));
    let bestId = '';
    let bestScore = -1;

    for (const s of pool) {
      if (hasUnwantedModifier(s.title, params.title, s.artist, params.artist)) continue;
      const tContain = tokenContainment(s.title, params.title);
      const tOverlap = tokenOverlap(s.title, params.title);
      const artistCheck = hasValidArtistMatch(`${s.artist} ${s.title}`, params.artist);
      if (tContain < 0.6 || !artistCheck.matched) continue;

      const lowerTitle = s.title.toLowerCase();
      const lyricPenalty =
        /\b(letra|lyrics)\b/i.test(lowerTitle) && !/\b(letra|lyrics)\b/i.test(params.title) ? 0.6 : 0;
      const officialBoost = hasValidArtistMatch(s.artist, params.artist).matched ? 0.8 : 0;
      const score = tContain * 2 + tOverlap + artistCheck.score + officialBoost - lyricPenalty;
      if (score > bestScore) {
        bestScore = score;
        bestId = s.videoId;
      }
    }

    if (isValidVideoId(bestId)) {
      resolvedVideoIdCache.set(cacheKey, { videoId: bestId, at: Date.now() });
      if (resolvedVideoIdCache.size > 400) {
        const first = resolvedVideoIdCache.keys().next().value;
        if (first) resolvedVideoIdCache.delete(first);
      }
      return bestId;
    }
    return '';
  } catch {
    return '';
  }
}

async function resolveTrackStreamUrl(params: {
  videoId: string;
  title: string;
  artist: string;
  durationSec: number;
}, forceRefresh = false): Promise<ResolvedStreamTarget | null> {
  const key = makeTrackCacheKey(params.videoId, params.title, params.artist);
  if (!forceRefresh) {
    const cached = streamCache.get(key);
    if (cached && Date.now() - cached.resolvedAt < STREAM_TTL_MS) {
      return cached;
    }
  } else {
    streamCache.delete(key);
  }

  const inflight = inFlightStreams.get(key);
  if (inflight) return inflight;

  const work = (async (): Promise<ResolvedStreamTarget | null> => {
    try {
      const targetVid = await resolveYouTubeVideoId(params);
      if (!isValidVideoId(targetVid)) return null;

      const resolved = await tryYoutubeDirectUrl(targetVid);
      if (resolved) {
        streamCache.set(key, resolved);
      }
      return resolved;
    } finally {
      inFlightStreams.delete(key);
    }
  })();

  inFlightStreams.set(key, work);
  return work;
}

// ---------- Universal Playlist Importer ----------

const SPOTIFY_FETCH_PLAYLIST_HASH = '19ff1327c29e99c208c86d7a9d8f1929cfdf3d3202a0ff4253c821f1901aa94d';

function normalizeUserUrlInput(raw: string): string {
  const trimmed = raw.trim();
  const sp = /^spotify:(playlist|album):([a-zA-Z0-9]+)$/i.exec(trimmed);
  if (sp) {
    return `https://open.spotify.com/${sp[1].toLowerCase()}/${sp[2]}`;
  }
  return trimmed;
}

function cleanTrackTitle(s: string): string {
  return s
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\b(official\s*(music\s*)?video|official\s*audio|lyric\s*video|lyrics|visualizer|hd|4k|remastered|explicit)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseIsoDuration(iso?: string): number | undefined {
  if (!iso || typeof iso !== 'string') return undefined;
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(iso.trim());
  if (!m) return undefined;
  const sec = Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
  return sec > 0 ? sec : undefined;
}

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
          settings?: { session?: { accessToken?: string } };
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
        const pfRes = await fetchWithTimeout(
          pfUrl,
          {
            headers: {
              ...FETCH_HEADERS,
              Authorization: `Bearer ${anonToken}`,
              'app-platform': 'WebPlayer',
            },
          },
          12000,
        );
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
          const artist = artistItems.map((a) => a?.profile?.name).filter(Boolean).join(', ');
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
      // fallback to embed trackList
    }
  }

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

async function extractYouTubePlaylist(url: URL): Promise<ExtractedPlaylistResult> {
  let listId = url.searchParams.get('list') || '';
  if (!listId) {
    const m = /\/(playlist|browse)\/([a-zA-Z0-9_-]+)/.exec(url.pathname);
    if (m) listId = m[2];
  }
  if (!listId) {
    throw new Error('No se encontró un ID de playlist válido en el enlace de YouTube.');
  }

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
        metadata?: { metadata_rows?: Array<{ metadata_parts?: Array<{ text?: unknown }> }> };
      } | undefined;
      const tTitle = textOf(item.title) || textOf(meta?.title) || 'Untitled Track';
      const authorObj = item.author as { name?: string; channel_id?: string } | undefined;
      const rowArtist = textOf(meta?.metadata?.metadata_rows?.[0]?.metadata_parts?.[0]?.text);
      const tArtist = (authorObj?.name || rowArtist || 'YouTube').replace(/\s*-\s*Topic$/i, '').trim();
      const durObj = item.duration as { seconds?: number } | undefined;
      const durationSec = typeof durObj?.seconds === 'number' && durObj.seconds > 0 ? Math.round(durObj.seconds) : 200;
      const thumbs = (item.thumbnails ||
        (item.content_image as { image?: Array<{ url?: string }> } | undefined)?.image) as
        | Array<{ url?: string }>
        | undefined;
      const thumbUrl = upgradeThumb(thumbs?.[0]?.url, 544) || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;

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
    // fallback to YTM playlist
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

async function extractAppleMusicPlaylist(url: URL): Promise<ExtractedPlaylistResult> {
  const { response } = await safeFetch(url.toString());
  if (!response.ok) {
    throw new Error('No se pudo cargar la página de Apple Music.');
  }
  const html = await response.text();
  let title = 'Apple Music Playlist';
  const subtitle = 'Importada desde Apple Music';
  let artworkUrl = '';
  const tracks: RawImportedTrack[] = [];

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
      // ignore
    }
  }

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
        // ignore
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

async function extractGenericWebPlaylist(url: URL, platformOverride?: string): Promise<ExtractedPlaylistResult> {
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
  const scripts = html.match(/<script[^>]*>([\s\S]*?)<\/script>/gi) || [];
  for (const s of scripts) {
    const inner = s.replace(/<script[^>]*>|<\/script>/gi, '').trim();
    if (!inner || inner.length > 2_000_000) continue;
    if (inner.startsWith('{') || inner.startsWith('[')) {
      try {
        walkForTracks(JSON.parse(inner), found, seen);
      } catch {
        // ignore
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

async function extractSoundCloudPlaylist(url: URL): Promise<ExtractedPlaylistResult> {
  const clientId = await getSoundCloudClientId();
  if (!clientId) {
    return extractGenericWebPlaylist(url, 'SoundCloud');
  }

  const resolveUrl = `https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(
    url.toString(),
  )}&client_id=${encodeURIComponent(clientId)}`;
  const res = await fetchWithTimeout(resolveUrl, { headers: FETCH_HEADERS }, 10000);
  if (!res.ok) {
    return extractGenericWebPlaylist(url, 'SoundCloud');
  }

  const data = (await res.json()) as {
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
    const bRes = await fetchWithTimeout(batchUrl, { headers: FETCH_HEADERS }, 10000).catch(() => null);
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

async function extractPlaylistFromUrl(rawInput: string): Promise<ExtractedPlaylistResult> {
  const normalized = normalizeUserUrlInput(rawInput);
  const initialUrl = assertSafeExternalUrl(normalized);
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
  if (finalHost.includes('spotify.com')) return extractSpotifyPlaylist(targetUrl);
  if (finalHost.includes('youtube.com') || finalHost === 'youtu.be') return extractYouTubePlaylist(targetUrl);
  if (finalHost.includes('deezer.com')) return extractDeezerPlaylist(targetUrl);
  if (finalHost.includes('music.apple.com')) return extractAppleMusicPlaylist(targetUrl);
  if (finalHost.includes('soundcloud.com')) return extractSoundCloudPlaylist(targetUrl);
  return extractGenericWebPlaylist(targetUrl);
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
  if (hasUnwantedModifier(cand.title, target.title)) score -= 35;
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
          track: { ...best, artworkUrl: target.artworkUrl || best.artworkUrl },
          strategy: 'ytm-song',
        };
      }
    }
  } catch {
    // pass 2
  }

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
        track: { ...best, artworkUrl: target.artworkUrl || best.artworkUrl },
        strategy: 'ytm-all',
      };
    }
  } catch {
    // pass 3
  }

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
    // pass 4
  }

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
        return { index: target.index, matched: true, track: parsed, strategy: 'yt-fallback' };
      }
    }
  } catch {
    // unmatched
  }

  return { index: target.index, matched: false };
}

async function matchRawTracksBatch(rawTracks: RawImportedTrack[]): Promise<BatchMatchResult[]> {
  const safeSlice = rawTracks.slice(0, 20);
  const results: BatchMatchResult[] = new Array(safeSlice.length);
  let cursor = 0;
  const concurrency = 5;

  async function worker() {
    while (cursor < safeSlice.length) {
      const idx = cursor++;
      results[idx] = await resolveSingleImportedTrack(safeSlice[idx]);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, safeSlice.length) }, () => worker()));
  return results;
}

// ---------- Worker Router ----------

async function handleApiRequest(request: Request, url: URL): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(request) });
  }

  const pathname = url.pathname;

  if (pathname === '/api/health') {
    return jsonResponse(request, { ok: true, provider: 'cf-worker+ytm', timestamp: Date.now() });
  }

  if (pathname === '/api/ytm/home' && request.method === 'GET') {
    try {
      return jsonResponse(request, await getYtmHome());
    } catch (err) {
      return jsonResponse(request, { error: err instanceof Error ? err.message : 'Failed to load YouTube Music home' }, 502);
    }
  }

  if (pathname === '/api/ytm/explore' && request.method === 'GET') {
    try {
      return jsonResponse(request, await getYtmExplore());
    } catch (err) {
      return jsonResponse(request, { error: err instanceof Error ? err.message : 'Failed to load YouTube Music explore' }, 502);
    }
  }

  if (pathname === '/api/ytm/search' && request.method === 'GET') {
    const q = (url.searchParams.get('q') || '').trim().slice(0, 120);
    const scopeRaw = url.searchParams.get('scope') || 'all';
    const scope = (['all', 'songs', 'albums', 'artists', 'playlists'].includes(scopeRaw)
      ? scopeRaw
      : 'all') as 'all' | 'songs' | 'albums' | 'artists' | 'playlists';
    if (!q) {
      return jsonResponse(request, { songs: [], albums: [], artists: [], playlists: [] });
    }
    try {
      return jsonResponse(request, await searchYtm(q, scope));
    } catch (err) {
      return jsonResponse(request, { error: err instanceof Error ? err.message : 'Search failed' }, 502);
    }
  }

  if (pathname === '/api/ytm/suggest' && request.method === 'GET') {
    const q = (url.searchParams.get('q') || '').trim().slice(0, 120);
    if (!q) return jsonResponse(request, { suggestions: [] });
    try {
      return jsonResponse(request, { suggestions: await getYtmSuggestions(q) });
    } catch {
      return jsonResponse(request, { suggestions: [] });
    }
  }

  const albumMatch = /^\/api\/ytm\/album\/([^/]+)$/.exec(pathname);
  if (albumMatch && request.method === 'GET') {
    const id = decodeURIComponent(albumMatch[1]).trim();
    if (!/^[a-zA-Z0-9_-]{4,80}$/.test(id)) return jsonResponse(request, { error: 'Invalid album id' }, 400);
    try {
      return jsonResponse(request, await getYtmAlbum(id));
    } catch (err) {
      return jsonResponse(request, { error: err instanceof Error ? err.message : 'Failed to load album' }, 502);
    }
  }

  const artistMatch = /^\/api\/ytm\/artist\/([^/]+)$/.exec(pathname);
  if (artistMatch && request.method === 'GET') {
    const id = decodeURIComponent(artistMatch[1]).trim();
    if (!/^[a-zA-Z0-9_-]{4,80}$/.test(id)) return jsonResponse(request, { error: 'Invalid artist id' }, 400);
    try {
      return jsonResponse(request, await getYtmArtist(id));
    } catch (err) {
      return jsonResponse(request, { error: err instanceof Error ? err.message : 'Failed to load artist' }, 502);
    }
  }

  const playlistMatch = /^\/api\/ytm\/playlist\/([^/]+)$/.exec(pathname);
  if (playlistMatch && request.method === 'GET') {
    const id = decodeURIComponent(playlistMatch[1]).trim();
    if (!/^[a-zA-Z0-9_-]{4,100}$/.test(id)) return jsonResponse(request, { error: 'Invalid playlist id' }, 400);
    try {
      return jsonResponse(request, await getYtmPlaylist(id));
    } catch (err) {
      return jsonResponse(request, { error: err instanceof Error ? err.message : 'Failed to load playlist' }, 502);
    }
  }

  const upNextMatch = /^\/api\/ytm\/upnext\/([^/]+)$/.exec(pathname);
  if (upNextMatch && request.method === 'GET') {
    const videoId = decodeURIComponent(upNextMatch[1]).trim();
    if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) return jsonResponse(request, { error: 'Invalid videoId' }, 400);
    try {
      return jsonResponse(request, { tracks: await getYtmUpNext(videoId) });
    } catch (err) {
      return jsonResponse(request, { error: err instanceof Error ? err.message : 'Failed to load Up Next queue' }, 502);
    }
  }

  if (pathname === '/api/lyrics' && request.method === 'GET') {
    const title = (url.searchParams.get('title') || '').trim().slice(0, 140);
    const artist = (url.searchParams.get('artist') || '').trim().slice(0, 140);
    const videoId = (url.searchParams.get('videoId') || '').trim().slice(0, 32);
    const durationSec = Number(url.searchParams.get('duration') || 0);
    if (!title) return jsonResponse(request, { error: 'Missing title' }, 400);
    try {
      return jsonResponse(request, await getSyncedLyrics({ title, artist, videoId, durationSec }));
    } catch {
      return jsonResponse(request, { syncedLyrics: null, plainLyrics: null, source: 'none' });
    }
  }

  if (pathname === '/api/video/resolve' && request.method === 'GET') {
    const title = (url.searchParams.get('title') || '').trim().slice(0, 140);
    const artist = (url.searchParams.get('artist') || '').trim().slice(0, 140);
    const fallbackVideoId = (url.searchParams.get('videoId') || '').trim().slice(0, 32);
    if (!title) return jsonResponse(request, { error: 'Missing title' }, 400);
    try {
      return jsonResponse(request, await resolveMusicVideo({ title, artist, fallbackVideoId }));
    } catch {
      return jsonResponse(request, { videoId: fallbackVideoId, title, isMusicVideo: false });
    }
  }

  if (pathname === '/api/playlist/extract' && request.method === 'POST') {
    let body: { url?: string } = {};
    try {
      body = (await request.json()) as { url?: string };
    } catch {
      return jsonResponse(request, { error: 'Invalid JSON body' }, 400);
    }
    const rawUrl = String(body?.url || '').trim().slice(0, 1200);
    if (!rawUrl) return jsonResponse(request, { error: 'Introduce el enlace de la playlist.' }, 400);
    try {
      return jsonResponse(request, await extractPlaylistFromUrl(rawUrl));
    } catch (err) {
      return jsonResponse(
        request,
        { error: err instanceof Error ? err.message : 'No se pudo leer la playlist desde este enlace.' },
        400,
      );
    }
  }

  if (pathname === '/api/playlist/match-batch' && request.method === 'POST') {
    let body: { tracks?: Array<Partial<RawImportedTrack>> } = {};
    try {
      body = (await request.json()) as { tracks?: Array<Partial<RawImportedTrack>> };
    } catch {
      return jsonResponse(request, { error: 'Invalid JSON body' }, 400);
    }
    const rawList = Array.isArray(body?.tracks) ? body.tracks.slice(0, 20) : [];
    const sanitized: RawImportedTrack[] = rawList
      .map((item) => ({
        index: Number.isFinite(Number(item?.index)) ? Number(item.index) : 0,
        title: String(item?.title || '').trim().slice(0, 200),
        artist: String(item?.artist || '').trim().slice(0, 200),
        album: item?.album ? String(item.album).trim().slice(0, 200) : undefined,
        durationSec: Number.isFinite(Number(item?.durationSec)) ? Number(item.durationSec) : undefined,
        artworkUrl:
          typeof item?.artworkUrl === 'string' && /^https?:\/\//i.test(item.artworkUrl)
            ? item.artworkUrl.slice(0, 500)
            : undefined,
        videoId:
          typeof item?.videoId === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(item.videoId) ? item.videoId : undefined,
        matchedTrack: item?.matchedTrack,
      }))
      .filter((t) => Boolean(t.title));

    if (sanitized.length === 0) return jsonResponse(request, { results: [] });
    try {
      return jsonResponse(request, { results: await matchRawTracksBatch(sanitized) });
    } catch (err) {
      return jsonResponse(
        request,
        { error: err instanceof Error ? err.message : 'Error buscando coincidencias de canciones.' },
        502,
      );
    }
  }

  if (pathname === '/api/resolve' && request.method === 'GET') {
    const id = (url.searchParams.get('id') || url.searchParams.get('videoId') || '').trim().slice(0, 32);
    const title = (url.searchParams.get('title') || '').trim().slice(0, 140);
    const artist = (url.searchParams.get('artist') || '').trim().slice(0, 140);
    const durationSec = Number(url.searchParams.get('duration') || 0);

    if (!id && !title) {
      return jsonResponse(request, { ok: false, error: 'Missing track id' }, 400);
    }

    const [resolvedVideoId, target] = await Promise.all([
      resolveYouTubeVideoId({ videoId: id, title, artist }).catch(() => ''),
      resolveTrackStreamUrl({ videoId: id, title, artist, durationSec }).catch(() => null),
    ]);

    const effectiveId = resolvedVideoId || id;
    if (target) {
      return jsonResponse(request, {
        ok: true,
        id,
        videoId: effectiveId,
        resolvedVideoId: effectiveId,
        ready: true,
        streamUrl: `/api/stream?id=${encodeURIComponent(effectiveId)}`,
        provider: target.provider,
        isPreview: target.isPreview,
      });
    }

    return jsonResponse(request, {
      ok: false,
      id,
      resolvedVideoId: resolvedVideoId || undefined,
      ready: false,
    });
  }

  if (pathname === '/api/music/prepare' && request.method === 'POST') {
    let body: { tracks?: Array<{ videoId?: string; title?: string; artist?: string; durationSec?: number }> } = {};
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return jsonResponse(request, { prepared: [] });
    }
    const tracks = Array.isArray(body?.tracks) ? body.tracks.slice(0, 3) : [];
    const results = await Promise.all(
      tracks.map(async (t) => {
        const videoId = String(t?.videoId || '').trim().slice(0, 32);
        const title = String(t?.title || '').trim().slice(0, 140);
        const artist = String(t?.artist || '').trim().slice(0, 140);
        const durationSec = Number(t?.durationSec || 0);
        if (!title && !videoId) return null;
        const [resolvedVideoId, target] = await Promise.all([
          resolveYouTubeVideoId({ videoId, title, artist }).catch(() => ''),
          resolveTrackStreamUrl({ videoId, title, artist, durationSec }).catch(() => null),
        ]);
        const effectiveId = resolvedVideoId || videoId;
        return target
          ? {
              videoId,
              resolvedVideoId: effectiveId,
              ready: true,
              streamUrl: `/api/stream?id=${encodeURIComponent(effectiveId)}`,
              provider: target.provider,
              isPreview: target.isPreview,
            }
          : {
              videoId,
              resolvedVideoId: resolvedVideoId || undefined,
              ready: false,
            };
      }),
    );
    return jsonResponse(request, { prepared: results.filter(Boolean) });
  }

  if ((pathname === '/api/stream' || pathname === '/api/music/stream') && (request.method === 'GET' || request.method === 'HEAD')) {
    const videoId = (url.searchParams.get('id') || url.searchParams.get('videoId') || '').trim().slice(0, 32);
    const title = (url.searchParams.get('title') || '').trim().slice(0, 140);
    const artist = (url.searchParams.get('artist') || '').trim().slice(0, 140);
    const durationSec = Number(url.searchParams.get('duration') || 0);

    if (!title && !videoId) {
      return jsonResponse(request, { error: 'Missing track metadata' }, 400);
    }

    let target = await resolveTrackStreamUrl({ videoId, title, artist, durationSec }).catch(() => null);
    if (!target) {
      return jsonResponse(request, { error: 'Audio stream unavailable for this track' }, 404);
    }

    if (target.hlsSegments && target.hlsSegments.length > 0) {
      const resHeaders = corsHeaders(request);
      resHeaders.set('Accept-Ranges', 'none');
      resHeaders.set('Content-Type', target.mimeType || 'audio/mp4');
      resHeaders.set('Cache-Control', 'public, max-age=1800');
      resHeaders.set('X-Convx-Provider', target.provider);
      resHeaders.set('X-Convx-Preview', target.isPreview ? '1' : '0');

      if (request.method === 'HEAD') {
        return new Response(null, { status: 200, headers: resHeaders });
      }

      const segments = target.hlsSegments;
      const body = new ReadableStream<Uint8Array>({
        async start(controller) {
          try {
            for (const segUrl of segments) {
              const segRes = await fetchWithTimeout(
                segUrl,
                { headers: { 'User-Agent': FETCH_HEADERS['User-Agent'] } },
                8000,
              );
              if (!segRes.ok) {
                throw new Error(`Segment fetch failed: ${segRes.status}`);
              }
              const buf = new Uint8Array(await segRes.arrayBuffer());
              controller.enqueue(buf);
            }
            controller.close();
          } catch (err) {
            controller.error(err);
          }
        },
      });

      return new Response(body, { status: 200, headers: resHeaders });
    }

    const reqHeaders = new Headers();
    reqHeaders.set('User-Agent', FETCH_HEADERS['User-Agent']);
    const range = request.headers.get('range');
    if (range) reqHeaders.set('Range', range);

    let upstream = await fetchWithTimeout(
      target.url,
      { method: request.method === 'HEAD' ? 'HEAD' : 'GET', headers: reqHeaders },
      20000,
    ).catch(() => null);

    if (!upstream || upstream.status === 403 || upstream.status === 410 || upstream.status >= 500) {
      target = await resolveTrackStreamUrl({ videoId, title, artist, durationSec }, true).catch(() => null);
      if (!target) {
        return jsonResponse(request, { error: 'Audio stream unavailable for this track' }, 404);
      }
      upstream = await fetchWithTimeout(
        target.url,
        { method: request.method === 'HEAD' ? 'HEAD' : 'GET', headers: reqHeaders },
        20000,
      ).catch(() => null);
    }

    if (!upstream || (!upstream.ok && upstream.status !== 206)) {
      return jsonResponse(request, { error: 'Audio upstream error' }, 502);
    }

    const resHeaders = corsHeaders(request);
    resHeaders.set('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
    resHeaders.set('Content-Type', upstream.headers.get('content-type') || target.mimeType);
    resHeaders.set('Cache-Control', 'public, max-age=1800');
    resHeaders.set('X-Convx-Provider', target.provider);
    resHeaders.set('X-Convx-Preview', target.isPreview ? '1' : '0');

    const contentLength = upstream.headers.get('content-length');
    if (contentLength) resHeaders.set('Content-Length', contentLength);
    const contentRange = upstream.headers.get('content-range');
    if (contentRange) resHeaders.set('Content-Range', contentRange);

    return new Response(request.method === 'HEAD' ? null : upstream.body, {
      status: upstream.status,
      headers: resHeaders,
    });
  }

  return jsonResponse(request, { error: 'API route not found' }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    workerRuntimeEnv = env;
    const url = new URL(request.url);
    if (url.pathname === '/health') {
      return new Response('ok', {
        status: 200,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }
    if (url.pathname.startsWith('/api/')) {
      return handleApiRequest(request, url);
    }
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response('Not Found', { status: 404 });
  },
};
