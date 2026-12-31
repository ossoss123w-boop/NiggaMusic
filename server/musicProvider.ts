import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { Constants, Innertube, Platform } from 'youtubei.js';

Platform.shim.eval = async (data, env) => {
  const script = new vm.Script(`(function() { ${data.output} })()`);
  return script.runInNewContext({ URL, URLSearchParams, console, ...env }, { timeout: 2500 });
};

export interface YtmTrack {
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

export interface CachedAudioMeta {
  key: string;
  filePath: string;
  mimeType: string;
  size: number;
  provider: string;
  isPreview: boolean;
  createdAt: number;
  lastAccessAt: number;
}

const CACHE_DIR = '/tmp/convx-audio-cache';
const MAX_CACHE_BYTES = 260 * 1024 * 1024; // 260 MB LRU cap
const FETCH_TIMEOUT_MS = 10000;

let ytClientPromise: Promise<Innertube> | null = null;
let scClientIdCache: { id: string; fetchedAt: number } | null = null;
let scClientIdPromise: Promise<string | null> | null = null;

const memoryCacheIndex = new Map<string, CachedAudioMeta>();
const inFlightResolves = new Map<string, Promise<CachedAudioMeta | null>>();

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

async function ensureCacheDir(): Promise<void> {
  await fsp.mkdir(CACHE_DIR, { recursive: true });
}

function sanitizeEnvVal(raw?: string): string {
  return (raw || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/^['"]|['"]$/g, '')
    .trim();
}

export function getYt(): Promise<Innertube> {
  if (!ytClientPromise) {
    const cookie = sanitizeEnvVal(process.env.YTM_COOKIE || process.env.YT_COOKIE) || undefined;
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

export function upgradeThumb(url?: string, size = 544): string {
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
  const thumbs = (rec.thumbnails || rec.thumbnail) as Array<{ url?: string }> | { contents?: Array<{ url?: string }> } | undefined;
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
  }
  return '';
}

function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\b(feat\.?|ft\.?|official|video|audio|lyric|lyrics|hd|4k|visualizer|explicit)\b/g, ' ')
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
  'break intro',
  'velocity',
  'intro',
  'outro',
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
  const compactCandidate = normalizeText(candidateCombined).replace(/\s+/g, '');
  for (const p of parts) {
    bestScore = Math.max(bestScore, tokenContainment(candidateCombined, p));
    const compactPart = normalizeText(p).replace(/\s+/g, '');
    if (compactPart.length >= 5 && compactCandidate.includes(compactPart)) {
      bestScore = Math.max(bestScore, 0.92);
    }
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
  runs: Array<{ text?: string; endpoint?: { payload?: { browseId?: string; videoId?: string; browseEndpointContextSupportedConfigs?: { browseEndpointContextMusicConfig?: { pageType?: string } } } } }>;
} {
  const flex = Array.isArray(r.flex_columns) ? r.flex_columns : [];
  const col0 = flex[0] as { title?: unknown } | undefined;
  const col1 = flex[1] as { title?: { text?: string; runs?: Array<{ text?: string; endpoint?: { payload?: { browseId?: string; videoId?: string; browseEndpointContextSupportedConfigs?: { browseEndpointContextMusicConfig?: { pageType?: string } } } } }> } } | undefined;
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
    const parsedDur = parseDurationText(flex.subtitle) || parseDurationText(textOf((r.fixed_columns as Array<{ title?: unknown }> | undefined)?.[0]?.title));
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
    artworkUrl: pickThumb(r, 544),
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

  const titleObj = r.title as { endpoint?: { payload?: { browseId?: string; videoId?: string; browseEndpointContextSupportedConfigs?: { browseEndpointContextMusicConfig?: { pageType?: string } } } } } | undefined;
  const endpoint = (r.endpoint || r.on_tap || titleObj?.endpoint) as {
    payload?: {
      browseId?: string;
      videoId?: string;
      browseEndpointContextSupportedConfigs?: { browseEndpointContextMusicConfig?: { pageType?: string } };
    };
  } | undefined;

  const pageType = endpoint?.payload?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType || '';
  const browseId =
    endpoint?.payload?.browseId ||
    (isBrowseId(id) ? id : undefined);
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

  const artistsArr = (Array.isArray(r.artists) ? r.artists : Array.isArray(r.authors) ? r.authors : []) as Array<{ name?: string; channel_id?: string }>;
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

const YTM_SEARCH_CACHE_TTL_MS = 10 * 60 * 1000;
type SearchResultPayload = { songs: YtmTrack[]; albums: YtmCardItem[]; artists: YtmCardItem[]; playlists: YtmCardItem[] };
const ytmSearchCache = new Map<string, { data: SearchResultPayload; at: number }>();
const inFlightYtmSearches = new Map<string, Promise<SearchResultPayload>>();
const ytmSuggestCache = new Map<string, { data: string[]; at: number }>();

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
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const res = await fetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Origin: 'https://music.youtube.com',
          Referer: 'https://music.youtube.com/',
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) return null;
      return (await res.json()) as Record<string, unknown>;
    } finally {
      clearTimeout(timer);
    }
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
    const res = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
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
      signal: AbortSignal.timeout(3000),
    });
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
                      ownerText?: { runs?: Array<{ text?: string; navigationEndpoint?: { browseEndpoint?: { browseId?: string } } }> };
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
        const author = (vr?.ownerText?.runs || []).map((r) => r.text || '').join('').replace(/\s*-\s*Topic$/i, '').trim() || 'YouTube Music';
        const durSec = parseDurationSimple(vr?.lengthText?.simpleText || '');
        if (durSec > 1800) continue; // skip full-album/hour-long mixes
        const thumbs = vr?.thumbnail?.thumbnails || [];
        const art = upgradeThumb(thumbs[thumbs.length - 1]?.url || thumbs[0]?.url, 544) || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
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

export async function searchYtm(
  query: string,
  scope: 'all' | 'songs' | 'albums' | 'artists' | 'playlists' = 'all',
): Promise<SearchResultPayload> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return { songs: [], albums: [], artists: [], playlists: [] };

  const cacheKey = `${scope}::${cleanQuery.toLowerCase()}`;
  const cached = ytmSearchCache.get(cacheKey);
  if (cached && Date.now() - cached.at < YTM_SEARCH_CACHE_TTL_MS) {
    return cached.data;
  }

  const existing = inFlightYtmSearches.get(cacheKey);
  if (existing) return existing;

  const work = (async (): Promise<SearchResultPayload> => {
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

  if (scope === 'all') {
    const [allDoc, songsDoc] = await Promise.all([
      fetchYtmWebRemixSearch(cleanQuery),
      fetchYtmWebRemixSearch(cleanQuery, YTM_SCOPE_PARAMS.songs),
    ]);
    ingestRawSearchJson(allDoc);
    ingestRawSearchJson(songsDoc);
  } else {
    const doc = await fetchYtmWebRemixSearch(cleanQuery, YTM_SCOPE_PARAMS[scope]);
    const expectedType =
      scope === 'albums' ? 'album' : scope === 'artists' ? 'artist' : scope === 'playlists' ? 'playlist' : undefined;
    ingestRawSearchJson(doc, expectedType);
  }

  // Try main YouTube search BEFORE falling back to Deezer so songs ALWAYS carry valid 11-char YouTube IDs
  if ((scope === 'all' || scope === 'songs') && songs.length === 0) {
    const ytDirectTracks = await searchYouTubeVideosDirect(cleanQuery);
    for (const t of ytDirectTracks) addTrack(t);
  }

  // Fallback to Deezer only for remaining empty buckets
  if (songs.length === 0 && albums.length === 0 && artists.length === 0 && playlists.length === 0) {
    try {
      const qEnc = encodeURIComponent(cleanQuery);
      const fetchDz = async (p: string) => {
        try {
          const r = await fetch(`https://api.deezer.com${p}`, { signal: AbortSignal.timeout(2500) });
          if (!r.ok) return [] as Array<Record<string, unknown>>;
          const j = (await r.json()) as { data?: Array<Record<string, unknown>> };
          return Array.isArray(j.data) ? j.data : [];
        } catch {
          return [] as Array<Record<string, unknown>>;
        }
      };
      const [dzTracks, dzArtists, dzAlbums, dzPlaylists] = await Promise.all([
        scope === 'all' || scope === 'songs' ? fetchDz(`/search?q=${qEnc}&limit=18`) : Promise.resolve([]),
        scope === 'all' || scope === 'artists' ? fetchDz(`/search/artist?q=${qEnc}&limit=10`) : Promise.resolve([]),
        scope === 'all' || scope === 'albums' ? fetchDz(`/search/album?q=${qEnc}&limit=12`) : Promise.resolve([]),
        scope === 'all' || scope === 'playlists' ? fetchDz(`/search/playlist?q=${qEnc}&limit=10`) : Promise.resolve([]),
      ]);
      for (const row of dzTracks) {
        const idNum = row.id;
        const title = String(row.title || '').trim();
        if (!idNum || !title) continue;
        const artistObj = row.artist as { id?: number; name?: string } | undefined;
        const albumObj = row.album as { id?: number; title?: string; cover_xl?: string; cover_big?: string } | undefined;
        const vid = `dz-${idNum}`;
        songs.push({
          id: vid,
          videoId: vid,
          title,
          artist: String(artistObj?.name || 'Artist').trim(),
          artistId: artistObj?.id ? `dz-art-${artistObj.id}` : `ytm-art-${vid}`,
          album: String(albumObj?.title || 'Single').trim(),
          albumId: albumObj?.id ? `dz-alb-${albumObj.id}` : `ytm-alb-${vid}`,
          durationSec: typeof row.duration === 'number' && row.duration > 0 ? Math.round(row.duration) : 200,
          artworkUrl: String(albumObj?.cover_xl || albumObj?.cover_big || ''),
          explicit: Boolean(row.explicit_lyrics),
          source: 'ytm',
        });
      }
      for (const row of dzArtists) {
        if (!row.id || !row.name) continue;
        const bid = `dz-art-${row.id}`;
        addCard({
          type: 'artist',
          id: bid,
          browseId: bid,
          title: String(row.name),
          subtitle: typeof row.nb_fan === 'number' ? `${Math.round(row.nb_fan / 1000)}K fans` : 'Artist',
          artworkUrl: String(row.picture_xl || row.picture_big || ''),
          artist: String(row.name),
          artistId: bid,
        });
      }
      for (const row of dzAlbums) {
        if (!row.id || !row.title) continue;
        const artistObj = row.artist as { id?: number; name?: string } | undefined;
        const bid = `dz-alb-${row.id}`;
        addCard({
          type: 'album',
          id: bid,
          browseId: bid,
          title: String(row.title),
          subtitle: artistObj?.name ? `Album • ${artistObj.name}` : 'Album',
          artworkUrl: String(row.cover_xl || row.cover_big || ''),
          artist: artistObj?.name,
          artistId: artistObj?.id ? `dz-art-${artistObj.id}` : undefined,
        });
      }
      for (const row of dzPlaylists) {
        if (!row.id || !row.title) continue;
        const userObj = row.user as { name?: string } | undefined;
        const bid = `dz-pl-${row.id}`;
        addCard({
          type: 'playlist',
          id: bid,
          browseId: bid,
          title: String(row.title),
          subtitle: userObj?.name ? `Playlist • ${userObj.name}` : 'Playlist',
          artworkUrl: String(row.picture_xl || row.picture_big || ''),
          artist: userObj?.name,
        });
      }
    } catch {
      // ignore
    }
  }

  // Last-resort fallback via youtubei.js only if still 0 tracks
  if ((scope === 'all' || scope === 'songs') && songs.length === 0) {
    try {
      const yt = await getYt();
      const ytRes = await Promise.race([
        yt.search(cleanQuery, { type: 'video' }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
      ]);
      for (const v of ytRes?.videos || []) {
        const raw = v as unknown as Record<string, unknown>;
        const vid = String(raw.id || raw.video_id || '');
        if (!isValidVideoId(vid)) continue;
        const author = raw.author as { name?: string; id?: string } | undefined;
        const durObj = raw.duration as { seconds?: number } | undefined;
        const thumbs = raw.thumbnails as Array<{ url?: string }> | undefined;
        addTrack({
          id: `ytm-${vid}`,
          videoId: vid,
          title: textOf(raw.title) || cleanQuery,
          artist: (author?.name || 'YouTube').replace(/\s*-\s*Topic$/i, '').trim(),
          artistId: author?.id || `ytm-art-${vid}`,
          album: 'YouTube Music',
          albumId: `ytm-alb-${vid}`,
          durationSec: typeof durObj?.seconds === 'number' && durObj.seconds > 0 ? Math.round(durObj.seconds) : 200,
          artworkUrl: upgradeThumb(thumbs?.[0]?.url, 544) || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
          source: 'ytm',
        });
      }
    } catch {
      // ignore fallback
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
  })();

  inFlightYtmSearches.set(cacheKey, work);
  try {
    return await work;
  } finally {
    inFlightYtmSearches.delete(cacheKey);
  }
}

export async function getYtmSuggestions(query: string): Promise<string[]> {
  const clean = query.trim();
  if (!clean) return [];
  const cacheKey = clean.toLowerCase();
  const cached = ytmSuggestCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 5 * 60 * 1000) {
    return cached.data;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const res = await fetch('https://music.youtube.com/youtubei/v1/music/get_search_suggestions?prettyPrint=false', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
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
      });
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
      const list = out.slice(0, 8);
      if (list.length > 0) {
        ytmSuggestCache.set(cacheKey, { data: list, at: Date.now() });
        if (ytmSuggestCache.size > 120) {
          const first = ytmSuggestCache.keys().next().value;
          if (first) ytmSuggestCache.delete(first);
        }
      }
      return list;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return [];
  }
}

export async function getYtmHome(): Promise<{ sections: YtmSection[]; quickPicks: YtmTrack[] }> {
  const now = Date.now();
  if (homeFeedCache.data && now - homeFeedCache.at < 5 * 60 * 1000) {
    return homeFeedCache.data;
  }

  const yt = await getYt();
  const feed = await yt.music.getHomeFeed();
  const sections: YtmSection[] = [];
  const quickPicks: YtmTrack[] = [];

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

  // Always seed quickPicks with genuine global song tracks if HomeFeed mostly returned playlist cards
  if (quickPicks.length < 12) {
    const topHits = await searchYtm('Global Top Songs', 'songs').catch(() => ({ songs: [] as YtmTrack[] }));
    for (const s of topHits.songs) {
      if (!quickPicks.some((q) => q.videoId === s.videoId)) quickPicks.push(s);
    }
  }

  const data = { sections, quickPicks: quickPicks.slice(0, 16) };
  homeFeedCache.data = data;
  homeFeedCache.at = now;
  return data;
}

export async function getYtmExplore() {
  const now = Date.now();
  if (exploreFeedCache.data && now - exploreFeedCache.at < 5 * 60 * 1000) {
    return exploreFeedCache.data;
  }

  const yt = await getYt();
  const exp = await yt.music.getExplore();
  const trending: YtmTrack[] = [];
  const newReleases: YtmCardItem[] = [];
  const playlists: YtmCardItem[] = [];
  const moods: string[] = [];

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

export async function getYtmAlbum(browseId: string) {
  if (browseId.startsWith('dz-alb-')) {
    const dzId = browseId.slice('dz-alb-'.length);
    const res = await fetch(`https://api.deezer.com/album/${encodeURIComponent(dzId)}`, { signal: AbortSignal.timeout(5000) });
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

    // Pre-resolve YouTube videoIds for tracks in the album in parallel batches so clicks start fast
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

export async function getYtmArtist(browseId: string) {
  if (browseId.startsWith('dz-art-')) {
    const dzId = browseId.slice('dz-art-'.length);
    const [artRes, topRes, albRes] = await Promise.all([
      fetch(`https://api.deezer.com/artist/${encodeURIComponent(dzId)}`, { signal: AbortSignal.timeout(5000) }),
      fetch(`https://api.deezer.com/artist/${encodeURIComponent(dzId)}/top?limit=25`, { signal: AbortSignal.timeout(5000) }),
      fetch(`https://api.deezer.com/artist/${encodeURIComponent(dzId)}/albums?limit=20`, { signal: AbortSignal.timeout(5000) }),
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
  const artHeader = art.header as
    | {
        title?: unknown;
        subtitle?: unknown;
        description?: unknown;
        subscription_button?: { subscribe_accessibility_label?: unknown };
      }
    | undefined;
  const name = textOf(artHeader?.title) || 'Artist';
  const subscribers =
    textOf(artHeader?.subscription_button?.subscribe_accessibility_label) ||
    textOf(artHeader?.subtitle) ||
    'YouTube Music Artist';
  const artworkUrl = pickThumb(art.header, 544);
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

export async function getYtmPlaylist(browseId: string) {
  if (browseId.startsWith('dz-pl-')) {
    const dzId = browseId.slice('dz-pl-'.length);
    const res = await fetch(`https://api.deezer.com/playlist/${encodeURIComponent(dzId)}`, { signal: AbortSignal.timeout(5000) });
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
  const artworkUrl = pickThumb(pl.header, 544);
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

export async function getYtmUpNext(videoId: string): Promise<YtmTrack[]> {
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

export async function getSyncedLyrics(params: {
  title: string;
  artist: string;
  videoId?: string;
  durationSec?: number;
}): Promise<{ syncedLyrics: string | null; plainLyrics: string | null; source: string }> {
  const cleanTitle = params.title.replace(/\([^)]*\)|\[[^\]]*\]/g, '').trim();
  const cleanArtist = params.artist.split(',')[0]?.trim() || params.artist;

  try {
    const q = new URLSearchParams({
      track_name: cleanTitle,
      artist_name: cleanArtist,
    });
    if (params.durationSec && params.durationSec > 0) {
      q.set('duration', String(Math.round(params.durationSec)));
    }
    const r = await fetch(`https://lrclib.net/api/get?${q.toString()}`, {
      signal: AbortSignal.timeout(4500),
      headers: { 'User-Agent': 'ConvxMusicWeb/1.4' },
    });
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
    // try search below
  }

  try {
    const q = new URLSearchParams({ q: `${cleanArtist} ${cleanTitle}` });
    const r = await fetch(`https://lrclib.net/api/search?${q.toString()}`, {
      signal: AbortSignal.timeout(4500),
      headers: { 'User-Agent': 'ConvxMusicWeb/1.4' },
    });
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
    // fallback to YouTube Music lyrics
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

// ---------- Multi-Source Full-Track Audio Resolver ----------

export async function getSoundCloudClientId(forceRefresh = false): Promise<string | null> {
  if (!forceRefresh && scClientIdCache && Date.now() - scClientIdCache.fetchedAt < 6 * 3600 * 1000) {
    return scClientIdCache.id;
  }
  if (!forceRefresh && scClientIdPromise) {
    return scClientIdPromise;
  }

  const job = (async (): Promise<string | null> => {
    const assetAbort = new AbortController();
    const timer = setTimeout(() => assetAbort.abort(), 5500);
    try {
      const html = await fetch('https://soundcloud.com', {
        signal: assetAbort.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
        },
      }).then((r) => r.text());
      const scriptUrls = [...html.matchAll(/https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js/g)]
        .map((m) => m[0])
        .slice(-4);
      if (scriptUrls.length > 0) {
        const foundId = await Promise.any(
          scriptUrls.map(async (url) => {
            const js = await fetch(url, { signal: assetAbort.signal }).then((r) => r.text());
            const m = js.match(/client_id:"([a-zA-Z0-9]{20,40})"/);
            if (!m) throw new Error('no client_id');
            return m[1];
          }),
        );
        assetAbort.abort();
        scClientIdCache = { id: foundId, fetchedAt: Date.now() };
        return foundId;
      }
    } catch {
      // ignore
    } finally {
      clearTimeout(timer);
      assetAbort.abort();
    }
    return scClientIdCache?.id || null;
  })();

  if (!forceRefresh) {
    scClientIdPromise = job.finally(() => {
      if (scClientIdPromise === job) scClientIdPromise = null;
    });
    return scClientIdPromise;
  }
  return job;
}

async function pruneCacheIfNeeded(): Promise<void> {
  let total = 0;
  for (const m of memoryCacheIndex.values()) total += m.size;
  if (total <= MAX_CACHE_BYTES) return;
  const sorted = [...memoryCacheIndex.values()].sort((a, b) => a.lastAccessAt - b.lastAccessAt);
  for (const item of sorted) {
    if (total <= MAX_CACHE_BYTES * 0.78) break;
    memoryCacheIndex.delete(item.key);
    total -= item.size;
    await fsp.unlink(item.filePath).catch(() => {});
  }
}

function linkAbortSignals(
  parentSignal: AbortSignal | undefined,
  timeoutMs: number,
): { signal: AbortSignal; cleanup: () => void } {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const onParentAbort = () => ctrl.abort();
  if (parentSignal) {
    if (parentSignal.aborted) {
      ctrl.abort();
    } else {
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
  }
  return {
    signal: ctrl.signal,
    cleanup: () => {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onParentAbort);
    },
  };
}

async function downloadToCache(
  key: string,
  url: string,
  ext: string,
  mimeType: string,
  provider: string,
  isPreview: boolean,
  extraHeaders?: Record<string, string>,
  parentSignal?: AbortSignal,
): Promise<CachedAudioMeta | null> {
  if (parentSignal?.aborted) return null;
  await ensureCacheDir();
  const filePath = path.join(CACHE_DIR, `${key}.${ext}`);
  const tempPath = `${filePath}.part-${Math.random().toString(36).slice(2, 8)}`;
  const { signal, cleanup } = linkAbortSignals(parentSignal, 12000);
  try {
    const r = await fetch(url, {
      signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
        ...(extraHeaders || {}),
      },
    });
    if (!r.ok || !r.body || parentSignal?.aborted) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 4096 || parentSignal?.aborted) return null;
    await fsp.writeFile(tempPath, buf);
    if (parentSignal?.aborted) {
      await fsp.unlink(tempPath).catch(() => {});
      return null;
    }
    await fsp.rename(tempPath, filePath);
    const meta: CachedAudioMeta = {
      key,
      filePath,
      mimeType,
      size: buf.length,
      provider,
      isPreview,
      createdAt: Date.now(),
      lastAccessAt: Date.now(),
    };
    memoryCacheIndex.set(key, meta);
    await pruneCacheIfNeeded();
    return meta;
  } catch {
    await fsp.unlink(tempPath).catch(() => {});
    return null;
  } finally {
    cleanup();
  }
}

let hasFfmpegCache: boolean | null = null;
async function hasFfmpegBinary(): Promise<boolean> {
  if (hasFfmpegCache !== null) return hasFfmpegCache;
  hasFfmpegCache = await new Promise<boolean>((resolve) => {
    const proc = spawn('ffmpeg', ['-version'], { stdio: 'ignore' });
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      resolve(false);
    }, 2000);
    proc.on('close', (code) => {
      clearTimeout(timer);
      resolve(code === 0);
    });
    proc.on('error', () => {
      clearTimeout(timer);
      resolve(false);
    });
  });
  return hasFfmpegCache;
}

async function downloadMpegHlsSegmentsToCache(
  key: string,
  m3u8Url: string,
  provider: string,
  parentSignal?: AbortSignal,
): Promise<CachedAudioMeta | null> {
  if (parentSignal?.aborted) return null;
  const { signal: m3u8Sig, cleanup: m3u8Cleanup } = linkAbortSignals(parentSignal, 3500);
  try {
    const m3u8Res = await fetch(m3u8Url, { signal: m3u8Sig });
    m3u8Cleanup();
    if (!m3u8Res.ok || parentSignal?.aborted) return null;
    const text = await m3u8Res.text();
    if (/#EXT-X-KEY/i.test(text)) return null; // skip encrypted HLS
    const base = new URL(m3u8Url);
    const segmentUrls = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'))
      .map((l) => new URL(l, base).toString());
    if (segmentUrls.length === 0 || segmentUrls.length > 200) return null;

    const chunks: Buffer[] = new Array(segmentUrls.length);
    const batchSize = 8;
    for (let i = 0; i < segmentUrls.length; i += batchSize) {
      if (parentSignal?.aborted) return null;
      const slice = segmentUrls.slice(i, i + batchSize);
      const bufs = await Promise.all(
        slice.map(async (u) => {
          const { signal: segSig, cleanup: segCleanup } = linkAbortSignals(parentSignal, 4500);
          try {
            const r = await fetch(u, { signal: segSig });
            if (!r.ok) throw new Error('segment fetch failed');
            return Buffer.from(await r.arrayBuffer());
          } finally {
            segCleanup();
          }
        }),
      );
      bufs.forEach((b, idx) => {
        chunks[i + idx] = b;
      });
    }

    if (parentSignal?.aborted) return null;
    const combined = Buffer.concat(chunks);
    if (combined.length < 8192) return null;
    const filePath = path.join(CACHE_DIR, `${key}.mp3`);
    await fsp.writeFile(filePath, combined);
    const meta: CachedAudioMeta = {
      key,
      filePath,
      mimeType: 'audio/mpeg',
      size: combined.length,
      provider,
      isPreview: false,
      createdAt: Date.now(),
      lastAccessAt: Date.now(),
    };
    memoryCacheIndex.set(key, meta);
    await pruneCacheIfNeeded();
    return meta;
  } catch {
    m3u8Cleanup();
    return null;
  }
}

async function remuxHlsToCache(
  key: string,
  m3u8Url: string,
  isMpeg: boolean,
  provider: string,
  parentSignal?: AbortSignal,
): Promise<CachedAudioMeta | null> {
  if (parentSignal?.aborted) return null;
  await ensureCacheDir();
  if (!(await hasFfmpegBinary())) {
    if (isMpeg) {
      return downloadMpegHlsSegmentsToCache(key, m3u8Url, provider, parentSignal);
    }
    return null;
  }
  const ext = isMpeg ? 'mp3' : 'm4a';
  const mimeType = isMpeg ? 'audio/mpeg' : 'audio/mp4';
  const filePath = path.join(CACHE_DIR, `${key}.${ext}`);
  const tempPath = `${filePath}.tmp`;

  const args = isMpeg
    ? ['-y', '-loglevel', 'error', '-i', m3u8Url, '-vn', '-c:a', 'copy', '-f', 'mp3', tempPath]
    : ['-y', '-loglevel', 'error', '-i', m3u8Url, '-vn', '-c:a', 'copy', '-f', 'mp4', '-movflags', '+faststart', tempPath];

  const ok = await new Promise<boolean>((resolve) => {
    const ff = spawn('ffmpeg', args);
    const onAbort = () => {
      ff.kill('SIGKILL');
      resolve(false);
    };
    parentSignal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => {
      ff.kill('SIGKILL');
      resolve(false);
    }, 12000);
    ff.on('close', (code) => {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onAbort);
      resolve(code === 0 && !parentSignal?.aborted);
    });
    ff.on('error', () => {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onAbort);
      resolve(false);
    });
  });

  if (!ok) {
    await fsp.unlink(tempPath).catch(() => {});
    if (parentSignal?.aborted) return null;
    return isMpeg ? downloadMpegHlsSegmentsToCache(key, m3u8Url, provider, parentSignal) : null;
  }

  try {
    const stat = await fsp.stat(tempPath);
    if (stat.size < 8192 || parentSignal?.aborted) {
      await fsp.unlink(tempPath).catch(() => {});
      return null;
    }
    await fsp.rename(tempPath, filePath);
    const meta: CachedAudioMeta = {
      key,
      filePath,
      mimeType,
      size: stat.size,
      provider,
      isPreview: false,
      createdAt: Date.now(),
      lastAccessAt: Date.now(),
    };
    memoryCacheIndex.set(key, meta);
    await pruneCacheIfNeeded();
    return meta;
  } catch {
    await fsp.unlink(tempPath).catch(() => {});
    return null;
  }
}

let ytPlayerClientPromise: Promise<Innertube> | null = null;
let ytPlayerClientCreatedAt = 0;
let ytDirectBlockedUntil = 0;
let ytConsecutiveLoginBlocks = 0;
let ytDlpBinaryCache: string | null | undefined = undefined;
let visitorDataCache: { value: string; at: number } | null = null;
const failedAudioCache = new Map<string, number>();
const FAILED_AUDIO_TTL_MS = 20 * 1000;

export async function getPlayerYt(forceFresh = false): Promise<Innertube> {
  const stale = Date.now() - ytPlayerClientCreatedAt > 15 * 60 * 1000;
  if (!ytPlayerClientPromise || forceFresh || stale) {
    const cookie = sanitizeEnvVal(process.env.YTM_COOKIE || process.env.YT_COOKIE) || undefined;
    const poToken = sanitizeEnvVal(process.env.YT_PO_TOKEN) || undefined;
    const visitorData = sanitizeEnvVal(process.env.YT_VISITOR_DATA) || undefined;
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

async function resolveYtDlpBinary(): Promise<string | null> {
  if (ytDlpBinaryCache !== undefined) return ytDlpBinaryCache;
  const candidates = [
    (process.env.YTDLP_PATH || '').trim(),
    '/usr/local/bin/yt-dlp',
    '/usr/bin/yt-dlp',
    'yt-dlp',
  ].filter(Boolean);

  for (const bin of candidates) {
    const ok = await new Promise<boolean>((resolve) => {
      const proc = spawn(bin, ['--version'], { stdio: 'ignore' });
      const timer = setTimeout(() => {
        proc.kill('SIGKILL');
        resolve(false);
      }, 2500);
      proc.on('close', (code) => {
        clearTimeout(timer);
        resolve(code === 0);
      });
      proc.on('error', () => {
        clearTimeout(timer);
        resolve(false);
      });
    });
    if (ok) {
      ytDlpBinaryCache = bin;
      return bin;
    }
  }
  ytDlpBinaryCache = null;
  return null;
}

async function tryYtDlpAudio(
  videoId: string,
  key: string,
  parentSignal?: AbortSignal,
): Promise<CachedAudioMeta | null> {
  if (parentSignal?.aborted) return null;
  const bin = await resolveYtDlpBinary();
  if (!bin || parentSignal?.aborted) return null;
  await ensureCacheDir();

  const outTemplate = path.join(CACHE_DIR, `${key}.%(ext)s`);
  const cookiesFile = (process.env.YT_COOKIES_FILE || '').trim();
  const args = [
    '--no-playlist',
    '--no-warnings',
    '--no-progress',
    '--js-runtimes',
    'node',
    '--extractor-args',
    'youtube:player_client=android,ios,android_vr,mweb',
    '-f',
    'bestaudio[ext=m4a]/bestaudio',
    '-o',
    outTemplate,
  ];
  if (cookiesFile && fs.existsSync(cookiesFile)) {
    args.push('--cookies', cookiesFile);
  }
  args.push(`https://music.youtube.com/watch?v=${videoId}`);

  const ok = await new Promise<boolean>((resolve) => {
    const proc = spawn(bin, args, { stdio: 'ignore' });
    const onAbort = () => {
      proc.kill('SIGKILL');
      resolve(false);
    };
    parentSignal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      resolve(false);
    }, 7500);
    proc.on('close', (code) => {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onAbort);
      resolve(code === 0 && !parentSignal?.aborted);
    });
    proc.on('error', () => {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onAbort);
      resolve(false);
    });
  });
  if (!ok || parentSignal?.aborted) return null;

  for (const [ext, mimeType] of [
    ['m4a', 'audio/mp4'],
    ['webm', 'audio/webm'],
    ['opus', 'audio/ogg'],
    ['mp3', 'audio/mpeg'],
  ] as const) {
    const candidatePath = path.join(CACHE_DIR, `${key}.${ext}`);
    try {
      const stat = await fsp.stat(candidatePath);
      if (stat.size >= 4096) {
        const meta: CachedAudioMeta = {
          key,
          filePath: candidatePath,
          mimeType,
          size: stat.size,
          provider: 'YouTube Music (yt-dlp)',
          isPreview: false,
          createdAt: Date.now(),
          lastAccessAt: Date.now(),
        };
        memoryCacheIndex.set(key, meta);
        await pruneCacheIfNeeded();
        return meta;
      }
    } catch {
      // try next extension
    }
  }
  return null;
}

async function fetchInnerTubeVisitorData(): Promise<string> {
  const configured = sanitizeEnvVal(process.env.YT_VISITOR_DATA);
  if (configured) return configured;
  if (visitorDataCache && Date.now() - visitorDataCache.at < 30 * 60 * 1000) {
    return visitorDataCache.value;
  }
  try {
    const r = await fetch('https://www.youtube.com/youtubei/v1/visitor_id?prettyPrint=false', {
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
      signal: AbortSignal.timeout(2200),
    });
    if (r.ok) {
      const j = (await r.json()) as { responseContext?: { visitorData?: string } };
      if (j.responseContext?.visitorData) {
        visitorDataCache = { value: j.responseContext.visitorData, at: Date.now() };
        return visitorDataCache.value;
      }
    }
  } catch {
    // ignore
  }
  return visitorDataCache?.value || '';
}

async function tryInnerTubeRestPlayer(
  videoId: string,
  key: string,
  parentSignal?: AbortSignal,
): Promise<{ cached: CachedAudioMeta | null; loginBlocked: boolean }> {
  if (parentSignal?.aborted) return { cached: null, loginBlocked: false };
  const visitorData = await fetchInnerTubeVisitorData();
  if (parentSignal?.aborted) return { cached: null, loginBlocked: false };
  const cookie = sanitizeEnvVal(process.env.YTM_COOKIE || process.env.YT_COOKIE);
  const poToken = sanitizeEnvVal(process.env.YT_PO_TOKEN);
  let loginBlocked = false;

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
    if (parentSignal?.aborted) break;
    const { signal, cleanup } = linkAbortSignals(parentSignal, 2000);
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

      const res = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal,
      });
      cleanup();
      if (!res.ok || parentSignal?.aborted) continue;
      const json = (await res.json()) as {
        playabilityStatus?: { status?: string };
        streamingData?: {
          adaptiveFormats?: Array<{ url?: string; mimeType?: string; bitrate?: number }>;
        };
      };
      if (json.playabilityStatus?.status !== 'OK') {
        if (json.playabilityStatus?.status === 'LOGIN_REQUIRED') loginBlocked = true;
        continue;
      }

      const audioFormats = (json.streamingData?.adaptiveFormats || [])
        .filter((f) => f.url && f.mimeType?.startsWith('audio/'))
        .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
      const preferred = audioFormats.find((f) => f.mimeType?.includes('mp4')) || audioFormats[0];
      if (!preferred?.url) continue;

      const isMp4 = Boolean(preferred.mimeType?.includes('mp4'));
      if (!isMp4) {
        const remuxed = await transcodeAudioUrlToM4a(
          key,
          preferred.url,
          `YouTube Music InnerTube (${c.name})`,
          undefined,
          parentSignal,
        );
        if (remuxed) return { cached: remuxed, loginBlocked };
      } else {
        const cached = await downloadToCache(
          key,
          preferred.url,
          'm4a',
          'audio/mp4',
          `YouTube Music InnerTube (${c.name})`,
          false,
          undefined,
          parentSignal,
        );
        if (cached) return { cached, loginBlocked };
      }
    } catch {
      cleanup();
    }
  }
  return { cached: null, loginBlocked };
}

async function tryYoutubeDirect(
  videoId: string,
  key: string,
  parentSignal?: AbortSignal,
): Promise<CachedAudioMeta | null> {
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId) || parentSignal?.aborted) return null;
  if (Date.now() < ytDirectBlockedUntil) {
    return null;
  }

  const hasAuthHints = Boolean(
    sanitizeEnvVal(process.env.YTM_COOKIE || process.env.YT_COOKIE || process.env.YT_PO_TOKEN),
  );
  const { signal: ytSignal, cleanup: ytCleanup } = linkAbortSignals(parentSignal, 4600);
  let sawLoginBlock = false;

  try {
    if (!hasAuthHints) {
      const restResult = await tryInnerTubeRestPlayer(videoId, key, ytSignal);
      if (restResult.cached) {
        ytConsecutiveLoginBlocks = 0;
        ytDirectBlockedUntil = 0;
        return restResult.cached;
      }
      if (restResult.loginBlocked) {
        sawLoginBlock = true;
      }
    }

    if (ytSignal.aborted) return null;

    if (!sawLoginBlock || hasAuthHints) {
      try {
        const yt = await Promise.race([
          getPlayerYt(),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 2800)),
        ]);
        if (yt && !ytSignal.aborted) {
          const ytClients = hasAuthHints
            ? (['TV', 'ANDROID'] as const)
            : (['ANDROID', 'ANDROID_VR'] as const);
          for (const client of ytClients) {
            if (ytSignal.aborted) break;
            try {
              const info = await Promise.race([
                yt.getBasicInfo(videoId, { client }),
                new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
              ]);
              if (!info || ytSignal.aborted) continue;
              if (info.playability_status?.status !== 'OK') {
                if (info.playability_status?.status === 'LOGIN_REQUIRED') sawLoginBlock = true;
                continue;
              }
              const fmts = (info.streaming_data?.adaptive_formats || [])
                .filter((f) => f.has_audio && !f.has_video)
                .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
              if (fmts.length === 0) continue;
              const preferred = fmts.find((f) => f.mime_type?.includes('mp4')) || fmts[0];
              let url = '';
              if (yt.session.player) {
                try {
                  url = await preferred.decipher(yt.session.player);
                } catch {
                  url = preferred.url || '';
                }
              } else {
                url = preferred.url || '';
              }
              if (url && !ytSignal.aborted) {
                const isMp4 = Boolean(preferred.mime_type?.includes('mp4'));
                const dlHeaders: Record<string, string> =
                  client === 'TV'
                    ? { 'User-Agent': Constants.CLIENTS.TV.USER_AGENT }
                    : client === 'ANDROID'
                      ? { 'User-Agent': Constants.CLIENTS.ANDROID.USER_AGENT }
                      : {
                          Origin: 'https://www.youtube.com',
                          Referer: 'https://www.youtube.com/',
                        };
                const cached = isMp4
                  ? await downloadToCache(
                      key,
                      url,
                      'm4a',
                      'audio/mp4',
                      `YouTube Music Direct (${client})`,
                      false,
                      dlHeaders,
                      parentSignal,
                    )
                  : await transcodeAudioUrlToM4a(
                      key,
                      url,
                      `YouTube Music Direct (${client})`,
                      dlHeaders,
                      parentSignal,
                    );
                if (cached) {
                  ytConsecutiveLoginBlocks = 0;
                  ytDirectBlockedUntil = 0;
                  return cached;
                }
              }
            } catch {
              // try next client
            }
          }
        }
      } catch {
        ytPlayerClientPromise = null;
      }
    }

    if (ytSignal.aborted) return null;

    if (hasAuthHints && !sawLoginBlock) {
      const restResult = await tryInnerTubeRestPlayer(videoId, key, ytSignal);
      if (restResult.cached) {
        ytConsecutiveLoginBlocks = 0;
        ytDirectBlockedUntil = 0;
        return restResult.cached;
      }
      if (restResult.loginBlocked) {
        sawLoginBlock = true;
      }
    }

    if (sawLoginBlock) {
      ytConsecutiveLoginBlocks += 1;
      const cooldownMs = hasAuthHints ? 3 * 60 * 1000 : 30 * 60 * 1000;
      if (ytConsecutiveLoginBlocks >= (hasAuthHints ? 2 : 1)) {
        ytDirectBlockedUntil = Date.now() + cooldownMs;
        if (!hasAuthHints) ytPlayerClientPromise = null;
        return null;
      }
    }

    if (ytSignal.aborted) return null;

    const ytdlpCached = await tryYtDlpAudio(videoId, key, ytSignal);
    if (ytdlpCached) {
      ytConsecutiveLoginBlocks = 0;
      ytDirectBlockedUntil = 0;
      return ytdlpCached;
    }

    return null;
  } finally {
    ytCleanup();
  }
}

async function transcodeAudioUrlToM4a(
  key: string,
  url: string,
  provider: string,
  extraHeaders?: Record<string, string>,
  parentSignal?: AbortSignal,
): Promise<CachedAudioMeta | null> {
  if (parentSignal?.aborted) return null;
  await ensureCacheDir();
  if (!(await hasFfmpegBinary()) || parentSignal?.aborted) return null;
  const filePath = path.join(CACHE_DIR, `${key}.m4a`);
  const tempPath = `${filePath}.tmp`;
  const args: string[] = ['-y', '-loglevel', 'error'];
  if (extraHeaders && Object.keys(extraHeaders).length > 0) {
    const hdr = Object.entries(extraHeaders)
      .map(([k, v]) => `${k}: ${v}`)
      .join('\r\n');
    args.push('-headers', `${hdr}\r\n`);
  }
  args.push('-i', url, '-vn', '-c:a', 'aac', '-b:a', '192k', '-f', 'mp4', '-movflags', '+faststart', tempPath);

  const ok = await new Promise<boolean>((resolve) => {
    const ff = spawn('ffmpeg', args);
    const onAbort = () => {
      ff.kill('SIGKILL');
      resolve(false);
    };
    parentSignal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => {
      ff.kill('SIGKILL');
      resolve(false);
    }, 15000);
    ff.on('close', (code) => {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onAbort);
      resolve(code === 0 && !parentSignal?.aborted);
    });
    ff.on('error', () => {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onAbort);
      resolve(false);
    });
  });

  if (!ok) {
    await fsp.unlink(tempPath).catch(() => {});
    return null;
  }

  try {
    const stat = await fsp.stat(tempPath);
    if (stat.size < 8192) {
      await fsp.unlink(tempPath).catch(() => {});
      return null;
    }
    await fsp.rename(tempPath, filePath);
    const meta: CachedAudioMeta = {
      key,
      filePath,
      mimeType: 'audio/mp4',
      size: stat.size,
      provider,
      isPreview: false,
      createdAt: Date.now(),
      lastAccessAt: Date.now(),
    };
    memoryCacheIndex.set(key, meta);
    await pruneCacheIfNeeded();
    return meta;
  } catch {
    await fsp.unlink(tempPath).catch(() => {});
    return null;
  }
}

// Pure-TS DES-ECB decryptor for JioSaavn encrypted_media_url (key "38346591", Node 22 OpenSSL 3 compatible)
const DES_PC1 = [
  57, 49, 41, 33, 25, 17, 9, 1, 58, 50, 42, 34, 26, 18, 10, 2, 59, 51, 43, 35, 27, 19, 11, 3, 60, 52, 44, 36,
  63, 55, 47, 39, 31, 23, 15, 7, 62, 54, 46, 38, 30, 22, 14, 6, 61, 53, 45, 37, 29, 21, 13, 5, 28, 20, 12, 4,
];
const DES_PC2 = [
  14, 17, 11, 24, 1, 5, 3, 28, 15, 6, 21, 10, 23, 19, 12, 4, 26, 8, 16, 7, 27, 20, 13, 2,
  41, 52, 31, 37, 47, 55, 30, 40, 51, 45, 33, 48, 44, 49, 39, 56, 34, 53, 46, 42, 50, 36, 29, 32,
];
const DES_SHIFTS = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1];
const DES_IP = [
  58, 50, 42, 34, 26, 18, 10, 2, 60, 52, 44, 36, 28, 20, 12, 4,
  62, 54, 46, 38, 30, 22, 14, 6, 64, 56, 48, 40, 32, 24, 16, 8,
  57, 49, 41, 33, 25, 17, 9, 1, 59, 51, 43, 35, 27, 19, 11, 3,
  61, 53, 45, 37, 29, 21, 13, 5, 63, 55, 47, 39, 31, 23, 15, 7,
];
const DES_FP = [
  40, 8, 48, 16, 56, 24, 64, 32, 39, 7, 47, 15, 55, 23, 63, 31,
  38, 6, 46, 14, 54, 22, 62, 30, 37, 5, 45, 13, 53, 21, 61, 29,
  36, 4, 44, 12, 52, 20, 60, 28, 35, 3, 43, 11, 51, 19, 59, 27,
  34, 2, 42, 10, 50, 18, 58, 26, 33, 1, 41, 9, 49, 17, 57, 25,
];
const DES_E = [
  32, 1, 2, 3, 4, 5, 4, 5, 6, 7, 8, 9, 8, 9, 10, 11, 12, 13, 12, 13, 14, 15, 16, 17,
  16, 17, 18, 19, 20, 21, 20, 21, 22, 23, 24, 25, 24, 25, 26, 27, 28, 29, 28, 29, 30, 31, 32, 1,
];
const DES_P = [
  16, 7, 20, 21, 29, 12, 28, 17, 1, 15, 23, 26, 5, 18, 31, 10,
  2, 8, 24, 14, 32, 27, 3, 9, 19, 13, 30, 6, 22, 11, 4, 25,
];
const DES_S = [
  [14, 4, 13, 1, 2, 15, 11, 8, 3, 10, 6, 12, 5, 9, 0, 7, 0, 15, 7, 4, 14, 2, 13, 1, 10, 6, 12, 11, 9, 5, 3, 8, 4, 1, 14, 8, 13, 6, 2, 11, 15, 12, 9, 7, 3, 10, 5, 0, 15, 12, 8, 2, 4, 9, 1, 7, 5, 11, 3, 14, 10, 0, 6, 13],
  [15, 1, 8, 14, 6, 11, 3, 4, 9, 7, 2, 13, 12, 0, 5, 10, 3, 13, 4, 7, 15, 2, 8, 14, 12, 0, 1, 10, 6, 9, 11, 5, 0, 14, 7, 11, 10, 4, 13, 1, 5, 8, 12, 6, 9, 3, 2, 15, 13, 8, 10, 1, 3, 15, 4, 2, 11, 6, 7, 12, 0, 5, 14, 9],
  [10, 0, 9, 14, 6, 3, 15, 5, 1, 13, 12, 7, 11, 4, 2, 8, 13, 7, 0, 9, 3, 4, 6, 10, 2, 8, 5, 14, 12, 11, 15, 1, 13, 6, 4, 9, 8, 15, 3, 0, 11, 1, 2, 12, 5, 10, 14, 7, 1, 10, 13, 0, 6, 9, 8, 7, 4, 15, 14, 3, 11, 5, 2, 12],
  [7, 13, 14, 3, 0, 6, 9, 10, 1, 2, 8, 5, 11, 12, 4, 15, 13, 8, 11, 5, 6, 15, 0, 3, 4, 7, 2, 12, 1, 10, 14, 9, 10, 6, 9, 0, 12, 11, 7, 13, 15, 1, 3, 14, 5, 2, 8, 4, 3, 15, 0, 6, 10, 1, 13, 8, 9, 4, 5, 11, 12, 7, 2, 14],
  [2, 12, 4, 1, 7, 10, 11, 6, 8, 5, 3, 15, 13, 0, 14, 9, 14, 11, 2, 12, 4, 7, 13, 1, 5, 0, 15, 10, 3, 9, 8, 6, 4, 2, 1, 11, 10, 13, 7, 8, 15, 9, 12, 5, 6, 3, 0, 14, 11, 8, 12, 7, 1, 14, 2, 13, 6, 15, 0, 9, 10, 4, 5, 3],
  [12, 1, 10, 15, 9, 2, 6, 8, 0, 13, 3, 4, 14, 7, 5, 11, 10, 15, 4, 2, 7, 12, 9, 5, 6, 1, 13, 14, 0, 11, 3, 8, 9, 14, 15, 5, 2, 8, 12, 3, 7, 0, 4, 10, 1, 13, 11, 6, 4, 3, 2, 12, 9, 5, 15, 10, 11, 14, 1, 7, 6, 0, 8, 13],
  [4, 11, 2, 14, 15, 0, 8, 13, 3, 12, 9, 7, 5, 10, 6, 1, 13, 0, 11, 7, 4, 9, 1, 10, 14, 3, 5, 12, 2, 15, 8, 6, 1, 4, 11, 13, 12, 3, 7, 14, 10, 15, 6, 8, 0, 5, 9, 2, 6, 11, 13, 8, 1, 4, 10, 7, 9, 5, 0, 15, 14, 2, 3, 12],
  [13, 2, 8, 4, 6, 15, 11, 1, 10, 9, 3, 14, 5, 0, 12, 7, 1, 15, 13, 8, 10, 3, 7, 4, 12, 5, 6, 11, 0, 14, 9, 2, 7, 11, 4, 1, 9, 12, 14, 2, 0, 6, 10, 13, 15, 3, 5, 8, 2, 1, 14, 7, 4, 10, 8, 13, 15, 12, 9, 0, 3, 5, 6, 11],
];

function decryptJioSaavnMediaUrl(encryptedBase64: string): string | null {
  try {
    const data = Buffer.from(encryptedBase64.trim(), 'base64');
    if (data.length === 0 || data.length % 8 !== 0) return null;
    const keyBytes = Buffer.from('38346591', 'utf8');
    const getBit = (buf: Buffer, pos1: number) => ((buf[(pos1 - 1) >> 3] >> (7 - ((pos1 - 1) & 7))) & 1);
    const permute = (bits: number[], table: number[]) => table.map((p) => bits[p - 1]);

    const keyBits: number[] = [];
    for (let i = 1; i <= 64; i++) keyBits.push(getBit(keyBytes, i));
    const cd = permute(keyBits, DES_PC1);
    let c = cd.slice(0, 28);
    let d = cd.slice(28, 56);
    const subkeys: number[][] = [];
    for (const shift of DES_SHIFTS) {
      c = c.slice(shift).concat(c.slice(0, shift));
      d = d.slice(shift).concat(d.slice(0, shift));
      subkeys.push(permute(c.concat(d), DES_PC2));
    }

    const out = Buffer.alloc(data.length);
    for (let off = 0; off < data.length; off += 8) {
      const block = data.subarray(off, off + 8);
      const bits: number[] = [];
      for (let i = 1; i <= 64; i++) bits.push(getBit(block, i));
      const ip = permute(bits, DES_IP);
      let l = ip.slice(0, 32);
      let r = ip.slice(32, 64);
      for (let round = 15; round >= 0; round--) {
        const exp = permute(r, DES_E);
        const k = subkeys[round];
        const xored = exp.map((b, idx) => b ^ k[idx]);
        const sOut: number[] = [];
        for (let box = 0; box < 8; box++) {
          const b6 = xored.slice(box * 6, box * 6 + 6);
          const row = (b6[0] << 1) | b6[5];
          const col = (b6[1] << 3) | (b6[2] << 2) | (b6[3] << 1) | b6[4];
          const val = DES_S[box][row * 16 + col];
          sOut.push((val >> 3) & 1, (val >> 2) & 1, (val >> 1) & 1, val & 1);
        }
        const f = permute(sOut, DES_P);
        const nextR = l.map((b, idx) => b ^ f[idx]);
        l = r;
        r = nextR;
      }
      const preOut = r.concat(l);
      const finalBits = permute(preOut, DES_FP);
      for (let b = 0; b < 8; b++) {
        let byte = 0;
        for (let bit = 0; bit < 8; bit++) {
          byte = (byte << 1) | finalBits[b * 8 + bit];
        }
        out[off + b] = byte;
      }
    }

    const pad = out[out.length - 1];
    if (pad < 1 || pad > 8) return null;
    for (let i = out.length - pad; i < out.length; i++) {
      if (out[i] !== pad) return null;
    }
    const plain = out.subarray(0, out.length - pad).toString('utf8').trim();
    if (!/^https?:\/\//i.test(plain)) return null;
    return plain.replace(/_96\.mp4(\?|$)/, '_320.mp4$1');
  } catch {
    return null;
  }
}

async function tryJioSaavn(
  title: string,
  artist: string,
  durationSec: number,
  key: string,
  parentSignal?: AbortSignal,
): Promise<CachedAudioMeta | null> {
  if (parentSignal?.aborted) return null;
  const cleanArtist = splitArtists(artist)[0] || artist;
  const q = `${normalizeText(title)} ${normalizeText(cleanArtist)}`.trim();

  // 1) Official JioSaavn search API with local DES-ECB URL decryption (no third-party 429 limits)
  const { signal: s1, cleanup: c1 } = linkAbortSignals(parentSignal, 4500);
  try {
    const res = await fetch(
      `https://www.jiosaavn.com/api.php?__call=search.getResults&p=1&q=${encodeURIComponent(q)}&_format=json&_marker=0&ctx=web6dot0&n=8`,
      {
        signal: s1,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
        },
      },
    );
    c1();
    if (res.ok && !parentSignal?.aborted) {
      const json = (await res.json()) as {
        results?: Array<{
          song?: string;
          duration?: string | number;
          primary_artists?: string;
          more_info?: {
            encrypted_media_url?: string;
            artistMap?: { primary_artists?: Array<{ name?: string }> };
          };
          encrypted_media_url?: string;
        }>;
      };
      let bestUrl = '';
      let bestScore = -1;
      for (const item of json.results || []) {
        const candTitle = item.song || '';
        const candArtist =
          item.more_info?.artistMap?.primary_artists?.map((a) => a.name).filter(Boolean).join(' ') ||
          item.primary_artists ||
          '';
        if (hasUnwantedModifier(candTitle, title, candArtist, artist)) continue;
        const tContain = tokenContainment(candTitle, title);
        const tOverlap = tokenOverlap(candTitle, title);
        const artistCheck = hasValidArtistMatch(`${candArtist} ${candTitle}`, artist);
        if (tContain < 0.75 || tOverlap < 0.5 || !artistCheck.matched) continue;

        const candDur = Number(item.duration || 0);
        const durDiff = durationSec > 0 && candDur > 0 ? Math.abs(candDur - durationSec) : 0;
        const maxAllowedDiff = durationSec > 0 ? Math.max(10, Math.round(durationSec * 0.08)) : 20;
        if (durationSec > 0 && candDur > 0 && durDiff > maxAllowedDiff) continue;

        const enc = item.encrypted_media_url || item.more_info?.encrypted_media_url;
        const dl = enc ? decryptJioSaavnMediaUrl(enc) : null;
        const score = tOverlap * 2 + artistCheck.score * 1.5 - durDiff * 0.02;
        if (dl && score > bestScore) {
          bestScore = score;
          bestUrl = dl;
        }
      }
      if (bestUrl && bestScore >= 1.5 && !parentSignal?.aborted) {
        const ok = await downloadToCache(key, bestUrl, 'm4a', 'audio/mp4', 'JioSaavn 320k', false, undefined, parentSignal);
        if (ok) return ok;
        const fallback160 = bestUrl.replace(/_320\.mp4(\?|$)/, '_160.mp4$1');
        if (fallback160 !== bestUrl && !parentSignal?.aborted) {
          const ok160 = await downloadToCache(key, fallback160, 'm4a', 'audio/mp4', 'JioSaavn 160k', false, undefined, parentSignal);
          if (ok160) return ok160;
        }
      }
    }
  } catch {
    c1();
  }

  if (parentSignal?.aborted) return null;

  // 2) Secondary JioSaavn mirror fallback
  const { signal: s2, cleanup: c2 } = linkAbortSignals(parentSignal, 4500);
  try {
    const res = await fetch(`https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(q)}&limit=8`, {
      signal: s2,
    });
    c2();
    if (!res.ok || parentSignal?.aborted) return null;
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
      const maxAllowedDiff = durationSec > 0 ? Math.max(10, Math.round(durationSec * 0.08)) : 20;
      if (durationSec > 0 && candDur > 0 && durDiff > maxAllowedDiff) continue;

      const score = tOverlap * 2 + artistCheck.score * 1.5 - durDiff * 0.02;
      const dl = item.downloadUrl?.[item.downloadUrl.length - 1]?.url;
      if (dl && score > bestScore) {
        bestScore = score;
        bestUrl = dl;
      }
    }

    if (bestUrl && bestScore >= 1.5 && !parentSignal?.aborted) {
      return await downloadToCache(key, bestUrl, 'm4a', 'audio/mp4', 'JioSaavn 320k', false, undefined, parentSignal);
    }
  } catch {
    c2();
  }
  return null;
}

interface ScTrack {
  title?: string;
  duration?: number;
  policy?: string;
  streamable?: boolean;
  track_authorization?: string;
  user?: { username?: string; verified?: boolean };
  media?: {
    transcodings?: Array<{
      url?: string;
      snipped?: boolean;
      format?: { protocol?: string; mime_type?: string };
    }>;
  };
}

async function trySoundCloud(
  title: string,
  artist: string,
  durationSec: number,
  key: string,
  parentSignal?: AbortSignal,
): Promise<CachedAudioMeta | null> {
  if (parentSignal?.aborted) return null;
  let clientId = await getSoundCloudClientId();
  if (!clientId || parentSignal?.aborted) return null;

  const cleanArtist = splitArtists(artist)[0] || artist.trim();
  const cleanTitle = stripBracketsForSearch(title) || title.trim();
  const queries = [
    `${cleanArtist} ${cleanTitle}`.trim(),
    `${cleanTitle} ${cleanArtist}`.trim(),
  ];

  const allCandidates: ScTrack[] = [];
  for (const q of queries) {
    if (parentSignal?.aborted) return null;
    const { signal: sq, cleanup: cq } = linkAbortSignals(parentSignal, 4500);
    try {
      const r = await fetch(
        `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(q)}&client_id=${clientId}&limit=12`,
        { signal: sq },
      );
      cq();
      if (r.status === 401 || r.status === 403) {
        const refreshed = await getSoundCloudClientId(true);
        if (refreshed) clientId = refreshed;
        continue;
      }
      if (!r.ok) continue;
      const data = (await r.json()) as { collection?: ScTrack[] };
      for (const item of data.collection || []) {
        allCandidates.push(item);
      }
      if (allCandidates.length > 0) break;
    } catch {
      cq();
    }
  }

  // Infer reference duration from any official SoundCloud record when caller durationSec is missing
  let referenceDurationSec = durationSec > 0 ? durationSec : 0;
  if (referenceDurationSec === 0) {
    for (const track of allCandidates) {
      const dur = Math.round((track.duration || 0) / 1000);
      if (dur <= 35) continue;
      const candTitle = track.title || '';
      const candUser = track.user?.username || '';
      if (
        !hasUnwantedModifier(candTitle, title, candUser, artist) &&
        tokenContainment(candTitle, cleanTitle) >= 0.78 &&
        normalizeText(candUser) === normalizeText(cleanArtist)
      ) {
        referenceDurationSec = dur;
        break;
      }
    }
  }

  const scored = allCandidates
    .map((track) => {
      if (track.streamable === false || track.policy === 'SNIP') return null;
      const transcodings = (track.media?.transcodings || []).filter(
        (tr) => !tr.snipped && (tr.format?.protocol === 'progressive' || tr.format?.protocol === 'hls'),
      );
      if (transcodings.length === 0) return null;

      const candTitle = track.title || '';
      const candUser = track.user?.username || '';
      const combined = `${candUser} ${candTitle}`;
      const dur = Math.round((track.duration || 0) / 1000);
      if (dur <= 35) return null;

      if (hasUnwantedModifier(candTitle, title, candUser, artist)) return null;

      const tContain = tokenContainment(candTitle, cleanTitle);
      if (tContain < 0.68) return null;

      const artistCheck = hasValidArtistMatch(combined, artist);
      const strictTitleOverlap = tokenOverlap(candTitle, cleanTitle);
      const isOfficialLabelExactMatch =
        !artistCheck.matched &&
        tContain >= 0.95 &&
        strictTitleOverlap >= 0.8 &&
        referenceDurationSec > 0 &&
        Math.abs(dur - referenceDurationSec) <= 3;

      if (!artistCheck.matched && !isOfficialLabelExactMatch) return null;

      const titleOverlap = tokenOverlap(candTitle, `${cleanArtist} ${cleanTitle}`);
      if (titleOverlap < 0.3 && strictTitleOverlap < 0.45) return null;

      if (referenceDurationSec > 0) {
        const maxAllowedDiff = Math.max(12, Math.round(referenceDurationSec * 0.08));
        if (Math.abs(dur - referenceDurationSec) > maxAllowedDiff) return null;
      }

      const effectiveArtistScore = artistCheck.matched ? artistCheck.score : 0.65;
      let score = tContain * 3.0 + effectiveArtistScore * 2.5 + strictTitleOverlap * 1.4;
      if (referenceDurationSec > 0) {
        const diff = Math.abs(dur - referenceDurationSec);
        score += Math.max(0, 2.5 - diff * 0.2);
      }

      const normUser = normalizeText(candUser);
      const normArtist = normalizeText(cleanArtist);
      if (normArtist && normUser && (normUser === normArtist || normUser.includes(normArtist))) {
        score += 1.5;
      }
      if (track.user?.verified) {
        score += 0.6;
      }

      const progressive = transcodings.find((tr) => tr.format?.protocol === 'progressive');
      const hlsMp4 = transcodings.find(
        (tr) => tr.format?.protocol === 'hls' && tr.format?.mime_type?.toLowerCase().includes('mp4'),
      );
      const hlsMpeg = transcodings.find((tr) => {
        const mime = tr.format?.mime_type?.toLowerCase() || '';
        return tr.format?.protocol === 'hls' && mime.includes('audio/mpeg') && !mime.includes('mpegurl');
      });
      const usableTranscodings = [progressive, hlsMp4, hlsMpeg].filter(
        (tr): tr is NonNullable<typeof tr> => Boolean(tr?.url),
      );
      if (usableTranscodings.length === 0) return null;

      return { track, usableTranscodings, score };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
    .sort((a, b) => b.score - a.score);

  for (const cand of scored.slice(0, 3)) {
    if (parentSignal?.aborted) return null;
    const authParam = cand.track.track_authorization
      ? `&track_authorization=${encodeURIComponent(cand.track.track_authorization)}`
      : '';
    for (const tr of cand.usableTranscodings) {
      if (parentSignal?.aborted) return null;
      const { signal: stSig, cleanup: stCleanup } = linkAbortSignals(parentSignal, 3500);
      try {
        const sep = tr.url!.includes('?') ? '&' : '?';
        const streamMeta = (await fetch(`${tr.url}${sep}client_id=${clientId}${authParam}`, {
          signal: stSig,
        }).then((r) => r.json())) as { url?: string };
        stCleanup();
        if (!streamMeta?.url || parentSignal?.aborted) continue;

        if (tr.format?.protocol === 'progressive') {
          const ok = await downloadToCache(
            key,
            streamMeta.url,
            'mp3',
            'audio/mpeg',
            'SoundCloud Full',
            false,
            undefined,
            parentSignal,
          );
          if (ok) return ok;
        } else {
          const mime = tr.format?.mime_type?.toLowerCase() || '';
          const isMpeg = mime.includes('audio/mpeg') && !mime.includes('mpegurl');
          const ok = await remuxHlsToCache(key, streamMeta.url, isMpeg, 'SoundCloud Full', parentSignal);
          if (ok) return ok;
        }
      } catch {
        stCleanup();
      }
    }
  }

  return null;
}

async function tryAudius(
  title: string,
  artist: string,
  durationSec: number,
  key: string,
  parentSignal?: AbortSignal,
): Promise<CachedAudioMeta | null> {
  if (parentSignal?.aborted) return null;
  const cleanArtist = splitArtists(artist)[0] || artist.trim();
  const cleanTitle = stripBracketsForSearch(title) || title.trim();
  const q = `${cleanArtist} ${cleanTitle}`.trim();
  if (!q) return null;

  const { signal: audSig, cleanup: audCleanup } = linkAbortSignals(parentSignal, 4500);
  try {
    const r = await fetch(
      `https://discoveryprovider.audius.co/v1/tracks/search?query=${encodeURIComponent(q)}&app_name=BYMONTA`,
      { signal: audSig },
    );
    audCleanup();
    if (!r.ok || parentSignal?.aborted) return null;
    const json = (await r.json()) as {
      data?: Array<{
        id?: string;
        title?: string;
        duration?: number;
        is_streamable?: boolean;
        user?: { name?: string };
      }>;
    };

    let bestId = '';
    let bestScore = -1;
    for (const t of (json.data || []).slice(0, 12)) {
      if (t.is_streamable === false || !t.id) continue;
      const dur = Math.round(Number(t.duration || 0));
      if (dur < 35 || dur > 900) continue;
      const candTitle = t.title || '';
      const candArtist = t.user?.name || '';
      if (hasUnwantedModifier(candTitle, title, candArtist, artist)) continue;
      const tContain = tokenContainment(candTitle, cleanTitle);
      if (tContain < 0.7) continue;
      const artistCheck = hasValidArtistMatch(`${candArtist} ${candTitle}`, artist);
      if (!artistCheck.matched) continue;
      if (durationSec > 0) {
        const maxDiff = Math.max(12, Math.round(durationSec * 0.08));
        if (Math.abs(dur - durationSec) > maxDiff) continue;
      }
      const score = tContain * 2.5 + artistCheck.score * 2 + tokenOverlap(candTitle, cleanTitle);
      if (score > bestScore) {
        bestScore = score;
        bestId = String(t.id);
      }
    }

    if (!bestId || bestScore < 2.2 || parentSignal?.aborted) return null;
    return await downloadToCache(
      key,
      `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(bestId)}/stream?app_name=BYMONTA`,
      'mp3',
      'audio/mpeg',
      'Audius Full',
      false,
      undefined,
      parentSignal,
    );
  } catch {
    audCleanup();
    return null;
  }
}

async function tryDeezerOrItunesFallback(
  title: string,
  artist: string,
  key: string,
): Promise<CachedAudioMeta | null> {
  const cleanArtist = splitArtists(artist)[0] || artist.trim();
  const q = `${title} ${cleanArtist}`.trim();
  try {
    const r = await fetch(`https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=8`, {
      signal: AbortSignal.timeout(5000),
    });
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
        return await downloadToCache(key, match.preview, 'mp3', 'audio/mpeg', 'Deezer Preview', true);
      }
    }
  } catch {
    // ignore
  }

  try {
    const r = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&limit=8`,
      { signal: AbortSignal.timeout(5000) },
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
        return await downloadToCache(key, match.previewUrl, 'm4a', 'audio/mp4', 'Apple Preview', true);
      }
    }
  } catch {
    // ignore
  }

  return null;
}

export function makeTrackCacheKey(videoId: string, title: string, artist: string): string {
  if (videoId && /^[a-zA-Z0-9_-]{6,32}$/.test(videoId)) {
    return videoId;
  }
  return createHash('sha1').update(`${title}::${artist}`).digest('hex').slice(0, 16);
}

const resolvedVideoIdCache = new Map<string, { videoId: string; at: number }>();
const alternativesCache = new Map<string, { ids: string[]; at: number }>();

function stripBracketsForSearch(title: string): string {
  return title
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function resolveYouTubeAlternatives(params: {
  videoId?: string;
  title: string;
  artist: string;
  durationSec?: number;
  excludeIds?: string[];
}): Promise<string[]> {
  if (!params.title) return [];
  const cleanArtist = splitArtists(params.artist)[0] || params.artist.trim();
  const cleanTitle = stripBracketsForSearch(params.title) || params.title.trim();
  const excludeSet = new Set<string>(
    [params.videoId, ...(params.excludeIds || [])].filter((v): v is string => isValidVideoId(v || '')),
  );

  const cacheKey = `${cleanTitle.toLowerCase()}::${cleanArtist.toLowerCase()}`;
  const cached = alternativesCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 30 * 60 * 1000) {
    return cached.ids.filter((id) => !excludeSet.has(id)).slice(0, 5);
  }

  const qBase = `${cleanArtist} ${cleanTitle}`.trim();
  const qAudio = `${qBase} audio`.trim();

  try {
    const [ytDirectBase, ytDirectAudio, ytmAll] = await Promise.all([
      searchYouTubeVideosDirect(qBase).catch(() => [] as YtmTrack[]),
      searchYouTubeVideosDirect(qAudio).catch(() => [] as YtmTrack[]),
      searchYtm(qBase, 'all').catch(() => ({ songs: [] as YtmTrack[] })),
    ]);

    // Prefer YouTube video search candidates first because `- Topic` YTM Art Tracks often fail embed IFrame
    const pool = [...ytDirectBase, ...ytDirectAudio, ...ytmAll.songs].filter((s) => isValidVideoId(s.videoId));
    const scored = new Map<string, number>();

    for (const s of pool) {
      if (hasUnwantedModifier(s.title, params.title, s.artist, params.artist)) continue;
      const tContain = tokenContainment(s.title, cleanTitle);
      const tOverlap = tokenOverlap(s.title, cleanTitle);
      const artistCheck = hasValidArtistMatch(`${s.artist} ${s.title}`, params.artist);
      if (tContain < 0.55 || !artistCheck.matched) continue;

      if (params.durationSec && params.durationSec > 30 && s.durationSec > 20) {
        const ratio = Math.abs(s.durationSec - params.durationSec) / params.durationSec;
        if (ratio > 0.3) continue;
      }

      const lowerTitle = s.title.toLowerCase();
      const officialBoost = hasValidArtistMatch(s.artist, params.artist).matched ? 0.9 : 0;
      const audioBoost = /\b(official\s*audio|audio)\b/i.test(lowerTitle) ? 0.4 : 0;
      const lyricPenalty = /\b(letra|lyrics)\b/i.test(lowerTitle) && !/\b(letra|lyrics)\b/i.test(params.title) ? 0.25 : 0;
      const score = tContain * 2.2 + tOverlap + artistCheck.score + officialBoost + audioBoost - lyricPenalty;

      const prev = scored.get(s.videoId);
      if (prev === undefined || score > prev) {
        scored.set(s.videoId, score);
      }
    }

    const ranked = [...scored.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([id]) => id);

    if (ranked.length > 0) {
      alternativesCache.set(cacheKey, { ids: ranked.slice(0, 10), at: Date.now() });
      if (alternativesCache.size > 400) {
        const first = alternativesCache.keys().next().value;
        if (first) alternativesCache.delete(first);
      }
    }

    return ranked.filter((id) => !excludeSet.has(id)).slice(0, 5);
  } catch {
    return [];
  }
}

export async function resolveYouTubeVideoId(params: {
  videoId: string;
  title: string;
  artist: string;
}): Promise<string> {
  if (isValidVideoId(params.videoId)) return params.videoId;
  if (!params.title) return '';

  const cleanArtist = splitArtists(params.artist)[0] || params.artist.trim();
  const cleanTitle = stripBracketsForSearch(params.title) || params.title.trim();
  const cacheKey = `${cleanTitle.toLowerCase()}::${cleanArtist.toLowerCase()}`;
  const cached = resolvedVideoIdCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 30 * 60 * 1000) {
    return cached.videoId;
  }

  const q = `${cleanArtist} ${cleanTitle}`.trim();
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
      const tContain = tokenContainment(s.title, cleanTitle);
      const tOverlap = tokenOverlap(s.title, cleanTitle);
      const artistCheck = hasValidArtistMatch(`${s.artist} ${s.title}`, params.artist);
      if (tContain < 0.6 || !artistCheck.matched) continue;

      const lowerTitle = s.title.toLowerCase();
      const lyricPenalty = /\b(letra|lyrics)\b/i.test(lowerTitle) && !/\b(letra|lyrics)\b/i.test(params.title) ? 0.6 : 0;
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

export async function resolveTrackAudio(params: {
  videoId: string;
  title: string;
  artist: string;
  durationSec: number;
}): Promise<CachedAudioMeta | null> {
  const key = makeTrackCacheKey(params.videoId, params.title, params.artist);

  const existing = memoryCacheIndex.get(key);
  if (existing && fs.existsSync(existing.filePath)) {
    existing.lastAccessAt = Date.now();
    return existing;
  }

  for (const [ext, mimeType] of [
    ['m4a', 'audio/mp4'],
    ['mp3', 'audio/mpeg'],
  ] as const) {
    const diskPath = path.join(CACHE_DIR, `${key}.${ext}`);
    try {
      if (fs.existsSync(diskPath)) {
        const stat = fs.statSync(diskPath);
        if (stat.size >= 8192) {
          const recovered: CachedAudioMeta = {
            key,
            filePath: diskPath,
            mimeType,
            size: stat.size,
            provider: 'Disk Cache',
            isPreview: false,
            createdAt: stat.mtimeMs || Date.now(),
            lastAccessAt: Date.now(),
          };
          memoryCacheIndex.set(key, recovered);
          return recovered;
        }
      }
    } catch {
      // ignore disk stat error
    }
  }

  const failedAt = failedAudioCache.get(key);
  if (failedAt && Date.now() - failedAt < FAILED_AUDIO_TTL_MS) {
    return null;
  }

  const inflight = inFlightResolves.get(key);
  if (inflight) return inflight;

  const work = (async (): Promise<CachedAudioMeta | null> => {
    const raceAbort = new AbortController();
    const candidatesProduced: CachedAudioMeta[] = [];
    try {
      const targetVid = await resolveYouTubeVideoId(params);
      const hasMeta = Boolean(params.title && params.artist);

      const winner = await new Promise<CachedAudioMeta | null>((resolveWinner) => {
        let settledCount = 0;
        let resolved = false;
        let graceTimer: ReturnType<typeof setTimeout> | null = null;
        let ytSettled = !isValidVideoId(targetVid);
        let ytResult: CachedAudioMeta | null = null;
        let firstFallback: CachedAudioMeta | null = null;

        const finish = (chosen: CachedAudioMeta | null) => {
          if (resolved) return;
          resolved = true;
          if (graceTimer) {
            clearTimeout(graceTimer);
            graceTimer = null;
          }
          raceAbort.abort();
          resolveWinner(chosen);
        };

        const checkAllSettled = () => {
          if (settledCount >= tasks.length) {
            finish(ytResult || firstFallback);
          }
        };

        const ytTask = isValidVideoId(targetVid)
          ? tryYoutubeDirect(targetVid, hasMeta ? `${key}_yt` : key, raceAbort.signal)
              .catch(() => null)
              .then((res) => {
                ytSettled = true;
                settledCount++;
                if (res) {
                  candidatesProduced.push(res);
                  ytResult = res;
                  finish(res);
                  return;
                }
                if (firstFallback) {
                  finish(firstFallback);
                  return;
                }
                checkAllSettled();
              })
          : null;

        const runFallback = (promise: Promise<CachedAudioMeta | null>) =>
          promise
            .catch(() => null)
            .then((res) => {
              settledCount++;
              if (res) {
                candidatesProduced.push(res);
                if (!firstFallback) firstFallback = res;
                if (ytSettled) {
                  finish(ytResult || firstFallback);
                  return;
                }
                if (!graceTimer && !resolved) {
                  graceTimer = setTimeout(() => {
                    graceTimer = null;
                    finish(ytResult || firstFallback);
                  }, 350);
                }
              } else {
                checkAllSettled();
              }
            });

        const tasks: Promise<void>[] = [];
        if (ytTask) tasks.push(ytTask);
        if (hasMeta) {
          tasks.push(runFallback(tryJioSaavn(params.title, params.artist, params.durationSec, `${key}_jio`, raceAbort.signal)));
          tasks.push(runFallback(trySoundCloud(params.title, params.artist, params.durationSec, `${key}_sc`, raceAbort.signal)));
          tasks.push(runFallback(tryAudius(params.title, params.artist, params.durationSec, `${key}_aud`, raceAbort.signal)));
        }

        if (tasks.length === 0) {
          finish(null);
        }
      });

      let res: CachedAudioMeta | null = null;
      if (winner) {
        // Promote winner under canonical cache key and clean up secondary files
        for (const extra of candidatesProduced) {
          if (extra !== winner && extra.filePath !== winner.filePath) {
            memoryCacheIndex.delete(extra.key);
            void fsp.unlink(extra.filePath).catch(() => {});
          }
        }
        const ext = path.extname(winner.filePath) || '.m4a';
        const canonicalPath = path.join(CACHE_DIR, `${key}${ext}`);
        if (winner.filePath !== canonicalPath) {
          await fsp.rename(winner.filePath, canonicalPath).catch(() => {});
          memoryCacheIndex.delete(winner.key);
          winner.key = key;
          winner.filePath = fs.existsSync(canonicalPath) ? canonicalPath : winner.filePath;
          memoryCacheIndex.set(key, winner);
        }
        res = winner;
      }
      if (!res) {
        failedAudioCache.set(key, Date.now());
        if (failedAudioCache.size > 200) {
          const first = failedAudioCache.keys().next().value;
          if (first) failedAudioCache.delete(first);
        }
      } else {
        failedAudioCache.delete(key);
      }
      return res;
    } finally {
      raceAbort.abort();
      inFlightResolves.delete(key);
    }
  })();

  inFlightResolves.set(key, work);
  return work;
}
