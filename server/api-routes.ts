import express from "express";
import { Readable } from "node:stream";
import { searchCatalog } from "../src/lib/catalog.ts";
import { resolveRequestPreferSource } from "../src/lib/playback-logic.ts";
import { parseSpotifyUrl, type SpotifyTrackInput } from "./music-parsers.ts";
import {
  fetchSyncedLyricsLegacy,
  getAlternativeTracksClient,
  getExploreCatalog,
  getHomeFeed,
  getHomeFeedTracks,
  getUpNextQueue,
  isAllowedStreamHost,
  isValidTrackId,
  normalizeTrackId,
  resolveStreamUrl,
  searchMusic,
  searchTracksAsClient,
} from "./musicService.ts";
import {
  SlidingWindowRateLimiter,
  extractClientIp,
  isHoneypotTripped,
} from "./security.ts";
import {
  createJamRoom,
  extractAllSpotifyTracks,
  extractTransferSource,
  fetchSponsorBlockSegments,
  fetchSyncedLyrics,
  getJamRoom,
  joinJamRoom,
  mapSpotifyTracks,
  matchTransferBatchDetailed,
  resolveOfficialMusicVideo,
  searchCandidatesForItem,
  syncJamRoom,
} from "./transfer-jam-service.ts";

const searchLimiter = new SlidingWindowRateLimiter(90, 60_000);
const importLimiter = new SlidingWindowRateLimiter(30, 60_000);
const jamMutationLimiter = new SlidingWindowRateLimiter(45, 60_000);

export function createApiRouter() {
  const router = express.Router();
  router.use((req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Range");
    res.setHeader("Access-Control-Expose-Headers", "Content-Range, Content-Length, Accept-Ranges, Content-Type");
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });
  router.use(express.json({ limit: "256kb" }));

  router.use((req, res, next) => {
    if (req.method === "POST" && isHoneypotTripped(req.body)) {
      res.status(400).json({ error: "Solicitud rechazada por protección antispam." });
      return;
    }
    const ip = extractClientIp((name) => req.header(name), req.ip || "anonymous");
    let decision = { allowed: true, remaining: 1, retryAfterSec: 0 };
    if (req.path === "/search" || req.path === "/music/search" || req.path === "/transfer/candidates") {
      decision = searchLimiter.check(`search:${ip}`);
    } else if (req.path === "/spotify" || req.path.startsWith("/transfer/")) {
      decision = importLimiter.check(`import:${ip}`);
    } else if (req.path === "/jam/create" || (req.method === "POST" && req.path.startsWith("/jam/"))) {
      decision = jamMutationLimiter.check(`jam:${ip}`);
    }
    if (!decision.allowed) {
      res.setHeader("Retry-After", String(decision.retryAfterSec));
      res.status(429).json({
        error: `Demasiadas solicitudes seguidas. Espera ${decision.retryAfterSec}s e inténtalo de nuevo.`,
      });
      return;
    }
    next();
  });

  router.get("/health", (_req, res) => {
    res.json({ ok: true, engine: "innertube+youtube+audius" });
  });

  router.get("/discover", async (_req, res) => {
    const tracks = await getHomeFeedTracks();
    res.json({ tracks });
  });

  router.get("/audius/trending", async (_req, res) => {
    const tracks = await getHomeFeedTracks();
    res.json({ tracks });
  });

  router.get("/music/home", async (_req, res) => {
    try {
      const feed = await getHomeFeed();
      res.json(feed);
    } catch {
      res.status(500).json({ quickPicks: [], trending: [], source: "error" });
    }
  });

  router.get("/explore", async (_req, res) => {
    const data = await getExploreCatalog();
    res.json(data);
  });

  router.get("/search", async (req, res) => {
    const rawQ = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 120) : "";
    const prefer = resolveRequestPreferSource(
      typeof req.query.prefer === "string" ? req.query.prefer : null,
      req.header("user-agent"),
    );
    if (rawQ.length < 2) {
      res.status(400).json({ error: "Escribe al menos 2 caracteres." });
      return;
    }
    try {
      const response = await searchTracksAsClient(rawQ, 24, prefer);
      res.json(response);
    } catch {
      const local = searchCatalog(rawQ);
      res.json({
        results: local,
        source: "local",
        warning: "Mostrando coincidencias del catálogo local.",
      });
    }
  });

  router.get("/music/search", async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 120) : "";
    if (!q) {
      res.json({ tracks: [], source: "empty" });
      return;
    }
    try {
      const data = await searchMusic(q);
      res.json(data);
    } catch {
      res.status(500).json({ tracks: [], source: "error" });
    }
  });

  const handleUpNext = async (req: express.Request, res: express.Response) => {
    const rawId = typeof req.params.id === "string" ? req.params.id.trim().slice(0, 80) : "";
    if (!isValidTrackId(rawId)) {
      res.status(400).json({ error: "Invalid track ID", tracks: [] });
      return;
    }
    const excludeRaw = typeof req.query.exclude === "string" ? req.query.exclude : "";
    const excludeIds = excludeRaw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 80);
    const title = typeof req.query.title === "string" ? req.query.title.trim().slice(0, 180) : undefined;
    const artist = typeof req.query.artist === "string" ? req.query.artist.trim().slice(0, 180) : undefined;
    try {
      const data = await getUpNextQueue(rawId, { excludeIds, title, artist });
      res.json({
        tracks: data.clientTracks,
        dtoTracks: data.tracks,
        source: data.source,
      });
    } catch {
      res.status(500).json({ tracks: [], source: "error" });
    }
  };

  router.get("/upnext/:id", handleUpNext);
  router.get("/music/upnext/:id", handleUpNext);

  const handleAlternatives = async (req: express.Request, res: express.Response) => {
    const rawId = typeof req.params.id === "string" ? req.params.id.trim().slice(0, 80) : "";
    if (!isValidTrackId(rawId)) {
      res.status(400).json({ error: "Invalid track ID", tracks: [] });
      return;
    }
    const title = typeof req.query.title === "string" ? req.query.title.trim().slice(0, 180) : "";
    const artist = typeof req.query.artist === "string" ? req.query.artist.trim().slice(0, 180) : "";
    try {
      const tracks = await getAlternativeTracksClient(rawId, title, artist);
      res.json({ tracks });
    } catch {
      res.status(500).json({ tracks: [] });
    }
  };

  router.get("/alternatives/:id", handleAlternatives);
  router.get("/music/alternatives/:id", handleAlternatives);

  router.get("/stream/resolve", async (req, res) => {
    const id = typeof req.query.id === "string" ? req.query.id.trim().slice(0, 80) : "";
    const title = typeof req.query.title === "string" ? req.query.title.trim().slice(0, 180) : "";
    const artist = typeof req.query.artist === "string" ? req.query.artist.trim().slice(0, 180) : "";
    const rawDur = typeof req.query.duration === "string" ? Number(req.query.duration) : 0;
    const duration = Number.isFinite(rawDur) && rawDur > 0 ? Math.round(rawDur) : undefined;

    if (!id && !title) {
      res.status(400).json({ url: null, kind: null, source: "none" });
      return;
    }

    const normalized = normalizeTrackId(id);
    const ytId = /^[A-Za-z0-9_-]{11}$/.test(normalized) ? normalized : undefined;

    try {
      res.setHeader("Cache-Control", "no-store");
      if (isValidTrackId(id)) {
        const resolved = await resolveStreamUrl(id, title, artist, duration);
        if (resolved && isAllowedStreamHost(resolved.url)) {
          const qp = new URLSearchParams();
          if (title) qp.set("title", title.slice(0, 120));
          if (artist) qp.set("artist", artist.slice(0, 120));
          const qs = qp.toString();
          const proxyUrl = `/api/music/stream/${encodeURIComponent(id)}${qs ? `?${qs}` : ""}`;
          const kind = resolved.mimeType.includes("mpeg") ? "mp3" : "mp4";
          const source = normalized.startsWith("audius_") ? "audius_proxy" : "innertube_proxy";
          res.json({
            url: proxyUrl,
            kind,
            source,
            ...(ytId ? { fallbackYtId: ytId } : {}),
          });
          return;
        }
      }

      res.json({
        url: null,
        kind: null,
        source: ytId ? "youtube_iframe" : "none",
        ...(ytId ? { fallbackYtId: ytId } : {}),
      });
    } catch {
      res.json({
        url: null,
        kind: null,
        source: ytId ? "youtube_iframe" : "none",
        ...(ytId ? { fallbackYtId: ytId } : {}),
      });
    }
  });

  router.get("/music/stream/:id", async (req, res) => {
    const { id } = req.params;
    if (!isValidTrackId(id)) {
      res.status(400).json({ error: "Invalid track ID" });
      return;
    }
    try {
      const hintTitle = typeof req.query.title === "string" ? req.query.title.slice(0, 180) : undefined;
      const hintArtist = typeof req.query.artist === "string" ? req.query.artist.slice(0, 180) : undefined;
      const resolved = await resolveStreamUrl(id, hintTitle, hintArtist);
      if (!resolved || !isAllowedStreamHost(resolved.url)) {
        res.status(404).json({ error: "Stream unavailable for this track" });
        return;
      }

      const headers: Record<string, string> = {
        "User-Agent":
          "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
      };
      if (typeof req.headers.range === "string") {
        headers.Range = req.headers.range;
      }

      const upstream = await fetch(resolved.url, { headers });
      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status).end();
        return;
      }

      res.status(upstream.status);
      res.setHeader("Content-Type", upstream.headers.get("content-type") || resolved.mimeType);
      res.setHeader("Accept-Ranges", "bytes");
      res.setHeader("Cache-Control", "public, max-age=1800");

      const contentLength = upstream.headers.get("content-length");
      if (contentLength) res.setHeader("Content-Length", contentLength);
      const contentRange = upstream.headers.get("content-range");
      if (contentRange) res.setHeader("Content-Range", contentRange);

      if (!upstream.body) {
        res.end();
        return;
      }

      const nodeStream = Readable.fromWeb(upstream.body as unknown as import("node:stream/web").ReadableStream);
      req.on("close", () => nodeStream.destroy());
      nodeStream.on("error", () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      nodeStream.pipe(res);
    } catch {
      if (!res.headersSent) {
        res.status(502).json({ error: "Upstream stream error" });
      } else {
        res.end();
      }
    }
  });

  router.get("/video/resolve", async (req, res) => {
    const id = typeof req.query.id === "string" ? req.query.id.trim().slice(0, 80) : "";
    const title = typeof req.query.title === "string" ? req.query.title.trim().slice(0, 180) : "";
    const artist = typeof req.query.artist === "string" ? req.query.artist.trim().slice(0, 180) : "";
    const isVideo = req.query.isVideo === "1";
    const rawDur = typeof req.query.duration === "string" ? Number(req.query.duration) : 0;
    const duration = Number.isFinite(rawDur) && rawDur > 0 ? Math.round(rawDur) : undefined;
    if (!title && !id) {
      res.status(400).json({ videoId: null, streamUrl: null });
      return;
    }
    try {
      const resolved = await resolveOfficialMusicVideo({ title, artist, duration, trackId: id, isVideo });
      res.setHeader("Cache-Control", "no-store");
      res.json(resolved);
    } catch {
      res.json({ videoId: null, streamUrl: null });
    }
  });

  router.post("/spotify", async (req, res) => {
    try {
      const payload = (req.body && typeof req.body === "object" ? req.body : {}) as { items?: unknown; prefer?: unknown };
      const prefer = resolveRequestPreferSource(
        typeof payload.prefer === "string" ? payload.prefer : typeof req.query.prefer === "string" ? req.query.prefer : null,
        req.header("user-agent"),
      );
      const rawItems = Array.isArray(payload.items) ? payload.items : [];
      const items: SpotifyTrackInput[] = rawItems
        .slice(0, 25)
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
        .map((item) => {
          const rawDur = typeof item.durationSec === "number" ? item.durationSec : Number(item.durationSec);
          const durationSec = Number.isFinite(rawDur) && rawDur > 0 ? Math.round(rawDur) : undefined;
          return {
            title: typeof item.title === "string" ? item.title.trim().slice(0, 180) : "",
            artist: typeof item.artist === "string" ? item.artist.trim().slice(0, 180) : "",
            ...(durationSec ? { durationSec } : {}),
          };
        })
        .filter((item) => item.title.length > 0);
      const tracks = await mapSpotifyTracks(items, undefined, prefer);
      res.json({ tracks });
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : "No se pudieron resolver las canciones.",
      });
    }
  });

  router.get("/spotify", async (req, res) => {
    const rawUrl = typeof req.query.url === "string" ? req.query.url.trim().slice(0, 400) : "";
    const mode = typeof req.query.mode === "string" ? req.query.mode : "";
    const streamMode = req.query.stream === "1";
    const prefer = resolveRequestPreferSource(
      typeof req.query.prefer === "string" ? req.query.prefer : null,
      req.header("user-agent"),
    );

    if (!parseSpotifyUrl(rawUrl)) {
      res.status(400).json({ error: "Pega un enlace válido de playlist, álbum o canción de Spotify." });
      return;
    }

    if (mode === "extract") {
      try {
        const extracted = await extractAllSpotifyTracks(rawUrl);
        res.json({
          name: extracted.name,
          items: extracted.items,
          total: extracted.items.length,
        });
      } catch (error) {
        res.status(400).json({
          error: error instanceof Error ? error.message : "No se pudo leer esa playlist.",
        });
      }
      return;
    }

    if (streamMode) {
      res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache");
      const emit = (event: unknown) => {
        if (!res.writableEnded) res.write(`${JSON.stringify(event)}\n`);
      };
      try {
        const extracted = await extractAllSpotifyTracks(rawUrl);
        emit({ type: "meta", name: extracted.name, total: extracted.items.length });
        const tracks = await mapSpotifyTracks(
          extracted.items,
          (done, total) => {
            emit({ type: "progress", done, total, name: extracted.name });
          },
          prefer,
        );
        if (!tracks.length) {
          emit({ type: "error", error: "No encontré esas canciones para reproducirlas aquí." });
        } else {
          emit({ type: "done", name: extracted.name, tracks, requested: extracted.items.length });
        }
      } catch (error) {
        emit({
          type: "error",
          error: error instanceof Error ? error.message : "No se pudo importar esa playlist.",
        });
      } finally {
        res.end();
      }
      return;
    }

    try {
      const extracted = await extractAllSpotifyTracks(rawUrl);
      const tracks = await mapSpotifyTracks(extracted.items, undefined, prefer);
      if (!tracks.length) {
        res.status(404).json({ error: "No encontré esas canciones para reproducirlas aquí." });
        return;
      }
      res.json({ name: extracted.name, tracks, requested: extracted.items.length });
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : "No se pudo importar esa playlist.",
      });
    }
  });

  router.all("/transfer/extract", async (req, res) => {
    try {
      const body = (req.body && typeof req.body === "object" ? req.body : {}) as {
        input?: unknown;
        url?: unknown;
        fileName?: unknown;
      };
      const rawInput =
        typeof body.input === "string"
          ? body.input
          : typeof body.url === "string"
            ? body.url
            : typeof req.query.url === "string"
              ? req.query.url
              : "";
      const fileName = typeof body.fileName === "string" ? body.fileName.trim().slice(0, 80) : undefined;
      if (!rawInput.trim()) {
        res.status(400).json({ error: "Pega un enlace de playlist o lista de canciones." });
        return;
      }
      const extracted = await extractTransferSource(rawInput, fileName);
      res.json({
        platform: extracted.platform,
        name: extracted.name,
        items: extracted.items,
        total: extracted.items.length,
      });
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : "No se pudo leer esa lista.",
      });
    }
  });

  router.post("/transfer/match", async (req, res) => {
    try {
      const body = (req.body && typeof req.body === "object" ? req.body : {}) as {
        items?: unknown;
        offset?: unknown;
        prefer?: unknown;
      };
      const prefer = resolveRequestPreferSource(
        typeof body.prefer === "string" ? body.prefer : typeof req.query.prefer === "string" ? req.query.prefer : null,
        req.header("user-agent"),
      );
      const rawItems = Array.isArray(body.items) ? body.items : [];
      const offset = typeof body.offset === "number" && Number.isFinite(body.offset) ? Math.max(0, Math.round(body.offset)) : 0;
      const items: SpotifyTrackInput[] = rawItems
        .slice(0, 15)
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
        .map((item) => {
          const rawDur = typeof item.durationSec === "number" ? item.durationSec : Number(item.durationSec);
          const durationSec = Number.isFinite(rawDur) && rawDur > 0 ? Math.round(rawDur) : undefined;
          return {
            title: typeof item.title === "string" ? item.title.trim().slice(0, 180) : "",
            artist: typeof item.artist === "string" ? item.artist.trim().slice(0, 180) : "",
            ...(durationSec ? { durationSec } : {}),
          };
        })
        .filter((item) => item.title.length > 0);
      const rows = await matchTransferBatchDetailed(items, offset, prefer);
      res.json({ rows });
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : "No se pudieron comparar las canciones.",
      });
    }
  });

  router.get("/transfer/candidates", async (req, res) => {
    const title = typeof req.query.title === "string" ? req.query.title.trim().slice(0, 180) : "";
    const artist = typeof req.query.artist === "string" ? req.query.artist.trim().slice(0, 180) : "";
    const rawDur = Number(req.query.duration ?? 0);
    const durationSec = Number.isFinite(rawDur) && rawDur > 0 ? Math.round(rawDur) : undefined;
    const prefer = resolveRequestPreferSource(
      typeof req.query.prefer === "string" ? req.query.prefer : null,
      req.header("user-agent"),
    );
    if (!title) {
      res.json({ candidates: [] });
      return;
    }
    try {
      const result = await searchCandidatesForItem({ title, artist, ...(durationSec ? { durationSec } : {}) }, prefer);
      res.json(result);
    } catch {
      res.json({ match: null, candidates: [], strict: false, confidence: 0 });
    }
  });

  router.get("/lyrics", async (req, res) => {
    const title = typeof req.query.title === "string" ? req.query.title.trim().slice(0, 180) : "";
    const legacyTrack = typeof req.query.track === "string" ? req.query.track.trim().slice(0, 180) : "";
    const artist = typeof req.query.artist === "string" ? req.query.artist.trim().slice(0, 180) : "";
    const rawDur = Number(req.query.duration ?? 0);
    const durationSec = Number.isFinite(rawDur) && rawDur > 0 ? Math.round(rawDur) : undefined;

    if (!title && legacyTrack) {
      const lines = await fetchSyncedLyricsLegacy(legacyTrack, artist, durationSec);
      res.json({ lines });
      return;
    }

    const sourcesOrder =
      typeof req.query.sources === "string"
        ? req.query.sources.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 8)
        : undefined;
    const disabledSources =
      typeof req.query.disabled === "string"
        ? req.query.disabled.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 8)
        : undefined;
    if (!title) {
      res.json({ source: "none", synced: [], plain: null, title: "", artist: "" });
      return;
    }
    const payload = await fetchSyncedLyrics(title, artist, durationSec, {
      sourcesOrder,
      disabledSources,
    });
    res.json(payload);
  });

  router.get("/segments", async (req, res) => {
    const v = typeof req.query.v === "string" ? req.query.v.trim().slice(0, 24) : "";
    const segments = await fetchSponsorBlockSegments(v);
    res.json({ segments });
  });

  router.post("/jam/create", (req, res) => {
    const body = (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, unknown>;
    const room = createJamRoom({
      hostName: typeof body.hostName === "string" ? body.hostName : undefined,
      queueOrder: body.queueOrder === "round_robin" ? "round_robin" : "fifo",
      allowGuestAdd: body.allowGuestAdd !== false,
      allowGuestControl: body.allowGuestControl === true,
      currentTrack: (body.currentTrack as never) ?? null,
      queue: Array.isArray(body.queue) ? (body.queue as never) : [],
      playing: Boolean(body.playing),
      positionSec: typeof body.positionSec === "number" ? body.positionSec : 0,
    });
    res.json({ room });
  });

  router.get("/jam/:code", (req, res) => {
    const room = getJamRoom(req.params.code);
    if (!room) {
      res.status(404).json({ error: "Sala Jam no encontrada." });
      return;
    }
    res.json({ room });
  });

  router.post("/jam/:code/join", (req, res) => {
    const body = (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, unknown>;
    const room = joinJamRoom(req.params.code, typeof body.name === "string" ? body.name : "Invitado");
    if (!room) {
      res.status(404).json({ error: "Sala Jam no encontrada." });
      return;
    }
    res.json({ room });
  });

  router.post("/jam/:code/sync", (req, res) => {
    const body = (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, unknown>;
    const room = syncJamRoom(req.params.code, body as never);
    if (!room) {
      res.status(404).json({ error: "Sala Jam no encontrada." });
      return;
    }
    res.json({ room });
  });

  return router;
}
