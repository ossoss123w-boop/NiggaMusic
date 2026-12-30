import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  AudioWaveform,
  CheckCircle2,
  ChevronDown,
  Copy,
  Disc3,
  Download,
  Film,
  Heart,
  Image as ImageIcon,
  ListMusic,
  Loader2,
  Moon,
  MoreHorizontal,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import { useMusic } from '../state/MusicContext';
import { ArtworkImage } from './ArtworkImage';
import {
  ArtworkMeshPalette,
  extractPaletteFromImage,
  FALLBACK_MESH_PALETTE,
  meshColorToCss,
  renderArtworkMeshFrame,
} from '../utils/artworkMesh';
import { findActiveLyricIndex, parseLyrics } from '../utils/lyrics';
import { formatTime, joinByBullet } from '../utils/format';
import { ANIME_VIDEO_CLIPS, resolveAnimeClip } from '../data/animeClips';
import { LYRICS_FONTS, resolveLyricsFontStack } from '../data/lyricsFonts';
import { resolveWallpaperPreset } from '../data/wallpapers';
import { fetchResolvedMusicVideo } from '../services/ytmClient';
import { LyricsFontChoice, NowPlayingMode } from '../types/music';

interface ResolvedVideoInfo {
  videoId: string;
  title: string;
  isMusicVideo: boolean;
}

export const NowPlayingSheet: React.FC = () => {
  const {
    nowPlayingOpen,
    setNowPlayingOpen,
    nowPlayingMode,
    setNowPlayingMode,
    setWallpaperDialogOpen,
    currentSong,
    isPlaying,
    isBuffering,
    currentTimeSec,
    queue,
    queueIndex,
    shuffle,
    repeat,
    playbackRate,
    volume,
    sleepTimerSec,
    activeDjPlan,
    togglePlayPause,
    stopPlayback,
    nextTrack,
    prevTrack,
    seek,
    toggleShuffle,
    cycleRepeat,
    setPlaybackRate,
    setVolume,
    setSleepTimerMinutes,
    removeFromQueue,
    moveQueueItem,
    clearQueue,
    startRadioFromSong,
    playSong,
    likedSongIds,
    toggleLikeSong,
    setContextSong,
    setEqModalOpen,
    settings,
    updateSettings,
    showToast,
    offlineSongIds,
    downloadingOfflineIds,
    toggleSongOffline,
  } = useMusic();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animeVideoRef = useRef<HTMLVideoElement | null>(null);
  const videoCacheRef = useRef<Record<string, ResolvedVideoInfo>>({});
  const lyricsContainerRef = useRef<HTMLDivElement | null>(null);
  const overlayLyricsContainerRef = useRef<HTMLDivElement | null>(null);

  const [palette, setPalette] = useState<ArtworkMeshPalette>(FALLBACK_MESH_PALETTE);
  const [showTimerMenu, setShowTimerMenu] = useState(false);
  const [resolvedVideo, setResolvedVideo] = useState<ResolvedVideoInfo | null>(null);
  const [videoLoading, setVideoLoading] = useState(false);

  // Extract 3x3 ArtworkMesh palette from active album cover
  useEffect(() => {
    if (!currentSong?.artworkUrl) return;
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!cancelled) {
        setPalette(extractPaletteFromImage(img));
      }
    };
    img.onerror = () => {
      if (!cancelled) setPalette(FALLBACK_MESH_PALETTE);
    };
    img.src = currentSong.artworkUrl;
    return () => {
      cancelled = true;
    };
  }, [currentSong?.artworkUrl]);

  // Animate ArtworkMesh backdrop canvas when sheet is open and Live Mesh is active
  useEffect(() => {
    if (
      !nowPlayingOpen ||
      settings.wallpaper.kind !== 'none' ||
      settings.playerBackground !== 'live-mesh' ||
      nowPlayingMode === 'video' ||
      nowPlayingMode === 'anime'
    ) {
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastDraw = 0;
    const startMs = performance.now();

    const draw = (now: number) => {
      if (now - lastDraw >= 45) {
        lastDraw = now;
        const phase = ((now - startMs) / 1000) * (isPlaying ? 1.15 : 0.35);
        renderArtworkMeshFrame(ctx, palette, phase, 32, 64);
      }
      rafId = requestAnimationFrame(draw);
    };

    renderArtworkMeshFrame(ctx, palette, 0, 32, 64);
    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [nowPlayingOpen, nowPlayingMode, settings.playerBackground, settings.wallpaper.kind, palette, isPlaying]);

  // Resolve official YouTube Music Video when entering Video mode
  useEffect(() => {
    if (!nowPlayingOpen || nowPlayingMode !== 'video' || !currentSong) return;

    const cached = videoCacheRef.current[currentSong.id];
    if (cached) {
      setResolvedVideo(cached);
      setVideoLoading(false);
      return;
    }

    let cancelled = false;
    setVideoLoading(true);
    fetchResolvedMusicVideo(currentSong)
      .then((info) => {
        if (cancelled) return;
        videoCacheRef.current[currentSong.id] = info;
        setResolvedVideo(info);
      })
      .catch(() => {
        if (!cancelled) {
          setResolvedVideo({
            videoId: currentSong.videoId || '',
            title: currentSong.title,
            isMusicVideo: false,
          });
        }
      })
      .finally(() => {
        if (!cancelled) setVideoLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [nowPlayingOpen, nowPlayingMode, currentSong]);

  // Sync Anime MP4 playback with audio play/pause state
  useEffect(() => {
    if (!nowPlayingOpen || nowPlayingMode !== 'anime') return;
    const videoEl = animeVideoRef.current;
    if (!videoEl) return;
    if (isPlaying) {
      videoEl.play().catch(() => {});
    } else {
      videoEl.pause();
    }
  }, [nowPlayingOpen, nowPlayingMode, isPlaying, settings.animeClipId]);

  const parsedLyrics = useMemo(() => parseLyrics(currentSong?.lyricsLrc), [currentSong?.lyricsLrc]);
  const activeLyricIdx = useMemo(
    () => findActiveLyricIndex(parsedLyrics, currentTimeSec * 1000 + settings.lyricsOffsetMs),
    [parsedLyrics, currentTimeSec, settings.lyricsOffsetMs],
  );

  // Auto-scroll active lyric line in Lyrics, Video, or Anime views
  useEffect(() => {
    if (activeLyricIdx < 0) return;
    if (nowPlayingMode === 'lyrics' || nowPlayingMode === 'cover') {
      const el = lyricsContainerRef.current?.querySelector(`[data-lyric-idx="${activeLyricIdx}"]`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    if (nowPlayingMode === 'video' || nowPlayingMode === 'anime') {
      const el = overlayLyricsContainerRef.current?.querySelector(`[data-lyric-idx="${activeLyricIdx}"]`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeLyricIdx, nowPlayingMode]);

  if (!nowPlayingOpen || !currentSong) return null;

  const isLiked = likedSongIds.includes(currentSong.id);
  const isOfflineSaved = offlineSongIds.includes(currentSong.id);
  const isDownloadingOffline = downloadingOfflineIds.includes(currentSong.id);
  const totalQueueSec = queue.reduce((acc, s) => acc + s.durationSec, 0);
  const lyricsFontStack = resolveLyricsFontStack(settings.lyricsFont);
  const activeAnimeClip = resolveAnimeClip(settings.animeClipId);
  const activeWallpaperPreset = resolveWallpaperPreset(settings.wallpaper.presetId);
  const hasCustomWallpaper = settings.wallpaper.kind !== 'none';
  const showLyricsOverlay =
    nowPlayingMode === 'anime' ? settings.animeLyricsOverlay : settings.videoLyricsOverlay;

  const artworkShapeClass =
    settings.playerLook === 'vinyl'
      ? 'rounded-full'
      : settings.playerLook === 'clover'
        ? 'rounded-[36%]'
        : settings.playerLook === 'card'
          ? 'rounded-3xl'
          : 'rounded-2xl';

  const copyLyrics = () => {
    if (parsedLyrics.length === 0) {
      showToast('No hay letras disponibles para copiar');
      return;
    }
    const text = parsedLyrics.map((l) => l.text).join('\n');
    navigator.clipboard?.writeText(text);
    showToast('Letras copiadas al portapapeles');
  };

  const renderLyricLines = (compactOverlay = false) => {
    if (parsedLyrics.length === 0) {
      return (
        <div className="h-full flex flex-col items-center justify-center text-center text-white/70 py-10 px-4">
          <Disc3 className="w-9 h-9 mb-2.5 opacity-55" />
          <p className="text-sm font-semibold">No hay letras sincronizadas para esta canción</p>
          <p className="text-xs text-white/50 mt-1">
            El audio sigue reproduciéndose en segundo plano con el motor NGAF.
          </p>
        </div>
      );
    }

    return parsedLyrics.map((line, idx) => {
      const isActive = idx === activeLyricIdx;
      const isPast = idx < activeLyricIdx;
      const sizeClass = compactOverlay
        ? settings.lyricsTextSize === 'compact'
          ? 'text-lg sm:text-xl'
          : settings.lyricsTextSize === 'large'
            ? 'text-2xl sm:text-3xl'
            : 'text-xl sm:text-2xl'
        : settings.lyricsTextSize === 'compact'
          ? 'text-lg sm:text-xl'
          : settings.lyricsTextSize === 'large'
            ? 'text-2xl sm:text-3xl'
            : 'text-xl sm:text-2xl';

      return (
        <button
          key={`${line.timeMs}-${idx}`}
          data-lyric-idx={idx}
          type="button"
          onClick={() => seek(line.timeMs / 1000)}
          style={{ fontFamily: lyricsFontStack }}
          className={`block w-full transition-all duration-300 ${
            compactOverlay ? 'text-center px-2' : 'text-left'
          } ${sizeClass} font-bold leading-snug drop-shadow-[0_2px_10px_rgba(0,0,0,0.65)] ${
            isActive
              ? 'text-white scale-[1.02]'
              : settings.lyricsBlurInactive
                ? 'text-white/40 hover:text-white/80 blur-[0.45px]'
                : isPast
                  ? 'text-white/45 hover:text-white/85'
                  : 'text-white/60 hover:text-white/90'
          }`}
        >
          {line.words && isActive && settings.lyricsAnimationStyle !== 'none' ? (
            <span className={`flex flex-wrap gap-x-2 ${compactOverlay ? 'justify-center' : ''}`}>
              {line.words.map((w, wi) => {
                const t = currentTimeSec + settings.lyricsOffsetMs / 1000;
                const activeWord = t >= w.startTime && t <= w.endTime;
                const passedWord = t > w.endTime;
                return (
                  <span
                    key={wi}
                    className={`transition-colors duration-150 ${
                      activeWord
                        ? 'text-white drop-shadow-[0_0_14px_rgba(255,255,255,0.75)]'
                        : passedWord
                          ? 'text-white/90'
                          : 'text-white/45'
                    }`}
                  >
                    {w.word}
                  </span>
                );
              })}
            </span>
          ) : (
            <span>{line.text}</span>
          )}
          {settings.lyricsRomanization && line.romanized && (
            <span className="block text-xs font-normal text-white/65 mt-1">{line.romanized}</span>
          )}
        </button>
      );
    });
  };

  const renderLyricsFontSelect = () => (
    <select
      value={settings.lyricsFont}
      onChange={(e) => updateSettings({ lyricsFont: e.target.value as LyricsFontChoice })}
      aria-label="Tipo de letra"
      className="h-8 px-2.5 rounded-lg glass-btn text-[11px] font-semibold text-white bg-black/40 focus:outline-none max-w-[140px]"
    >
      {LYRICS_FONTS.map((font) => (
        <option key={font.id} value={font.id} className="bg-neutral-900 text-white">
          {font.label}
        </option>
      ))}
    </select>
  );

  const renderCompactStageTransport = () => (
    <div className="relative z-10 w-full rounded-2xl bg-black/55 backdrop-blur-md border border-white/12 px-4 py-3 space-y-2.5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <ArtworkImage
            src={currentSong.artworkUrl}
            alt={currentSong.title}
            className="w-10 h-10 rounded-lg shrink-0"
          />
          <div className="min-w-0">
            <p className="text-sm font-bold truncate">{currentSong.title}</p>
            <p className="text-xs text-white/70 truncate">{currentSong.artist}</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={isDownloadingOffline}
            onClick={() => void toggleSongOffline(currentSong)}
            aria-label={isOfflineSaved ? 'Quitar de offline' : 'Guardar en offline'}
            title={isOfflineSaved ? 'Guardada en offline' : 'Guardar en offline'}
            className="min-w-[38px] min-h-[38px] rounded-full glass-btn flex items-center justify-center hover:bg-white/20 transition disabled:opacity-60"
          >
            {isDownloadingOffline ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#FA2D48]" />
            ) : isOfflineSaved ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            ) : (
              <Download className="w-4 h-4 text-white" />
            )}
          </button>
          <button
            type="button"
            onClick={() => toggleLikeSong(currentSong.id)}
            aria-label="Me gusta"
            className="min-w-[38px] min-h-[38px] rounded-full glass-btn flex items-center justify-center hover:bg-white/20 transition"
          >
            <Heart className={`w-4 h-4 ${isLiked ? 'fill-[#FA2D48] text-[#FA2D48]' : 'text-white'}`} />
          </button>
          <button
            type="button"
            onClick={prevTrack}
            aria-label="Anterior"
            className="min-w-[38px] min-h-[38px] rounded-full glass-btn flex items-center justify-center hover:bg-white/20 transition"
          >
            <SkipBack className="w-4 h-4 fill-current" />
          </button>
          <button
            type="button"
            onClick={togglePlayPause}
            aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
            className="w-10 h-10 rounded-full bg-white text-black flex items-center justify-center shadow hover:scale-105 transition"
          >
            {isBuffering ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#FA2D48]" />
            ) : isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => nextTrack(false)}
            aria-label="Siguiente"
            className="min-w-[38px] min-h-[38px] rounded-full glass-btn flex items-center justify-center hover:bg-white/20 transition"
          >
            <SkipForward className="w-4 h-4 fill-current" />
          </button>
          <button
            type="button"
            onClick={stopPlayback}
            aria-label="Detener reproducción"
            title="Detener por completo"
            className="min-w-[38px] min-h-[38px] rounded-full glass-btn flex items-center justify-center hover:bg-[#FA2D48]/30 hover:text-white transition"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2.5">
        <span className="text-[11px] text-white/70 tabular-nums w-9 text-right">
          {formatTime(currentTimeSec)}
        </span>
        <input
          type="range"
          min={0}
          max={Math.max(1, currentSong.durationSec)}
          step={0.5}
          value={Math.min(currentTimeSec, currentSong.durationSec)}
          onChange={(e) => seek(parseFloat(e.target.value))}
          aria-label="Posición de la canción"
          className="flex-1 accent-white h-1 bg-white/25 rounded-full cursor-pointer"
        />
        <span className="text-[11px] text-white/70 tabular-nums w-9">
          {formatTime(currentSong.durationSec)}
        </span>
      </div>
    </div>
  );

  const primaryModes: { id: NowPlayingMode; label: string }[] = [
    { id: 'cover', label: 'Portada' },
    { id: 'lyrics', label: 'Letras' },
    { id: 'video', label: 'Video' },
    { id: 'anime', label: 'Anime' },
  ];

  const embedVideoId = resolvedVideo?.videoId || currentSong.videoId || '';

  return (
    <div className="fixed inset-0 z-50 flex flex-col text-white overflow-hidden bg-[#0e0f14]">
      {/* Backdrop: custom user wallpaper takes priority in standard modes when enabled */}
      {nowPlayingMode !== 'video' && nowPlayingMode !== 'anime' && (
        <>
          {hasCustomWallpaper ? (
            <>
              {(settings.wallpaper.kind === 'url' || settings.wallpaper.kind === 'upload') &&
              settings.wallpaper.imageUrl ? (
                <img
                  src={settings.wallpaper.imageUrl}
                  alt=""
                  className="absolute inset-0 w-full h-full object-cover scale-105"
                  style={{
                    filter:
                      settings.wallpaper.blurPx > 0
                        ? `blur(${settings.wallpaper.blurPx}px)`
                        : undefined,
                  }}
                />
              ) : (
                <div
                  className="absolute inset-0 scale-105"
                  style={{
                    backgroundImage: activeWallpaperPreset.backgroundCss,
                    filter:
                      settings.wallpaper.blurPx > 0
                        ? `blur(${settings.wallpaper.blurPx}px)`
                        : undefined,
                  }}
                />
              )}
              <div
                className="absolute inset-0"
                style={{
                  backgroundColor: `rgba(8, 8, 14, ${Math.max(0.32, settings.wallpaper.dimOpacity)})`,
                }}
              />
            </>
          ) : settings.playerBackground === 'live-mesh' ? (
            <>
              <canvas
                ref={canvasRef}
                width={32}
                height={64}
                className="absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-90"
              />
              <div className="absolute inset-0 bg-black/45" />
            </>
          ) : settings.playerBackground === 'gradient' ? (
            <div
              className="absolute inset-0"
              style={{
                background: `linear-gradient(155deg, ${meshColorToCss(palette.cells[1], 0.95)}, ${meshColorToCss(palette.average, 0.95)} 50%, #09090b 100%)`,
              }}
            />
          ) : (
            <div className="absolute inset-0 bg-[#101012]" />
          )}
        </>
      )}

      {/* Top Header Bar */}
      <div className="relative z-20 flex items-center justify-between gap-2 px-3 sm:px-8 pt-3 sm:pt-4 pb-2">
        <button
          type="button"
          onClick={() => setNowPlayingOpen(false)}
          aria-label="Minimizar reproductor"
          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full glass-btn hover:bg-white/20 transition shrink-0"
        >
          <ChevronDown className="w-6 h-6" />
        </button>

        {/* Quick Mode Bar: Portada / Letras / Video / Anime */}
        <div className="flex items-center gap-1 p-1 rounded-full glass-btn overflow-x-auto max-w-full">
          {primaryModes.map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => setNowPlayingMode(mode.id)}
              className={`px-3 sm:px-3.5 py-1.5 rounded-full text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                nowPlayingMode === mode.id
                  ? 'bg-white text-black shadow-sm'
                  : 'text-white/80 hover:text-white'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>

        {/* Right quick actions: Queue, Wallpaper/Transparency, Song Options */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setNowPlayingMode(nowPlayingMode === 'queue' ? 'cover' : 'queue')}
            aria-label="Cola de reproducción"
            title="Cola de reproducción"
            className={`min-w-[42px] min-h-[42px] flex items-center justify-center rounded-full transition ${
              nowPlayingMode === 'queue'
                ? 'bg-white text-black'
                : 'glass-btn hover:bg-white/20 text-white'
            }`}
          >
            <ListMusic className="w-4.5 h-4.5" />
          </button>

          <button
            type="button"
            onClick={() => setWallpaperDialogOpen(true)}
            aria-label="Fondo y transparencia"
            title="Fondo de pantalla y transparencia"
            className="min-w-[42px] min-h-[42px] flex items-center justify-center rounded-full glass-btn hover:bg-white/20 transition"
          >
            <ImageIcon className="w-4.5 h-4.5" />
          </button>

          <button
            type="button"
            onClick={() => setContextSong(currentSong)}
            aria-label="Más opciones"
            className="min-w-[42px] min-h-[42px] flex items-center justify-center rounded-full glass-btn hover:bg-white/20 transition"
          >
            <MoreHorizontal className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Body */}
      <div className="relative z-10 flex-1 min-h-0 max-w-6xl w-full mx-auto px-4 sm:px-8 py-3 sm:py-4 flex flex-col lg:flex-row gap-6 lg:gap-8 items-center justify-center">
        {/* Video Mode Stage */}
        {nowPlayingMode === 'video' && (
          <div className="relative w-full h-full max-h-[82vh] rounded-3xl overflow-hidden border border-white/15 bg-black flex flex-col justify-between p-4 sm:p-6 shadow-2xl">
            {/* Background Video or Blurred Cover Fallback */}
            <div className="absolute inset-0 overflow-hidden pointer-events-none">
              <img
                src={currentSong.artworkUrl}
                alt=""
                className="w-full h-full object-cover scale-110 blur-2xl opacity-55"
              />
              {embedVideoId && (
                <iframe
                  key={embedVideoId}
                  src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(embedVideoId)}?autoplay=1&mute=1&loop=1&playlist=${encodeURIComponent(embedVideoId)}&playsinline=1&controls=0&modestbranding=1&rel=0`}
                  title={`Video de ${currentSong.title}`}
                  allow="autoplay; encrypted-media; picture-in-picture"
                  className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[178%] h-[115%] min-w-full min-h-full border-0 opacity-85"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/50" />
            </div>

            {/* Top Video Stage Toolbar */}
            <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-black/45 backdrop-blur-md border border-white/12">
                <Film className="w-4 h-4 text-[var(--convx-accent)] shrink-0" />
                <span className="text-xs font-semibold whitespace-nowrap">
                  {videoLoading
                    ? 'Buscando video…'
                    : resolvedVideo?.isMusicVideo
                      ? 'Video oficial · Audio NGAF'
                      : 'Visual de canción · Audio NGAF'}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {renderLyricsFontSelect()}
                <button
                  type="button"
                  onClick={() => updateSettings({ videoLyricsOverlay: !settings.videoLyricsOverlay })}
                  className={`h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap ${
                    settings.videoLyricsOverlay
                      ? 'bg-white text-black'
                      : 'glass-btn text-white/85 hover:text-white'
                  }`}
                >
                  <AudioWaveform className="w-3.5 h-3.5" />
                  Letras
                </button>
              </div>
            </div>

            {/* Overlay Lyrics over Video */}
            <div
              ref={overlayLyricsContainerRef}
              className="relative z-10 flex-1 min-h-0 overflow-y-auto py-4 px-2 space-y-4 flex flex-col items-center"
            >
              {showLyricsOverlay ? (
                <div className="w-full max-w-2xl my-auto space-y-4">{renderLyricLines(true)}</div>
              ) : (
                <div className="my-auto text-center text-white/55 text-xs">
                  Modo video limpio · Activa &quot;Letras&quot; arriba para superponer la letra
                </div>
              )}
            </div>

            {renderCompactStageTransport()}
          </div>
        )}

        {/* Anime Mode Stage */}
        {nowPlayingMode === 'anime' && (
          <div className="relative w-full h-full max-h-[82vh] rounded-3xl overflow-hidden border border-white/15 bg-black flex flex-col justify-between p-4 sm:p-6 shadow-2xl">
            {/* Anime MP4 Background */}
            <div className="absolute inset-0 overflow-hidden pointer-events-none">
              <div
                className="absolute inset-0"
                style={{
                  background: `radial-gradient(circle at 50% 35%, ${activeAnimeClip.accent}44, #09090d 72%)`,
                }}
              />
              <video
                ref={animeVideoRef}
                key={activeAnimeClip.src}
                src={activeAnimeClip.src}
                autoPlay={isPlaying}
                loop
                muted
                playsInline
                className="w-full h-full object-cover opacity-90"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/50" />
            </div>

            {/* Top Anime Controls + Clip Switcher */}
            <div className="relative z-10 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-black/50 backdrop-blur-md border border-white/12">
                  <Sparkles className="w-4 h-4 text-[var(--convx-accent)] shrink-0" />
                  <span className="text-xs font-semibold whitespace-nowrap">
                    Anime · {activeAnimeClip.label}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {renderLyricsFontSelect()}
                  <button
                    type="button"
                    onClick={() => updateSettings({ animeLyricsOverlay: !settings.animeLyricsOverlay })}
                    className={`h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap ${
                      settings.animeLyricsOverlay
                        ? 'bg-white text-black'
                        : 'glass-btn text-white/85 hover:text-white'
                    }`}
                  >
                    <AudioWaveform className="w-3.5 h-3.5" />
                    Letras encima
                  </button>
                </div>
              </div>

              {/* Clip Selector Row */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {ANIME_VIDEO_CLIPS.map((clip) => {
                  const selected = clip.id === activeAnimeClip.id;
                  return (
                    <button
                      key={clip.id}
                      type="button"
                      onClick={() => updateSettings({ animeClipId: clip.id })}
                      className={`h-8 px-3 rounded-xl text-[11px] font-semibold transition whitespace-nowrap shrink-0 ${
                        selected
                          ? 'bg-[var(--convx-accent)] text-white shadow'
                          : 'glass-btn bg-black/45 text-white/80 hover:text-white hover:bg-white/20'
                      }`}
                    >
                      {clip.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Overlay Lyrics over Anime */}
            <div
              ref={overlayLyricsContainerRef}
              className="relative z-10 flex-1 min-h-0 overflow-y-auto py-4 px-2 space-y-4 flex flex-col items-center"
            >
              {showLyricsOverlay ? (
                <div className="w-full max-w-2xl my-auto space-y-4">{renderLyricLines(true)}</div>
              ) : (
                <div className="my-auto text-center text-white/60 text-xs">
                  Animación limpia · Activa &quot;Letras encima&quot; para mostrar la letra
                </div>
              )}
            </div>

            {renderCompactStageTransport()}
          </div>
        )}

        {/* Standard Cover + Transport (visible in Cover mode or side-by-side on desktop in Lyrics/Queue) */}
        {(nowPlayingMode === 'cover' ||
          ((nowPlayingMode === 'lyrics' || nowPlayingMode === 'queue') &&
            typeof window !== 'undefined' &&
            window.innerWidth >= 1024)) && (
          <div
            className={`w-full max-w-[420px] flex-col items-center justify-between gap-4 sm:gap-5 ${
              nowPlayingMode === 'cover' ? 'flex' : 'hidden lg:flex'
            }`}
          >
            {/* Artwork */}
            <div className="relative w-full max-w-[300px] sm:max-w-[350px] aspect-square flex items-center justify-center">
              <div
                className={`w-full h-full overflow-hidden shadow-2xl border border-white/15 transition-transform duration-300 ${artworkShapeClass} ${
                  settings.playerLook === 'vinyl' && isPlaying ? 'animate-vinyl-spin' : ''
                } ${isPlaying ? 'scale-100' : 'scale-[0.94]'}`}
              >
                <ArtworkImage src={currentSong.artworkUrl} alt={currentSong.title} className="w-full h-full" />
              </div>
              {settings.playerLook === 'vinyl' && (
                <div className="absolute w-14 h-14 rounded-full bg-black/80 border-2 border-white/30 pointer-events-none" />
              )}
              <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5 px-2 py-1 rounded-xl bg-black/75 backdrop-blur-md border border-[#FA2D48]/60 shadow-lg pointer-events-none">
                <img src="/pwa-192x192.png" alt="NGAF" className="w-5 h-5 rounded-md" />
                <span className="text-[10px] font-bold tracking-wider text-white/90">NGAF</span>
              </div>
            </div>

            {/* Track Info & Like */}
            <div className="w-full flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="text-xl sm:text-2xl font-bold truncate">{currentSong.title}</h2>
                <p className="text-sm text-white/75 truncate mt-0.5">
                  {joinByBullet(currentSong.artist, currentSong.album)}
                </p>
                <p className="text-xs text-white/55 mt-1 tabular-nums">
                  {joinByBullet(
                    currentSong.codecLabel,
                    `${Math.round(currentSong.beatGrid.bpm)} BPM`,
                    isOfflineSaved ? 'Offline' : undefined,
                    activeDjPlan?.reason,
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => toggleLikeSong(currentSong.id)}
                aria-label="Favorito"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full glass-btn hover:bg-white/20 transition shrink-0"
              >
                <Heart className={`w-5 h-5 ${isLiked ? 'fill-[#FA2D48] text-[#FA2D48]' : 'text-white'}`} />
              </button>
            </div>

            {/* Seek Slider */}
            <div className="w-full space-y-1.5">
              <input
                type="range"
                min={0}
                max={Math.max(1, currentSong.durationSec)}
                step={0.5}
                value={Math.min(currentTimeSec, currentSong.durationSec)}
                onChange={(e) => seek(parseFloat(e.target.value))}
                aria-label="Posición de la canción"
                className="w-full accent-white h-1.5 bg-white/25 rounded-full cursor-pointer"
              />
              <div className="flex justify-between items-center text-xs text-white/75 tabular-nums">
                <span className="font-semibold text-white">{formatTime(currentTimeSec)}</span>
                <span className="text-[11px] text-white/55">
                  {formatTime(currentTimeSec)} / {formatTime(currentSong.durationSec)}
                </span>
                <span>-{formatTime(Math.max(0, currentSong.durationSec - currentTimeSec))}</span>
              </div>
            </div>

            {/* Primary Transport */}
            <div className="w-full flex items-center justify-between px-2">
              <button
                type="button"
                onClick={toggleShuffle}
                aria-label="Aleatorio"
                className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full transition ${
                  shuffle ? 'text-[#FA2D48] glass-btn' : 'text-white/75 hover:text-white'
                }`}
              >
                <Shuffle className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={prevTrack}
                aria-label="Anterior"
                className="min-w-[48px] min-h-[48px] flex items-center justify-center rounded-full glass-btn hover:bg-white/20 transition"
              >
                <SkipBack className="w-6 h-6 fill-current" />
              </button>

              <button
                type="button"
                onClick={togglePlayPause}
                aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
                className="w-16 h-16 rounded-full bg-white text-black flex items-center justify-center shadow-lg hover:scale-105 active:scale-95 transition"
              >
                {isBuffering ? (
                  <Loader2 className="w-7 h-7 animate-spin text-[#FA2D48]" />
                ) : isPlaying ? (
                  <Pause className="w-7 h-7 fill-current" />
                ) : (
                  <Play className="w-7 h-7 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => nextTrack(false)}
                aria-label="Siguiente"
                className="min-w-[48px] min-h-[48px] flex items-center justify-center rounded-full glass-btn hover:bg-white/20 transition"
              >
                <SkipForward className="w-6 h-6 fill-current" />
              </button>

              <button
                type="button"
                onClick={cycleRepeat}
                aria-label="Repetir"
                className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full transition ${
                  repeat !== 'off' ? 'text-[#FA2D48] glass-btn' : 'text-white/75 hover:text-white'
                }`}
              >
                {repeat === 'one' ? <Repeat1 className="w-5 h-5" /> : <Repeat className="w-5 h-5" />}
              </button>
            </div>

            {/* Volume + Quick Utility Row */}
            <div className="w-full space-y-3">
              {!settings.hideVolumeBar && (
                <div className="flex items-center gap-3">
                  <Volume2 className="w-4 h-4 text-white/65 shrink-0" />
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={volume}
                    onChange={(e) => setVolume(parseFloat(e.target.value))}
                    aria-label="Volumen"
                    className="w-full accent-white h-1 bg-white/25 rounded-full cursor-pointer"
                  />
                </div>
              )}

              <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => setEqModalOpen(true)}
                  className="px-2.5 py-1.5 rounded-full glass-btn hover:bg-white/20 flex items-center gap-1.5 whitespace-nowrap"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  EQ
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const speeds = [0.75, 1.0, 1.15, 1.25, 1.5];
                    const idx = speeds.indexOf(playbackRate);
                    setPlaybackRate(speeds[(idx + 1) % speeds.length]);
                  }}
                  className="px-2.5 py-1.5 rounded-full glass-btn hover:bg-white/20 tabular-nums whitespace-nowrap"
                >
                  {playbackRate.toFixed(2).replace(/\.00$/, '')}x
                </button>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowTimerMenu((s) => !s)}
                    className={`px-2.5 py-1.5 rounded-full flex items-center gap-1.5 tabular-nums whitespace-nowrap ${
                      sleepTimerSec !== null ? 'bg-[#FA2D48] text-white' : 'glass-btn hover:bg-white/20'
                    }`}
                  >
                    <Moon className="w-3.5 h-3.5" />
                    {sleepTimerSec !== null ? formatTime(sleepTimerSec) : 'Timer'}
                  </button>
                  {showTimerMenu && (
                    <div className="absolute bottom-10 right-0 w-40 rounded-2xl bg-neutral-900/95 border border-white/15 p-1.5 shadow-xl z-20">
                      {[10, 20, 30, 60].map((min) => (
                        <button
                          key={min}
                          type="button"
                          onClick={() => {
                            setSleepTimerMinutes(min);
                            setShowTimerMenu(false);
                          }}
                          className="w-full text-left px-3 py-2 text-xs rounded-xl hover:bg-white/10"
                        >
                          {min} minutos
                        </button>
                      ))}
                      {sleepTimerSec !== null && (
                        <button
                          type="button"
                          onClick={() => {
                            setSleepTimerMinutes(null);
                            setShowTimerMenu(false);
                          }}
                          className="w-full text-left px-3 py-2 text-xs text-red-400 rounded-xl hover:bg-white/10"
                        >
                          Desactivar timer
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={isDownloadingOffline}
                  onClick={() => void toggleSongOffline(currentSong)}
                  className={`px-2.5 py-1.5 rounded-full flex items-center gap-1.5 whitespace-nowrap transition disabled:opacity-60 ${
                    isOfflineSaved
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                      : 'glass-btn hover:bg-white/20'
                  }`}
                >
                  {isDownloadingOffline ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : isOfflineSaved ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  {isDownloadingOffline ? 'Bajando' : isOfflineSaved ? 'Offline' : 'Offline'}
                </button>

                <button
                  type="button"
                  onClick={() => setWallpaperDialogOpen(true)}
                  className="px-2.5 py-1.5 rounded-full glass-btn hover:bg-white/20 flex items-center gap-1.5 whitespace-nowrap"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  Fondo
                </button>

                <button
                  type="button"
                  onClick={stopPlayback}
                  aria-label="Detener reproducción"
                  title="Detener por completo"
                  className="px-2.5 py-1.5 rounded-full bg-[#FA2D48]/20 border border-[#FA2D48]/45 text-white hover:bg-[#FA2D48]/35 flex items-center gap-1.5 whitespace-nowrap transition"
                >
                  <Square className="w-3 h-3 fill-current" />
                  Detener
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Right / Auxiliary Panel: Synchronized Lyrics */}
        {(nowPlayingMode === 'lyrics' || nowPlayingMode === 'cover') && (
          <div
            className={`w-full lg:flex-1 h-full max-h-[72vh] flex flex-col rounded-3xl bg-black/30 backdrop-blur-md border border-white/12 p-5 sm:p-6 ${
              nowPlayingMode === 'cover' ? 'hidden lg:flex' : 'flex'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
              <div className="flex items-center gap-2">
                <AudioWaveform className="w-4 h-4 text-white/75" />
                <span className="text-sm font-semibold">Letras Sincronizadas</span>
              </div>
              <div className="flex items-center gap-2">
                {renderLyricsFontSelect()}
                <button
                  type="button"
                  onClick={() => updateSettings({ lyricsRomanization: !settings.lyricsRomanization })}
                  className={`px-2.5 py-1.5 rounded-lg text-xs transition ${
                    settings.lyricsRomanization
                      ? 'bg-white text-black font-semibold'
                      : 'glass-btn text-white/85'
                  }`}
                >
                  Phonetics
                </button>
                <button
                  type="button"
                  onClick={copyLyrics}
                  aria-label="Copiar letras"
                  className="p-2 rounded-lg glass-btn hover:bg-white/20"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div ref={lyricsContainerRef} className="flex-1 overflow-y-auto py-6 space-y-5 pr-2">
              {renderLyricLines(false)}
            </div>
          </div>
        )}

        {/* Queue Mode Panel */}
        {nowPlayingMode === 'queue' && (
          <div className="w-full lg:flex-1 h-full max-h-[72vh] flex flex-col rounded-3xl bg-black/35 backdrop-blur-md border border-white/12 p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-2.5 pb-5">
              <button
                type="button"
                onClick={toggleShuffle}
                className={`h-11 px-4 rounded-xl text-xs font-semibold flex items-center gap-2 transition ${
                  shuffle ? 'bg-[#FA2D48] text-white' : 'glass-btn text-white hover:bg-white/20'
                }`}
              >
                <Shuffle className="w-4 h-4" />
                Shuffle
              </button>
              <button
                type="button"
                onClick={cycleRepeat}
                className={`h-11 px-4 rounded-xl text-xs font-semibold flex items-center gap-2 transition ${
                  repeat !== 'off' ? 'bg-[#FA2D48] text-white' : 'glass-btn text-white hover:bg-white/20'
                }`}
              >
                {repeat === 'one' ? <Repeat1 className="w-4 h-4" /> : <Repeat className="w-4 h-4" />}
                Repeat: {repeat}
              </button>
              <button
                type="button"
                onClick={() => startRadioFromSong(currentSong)}
                className="h-11 px-4 rounded-xl text-xs font-semibold glass-btn text-white hover:bg-white/20 flex items-center gap-2 transition"
              >
                <Radio className="w-4 h-4" />
                Radio
              </button>
              <button
                type="button"
                onClick={clearQueue}
                className="h-11 px-4 rounded-xl text-xs font-semibold glass-btn text-white/85 hover:bg-white/20 ml-auto"
              >
                Limpiar
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 pb-2.5 border-b border-white/12">
              <div className="flex items-center gap-2">
                <ListMusic className="w-4 h-4 text-white/75" />
                <span className="text-sm font-semibold">A continuación</span>
              </div>
              <span className="text-xs text-white/65 tabular-nums">
                {joinByBullet(`${queue.length} canciones`, formatTime(totalQueueSec))}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto pt-2 space-y-1">
              {queue.map((item, idx) => {
                const isCurrent = idx === queueIndex;
                return (
                  <div
                    key={`${item.id}-${idx}`}
                    className={`flex items-center gap-3 px-2.5 py-2 rounded-xl transition ${
                      isCurrent ? 'bg-white/15' : 'hover:bg-white/8'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => playSong(item, queue)}
                      className="flex items-center gap-3 flex-1 min-w-0 text-left"
                    >
                      <ArtworkImage src={item.artworkUrl} alt={item.title} className="w-10 h-10 rounded-lg shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className={`text-sm font-medium truncate ${isCurrent ? 'text-[#FA2D48]' : 'text-white'}`}>
                          {item.title}
                        </p>
                        <p className="text-xs text-white/60 truncate">
                          {joinByBullet(item.artist, `${Math.round(item.beatGrid.bpm)} BPM`, formatTime(item.durationSec))}
                        </p>
                      </div>
                    </button>

                    {!isCurrent && (
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => idx > 0 && moveQueueItem(idx, idx - 1)}
                          aria-label="Subir en la cola"
                          className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => idx < queue.length - 1 && moveQueueItem(idx, idx + 1)}
                          aria-label="Bajar en la cola"
                          className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeFromQueue(idx)}
                          aria-label="Quitar de la cola"
                          className="p-1.5 rounded-lg text-white/60 hover:text-red-400 hover:bg-white/10"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
