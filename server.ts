import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import {
  getPlayerYt,
  getSoundCloudClientId,
  getSyncedLyrics,
  getYt,
  getYtmAlbum,
  getYtmArtist,
  getYtmExplore,
  getYtmHome,
  getYtmPlaylist,
  getYtmSuggestions,
  getYtmUpNext,
  resolveTrackAudio,
  resolveYouTubeAlternatives,
  resolveYouTubeVideoId,
  searchYtm,
} from './server/musicProvider.ts';
import { resolveMusicVideo } from './server/videoResolver.ts';
import {
  extractPlaylistFromUrl,
  matchRawTracksBatch,
  type RawImportedTrack,
} from './server/playlistImporter.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    } else {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range');
    res.setHeader(
      'Access-Control-Expose-Headers',
      'Content-Range, Accept-Ranges, Content-Length, X-Convx-Provider, X-Convx-Preview',
    );
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Instant health check for Render (no YouTube / yt-dlp calls)
  app.get('/health', (_req, res) => {
    res.status(200).type('text/plain').send('ok');
  });

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, provider: 'ytm', timestamp: Date.now() });
  });

  // YouTube Music Home Feed
  app.get('/api/ytm/home', async (_req, res) => {
    try {
      const data = await getYtmHome();
      res.json(data);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to load YouTube Music home' });
    }
  });

  // YouTube Music Explore & Charts
  app.get('/api/ytm/explore', async (_req, res) => {
    try {
      const data = await getYtmExplore();
      res.json(data);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to load YouTube Music explore' });
    }
  });

  // YouTube Music Global Search
  app.get('/api/ytm/search', async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 120);
    const scopeRaw = String(req.query.scope || 'all');
    const scope = (['all', 'songs', 'albums', 'artists', 'playlists'].includes(scopeRaw)
      ? scopeRaw
      : 'all') as 'all' | 'songs' | 'albums' | 'artists' | 'playlists';

    if (!q) {
      res.json({ songs: [], albums: [], artists: [], playlists: [] });
      return;
    }

    try {
      const data = await searchYtm(q, scope);
      res.json(data);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Search failed' });
    }
  });

  // YouTube Music Live Suggestions
  app.get('/api/ytm/suggest', async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 120);
    if (!q) {
      res.json({ suggestions: [] });
      return;
    }
    try {
      const suggestions = await getYtmSuggestions(q);
      res.json({ suggestions });
    } catch {
      res.json({ suggestions: [] });
    }
  });

  // YouTube Music Album Detail
  app.get('/api/ytm/album/:id', async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!/^[a-zA-Z0-9_-]{4,80}$/.test(id)) {
      res.status(400).json({ error: 'Invalid album id' });
      return;
    }
    try {
      const album = await getYtmAlbum(id);
      res.json(album);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to load album' });
    }
  });

  // YouTube Music Artist Detail
  app.get('/api/ytm/artist/:id', async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!/^[a-zA-Z0-9_-]{4,80}$/.test(id)) {
      res.status(400).json({ error: 'Invalid artist id' });
      return;
    }
    try {
      const artist = await getYtmArtist(id);
      res.json(artist);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to load artist' });
    }
  });

  // YouTube Music Playlist Detail
  app.get('/api/ytm/playlist/:id', async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!/^[a-zA-Z0-9_-]{4,100}$/.test(id)) {
      res.status(400).json({ error: 'Invalid playlist id' });
      return;
    }
    try {
      const playlist = await getYtmPlaylist(id);
      res.json(playlist);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to load playlist' });
    }
  });

  // YouTube Music Radio / Up Next
  app.get('/api/ytm/upnext/:videoId', async (req, res) => {
    const videoId = String(req.params.videoId || '').trim();
    if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
      res.status(400).json({ error: 'Invalid videoId' });
      return;
    }
    try {
      const tracks = await getYtmUpNext(videoId);
      res.json({ tracks });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to load Up Next queue' });
    }
  });

  // Synchronized Lyrics (LRCLIB + YouTube Music fallback)
  app.get('/api/lyrics', async (req, res) => {
    const title = String(req.query.title || '').trim().slice(0, 140);
    const artist = String(req.query.artist || '').trim().slice(0, 140);
    const videoId = String(req.query.videoId || '').trim().slice(0, 32);
    const durationSec = Number(req.query.duration || 0);

    if (!title) {
      res.status(400).json({ error: 'Missing title' });
      return;
    }

    try {
      const data = await getSyncedLyrics({ title, artist, videoId, durationSec });
      res.json(data);
    } catch {
      res.json({ syncedLyrics: null, plainLyrics: null, source: 'none' });
    }
  });

  // Official Music Video visual lookup (audio remains on Dual-Deck engine)
  app.get('/api/video/resolve', async (req, res) => {
    const title = String(req.query.title || '').trim().slice(0, 140);
    const artist = String(req.query.artist || '').trim().slice(0, 140);
    const fallbackVideoId = String(req.query.videoId || '').trim().slice(0, 32);

    if (!title) {
      res.status(400).json({ error: 'Missing title' });
      return;
    }

    try {
      const data = await resolveMusicVideo({ title, artist, fallbackVideoId });
      res.json(data);
    } catch {
      res.json({ videoId: fallbackVideoId, title, isMusicVideo: false });
    }
  });

  // Safe CORS-enabled artwork proxy for MediaSession branded notification compositing
  app.get('/api/artwork', async (req, res) => {
    const rawUrl = String(req.query.url || '').trim().slice(0, 900);
    if (!rawUrl) {
      res.status(400).json({ error: 'Missing url' });
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'Invalid url' });
      return;
    }

    const allowedHosts = [
      'ytimg.com',
      'ggpht.com',
      'googleusercontent.com',
      'scdn.co',
      'spotifycdn.com',
      'dzcdn.net',
      'sndcdn.com',
      'audius.co',
      'mzstatic.com',
      'jiosaavn.com',
      'saavncdn.com',
      'wikimedia.org',
      'discogs.com',
    ];
    const host = parsed.hostname.toLowerCase();
    const isAllowed = allowedHosts.some((domain) => host === domain || host.endsWith(`.${domain}`));
    if (parsed.protocol !== 'https:' || !isAllowed) {
      res.status(400).json({ error: 'Disallowed artwork host' });
      return;
    }

    try {
      const upstream = await fetch(parsed.toString(), {
        headers: {
          'User-Agent': 'Mozilla/5.0',
          Accept: 'image/*,*/*;q=0.8',
        },
        signal: AbortSignal.timeout(5000),
      });
      const contentType = (upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!upstream.ok || !contentType.startsWith('image/')) {
        res.status(502).json({ error: 'Upstream artwork unavailable' });
        return;
      }
      const lenHeader = Number(upstream.headers.get('content-length') || 0);
      if (lenHeader > 5 * 1024 * 1024) {
        res.status(413).json({ error: 'Artwork too large' });
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (buf.length === 0 || buf.length > 5 * 1024 * 1024) {
        res.status(502).json({ error: 'Invalid artwork payload' });
        return;
      }
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.send(buf);
    } catch {
      res.status(502).json({ error: 'Failed to proxy artwork' });
    }
  });

  // Universal Playlist Importer: Step 1 (extract full tracklist from any platform URL)
  app.post('/api/playlist/extract', async (req, res) => {
    const rawUrl = String(req.body?.url || '').trim().slice(0, 1200);
    if (!rawUrl) {
      res.status(400).json({ error: 'Introduce el enlace de la playlist.' });
      return;
    }

    try {
      const extracted = await extractPlaylistFromUrl(rawUrl);
      res.json(extracted);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'No se pudo leer la playlist desde este enlace.',
      });
    }
  });

  // Universal Playlist Importer: Step 2 (match batches of extracted tracks onto playable YTM/YT IDs)
  app.post('/api/playlist/match-batch', async (req, res) => {
    const rawList = Array.isArray(req.body?.tracks) ? req.body.tracks.slice(0, 20) : [];
    const sanitized: RawImportedTrack[] = rawList
      .map((item: Partial<RawImportedTrack>) => ({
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
          typeof item?.videoId === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(item.videoId)
            ? item.videoId
            : undefined,
        matchedTrack: item?.matchedTrack,
      }))
      .filter((t: RawImportedTrack) => Boolean(t.title));

    if (sanitized.length === 0) {
      res.json({ results: [] });
      return;
    }

    try {
      const results = await matchRawTracksBatch(sanitized);
      res.json({ results });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Error buscando coincidencias de canciones.',
      });
    }
  });

  // Resolve & pre-warm a single track for Render / background playback (/api/resolve?id=...)
  app.get('/api/resolve', async (req, res) => {
    const id = String(req.query.id || req.query.videoId || '').trim().slice(0, 32);
    const title = String(req.query.title || '').trim().slice(0, 140);
    const artist = String(req.query.artist || '').trim().slice(0, 140);
    const durationSec = Number(req.query.duration || 0);

    if (!id && !title) {
      res.status(400).json({ ok: false, error: 'Missing track id' });
      return;
    }

    const [resolvedVideoId, cached] = await Promise.all([
      resolveYouTubeVideoId({ videoId: id, title, artist }).catch(() => ''),
      resolveTrackAudio({ videoId: id, title, artist, durationSec }).catch(() => null),
    ]);

    const effectiveId = resolvedVideoId || id;
    const streamId = id || effectiveId;
    if (cached) {
      const sp = new URLSearchParams({ id: streamId });
      if (title) sp.set('title', title);
      if (artist) sp.set('artist', artist);
      if (durationSec > 0) sp.set('duration', String(Math.round(durationSec)));
      res.json({
        ok: true,
        id,
        videoId: effectiveId,
        resolvedVideoId: effectiveId,
        ready: true,
        streamUrl: `/api/stream?${sp.toString()}`,
        provider: cached.provider,
        isPreview: cached.isPreview,
      });
      return;
    }

    res.json({
      ok: false,
      id,
      resolvedVideoId: resolvedVideoId || undefined,
      ready: false,
    });
  });

  // Alternative embeddable YouTube videoIds when a primary `- Topic` / official videoId fails in IFrame
  app.get('/api/ytm/alternatives', async (req, res) => {
    const id = String(req.query.id || req.query.videoId || '').trim().slice(0, 32);
    const title = String(req.query.title || '').trim().slice(0, 140);
    const artist = String(req.query.artist || '').trim().slice(0, 140);
    const durationSec = Number(req.query.duration || 0);
    const excludeRaw = String(req.query.exclude || '').trim().slice(0, 240);
    const excludeIds = excludeRaw
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^[a-zA-Z0-9_-]{11}$/.test(s));

    if (!title) {
      res.json({ videoIds: [] });
      return;
    }

    try {
      const videoIds = await resolveYouTubeAlternatives({
        videoId: id,
        title,
        artist,
        durationSec,
        excludeIds,
      });
      res.json({ videoIds });
    } catch {
      res.json({ videoIds: [] });
    }
  });

  // Pre-warm upcoming tracks in server cache and resolve YouTube Music videoId
  app.post('/api/music/prepare', async (req, res) => {
    const tracks = Array.isArray(req.body?.tracks) ? req.body.tracks.slice(0, 3) : [];
    const results = await Promise.all(
      tracks.map(async (t: { videoId?: string; title?: string; artist?: string; durationSec?: number }) => {
        const videoId = String(t?.videoId || '').trim().slice(0, 32);
        const title = String(t?.title || '').trim().slice(0, 140);
        const artist = String(t?.artist || '').trim().slice(0, 140);
        const durationSec = Number(t?.durationSec || 0);
        if (!title && !videoId) return null;
        const [resolvedVideoId, cached] = await Promise.all([
          resolveYouTubeVideoId({ videoId, title, artist }).catch(() => ''),
          resolveTrackAudio({ videoId, title, artist, durationSec }).catch(() => null),
        ]);
        const effectiveId = resolvedVideoId || videoId;
        const streamId = videoId || effectiveId;
        const sp = new URLSearchParams({ id: streamId });
        if (title) sp.set('title', title);
        if (artist) sp.set('artist', artist);
        if (durationSec > 0) sp.set('duration', String(Math.round(durationSec)));
        return cached
          ? {
              videoId,
              resolvedVideoId: effectiveId,
              ready: true,
              streamUrl: `/api/stream?${sp.toString()}`,
              provider: cached.provider,
              isPreview: cached.isPreview,
            }
          : {
              videoId,
              resolvedVideoId: resolvedVideoId || undefined,
              ready: false,
            };
      }),
    );
    res.json({ prepared: results.filter(Boolean) });
  });

  // HTTP Range-capable audio stream endpoint (/api/stream?id=... and /api/music/stream?videoId=...)
  app.get(['/api/stream', '/api/music/stream'], async (req, res) => {
    const videoId = String(req.query.id || req.query.videoId || '').trim().slice(0, 32);
    const title = String(req.query.title || '').trim().slice(0, 140);
    const artist = String(req.query.artist || '').trim().slice(0, 140);
    const durationSec = Number(req.query.duration || 0);

    if (!title && !videoId) {
      res.status(400).json({ error: 'Missing track metadata' });
      return;
    }

    const meta = await resolveTrackAudio({ videoId, title, artist, durationSec }).catch(() => null);
    if (!meta || !fs.existsSync(meta.filePath)) {
      res.status(404).json({ error: 'Audio stream unavailable for this track' });
      return;
    }

    const fileSize = meta.size;
    const range = req.headers.range;

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', meta.mimeType);
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('X-Convx-Provider', meta.provider);
    res.setHeader('X-Convx-Preview', meta.isPreview ? '1' : '0');

    const pipeFile = (streamOpts?: { start: number; end: number }) => {
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(meta.filePath, streamOpts);
      res.on('close', () => {
        if (!res.writableFinished) stream.destroy();
      });
      stream.on('error', () => {
        if (!res.headersSent) res.status(500).end();
        else res.end();
      });
      stream.pipe(res);
    };

    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(Number(match[2]), fileSize - 1) : fileSize - 1;
      if (start >= fileSize || end < start) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
      res.setHeader('Content-Length', String(end - start + 1));
      pipeFile({ start, end });
    } else {
      res.status(200);
      res.setHeader('Content-Length', String(fileSize));
      pipeFile();
    }
  });

  if (IS_PROD) {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NGAF server listening on http://0.0.0.0:${PORT}`);
    void getYt().catch(() => {});
    void getSoundCloudClientId().catch(() => {});
    if (process.env.YTM_COOKIE || process.env.YT_COOKIE || process.env.YT_PO_TOKEN) {
      setTimeout(() => {
        void getPlayerYt().catch(() => {});
      }, 2200);
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
