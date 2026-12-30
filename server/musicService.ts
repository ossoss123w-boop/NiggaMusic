import { Innertube } from "youtubei.js";
import { searchCatalog, TRACKS } from "../src/lib/catalog.ts";
import type { PreferredAudioSource } from "../src/lib/playback-logic.ts";
import type { ExploreData, SearchResponse, Track } from "../src/lib/types.ts";
import {
  foldText,
  isStrictTrackMatch,
  isUnwantedVariant,
  rankSearchResults,
  takeUniqueTracks,
} from "./music-parsers.ts";

export interface MusicTrackDto {
  id: string;
  title: string;
  artist: string;
  artistId: string;
  album: string;
  albumId: string;
  durationSec: number;
  thumbnailUrl: string;
  genre: string;
  year: number;
  quality: "24-bit / 96kHz FLAC" | "16-bit / 44.1kHz ALAC" | "Lossless" | "320 kbps AAC" | "Local Audio";
  provider: "innertube" | "audius";
  palette: [string, string, string];
  artworkSvgSeed: number;
}

export interface LyricLineDto {
  timeSec: number;
  text: string;
}

export interface CachedStream {
  url: string;
  mimeType: string;
  expiresAt: number;
}

const AUDIUS_HOST = "https://discoveryprovider.audius.co";
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const MOBILE_UA =
  "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
const YT_CONSENT_COOKIE =
  "SOCS=CAISNQgDEitib3FfaWRlbnRpdHlmcm9udGVuZHVpc2VydmVyXzIwMjMxMTE0LjA3X3AwGgJlbiADGgYIgJnPqwY; CONSENT=YES+cb";

const PALETTES: [string, string, string][] = [
  ["#182B49", "#38BDF8", "#0C192C"],
  ["#4A1942", "#F472B6", "#210A1E"],
  ["#1B3B36", "#34D399", "#0B1D1A"],
  ["#4C1D1D", "#FF453A", "#1E0909"],
  ["#3B2E1E", "#FBBF24", "#18120B"],
  ["#312E81", "#A5B4FC", "#111033"],
];

function hashSeed(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) {
    h = (h * 31 + str.charCodeAt(i)) | 0;
  }
  return (Math.abs(h) % 900) + 100;
}

function paletteFor(id: string): [string, string, string] {
  return PALETTES[hashSeed(id) % PALETTES.length]!;
}

function parseDurationText(val: unknown): number {
  if (typeof val === "number" && Number.isFinite(val)) return Math.max(1, Math.round(val));
  if (typeof val === "string") {
    const parts = val.split(":").map((p) => Number(p.trim()));
    if (parts.length >= 2 && parts.every((n) => Number.isFinite(n))) {
      if (parts.length === 2) return (parts[0] ?? 0) * 60 + (parts[1] ?? 0);
      if (parts.length === 3) return (parts[0] ?? 0) * 3600 + (parts[1] ?? 0) * 60 + (parts[2] ?? 0);
    }
  }
  if (val && typeof val === "object" && "seconds" in val) {
    const sec = Number((val as { seconds?: number }).seconds);
    if (Number.isFinite(sec)) return Math.max(1, Math.round(sec));
  }
  return 210;
}

function pickThumbnail(raw: unknown): string {
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw) && raw.length > 0) {
    const sorted = [...raw].sort((a, b) => (b?.width ?? 0) - (a?.width ?? 0));
    return sorted[0]?.url ?? "";
  }
  if (raw && typeof raw === "object" && "contents" in raw) {
    return pickThumbnail((raw as { contents?: unknown }).contents);
  }
  return "";
}

function extractText(val: unknown): string {
  if (typeof val === "string") return val;
  if (val && typeof val === "object") {
    if ("simpleText" in val && typeof (val as { simpleText?: unknown }).simpleText === "string") {
      return (val as { simpleText: string }).simpleText;
    }
    if ("text" in val && typeof (val as { text?: unknown }).text === "string") {
      return (val as { text: string }).text;
    }
    if ("name" in val && typeof (val as { name?: unknown }).name === "string") {
      return (val as { name: string }).name;
    }
    if ("runs" in val && Array.isArray((val as { runs?: unknown[] }).runs)) {
      return (val as { runs: { text?: string }[] }).runs.map((r) => r.text ?? "").join("");
    }
  }
  return "";
}

let ytPromise: Promise<Innertube> | null = null;
async function getInnertube(): Promise<Innertube> {
  if (!ytPromise) {
    ytPromise = Innertube.create({
      retrieve_player: false,
      generate_session_locally: true,
    }).catch((err) => {
      ytPromise = null;
      throw err;
    });
  }
  return ytPromise;
}

const streamCache = new Map<string, CachedStream>();
const trackMetaCache = new Map<string, { title: string; artist: string; genre?: string; durationSec?: number }>();
const searchCache = new Map<string, { tracks: MusicTrackDto[]; source: string; expiresAt: number }>();
let homeFeedCache: {
  quickPicks: MusicTrackDto[];
  trending: MusicTrackDto[];
  source: string;
  expiresAt: number;
} | null = null;
let exploreCatalogCache: { data: ExploreData; expiresAt: number } | null = null;

function rememberTracks(tracks: MusicTrackDto[]) {
  for (const t of tracks) {
    trackMetaCache.set(t.id, {
      title: t.title,
      artist: t.artist,
      genre: t.genre,
      durationSec: t.durationSec,
    });
  }
  if (trackMetaCache.size > 1500) {
    const firstKey = trackMetaCache.keys().next().value;
    if (firstKey) trackMetaCache.delete(firstKey);
  }
}

export function normalizeTrackId(id: string): string {
  const clean = id.trim();
  if (clean.startsWith("audius:")) return `audius_${clean.slice(7)}`;
  return clean;
}

export function isValidTrackId(id: string): boolean {
  const normalized = normalizeTrackId(id);
  return /^[A-Za-z0-9_-]{11}$/.test(normalized) || /^audius_[A-Za-z0-9]+$/.test(normalized);
}

export function isAllowedStreamHost(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "0.0.0.0" ||
      host === "::1" ||
      host === "[::1]" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.startsWith("fe80:") ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.endsWith(".local") ||
      host.endsWith(".internal")
    ) {
      return false;
    }
    return (
      host.endsWith(".googlevideo.com") ||
      host.endsWith(".audius.co") ||
      host.endsWith(".audius.org") ||
      host.endsWith(".staked.cloud") ||
      host.endsWith(".figment.io") ||
      host.endsWith(".bdnodes.net") ||
      host.endsWith(".audius-content.com")
    );
  } catch {
    return false;
  }
}

export function dtoToTrack(dto: MusicTrackDto): Track {
  const isAudius = dto.id.startsWith("audius_") || dto.id.startsWith("audius:");
  return {
    id: dto.id,
    title: dto.title,
    artist: dto.artist,
    duration: dto.durationSec,
    engine: isAudius ? "stream" : "youtube",
    ...(isAudius ? { streamUrl: `/api/music/stream/${encodeURIComponent(dto.id)}` } : {}),
    ...(dto.thumbnailUrl ? { artworkUrl: dto.thumbnailUrl } : {}),
    ...(dto.album && dto.album !== "YouTube Music" ? { album: dto.album } : {}),
  };
}

function mapInnertubeItem(item: Record<string, unknown>): MusicTrackDto | null {
  const itemType = typeof item.item_type === "string" ? item.item_type.toLowerCase() : "";
  if (itemType === "playlist" || itemType === "album" || itemType === "artist") {
    return null;
  }

  const id = typeof item.id === "string" ? item.id : typeof item.video_id === "string" ? item.video_id : "";
  if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return null;

  const title = extractText(item.title) || extractText(item.name);
  if (!title) return null;

  let artist = "";
  if (Array.isArray(item.artists) && item.artists.length > 0) {
    artist = item.artists.map((a) => extractText(a)).filter(Boolean).join(", ");
  }
  if (!artist && item.author) {
    artist = extractText(item.author);
  }
  if (!artist && Array.isArray(item.flex_columns)) {
    const secondCol = (item.flex_columns[1] as { title?: unknown } | undefined)?.title;
    artist = extractText(secondCol);
  }
  artist = artist || "YouTube Music";

  const album = extractText(item.album) || "YouTube Music";
  const durationSec = parseDurationText(item.duration);
  const thumbnailUrl =
    pickThumbnail(item.thumbnails) ||
    pickThumbnail(item.thumbnail) ||
    `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

  return {
    id,
    title,
    artist,
    artistId: `yt_art_${hashSeed(artist)}`,
    album,
    albumId: `yt_alb_${hashSeed(album)}`,
    durationSec,
    thumbnailUrl,
    genre: "YouTube Music",
    year: new Date().getFullYear(),
    quality: "320 kbps AAC",
    provider: "innertube",
    palette: paletteFor(id),
    artworkSvgSeed: hashSeed(id),
  };
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 6500): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { "User-Agent": "ByMontaWeb/3.0 (https://bymonta.music)" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function probeStreamPlayable(url: string): Promise<boolean> {
  if (!isAllowedStreamHost(url)) return false;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        Range: "bytes=0-1",
        "User-Agent": MOBILE_UA,
      },
    });
    void res.body?.cancel();
    return res.ok || res.status === 206;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function tryInnertubeStream(trackId: string): Promise<CachedStream | null> {
  const clients: Array<"IOS" | "ANDROID" | "ANDROID_VR" | "TV" | "WEB"> = [
    "IOS",
    "ANDROID",
    "ANDROID_VR",
    "TV",
    "WEB",
  ];
  for (const client of clients) {
    try {
      const yt = await getInnertube();
      const info = await yt.getBasicInfo(trackId, { client });
      const format = info.chooseFormat({ type: "audio", quality: "best" });
      let url = format?.url;
      if (!url && format) {
        url = await format.decipher(yt.session.player);
      }
      if (url && isAllowedStreamHost(url)) {
        const playable = await probeStreamPlayable(url);
        if (!playable) continue;
        const mimeType = format.mime_type?.split(";")[0] || "audio/mp4";
        return {
          url,
          mimeType,
          expiresAt: Date.now() + 40 * 60_000,
        };
      }
    } catch {
      // try next client
    }
  }
  return null;
}

export async function searchAudius(query: string): Promise<MusicTrackDto[]> {
  try {
    const data = (await fetchJsonWithTimeout(
      `${AUDIUS_HOST}/v1/tracks/search?query=${encodeURIComponent(query)}&app_name=BYMONTA`,
      5500,
    )) as { data?: Record<string, unknown>[] };
    const rows = data?.data ?? [];
    const mapped: MusicTrackDto[] = [];
    for (const t of rows.slice(0, 15)) {
      if (t.is_streamable === false) continue;
      const rawId = String(t.id ?? "").trim();
      const durationSec = Math.round(Number(t.duration ?? 180));
      if (!rawId || durationSec < 30 || durationSec > 900) continue;
      const id = `audius_${rawId}`;
      const user = t.user as { name?: string } | undefined;
      const artwork = t.artwork as { "480x480"?: string; "150x150"?: string } | undefined;
      mapped.push({
        id,
        title: String(t.title ?? "Untitled"),
        artist: String(user?.name ?? "Audius Artist"),
        artistId: `aud_art_${hashSeed(String(user?.name ?? "a"))}`,
        album: String(t.genre ?? "Audius"),
        albumId: `aud_alb_${id}`,
        durationSec,
        thumbnailUrl: artwork?.["480x480"] || artwork?.["150x150"] || "",
        genre: String(t.genre ?? "Electronic"),
        year: new Date().getFullYear(),
        quality: "320 kbps AAC",
        provider: "audius",
        palette: paletteFor(id),
        artworkSvgSeed: hashSeed(id),
      });
    }
    rememberTracks(mapped);
    return mapped;
  } catch {
    return [];
  }
}

export async function getAudiusTrending(): Promise<MusicTrackDto[]> {
  try {
    const data = (await fetchJsonWithTimeout(
      `${AUDIUS_HOST}/v1/tracks/trending?app_name=BYMONTA&limit=20`,
      5500,
    )) as { data?: Record<string, unknown>[] };
    const rows = data?.data ?? [];
    const mapped: MusicTrackDto[] = [];
    for (const t of rows) {
      if (t.is_streamable === false) continue;
      const rawId = String(t.id ?? "").trim();
      const durationSec = Math.round(Number(t.duration ?? 180));
      if (!rawId || durationSec < 30 || durationSec > 900) continue;
      const id = `audius_${rawId}`;
      const user = t.user as { name?: string } | undefined;
      const artwork = t.artwork as { "480x480"?: string; "150x150"?: string } | undefined;
      mapped.push({
        id,
        title: String(t.title ?? "Untitled"),
        artist: String(user?.name ?? "Audius Artist"),
        artistId: `aud_art_${hashSeed(String(user?.name ?? "a"))}`,
        album: String(t.genre ?? "Trending"),
        albumId: `aud_alb_${id}`,
        durationSec,
        thumbnailUrl: artwork?.["480x480"] || artwork?.["150x150"] || "",
        genre: String(t.genre ?? "Trending"),
        year: new Date().getFullYear(),
        quality: "320 kbps AAC",
        provider: "audius",
        palette: paletteFor(id),
        artworkSvgSeed: hashSeed(id),
      });
    }
    rememberTracks(mapped);
    return mapped;
  } catch {
    return [];
  }
}

async function resolveAudiusTrackStream(audiusTrackId: string): Promise<CachedStream | null> {
  const rawId = audiusTrackId.replace(/^audius[_:]/, "");
  if (!rawId) return null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5500);
    const res = await fetch(
      `${AUDIUS_HOST}/v1/tracks/${encodeURIComponent(rawId)}/stream?app_name=BYMONTA`,
      {
        redirect: "manual",
        signal: ctrl.signal,
      },
    );
    clearTimeout(timer);
    const loc = res.headers.get("location");
    if (loc && isAllowedStreamHost(loc)) {
      const ok = await probeStreamPlayable(loc);
      if (ok) {
        return {
          url: loc,
          mimeType: "audio/mpeg",
          expiresAt: Date.now() + 25 * 60_000,
        };
      }
    }
  } catch {
    // ignore
  }
  return null;
}

export async function searchYouTubeHtml(query: string): Promise<MusicTrackDto[]> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6500);
    const res = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
      {
        signal: ctrl.signal,
        headers: {
          "User-Agent": BROWSER_UA,
          "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
          Cookie: YT_CONSENT_COOKIE,
        },
      },
    );
    clearTimeout(timer);
    if (!res.ok) return [];
    const html = await res.text();
    const match = html.match(/var ytInitialData = (\{.*?\});<\/script>/s);
    if (!match?.[1]) return [];
    const parsed = JSON.parse(match[1]) as {
      contents?: {
        twoColumnSearchResultsRenderer?: {
          primaryContents?: {
            sectionListRenderer?: {
              contents?: Array<{
                itemSectionRenderer?: {
                  contents?: Array<{ videoRenderer?: Record<string, unknown> }>;
                };
              }>;
            };
          };
        };
      };
    };

    const sections =
      parsed?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents ?? [];
    const seen = new Set<string>();
    const tracks: MusicTrackDto[] = [];

    for (const sec of sections) {
      const items = sec?.itemSectionRenderer?.contents ?? [];
      for (const item of items) {
        const v = item?.videoRenderer;
        if (!v) continue;
        const id = typeof v.videoId === "string" ? v.videoId : "";
        if (!/^[A-Za-z0-9_-]{11}$/.test(id) || seen.has(id)) continue;

        const title = extractText(v.title);
        if (!title) continue;
        const artist = extractText(v.ownerText).replace(/\s*-\s*Topic$/i, "") || "YouTube Music";
        const durText = extractText(v.lengthText);
        if (!durText) continue;
        const durationSec = parseDurationText(durText);
        const thumbs = (v.thumbnail as { thumbnails?: unknown[] } | undefined)?.thumbnails;
        const thumbnailUrl = pickThumbnail(thumbs) || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

        seen.add(id);
        tracks.push({
          id,
          title,
          artist,
          artistId: `yt_art_${hashSeed(artist)}`,
          album: "YouTube Music",
          albumId: `yt_alb_${id}`,
          durationSec,
          thumbnailUrl,
          genre: "YouTube Music",
          year: new Date().getFullYear(),
          quality: "320 kbps AAC",
          provider: "innertube",
          palette: paletteFor(id),
          artworkSvgSeed: hashSeed(id),
        });
      }
    }

    rememberTracks(tracks);
    return tracks.slice(0, 24);
  } catch {
    return [];
  }
}

export async function searchInnertubeTracks(query: string, includeVideos = true): Promise<MusicTrackDto[]> {
  const seen = new Set<string>();
  const tracks: MusicTrackDto[] = [];

  try {
    const yt = await getInnertube();
    const res = await yt.music.search(query, { type: "song" });

    const shelves = (res as unknown as { contents?: unknown[] }).contents ?? [];
    for (const shelf of shelves) {
      const items = (shelf as { contents?: unknown[] })?.contents ?? [];
      for (const raw of items) {
        const dto = mapInnertubeItem(raw as Record<string, unknown>);
        if (dto && !seen.has(dto.id)) {
          seen.add(dto.id);
          tracks.push(dto);
        }
      }
    }

    if (includeVideos && tracks.length < 8) {
      try {
        const vidRes = await yt.search(query, { type: "video" });
        const videos = (vidRes as unknown as { videos?: unknown[] }).videos ?? [];
        for (const v of videos.slice(0, 12)) {
          const dto = mapInnertubeItem(v as Record<string, unknown>);
          if (dto && !seen.has(dto.id)) {
            seen.add(dto.id);
            tracks.push(dto);
          }
        }
      } catch {
        // Keep music.search tracks intact
      }
    }
  } catch (err) {
    console.warn("[InnerTube search fallback]", err instanceof Error ? err.message : err);
  }

  if (tracks.length < 6) {
    const htmlTracks = await searchYouTubeHtml(query);
    for (const t of htmlTracks) {
      if (!seen.has(t.id)) {
        seen.add(t.id);
        tracks.push(t);
      }
    }
  }

  rememberTracks(tracks);
  return tracks;
}

export async function searchMusic(query: string): Promise<{ tracks: MusicTrackDto[]; source: string }> {
  const q = query.trim();
  if (!q) return { tracks: [], source: "empty" };

  const key = q.toLowerCase();
  const cached = searchCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return { tracks: cached.tracks, source: cached.source };
  }

  const ytTracks = await searchInnertubeTracks(q, true);
  if (ytTracks.length > 0) {
    const result = { tracks: ytTracks.slice(0, 24), source: "innertube" };
    searchCache.set(key, { ...result, expiresAt: Date.now() + 10 * 60_000 });
    return result;
  }

  const audiusTracks = await searchAudius(q);
  const result = { tracks: audiusTracks, source: "audius" };
  if (audiusTracks.length > 0) {
    searchCache.set(key, { ...result, expiresAt: Date.now() + 5 * 60_000 });
  }
  return result;
}

export async function searchTracksAsClient(
  query: string,
  limit = 24,
  preferSource: PreferredAudioSource = "youtube",
): Promise<SearchResponse> {
  const q = query.trim();
  if (!q) return { results: [], source: "local" };

  const [ytDtos, audiusDtos] = await Promise.all([
    searchInnertubeTracks(q, true),
    searchAudius(q),
  ]);

  const ytPool = ytDtos.map(dtoToTrack);
  const audiusPool = audiusDtos.map(dtoToTrack);

  const ranked = rankSearchResults(
    q,
    {
      ytMusic: ytPool,
      ytHtml: [],
      sc: [],
      audius: audiusPool,
    },
    limit,
    preferSource,
  );

  if (ranked.length > 0) {
    const source: SearchResponse["source"] =
      ytPool.length > 0 && audiusPool.length > 0
        ? "mixed"
        : ytPool.length > 0
          ? "youtube_music"
          : "audius";
    return { results: ranked, source };
  }

  const local = searchCatalog(q);
  return {
    results: local,
    source: "local",
    warning: local.length
      ? "Mostrando coincidencias del catálogo local."
      : "No se encontraron resultados para esa búsqueda.",
  };
}

export async function getHomeFeed(): Promise<{
  quickPicks: MusicTrackDto[];
  trending: MusicTrackDto[];
  source: string;
}> {
  if (homeFeedCache && homeFeedCache.expiresAt > Date.now()) {
    return {
      quickPicks: homeFeedCache.quickPicks,
      trending: homeFeedCache.trending,
      source: homeFeedCache.source,
    };
  }

  try {
    const yt = await getInnertube();
    const home = await yt.music.getHomeFeed();
    const all: MusicTrackDto[] = [];
    const seen = new Set<string>();

    const sections = (home as unknown as { sections?: unknown[] }).sections ?? [];
    for (const sec of sections) {
      const contents = (sec as { contents?: unknown[] })?.contents ?? [];
      for (const item of contents) {
        const dto = mapInnertubeItem(item as Record<string, unknown>);
        if (dto && !seen.has(dto.id)) {
          seen.add(dto.id);
          all.push(dto);
        }
      }
    }

    if (all.length < 12) {
      const picks = await searchYouTubeHtml("billboard top songs official audio");
      for (const t of picks) {
        if (!seen.has(t.id) && t.durationSec >= 45 && t.durationSec <= 720) {
          seen.add(t.id);
          all.push(t);
        }
      }
    }

    if (all.length >= 4) {
      rememberTracks(all);
      const feed = {
        quickPicks: all.slice(0, 12),
        trending: all.slice(12, 24).length > 0 ? all.slice(12, 24) : all.slice(0, 12),
        source: "innertube",
      };
      homeFeedCache = { ...feed, expiresAt: Date.now() + 15 * 60_000 };
      return feed;
    }
  } catch (err) {
    console.warn("[InnerTube home fallback]", err instanceof Error ? err.message : err);
  }

  const htmlHome = (await searchYouTubeHtml("billboard hot 100 official audio")).filter(
    (t) => t.durationSec >= 45 && t.durationSec <= 720,
  );
  if (htmlHome.length >= 6) {
    const feed = {
      quickPicks: htmlHome.slice(0, 10),
      trending: htmlHome.slice(10, 20).length > 0 ? htmlHome.slice(10, 20) : htmlHome.slice(0, 10),
      source: "innertube",
    };
    homeFeedCache = { ...feed, expiresAt: Date.now() + 15 * 60_000 };
    return feed;
  }

  const audius = await getAudiusTrending();
  return {
    quickPicks: audius.slice(0, 10),
    trending: audius.slice(10, 20).length > 0 ? audius.slice(10, 20) : audius.slice(0, 10),
    source: "audius",
  };
}

export async function getHomeFeedTracks(): Promise<Track[]> {
  try {
    const feed = await getHomeFeed();
    const merged = takeUniqueTracks([...feed.quickPicks, ...feed.trending].map(dtoToTrack), 18);
    if (merged.length > 0) return merged;
  } catch {
    /* fallback below */
  }
  return TRACKS.slice(0, 18);
}

export async function getExploreCatalog(): Promise<ExploreData> {
  if (exploreCatalogCache && exploreCatalogCache.expiresAt > Date.now()) {
    return exploreCatalogCache.data;
  }
  try {
    const [nrDtos, tsDtos, tgDtos] = await Promise.all([
      searchInnertubeTracks("Novedades música urbana pop 2025", true),
      searchInnertubeTracks("Quevedo Morad Saiko Bad Bunny Beny Jr", true),
      searchInnertubeTracks("Global top hits Billie Eilish The Weeknd Sabrina Carpenter", true),
    ]);
    const newReleases = takeUniqueTracks(nrDtos.map(dtoToTrack), 14);
    const topSpain = takeUniqueTracks(tsDtos.map(dtoToTrack), 14);
    const topGlobal = takeUniqueTracks(tgDtos.map(dtoToTrack), 14);

    const data: ExploreData = {
      newReleases: newReleases.length ? newReleases : TRACKS.slice(0, 12),
      topSpain: topSpain.length ? topSpain : TRACKS.slice(32, 42),
      topGlobal: topGlobal.length ? topGlobal : TRACKS.slice(12, 24),
    };
    exploreCatalogCache = { data, expiresAt: Date.now() + 10 * 60_000 };
    return data;
  } catch {
    return {
      newReleases: TRACKS.slice(0, 12),
      topSpain: TRACKS.slice(32, 42),
      topGlobal: TRACKS.slice(12, 24),
    };
  }
}

export async function getAlternativeTracks(
  failedId: string,
  title: string,
  artist: string,
): Promise<{ tracks: MusicTrackDto[] }> {
  const cleanTitle = title.trim();
  const cleanArtist = artist.trim();
  if (!cleanTitle) return { tracks: [] };

  const normalizedFailed = normalizeTrackId(failedId);
  const seen = new Set<string>([normalizedFailed, failedId]);
  const out: MusicTrackDto[] = [];

  const [ytTracks, audiusMatches] = await Promise.all([
    searchInnertubeTracks(`${cleanTitle} ${cleanArtist} audio`, true),
    searchAudius(`${cleanTitle} ${cleanArtist}`),
  ]);

  const strictAudius = audiusMatches.filter((a) =>
    isStrictTrackMatch({ title: cleanTitle, artist: cleanArtist }, dtoToTrack(a)),
  );

  for (const a of strictAudius.slice(0, 3)) {
    if (!seen.has(a.id)) {
      seen.add(a.id);
      out.push(a);
    }
  }

  for (const t of ytTracks) {
    if (!seen.has(t.id) && !isUnwantedVariant(cleanTitle, t.title, t.artist)) {
      seen.add(t.id);
      out.push(t);
    }
  }

  rememberTracks(out);
  return { tracks: out.slice(0, 12) };
}

export async function getAlternativeTracksClient(
  failedId: string,
  title: string,
  artist: string,
): Promise<Track[]> {
  const { tracks } = await getAlternativeTracks(failedId, title, artist);
  return takeUniqueTracks(tracks.map(dtoToTrack), 12);
}

export async function getUpNextQueue(
  trackId: string,
  opts?: { excludeIds?: string[]; title?: string; artist?: string },
): Promise<{
  tracks: MusicTrackDto[];
  clientTracks: Track[];
  source: string;
}> {
  const normalizedId = normalizeTrackId(trackId);
  if (!isValidTrackId(normalizedId)) return { tracks: [], clientTracks: [], source: "invalid" };

  if ((opts?.title || opts?.artist) && !trackMetaCache.has(normalizedId)) {
    trackMetaCache.set(normalizedId, {
      title: (opts.title ?? "").trim(),
      artist: (opts.artist ?? "").trim(),
    });
  }

  const excludeSet = new Set<string>([trackId, normalizedId]);
  for (const ex of opts?.excludeIds ?? []) {
    const cleanEx = ex.trim();
    if (cleanEx) {
      excludeSet.add(cleanEx);
      excludeSet.add(normalizeTrackId(cleanEx));
    }
  }

  const seenTitleArtist = new Set<string>();
  const collected: MusicTrackDto[] = [];
  let primarySource = "innertube";

  const pushUnique = (list: MusicTrackDto[], seedMeta?: { title?: string; artist?: string }) => {
    const seedTitleFold = foldText(seedMeta?.title ?? "");
    for (const item of list) {
      if (!item?.id || excludeSet.has(item.id) || excludeSet.has(normalizeTrackId(item.id))) continue;
      if (item.durationSec > 0 && (item.durationSec < 35 || item.durationSec > 840)) continue;
      if (isUnwantedVariant(seedMeta?.title ?? "", item.title, item.artist)) continue;
      const sig = `${foldText(item.title)}::${foldText(item.artist)}`;
      if (seenTitleArtist.has(sig)) continue;
      if (seedTitleFold && foldText(item.title) === seedTitleFold && foldText(item.artist) === foldText(seedMeta?.artist ?? "")) {
        continue;
      }
      excludeSet.add(item.id);
      seenTitleArtist.add(sig);
      collected.push(item);
    }
  };

  const meta = trackMetaCache.get(normalizedId);
  const seedTitle = (opts?.title || meta?.title || "").trim();
  const seedArtist = (opts?.artist || meta?.artist || "").trim();

  if (normalizedId.startsWith("audius_")) {
    const [related, artistHits, trending] = await Promise.all([
      meta?.genre ? searchAudius(meta.genre) : Promise.resolve([]),
      seedArtist ? searchInnertubeTracks(`${seedArtist} canciones similares`, true) : Promise.resolve([]),
      getAudiusTrending(),
    ]);
    pushUnique(related, meta);
    pushUnique(artistHits, meta);
    pushUnique(trending, meta);
    primarySource = related.length > 0 || trending.length > 0 ? "audius" : "innertube";
    const trimmed = collected.slice(0, 20);
    return { tracks: trimmed, clientTracks: trimmed.map(dtoToTrack), source: primarySource };
  }

  // 1. Primary: YouTube Music Up Next / Automix algorithm
  try {
    const yt = await getInnertube();
    const panel = await yt.music.getUpNext(normalizedId, true);
    const items = (panel as unknown as { contents?: unknown[] }).contents ?? [];
    const batch: MusicTrackDto[] = [];
    for (const raw of items) {
      const dto = mapInnertubeItem(raw as Record<string, unknown>);
      if (dto) batch.push(dto);
    }
    pushUnique(batch, { title: seedTitle, artist: seedArtist });
  } catch (err) {
    console.warn("[InnerTube upnext fallback]", err instanceof Error ? err.message : err);
  }

  // 2. Enrich if needed: Artist & similar vibe mix on YouTube Music / YouTube HTML
  if (collected.length < 10 && (seedArtist || seedTitle)) {
    const primaryArtist = seedArtist.split(/[,/&]|\b(?:ft\.?|feat\.?|con|x)\b/i)[0]?.trim() || seedArtist;
    const queries = [
      primaryArtist ? `${primaryArtist} mix oficial` : "",
      seedTitle && primaryArtist ? `${primaryArtist} ${seedTitle} radio` : seedTitle,
    ].filter(Boolean);
    const batches = await Promise.all(queries.map((q) => searchInnertubeTracks(q, false)));
    for (const b of batches) pushUnique(b, { title: seedTitle, artist: seedArtist });
  }

  // 3. Final fallback: Audius trending / home feed
  if (collected.length < 6) {
    const [audius, feed] = await Promise.all([getAudiusTrending(), getHomeFeed().catch(() => null)]);
    if (feed) pushUnique([...feed.quickPicks, ...feed.trending]);
    pushUnique(audius);
    if (collected.length > 0 && primarySource === "innertube" && audius.length > 0) {
      primarySource = "mixed";
    }
  }

  const trimmed = collected.slice(0, 20);
  rememberTracks(trimmed);
  return {
    tracks: trimmed,
    clientTracks: trimmed.map(dtoToTrack),
    source: primarySource,
  };
}

export async function resolveStreamUrl(
  trackId: string,
  hintTitle?: string,
  hintArtist?: string,
  hintDurationSec?: number,
): Promise<CachedStream | null> {
  const normalizedId = normalizeTrackId(trackId);
  if (!isValidTrackId(normalizedId)) return null;

  const cached = streamCache.get(normalizedId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached;
  }

  if (normalizedId.startsWith("audius_")) {
    const audiusStream = await resolveAudiusTrackStream(normalizedId);
    if (audiusStream) {
      streamCache.set(normalizedId, audiusStream);
      return audiusStream;
    }
    return null;
  }

  // 1. Primary: InnerTube audio format extraction + verified HTTP Range probe
  const ytStream = await tryInnertubeStream(normalizedId);
  if (ytStream) {
    streamCache.set(normalizedId, ytStream);
    return ytStream;
  }

  // 2. Strict full-track Audius match ONLY (never 30s previews and never wrong songs)
  const meta = trackMetaCache.get(normalizedId);
  const title = (hintTitle || meta?.title || "").trim();
  const artist = (hintArtist || meta?.artist || "").trim();
  const durationSec = hintDurationSec || meta?.durationSec;

  if (title) {
    const audiusMatches = await searchAudius(`${title} ${artist}`);
    const strictHit = audiusMatches.find((m) =>
      isStrictTrackMatch({ title, artist, ...(durationSec ? { durationSec } : {}) }, dtoToTrack(m)),
    );
    if (strictHit) {
      const stream = await resolveAudiusTrackStream(strictHit.id);
      if (stream) {
        streamCache.set(normalizedId, stream);
        return stream;
      }
    }
  }

  return null;
}

export function parseLrc(lrc: string): LyricLineDto[] {
  const lines: LyricLineDto[] = [];
  const regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)/;
  for (const rawLine of lrc.split(/\r?\n/)) {
    const m = rawLine.match(regex);
    if (!m) continue;
    const min = Number(m[1]);
    const sec = Number(m[2]);
    const msRaw = m[3] ?? "0";
    const ms = Number(msRaw.padEnd(3, "0")) / 1000;
    const text = (m[4] ?? "").trim();
    if (text) {
      lines.push({ timeSec: min * 60 + sec + ms, text });
    }
  }
  return lines.sort((a, b) => a.timeSec - b.timeSec);
}

export async function fetchSyncedLyricsLegacy(
  track: string,
  artist: string,
  durationSec?: number,
): Promise<LyricLineDto[]> {
  if (!track.trim()) return [];
  try {
    const params = new URLSearchParams({
      track_name: track.trim(),
      artist_name: artist.trim() || track.trim(),
    });
    if (durationSec && Number.isFinite(durationSec)) {
      params.set("duration", String(Math.round(durationSec)));
    }
    const exact = (await fetchJsonWithTimeout(
      `https://lrclib.net/api/get?${params.toString()}`,
      4500,
    )) as { syncedLyrics?: string | null };
    if (exact?.syncedLyrics) {
      const parsed = parseLrc(exact.syncedLyrics);
      if (parsed.length > 0) return parsed;
    }
  } catch {
    /* ignore */
  }
  return [];
}
