import { searchCatalog } from "../src/lib/catalog.ts";
import type { PreferredAudioSource } from "../src/lib/playback-logic.ts";
import type {
  JamQueueOrder,
  JamRoom,
  LyricsPayload,
  SponsorSegment,
  Track,
  TransferPlatform,
  TransferRowResult,
} from "../src/lib/types.ts";
import { resolveBestLyricsAcrossProviders } from "./lyrics-providers.ts";
import {
  cleanTitle,
  detectTransferInput,
  foldText,
  isStrictTrackMatch,
  parseAppleMusicHtml,
  parseM3uOrTextTracklist,
  parseSoundCloudPlaylistHtml,
  parseSpotifyEmbed,
  parseSpotifyPathfinderPage,
  parseSpotifyUrl,
  parseYouTubePlaylistHtml,
  pickBestMatch,
  scoreTrackCandidate,
  splitCredit,
  stripFeatTag,
  takeUniqueTracks,
  type SpotifyTrackInput,
} from "./music-parsers.ts";
import { searchTracksAsClient } from "./musicService.ts";
import {
  buildBroadVideoFallbackQuery,
  buildOfficialVideoQueries,
  parseRawYouTubeVideoSearch,
  pickBestOfficialMusicVideo,
  type RawYouTubeVideoCandidate,
} from "./video-resolver.ts";

const SPOTIFY_PATHFINDER = "https://api-partner.spotify.com/pathfinder/v1/query";
const SPOTIFY_PLAYLIST_HASH = "b39f62e9b566aa849b1780927de1450f47e02c54abf1e66e513f96e849591e41";
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const YT_CONSENT_COOKIE =
  "SOCS=CAISNQgDEitib3FfaWRlbnRpdHlmcm9udGVuZHVpc2VydmVyXzIwMjMxMTE0LjA3X3AwGgJlbiADGgYIgJnPqwY; CONSENT=YES+cb";

const MAX_SPOTIFY_TRACKS = 500;
const CACHE_TTL_MS = 10 * 60 * 1000;
const OFFICIAL_VIDEO_TTL_MS = 30 * 60 * 1000;

const trackMatchCache = new Map<string, { at: number; track: Track | null }>();
const lyricsCache = new Map<string, { at: number; payload: LyricsPayload }>();
const officialVideoCache = new Map<string, { at: number; value: ResolvedOfficialVideo }>();
const jamRooms = new Map<string, JamRoom>();

async function readJson(url: string, signal: AbortSignal, init?: RequestInit) {
  const response = await fetch(url, {
    ...init,
    signal,
    headers: {
      accept: "application/json",
      "user-agent": BROWSER_UA,
      ...(init?.headers ?? {}),
    },
  });
  if (!response.ok) throw new Error(String(response.status));
  const type = response.headers.get("content-type") ?? "";
  if (!type.includes("json")) throw new Error("not-json");
  return response.json();
}

async function resolveSpotifyTrack(
  target: SpotifyTrackInput,
  preferSource: PreferredAudioSource = "youtube",
): Promise<Track | null> {
  const query = `${target.title} ${target.artist}`.replace(/\s+/g, " ").trim().slice(0, 120);
  if (!query) return null;

  const cacheKey = `${preferSource}::${query.toLowerCase()}::${target.durationSec ?? 0}`;
  const cached = trackMatchCache.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.track;

  const local = searchCatalog(query);
  const needleTitle = target.title.trim().toLowerCase();
  const exactLocal = local.find(
    (item) =>
      item.title.length > 2 &&
      item.title.toLowerCase() === needleTitle &&
      (!target.artist || item.artist.toLowerCase().includes(target.artist.toLowerCase().split(" ")[0] ?? "")),
  );
  if (exactLocal) {
    trackMatchCache.set(cacheKey, { at: Date.now(), track: exactLocal });
    return exactLocal;
  }

  const res = await searchTracksAsClient(query, 15, preferSource).catch(() => ({ results: [] as Track[], source: "local" as const }));
  const pool = res.results;
  const strictHits = pool.filter((cand) => isStrictTrackMatch(target, cand));
  const best = (strictHits.length > 0 ? pickBestMatch(target, strictHits) : pickBestMatch(target, pool)) ?? local[0] ?? null;

  const resolved = best
    ? {
        ...best,
        title: target.title.trim() || best.title,
        artist: target.artist.trim() || best.artist,
      }
    : null;
  trackMatchCache.set(cacheKey, { at: Date.now(), track: resolved });
  return resolved;
}

async function resolveSpotifyShortlink(shortUrl: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(shortUrl, {
      method: "GET",
      redirect: "manual",
      signal: controller.signal,
      headers: { "user-agent": BROWSER_UA },
    });
    const location = response.headers.get("location");
    if (location && /^https:\/\/(?:open|play)\.spotify\.com\//i.test(location)) {
      return location;
    }
    return shortUrl;
  } catch {
    return shortUrl;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchSpotifyPathfinderBatch(
  playlistId: string,
  accessToken: string,
  offset: number,
  limit = 100,
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const variables = JSON.stringify({
      uri: `spotify:playlist:${playlistId}`,
      offset,
      limit,
      enableWatchFeedEntrypoint: false,
    });
    const extensions = JSON.stringify({
      persistedQuery: {
        version: 1,
        sha256Hash: SPOTIFY_PLAYLIST_HASH,
      },
    });
    const url = `${SPOTIFY_PATHFINDER}?operationName=fetchPlaylist&variables=${encodeURIComponent(variables)}&extensions=${encodeURIComponent(extensions)}`;
    const payload = await readJson(url, controller.signal, {
      headers: {
        authorization: `Bearer ${accessToken}`,
        origin: "https://open.spotify.com",
        referer: "https://open.spotify.com/",
      },
    });
    return parseSpotifyPathfinderPage(payload);
  } finally {
    clearTimeout(timer);
  }
}

export async function extractAllSpotifyTracks(rawUrl: string): Promise<{ name: string; items: SpotifyTrackInput[] }> {
  let parsedRef = parseSpotifyUrl(rawUrl);
  if (parsedRef?.kind === "shortlink") {
    const expanded = await resolveSpotifyShortlink(parsedRef.url);
    parsedRef = parseSpotifyUrl(expanded);
  }
  if (!parsedRef || parsedRef.kind === "shortlink") {
    throw new Error("Pega un enlace válido de playlist, álbum o canción de Spotify.");
  }

  const embedUrl = `https://open.spotify.com/embed/${parsedRef.kind}/${parsedRef.id}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  let html = "";
  try {
    const response = await fetch(embedUrl, {
      signal: controller.signal,
      headers: { accept: "text/html", "user-agent": BROWSER_UA },
    });
    if (!response.ok) {
      throw new Error("Spotify no respondió. Prueba de nuevo en un momento.");
    }
    html = await response.text();
  } finally {
    clearTimeout(timer);
  }

  const match = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!match?.[1]) {
    throw new Error("No se pudo leer esa lista de Spotify.");
  }

  const payload: unknown = JSON.parse(match[1]);
  const embed = parseSpotifyEmbed(payload, parsedRef.kind);
  const allItems = [...embed.tracks];

  if (embed.hasMore && embed.accessToken) {
    let offset = allItems.length;
    while (offset < MAX_SPOTIFY_TRACKS) {
      try {
        const page = await fetchSpotifyPathfinderBatch(parsedRef.id, embed.accessToken, offset, 100);
        if (!page.tracks.length) break;
        allItems.push(...page.tracks);
        offset += page.tracks.length;
        if (page.totalCount > 0 && offset >= Math.min(page.totalCount, MAX_SPOTIFY_TRACKS)) break;
        if (page.tracks.length < 100) break;
      } catch {
        break;
      }
    }
  }

  return {
    name: embed.name,
    items: allItems.slice(0, MAX_SPOTIFY_TRACKS),
  };
}

export async function mapSpotifyTracks(
  items: SpotifyTrackInput[],
  onProgress?: (done: number, total: number) => void,
  preferSource: PreferredAudioSource = "youtube",
): Promise<Track[]> {
  const ordered: (Track | null)[] = new Array(items.length).fill(null);
  let cursor = 0;
  let completed = 0;
  const concurrency = Math.min(8, Math.max(1, items.length));

  async function worker() {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      const item = items[idx];
      if (!item) continue;
      ordered[idx] = await resolveSpotifyTrack(item, preferSource);
      completed += 1;
      if (onProgress && (completed % 5 === 0 || completed === items.length)) {
        onProgress(completed, items.length);
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  const found: Track[] = [];
  const seen = new Set<string>();
  for (const hit of ordered) {
    if (hit && !seen.has(hit.id)) {
      seen.add(hit.id);
      found.push(hit);
    }
  }
  return found;
}

export async function extractTransferSource(
  rawInput: string,
  fallbackName?: string,
): Promise<{ platform: TransferPlatform; name: string; items: SpotifyTrackInput[] }> {
  const detected = detectTransferInput(rawInput);

  if (detected.platform === "spotify") {
    const spot = await extractAllSpotifyTracks(detected.url);
    return { platform: "spotify", name: spot.name, items: spot.items };
  }

  if (detected.platform === "youtube") {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8500);
    try {
      const res = await fetch(`https://www.youtube.com/playlist?list=${encodeURIComponent(detected.listId)}`, {
        signal: controller.signal,
        headers: {
          "user-agent": BROWSER_UA,
          "accept-language": "es-ES,es;q=0.9,en;q=0.8",
          cookie: YT_CONSENT_COOKIE,
        },
      });
      if (!res.ok) throw new Error("No se pudo leer esa playlist de YouTube.");
      const html = await res.text();
      const parsed = parseYouTubePlaylistHtml(html);
      if (!parsed.items.length) throw new Error("Esa playlist de YouTube no tiene canciones públicas visibles.");
      return { platform: "youtube", name: parsed.name, items: parsed.items };
    } finally {
      clearTimeout(timer);
    }
  }

  if (detected.platform === "deezer") {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const apiEndpoint = `https://api.deezer.com/${detected.kind}/${encodeURIComponent(detected.id)}`;
      const data = (await readJson(apiEndpoint, controller.signal)) as {
        title?: string;
        name?: string;
        artist?: { name?: string };
        duration?: number;
        tracks?: {
          data?: Array<{ title?: string; artist?: { name?: string }; duration?: number }>;
        };
      };
      if (detected.kind === "track" && data.title) {
        return {
          platform: "deezer",
          name: data.title.slice(0, 60),
          items: [
            {
              title: data.title.trim(),
              artist: data.artist?.name?.trim() ?? "",
              ...(data.duration ? { durationSec: Math.round(data.duration) } : {}),
            },
          ],
        };
      }
      const list = Array.isArray(data.tracks?.data) ? data.tracks.data : [];
      const items: SpotifyTrackInput[] = list
        .filter((t) => typeof t?.title === "string" && t.title.trim().length > 0)
        .map((t) => ({
          title: t.title!.trim(),
          artist: t.artist?.name?.trim() ?? "",
          ...(typeof t.duration === "number" && t.duration > 0 ? { durationSec: Math.round(t.duration) } : {}),
        }));
      if (!items.length) throw new Error("Esa playlist o álbum de Deezer no tiene canciones visibles.");
      return {
        platform: "deezer",
        name: (data.title || data.name || "Deezer").trim().slice(0, 60),
        items: items.slice(0, 500),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  if (detected.platform === "apple_music") {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8500);
    try {
      const res = await fetch(detected.url, {
        signal: controller.signal,
        headers: {
          "user-agent": BROWSER_UA,
          "accept-language": "es-ES,es;q=0.9,en;q=0.8",
        },
      });
      if (!res.ok) throw new Error("Apple Music no respondió.");
      const html = await res.text();
      const parsed = parseAppleMusicHtml(html);
      if (!parsed.items.length) throw new Error("No se pudieron extraer canciones de ese enlace de Apple Music.");
      return { platform: "apple_music", name: parsed.name, items: parsed.items };
    } finally {
      clearTimeout(timer);
    }
  }

  if (detected.platform === "soundcloud") {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8500);
    try {
      const res = await fetch(detected.url, {
        signal: controller.signal,
        headers: { "user-agent": BROWSER_UA },
      });
      if (!res.ok) throw new Error("SoundCloud no devolvió esa lista.");
      const html = await res.text();
      const parsed = parseSoundCloudPlaylistHtml(html);
      if (!parsed.items.length) throw new Error("No se encontraron canciones públicas en esa lista de SoundCloud.");
      return { platform: "soundcloud", name: parsed.name, items: parsed.items };
    } finally {
      clearTimeout(timer);
    }
  }

  if (detected.platform === "tidal") {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7500);
    try {
      const res = await fetch(detected.url, { signal: controller.signal, headers: { "user-agent": BROWSER_UA } });
      if (res.ok) {
        const html = await res.text();
        const parsed = parseAppleMusicHtml(html);
        if (parsed.items.length > 0) {
          return { platform: "tidal", name: parsed.name || "Tidal", items: parsed.items };
        }
      }
    } catch {
      /* fallback error */
    } finally {
      clearTimeout(timer);
    }
    throw new Error("Tidal bloqueó la lectura directa de esa lista. Exporta la lista en TXT/CSV/M3U e impórtala aquí.");
  }

  const parsedText = parseM3uOrTextTracklist(detected.text, fallbackName || "Lista importada");
  if (!parsedText.items.length) {
    throw new Error("Pega un enlace de Spotify, YouTube, Apple Music o Deezer, o una lista en formato Artista - Canción.");
  }
  return {
    platform: fallbackName ? "file" : "text",
    name: parsedText.name,
    items: parsedText.items,
  };
}

export async function searchCandidatesForItem(
  target: SpotifyTrackInput,
  preferSource: PreferredAudioSource = "youtube",
): Promise<{
  match: Track | null;
  candidates: Track[];
  strict: boolean;
  confidence: number;
}> {
  const query = `${target.title} ${target.artist}`.replace(/\s+/g, " ").trim().slice(0, 120);
  if (!query) return { match: null, candidates: [], strict: false, confidence: 0 };

  const searchRes = await searchTracksAsClient(query, 12, preferSource).catch(() => ({
    results: [] as Track[],
    source: "local" as const,
  }));
  const pool = takeUniqueTracks(searchRes.results, 10);
  const strictHits = pool.filter((cand) => isStrictTrackMatch(target, cand));
  const best = (strictHits.length > 0 ? pickBestMatch(target, strictHits) : pickBestMatch(target, pool)) ?? null;
  const bestScore = best ? scoreTrackCandidate(target, best) : 0;
  const confidence = best ? Math.max(0.15, Math.min(0.99, Math.round((bestScore / 115) * 100) / 100)) : 0;

  return {
    match: best
      ? {
          ...best,
          title: target.title.trim() || best.title,
          artist: target.artist.trim() || best.artist,
        }
      : null,
    candidates: pool.slice(0, 6),
    strict: strictHits.length > 0,
    confidence,
  };
}

export async function matchTransferBatchDetailed(
  items: SpotifyTrackInput[],
  startIndex = 0,
  preferSource: PreferredAudioSource = "youtube",
): Promise<TransferRowResult[]> {
  const results: TransferRowResult[] = new Array(items.length);
  let cursor = 0;
  const concurrency = Math.min(8, Math.max(1, items.length));

  async function worker() {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      const item = items[idx];
      if (!item) continue;
      const res = await searchCandidatesForItem(item, preferSource);
      const status = !res.match ? "unmatched" : res.strict && res.confidence >= 0.55 ? "matched" : "review";
      results[idx] = {
        index: startIndex + idx,
        item,
        status,
        match: res.match,
        candidates: res.candidates,
        confidence: res.confidence,
      };
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return results;
}

export async function fetchSyncedLyrics(
  title: string,
  artist: string,
  durationSec?: number,
  options?: { sourcesOrder?: string[]; disabledSources?: string[] },
): Promise<LyricsPayload> {
  const split = splitCredit(title, artist);
  const cleanTitleStr = stripFeatTag(cleanTitle(split.title)) || title.trim();
  const cleanArtistStr =
    (split.artist || artist).split(/[,/&]|\b(?:ft\.?|feat\.?|featuring|with|con|x)\b/i)[0]?.trim() ||
    artist.trim();

  const roundedDur = durationSec && durationSec > 0 ? Math.round(durationSec) : 0;
  const orderKey = options?.sourcesOrder?.join(",") ?? "";
  const disabledKey = options?.disabledSources?.join(",") ?? "";
  const cacheKey = `${cleanTitleStr.toLowerCase()}::${cleanArtistStr.toLowerCase()}::${roundedDur}::${orderKey}::${disabledKey}`;
  const cached = lyricsCache.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.payload;

  try {
    const payload = await resolveBestLyricsAcrossProviders({
      title,
      artist,
      durationSec,
      sourcesOrder: options?.sourcesOrder,
      disabledSources: options?.disabledSources,
    });
    lyricsCache.set(cacheKey, { at: Date.now(), payload });
    return payload;
  } catch {
    return { source: "none", synced: [], plain: null, title, artist };
  }
}

export async function fetchSponsorBlockSegments(videoId: string): Promise<SponsorSegment[]> {
  if (!/^[A-Za-z0-9_-]{10,12}$/.test(videoId)) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const categories = encodeURIComponent(JSON.stringify(["music_offtopic", "sponsor", "intro", "outro"]));
    const data = (await readJson(
      `https://sponsor.ajay.app/api/skipSegments?videoID=${encodeURIComponent(videoId)}&categories=${categories}`,
      controller.signal,
    )) as Array<{ category?: string; segment?: [number, number] }>;
    if (!Array.isArray(data)) return [];
    return data
      .filter((row) => Array.isArray(row.segment) && typeof row.segment[0] === "number" && typeof row.segment[1] === "number")
      .map((row) => ({
        category: row.category ?? "music_offtopic",
        startTime: row.segment![0],
        endTime: row.segment![1],
      }));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function generateJamCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i += 1) {
    code += chars[Math.floor(Math.random() * chars.length)] ?? "A";
  }
  return code;
}

export function createJamRoom(input: {
  hostName?: string;
  queueOrder?: JamQueueOrder;
  allowGuestAdd?: boolean;
  allowGuestControl?: boolean;
  currentTrack?: Track | null;
  queue?: Track[];
  playing?: boolean;
  positionSec?: number;
}): JamRoom {
  let code = generateJamCode();
  while (jamRooms.has(code)) code = generateJamCode();
  const hostName = (input.hostName ?? "Anfitrión").trim().slice(0, 32) || "Anfitrión";
  const room: JamRoom = {
    code,
    hostName,
    queueOrder: input.queueOrder === "round_robin" ? "round_robin" : "fifo",
    allowGuestAdd: input.allowGuestAdd !== false,
    allowGuestControl: input.allowGuestControl === true,
    listeners: [hostName],
    currentTrack: input.currentTrack ?? null,
    queue: Array.isArray(input.queue) ? input.queue.slice(0, 100) : [],
    playing: Boolean(input.playing),
    positionSec: Number.isFinite(input.positionSec) ? Number(input.positionSec) : 0,
    updatedAt: Date.now(),
  };
  jamRooms.set(code, room);
  return room;
}

export function getJamRoom(code: string): JamRoom | null {
  return jamRooms.get(code.trim().toUpperCase()) ?? null;
}

export function joinJamRoom(code: string, name: string): JamRoom | null {
  const room = getJamRoom(code);
  if (!room) return null;
  const cleanName = name.trim().slice(0, 32) || "Invitado";
  if (!room.listeners.includes(cleanName)) {
    room.listeners = [...room.listeners.slice(0, 24), cleanName];
  }
  room.updatedAt = Date.now();
  return room;
}

export function syncJamRoom(
  code: string,
  patch: Partial<Pick<JamRoom, "currentTrack" | "queue" | "playing" | "positionSec" | "queueOrder" | "allowGuestAdd" | "allowGuestControl">>,
): JamRoom | null {
  const room = getJamRoom(code);
  if (!room) return null;
  if (patch.currentTrack !== undefined) room.currentTrack = patch.currentTrack;
  if (Array.isArray(patch.queue)) room.queue = patch.queue.slice(0, 100);
  if (typeof patch.playing === "boolean") room.playing = patch.playing;
  if (typeof patch.positionSec === "number" && Number.isFinite(patch.positionSec)) room.positionSec = patch.positionSec;
  if (patch.queueOrder) room.queueOrder = patch.queueOrder;
  if (typeof patch.allowGuestAdd === "boolean") room.allowGuestAdd = patch.allowGuestAdd;
  if (typeof patch.allowGuestControl === "boolean") room.allowGuestControl = patch.allowGuestControl;
  room.updatedAt = Date.now();
  return room;
}

export type ResolvedOfficialVideo = {
  videoId: string | null;
  streamUrl: string | null;
  title?: string;
  channel?: string;
};

async function searchRawYouTubeVideoHtml(query: string): Promise<RawYouTubeVideoCandidate[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5200);
  try {
    const response = await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`, {
      signal: controller.signal,
      headers: {
        "user-agent": BROWSER_UA,
        "accept-language": "es-ES,es;q=0.9,en;q=0.8",
        cookie: YT_CONSENT_COOKIE,
      },
    });
    if (!response.ok) return [];
    const html = await response.text();
    return parseRawYouTubeVideoSearch(html);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveOfficialMusicVideo(input: {
  title: string;
  artist: string;
  duration?: number;
  trackId?: string;
  isVideo?: boolean;
}): Promise<ResolvedOfficialVideo> {
  const title = input.title.trim();
  const artist = input.artist.trim();
  const durationSec = input.duration && input.duration > 0 ? Math.round(input.duration) : undefined;
  if (!title) return { videoId: null, streamUrl: null };

  const cacheKey = `${foldText(title)}::${foldText(artist)}::${durationSec ?? 0}::${input.isVideo ? "1" : "0"}`;
  const cached = officialVideoCache.get(cacheKey);
  if (cached && Date.now() - cached.at < OFFICIAL_VIDEO_TTL_MS) {
    return cached.value;
  }

  const queries = buildOfficialVideoQueries(title, artist);
  const batches = await Promise.allSettled(queries.map((q) => searchRawYouTubeVideoHtml(q)));

  const seen = new Set<string>();
  const pool: RawYouTubeVideoCandidate[] = [];
  const pushBatch = (list: RawYouTubeVideoCandidate[]) => {
    for (const cand of list) {
      if (seen.has(cand.videoId)) continue;
      seen.add(cand.videoId);
      pool.push(cand);
    }
  };

  for (const res of batches) {
    if (res.status === "fulfilled") pushBatch(res.value);
  }

  let picked = pickBestOfficialMusicVideo({ title, artist, durationSec }, pool);

  if (!picked) {
    const broadQuery = buildBroadVideoFallbackQuery(title, artist);
    if (broadQuery) {
      const ytBroad = await searchRawYouTubeVideoHtml(broadQuery);
      pushBatch(ytBroad);
      picked = pickBestOfficialMusicVideo({ title, artist, durationSec }, pool);
    }
  }

  let resolvedVideoId = picked?.videoId ?? null;
  if (!resolvedVideoId && input.isVideo && input.trackId && /^[A-Za-z0-9_-]{10,12}$/.test(input.trackId)) {
    resolvedVideoId = input.trackId;
  }

  if (!resolvedVideoId) {
    const emptyRes: ResolvedOfficialVideo = { videoId: null, streamUrl: null };
    officialVideoCache.set(cacheKey, { at: Date.now(), value: emptyRes });
    return emptyRes;
  }

  const result: ResolvedOfficialVideo = {
    videoId: resolvedVideoId,
    streamUrl: null,
    ...(picked ? { title: picked.rawTitle, channel: picked.channel } : {}),
  };

  officialVideoCache.set(cacheKey, { at: Date.now(), value: result });
  return result;
}
