import { EQProfile, Song, SynthPatch } from '../types/music';
import { apiUrl } from '../lib/api-url';
import { EQ_FREQUENCIES } from '../utils/eqPresets';
import { midiToFreq } from '../utils/format';

export interface DspConfig {
  eqEnabled: boolean;
  eqProfile: EQProfile;
  spatialEnabled: boolean;
  bitPerfect: boolean;
  backgroundSafeAudio: boolean;
  volume: number;
  playbackRate: number;
}

export interface MediaSessionActions {
  onPlay: () => void;
  onPause: () => void;
  onStop?: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (sec: number) => void;
}

type ActivePipeline = 'hw' | 'dsp' | 'yt';
type ResolveStatus = 'ready' | 'yt-fallback' | 'failed';

interface ResolvedTrackEntry {
  status: ResolveStatus;
  streamUrl: string | null;
  resolvedVideoId?: string;
  resolvedAt: number;
}

interface PreloadedBlobEntry {
  blobUrl: string;
  streamUrl: string;
  sizeBytes: number;
  createdAt: number;
}

interface YTPlayerOptions {
  host?: string;
  width?: string | number;
  height?: string | number;
  videoId?: string;
  playerVars?: Record<string, string | number>;
  events?: {
    onReady?: () => void;
    onStateChange?: (event: { data: number }) => void;
    onError?: (event: { data: number }) => void;
  };
}

interface YTPlayer {
  loadVideoById(opts: { videoId: string; startSeconds?: number } | string): void;
  playVideo(): void;
  pauseVideo(): void;
  stopVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  setVolume(volume: number): void;
  unMute(): void;
  setPlaybackRate(suggestedRate: number): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  getIframe?(): HTMLIFrameElement | null;
  destroy(): void;
}

interface YTNamespace {
  Player: new (element: HTMLElement | string, options: YTPlayerOptions) => YTPlayer;
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const RESOLVE_CACHE_TTL_MS = 18 * 60 * 1000;
const FAILED_RESOLVE_TTL_MS = 25 * 1000;
const RESOLVE_TIMEOUT_MS = 9000;
const STREAM_LOAD_TIMEOUT_MS = 9000;
const YT_STALL_TIMEOUT_MS = 4500;
const MAX_BLOB_CACHE_ENTRIES = 3;
const MAX_BLOB_CACHE_BYTES = 36 * 1024 * 1024;
const MAX_BLOB_PREFETCH_AHEAD = 2;

let ytApiPromise: Promise<YTNamespace> | null = null;

function detectIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
}

function detectMobileDevice(): boolean {
  if (detectIosDevice()) return true;
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua)) return true;
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches &&
    navigator.maxTouchPoints > 0
  ) {
    return true;
  }
  return false;
}

function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 1;
  return Math.max(0, Math.min(1, val));
}

function isValidYouTubeVideoId(id?: string): id is string {
  return Boolean(id && /^[a-zA-Z0-9_-]{11}$/.test(id));
}

function getTrackCacheKey(song: Song): string {
  return song.videoId || song.id;
}

function createSilentKeepAliveWavUrl(): string | null {
  if (typeof Blob === 'undefined' || typeof URL === 'undefined') return null;
  try {
    const sampleRate = 8000;
    const numSamples = 4000; // 0.5s silent mono 8-bit PCM
    const buffer = new ArrayBuffer(44 + numSamples);
    const view = new DataView(buffer);
    const writeStr = (offset: number, s: string) => {
      for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + numSamples, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate, true);
    view.setUint16(32, 1, true);
    view.setUint16(34, 8, true);
    writeStr(36, 'data');
    view.setUint32(40, numSamples, true);
    new Uint8Array(buffer, 44).fill(128);
    return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
  } catch {
    return null;
  }
}

function clampYtPlaybackRate(rate: number): number {
  if (!Number.isFinite(rate) || Math.abs(rate - 1.0) <= 0.1) return 1;
  const supported = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  let best = 1;
  let bestDiff = Infinity;
  for (const r of supported) {
    const d = Math.abs(rate - r);
    if (d < bestDiff) {
      bestDiff = d;
      best = r;
    }
  }
  return best;
}

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('YouTube IFrame API unavailable outside browser'));
  }
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<YTNamespace>((resolve, reject) => {
    let settled = false;
    const timeout = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        ytApiPromise = null;
        reject(new Error('YouTube IFrame API load timeout'));
      }
    }, 9000);

    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevReady?.();
      if (!settled && window.YT?.Player) {
        settled = true;
        window.clearTimeout(timeout);
        resolve(window.YT);
      }
    };

    const existing = document.querySelector<HTMLScriptElement>('script[src*="youtube.com/iframe_api"]');
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timeout);
          ytApiPromise = null;
          reject(new Error('Failed to load YouTube IFrame API'));
        }
      };
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

export function buildSongResolveUrl(song: Song): string | null {
  const id = song.videoId || song.id;
  if (!id) return null;
  const params = new URLSearchParams({ id });
  if (song.title) params.set('title', song.title);
  if (song.artist) params.set('artist', song.artist);
  if (song.durationSec) params.set('duration', String(Math.max(0, Math.round(song.durationSec))));
  return apiUrl(`/api/resolve?${params.toString()}`);
}

export function buildSongStreamUrl(song: Song, resolvedIdOverride?: string): string | null {
  if (song.localObjectUrl) return song.localObjectUrl;
  if (song.streamUrl) return song.streamUrl;
  const id = resolvedIdOverride || song.videoId;
  if (!id) return null;
  const params = new URLSearchParams({ id });
  if (song.title) params.set('title', song.title);
  if (song.artist) params.set('artist', song.artist);
  if (song.durationSec) params.set('duration', String(Math.max(0, Math.round(song.durationSec))));
  return apiUrl(`/api/stream?${params.toString()}`);
}

/**
 * Single-Element Background-Proof Audio Engine.
 *
 * Architecture guarantees for mobile background playback:
 * 1. Uses ONE persistent HTML5 <audio> element (`this.audioEl`) for the entire app lifetime.
 *    Never instantiates a new Audio() on track changes, preserving OS/Safari/Chrome audio focus.
 * 2. Pre-resolves the next 2 tracks in queue via `/api/resolve?id=...` before `ended`.
 *    Inside `ended`, switches `this.audioEl.src` synchronously to `/api/stream?id=...` and calls `.play()` with zero await/fetch.
 * 3. True direct AudioContext bypass when EQ/Spatial is off or `backgroundSafeAudio` is enabled
 *    (never calls `createMediaElementSource` unless DSP is actively turned on).
 * 4. Full `navigator.mediaSession` metadata/actions/positionState + `navigator.audioSession.type = 'playback'`.
 * 5. Double-fire `ended` guard, full timer/listener cleanup, and instant fallback/skip on 403/502/timeout.
 */
export class ConvxAudioEngine {
  // Single persistent HTML5 <audio> element across the entire app
  private readonly audioEl: HTMLAudioElement;
  private readonly audioEventsAbort = new AbortController();

  // Optional WebAudio DSP graph (only wired when EQ/Spatial is actively enabled)
  private ctx: AudioContext | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private inputBus: GainNode | null = null;
  private preampNode: GainNode | null = null;
  private eqNodes: BiquadFilterNode[] = [];
  private spatialDryGain: GainNode | null = null;
  private spatialWetGain: GainNode | null = null;
  private splitter: ChannelSplitterNode | null = null;
  private merger: ChannelMergerNode | null = null;
  private crossfeedDelayL: DelayNode | null = null;
  private crossfeedDelayR: DelayNode | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;

  // Fallback headless YouTube IFrame player (used only if Render/backend returns 403/502/timeout/ready:false)
  private ytHostContainer: HTMLDivElement | null = null;
  private ytPlayer: YTPlayer | null = null;
  private ytPlayerReady = false;
  private ytPendingPlay: { videoId: string; startSec: number; token: number } | null = null;
  private ytAutoResumeCount = 0;
  private ytAutoResumeTimer: number | null = null;
  private ytKeepAliveUrl: string | null = null;
  private keepAliveActive = false;
  private ytCurrentVideoId: string | null = null;
  private ytTriedVideoIds = new Set<string>();
  private ytAlternativesCache = new Map<string, string[]>();
  private ytStallTimer: number | null = null;
  private ytRecoveryInFlight = false;
  private ytHasStartedCurrentVideo = false;

  // Queue & resolution cache (next upcoming songs pre-resolved & blob-buffered before `ended`)
  private upcomingSongs: Song[] = [];
  private resolvedCache = new Map<string, ResolvedTrackEntry>();
  private inFlightResolves = new Map<string, Promise<ResolvedTrackEntry>>();
  private preloadedBlobCache = new Map<string, PreloadedBlobEntry>();
  private inFlightBlobPrefetches = new Map<string, Promise<void>>();
  private pendingRevokeBlobUrls = new Set<string>();
  private blobPrefetchQueueRunning = false;
  private resolveAbortControllers = new Set<AbortController>();
  private brandedArtCache = new Map<string, string>();
  private brandBadgeImgPromise: Promise<HTMLImageElement | null> | null = null;

  // Playback state & guards
  private readonly isIosDevice = detectIosDevice();
  private readonly isMobileDevice = detectMobileDevice();
  private activePipeline: ActivePipeline = 'hw';
  private playToken = 0;
  private handledEndedToken = -1;
  private fallbackAttemptedToken = -1;
  private isAdvancing = false;
  private isUserPausing = false;
  private isInternalAudioTransition = false;
  private internalTransitionUntilMs = 0;
  private lastPositionSyncAt = 0;
  private streamLoadTimer: number | null = null;
  private preloadDeferTimer: number | null = null;
  private pendingSeekHandler: (() => void) | null = null;
  private visibilityTimers: number[] = [];
  private currentTrackBuffered = false;
  private consecutiveBackgroundSkips = 0;

  private currentSong: Song | null = null;
  private isPlaying = false;
  private isBuffering = false;
  private positionSec = 0;
  private lastTickMs = 0;
  private stepTimer: number | null = null;
  private stepIndex = 0;

  private worker: Worker | null = null;
  private workerUrl: string | null = null;
  private fallbackInterval: number | null = null;

  private dsp: DspConfig;
  private onTimeUpdate?: (sec: number, durationSec?: number) => void;
  private onTrackEnded?: () => void;
  private onAutoAdvanced?: (nextSong: Song) => void;
  private onPlayStateChange?: (playing: boolean) => void;
  private onBufferingChange?: (buffering: boolean) => void;
  private onError?: (msg: string) => void;
  private mediaActions?: MediaSessionActions;

  constructor(
    initialDsp: DspConfig,
    callbacks?: {
      onTimeUpdate?: (sec: number, durationSec?: number) => void;
      onTrackEnded?: () => void;
      onAutoAdvanced?: (nextSong: Song) => void;
      onPlayStateChange?: (playing: boolean) => void;
      onBufferingChange?: (buffering: boolean) => void;
      onError?: (msg: string) => void;
      mediaActions?: MediaSessionActions;
    },
  ) {
    this.dsp = initialDsp;
    this.onTimeUpdate = callbacks?.onTimeUpdate;
    this.onTrackEnded = callbacks?.onTrackEnded;
    this.onAutoAdvanced = callbacks?.onAutoAdvanced;
    this.onPlayStateChange = callbacks?.onPlayStateChange;
    this.onBufferingChange = callbacks?.onBufferingChange;
    this.onError = callbacks?.onError;
    this.mediaActions = callbacks?.mediaActions;

    // Create ONE single persistent DOM-attached <audio> element for the entire app
    // Attaching to document.body prevents Android Chrome & iOS Safari from aggressively suspending detached Audio()
    this.audioEl = typeof document !== 'undefined' ? document.createElement('audio') : new Audio();
    this.audioEl.preload = 'auto';
    this.audioEl.controls = false;
    if (!this.isMobileDevice) {
      this.audioEl.crossOrigin = 'anonymous';
    }
    this.audioEl.setAttribute('playsinline', '');
    this.audioEl.setAttribute('webkit-playsinline', '');
    this.audioEl.setAttribute('x-webkit-airplay', 'allow');
    this.audioEl.setAttribute('aria-hidden', 'true');
    this.audioEl.style.cssText =
      'position:fixed;left:-9999px;top:0;width:0;height:0;opacity:0;pointer-events:none;';
    if (typeof document !== 'undefined' && document.body) {
      document.body.appendChild(this.audioEl);
    }

    this.attachSingleAudioListeners();
    this.ensureAudioSessionPlayback();
    this.initWorkerClock();
    this.registerVisibilityListener();
    this.registerMediaSessionHandlers();
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      loadYouTubeIframeApi().catch(() => {});
    }
  }

  private ensureAudioSessionPlayback(): void {
    if (typeof navigator === 'undefined') return;
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (nav.audioSession) {
      try {
        if (nav.audioSession.type !== 'playback') {
          nav.audioSession.type = 'playback';
        }
      } catch {
        // unsupported on this browser
      }
    }
  }

  private shouldUseDirectBypass(): boolean {
    if (this.isMobileDevice || this.dsp.backgroundSafeAudio || this.dsp.bitPerfect) return true;
    return !this.dsp.eqEnabled && !this.dsp.spatialEnabled;
  }

  private attachSingleAudioListeners(): void {
    const signal = this.audioEventsAbort.signal;

    this.audioEl.addEventListener(
      'timeupdate',
      () => {
        if (this.keepAliveActive || this.activePipeline === 'yt' || !this.currentSong) return;
        this.positionSec = this.audioEl.currentTime || 0;
        const dur =
          Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0
            ? this.audioEl.duration
            : undefined;
        this.onTimeUpdate?.(this.positionSec, dur);
        this.syncMediaPositionState(dur ?? this.currentSong.durationSec);

        // Seamless pre-end handoff ONLY when the next candidate already has a local/pre-buffered Blob URL in RAM,
        // avoiding iOS AVPlayer tearing down the audio session at EOF (0.55s margin catches throttled background ticks).
        if (
          this.isPlaying &&
          !this.isUserPausing &&
          !this.isAdvancing &&
          this.handledEndedToken !== this.playToken &&
          dur !== undefined &&
          dur > 15 &&
          this.positionSec >= dur - 0.55 &&
          this.hasInstantPrebufferedNextSong()
        ) {
          this.handleAudioEnded();
        }
      },
      { signal },
    );

    this.audioEl.addEventListener(
      'loadedmetadata',
      () => {
        if (this.keepAliveActive || this.activePipeline === 'yt' || !this.currentSong) return;
        const dur =
          Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0
            ? this.audioEl.duration
            : this.currentSong.durationSec;
        this.syncMediaPositionState(dur, true);
      },
      { signal },
    );

    this.audioEl.addEventListener(
      'durationchange',
      () => {
        if (this.keepAliveActive || this.activePipeline === 'yt' || !this.currentSong) return;
        const dur =
          Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0
            ? this.audioEl.duration
            : this.currentSong.durationSec;
        this.onTimeUpdate?.(this.positionSec, dur);
        this.syncMediaPositionState(dur, true);
      },
      { signal },
    );

    this.audioEl.addEventListener(
      'seeked',
      () => {
        if (this.keepAliveActive || this.activePipeline === 'yt' || !this.currentSong) return;
        this.positionSec = this.audioEl.currentTime || 0;
        const dur =
          Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0
            ? this.audioEl.duration
            : this.currentSong.durationSec;
        this.onTimeUpdate?.(this.positionSec, dur);
        this.syncMediaPositionState(dur, true);
      },
      { signal },
    );

    this.audioEl.addEventListener(
      'ratechange',
      () => {
        if (this.keepAliveActive || this.activePipeline === 'yt' || !this.currentSong) return;
        const dur =
          Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0
            ? this.audioEl.duration
            : this.currentSong.durationSec;
        this.syncMediaPositionState(dur, true);
      },
      { signal },
    );

    this.audioEl.addEventListener(
      'play',
      () => {
        if (this.keepAliveActive || this.activePipeline === 'yt' || !this.currentSong) return;
        this.internalTransitionUntilMs = 0;
        this.isPlaying = true;
        this.isUserPausing = false;
        const dur =
          Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0
            ? this.audioEl.duration
            : this.currentSong.durationSec;
        this.startClock();
        this.updateMediaSessionMetadata(this.currentSong, true);
        this.syncMediaPositionState(dur, true);
        this.onPlayStateChange?.(true);
      },
      { signal },
    );

    this.audioEl.addEventListener(
      'pause',
      () => {
        if (
          this.isInternalAudioTransition ||
          Date.now() < this.internalTransitionUntilMs ||
          this.keepAliveActive ||
          this.activePipeline === 'yt' ||
          !this.currentSong ||
          this.audioEl.ended
        ) {
          return;
        }
        this.isPlaying = false;
        const dur =
          Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0
            ? this.audioEl.duration
            : this.currentSong.durationSec;
        this.updateMediaSessionMetadata(this.currentSong, false);
        this.syncMediaPositionState(dur, true);
        this.onPlayStateChange?.(false);
      },
      { signal },
    );

    this.audioEl.addEventListener(
      'waiting',
      () => {
        if (this.keepAliveActive || this.activePipeline === 'yt') return;
        this.setBuffering(true);
      },
      { signal },
    );

    this.audioEl.addEventListener(
      'playing',
      () => {
        if (this.keepAliveActive || this.activePipeline === 'yt') return;
        this.internalTransitionUntilMs = 0;
        this.clearStreamLoadTimer();
        this.setBuffering(false);
        this.currentTrackBuffered = true;
        this.consecutiveBackgroundSkips = 0;
        this.ensureAudioSessionPlayback();
        this.scheduleUpcomingPreload(250);
        if (this.currentSong) {
          const dur =
            Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0
              ? this.audioEl.duration
              : this.currentSong.durationSec;
          this.syncMediaPositionState(dur, true);
        }
      },
      { signal },
    );

    this.audioEl.addEventListener(
      'loadeddata',
      () => {
        if (this.keepAliveActive || this.activePipeline === 'yt') return;
        this.clearStreamLoadTimer();
        this.setBuffering(false);
        this.currentTrackBuffered = true;
        this.scheduleUpcomingPreload(250);
      },
      { signal },
    );

    this.audioEl.addEventListener(
      'canplay',
      () => {
        if (this.keepAliveActive || this.activePipeline === 'yt') return;
        this.clearStreamLoadTimer();
        this.setBuffering(false);
        this.currentTrackBuffered = true;
        this.scheduleUpcomingPreload(250);
      },
      { signal },
    );

    this.audioEl.addEventListener(
      'stalled',
      () => {
        if (this.keepAliveActive || this.activePipeline === 'yt') return;
        if (
          this.isPlaying &&
          !this.isUserPausing &&
          this.audioEl.readyState < 2 &&
          this.currentSong &&
          this.streamLoadTimer === null
        ) {
          this.setBuffering(true);
          this.startStreamLoadWatchdog(this.currentSong, this.playToken);
        }
      },
      { signal },
    );

    this.audioEl.addEventListener(
      'error',
      () => {
        if (this.keepAliveActive || this.activePipeline === 'yt') return;
        this.clearStreamLoadTimer();
        this.setBuffering(false);
        if (!this.isPlaying || !this.currentSong) return;
        const song = this.currentSong;
        const token = this.playToken;
        this.markTrackFailed(song);
        this.handleStreamFailure(song, token);
      },
      { signal },
    );

    this.audioEl.addEventListener(
      'ended',
      () => {
        if (this.keepAliveActive || this.activePipeline === 'yt') return;
        this.handleAudioEnded();
      },
      { signal },
    );
  }

  private setBuffering(next: boolean): void {
    if (this.isBuffering === next) return;
    this.isBuffering = next;
    this.onBufferingChange?.(next);
  }

  private clearStreamLoadTimer(): void {
    if (this.streamLoadTimer !== null) {
      window.clearTimeout(this.streamLoadTimer);
      this.streamLoadTimer = null;
    }
  }

  private clearYtStallTimer(): void {
    if (this.ytStallTimer !== null) {
      window.clearTimeout(this.ytStallTimer);
      this.ytStallTimer = null;
    }
  }

  private clearPendingSeekHandler(): void {
    if (this.pendingSeekHandler) {
      this.audioEl.removeEventListener('loadedmetadata', this.pendingSeekHandler);
      this.pendingSeekHandler = null;
    }
  }

  private clearTrackTimers(): void {
    this.clearStreamLoadTimer();
    this.clearYtStallTimer();
    this.clearPendingSeekHandler();
    this.stopSynthTimer();
    if (this.preloadDeferTimer !== null) {
      window.clearTimeout(this.preloadDeferTimer);
      this.preloadDeferTimer = null;
    }
    if (this.ytAutoResumeTimer !== null) {
      window.clearTimeout(this.ytAutoResumeTimer);
      this.ytAutoResumeTimer = null;
    }
    for (const id of this.visibilityTimers) {
      window.clearTimeout(id);
    }
    this.visibilityTimers = [];
  }

  private startStreamLoadWatchdog(song: Song, token: number): void {
    this.clearStreamLoadTimer();
    if (song.localObjectUrl) return;
    this.streamLoadTimer = window.setTimeout(() => {
      this.streamLoadTimer = null;
      if (!this.isPlaying || token !== this.playToken || this.activePipeline === 'yt') return;
      if (this.audioEl.readyState < 2) {
        this.markTrackFailed(song);
        this.handleStreamFailure(song, token);
      }
    }, STREAM_LOAD_TIMEOUT_MS);
  }

  private markTrackFailed(song: Song, resolvedVideoId?: string): void {
    const key = getTrackCacheKey(song);
    const prev = this.resolvedCache.get(key);
    this.resolvedCache.set(key, {
      status: 'failed',
      streamUrl: null,
      resolvedVideoId: resolvedVideoId || prev?.resolvedVideoId || (isValidYouTubeVideoId(song.videoId) ? song.videoId : undefined),
      resolvedAt: Date.now(),
    });
  }

  private handleStreamFailure(song: Song, token: number): void {
    if (token !== this.playToken || !this.isPlaying) return;
    if (this.fallbackAttemptedToken === token || this.activePipeline === 'yt') return;
    this.fallbackAttemptedToken = token;

    // Never start YouTube IFrame when hidden/locked (mobile OS blocks IFrame in background).
    // Instead advance synchronously on the single <audio> element while keeping background session alive.
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      if (this.upcomingSongs.length > 0 && this.handledEndedToken !== this.playToken) {
        this.handleAudioEnded();
        return;
      }
      this.advancePastFailedTrack(song);
      return;
    }

    const cached = this.resolvedCache.get(getTrackCacheKey(song));
    const ytVid = cached?.resolvedVideoId || (isValidYouTubeVideoId(song.videoId) ? song.videoId : undefined);
    if (ytVid) {
      void this.playWithYouTubePlayer(song, this.positionSec, token, ytVid);
      return;
    }
    this.advancePastFailedTrack(song);
  }

  private advancePastFailedTrack(song: Song): void {
    if (this.handledEndedToken === this.playToken) return;
    this.handledEndedToken = this.playToken;
    this.isPlaying = false;
    this.setBuffering(false);
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      this.consecutiveBackgroundSkips += 1;
      if (this.consecutiveBackgroundSkips >= 5) {
        this.onPlayStateChange?.(false);
        return;
      }
    }
    this.onError?.(`No se pudo reproducir "${song.title}". Saltando a la siguiente…`);
    this.onTrackEnded?.();
  }

  private initWorkerClock(): void {
    if (typeof Worker !== 'undefined') {
      try {
        const code = `
          let timer = null;
          self.onmessage = function(e) {
            if (e.data === 'start' && !timer) {
              timer = setInterval(function() { self.postMessage('tick'); }, 350);
            } else if (e.data === 'stop' && timer) {
              clearInterval(timer);
              timer = null;
            }
          };
        `;
        const blob = new Blob([code], { type: 'application/javascript' });
        this.workerUrl = URL.createObjectURL(blob);
        this.worker = new Worker(this.workerUrl);
        this.worker.onmessage = () => this.onBackgroundTick();
        return;
      } catch {
        // fallback below
      }
    }
    this.fallbackInterval = window.setInterval(() => this.onBackgroundTick(), 400);
  }

  private startClock(): void {
    this.worker?.postMessage('start');
  }

  private stopClock(): void {
    this.worker?.postMessage('stop');
  }

  private handleVisibilityChange = (): void => {
    if (!this.isPlaying) return;
    this.ensureAudioSessionPlayback();

    const isHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';

    if (this.activePipeline === 'yt') {
      const ensureYtPlaying = () => {
        if (!this.isPlaying || this.isUserPausing || this.activePipeline !== 'yt') return;
        if (this.ytPlayerReady && this.ytPlayer) {
          try {
            const st = this.ytPlayer.getPlayerState?.();
            if (st === 0) {
              this.handleYtFinished();
            } else if (st === 2 || st === 5) {
              this.ytPlayer.playVideo();
            }
          } catch {
            // ignore
          }
        }
      };
      ensureYtPlaying();
      this.visibilityTimers.push(window.setTimeout(ensureYtPlaying, 160));
      this.visibilityTimers.push(
        window.setTimeout(() => {
          ensureYtPlaying();
          if (
            isHidden &&
            this.isMobileDevice &&
            this.isPlaying &&
            !this.isUserPausing &&
            this.activePipeline === 'yt' &&
            this.ytPlayerReady &&
            this.ytPlayer
          ) {
            try {
              const st = this.ytPlayer.getPlayerState?.();
              if (st !== 1 && st !== 3 && this.hasPlayableOrUnresolvedUpcoming()) {
                this.stopYouTubePlayer(false);
                this.handleAudioEnded();
              }
            } catch {
              // ignore
            }
          }
        }, 720),
      );
      return;
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    // Do NOT pause or prod native <audio> on background transition — let iOS AVPlayer continue smoothly
    if (isHidden) {
      return;
    }

    if (!this.keepAliveActive && this.audioEl.src) {
      if (this.audioEl.ended) {
        this.handleAudioEnded();
        return;
      }
      this.positionSec = this.audioEl.currentTime || this.positionSec;
      const dur =
        Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0
          ? this.audioEl.duration
          : undefined;
      this.onTimeUpdate?.(this.positionSec, dur);
      if (this.audioEl.paused && !this.isUserPausing) {
        this.audioEl.play().catch(() => {});
      }
    }
  };

  private registerVisibilityListener(): void {
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  private registerMediaSessionHandlers(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const trySet = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // unsupported action on this platform
      }
    };

    trySet('play', () => this.mediaActions?.onPlay());
    trySet('pause', () => this.mediaActions?.onPause());
    trySet('stop', () => {
      if (this.mediaActions?.onStop) {
        this.mediaActions.onStop();
      } else {
        void this.stop();
      }
    });
    trySet('nexttrack', () => this.mediaActions?.onNext());
    trySet('previoustrack', () => this.mediaActions?.onPrev());
    trySet('seekto', (details) => {
      if (typeof details.seekTime === 'number') {
        this.mediaActions?.onSeek(details.seekTime);
      }
    });
    trySet('seekbackward', (details) => {
      const offset = details.seekOffset || 10;
      this.mediaActions?.onSeek(Math.max(0, this.positionSec - offset));
    });
    trySet('seekforward', (details) => {
      const offset = details.seekOffset || 10;
      const dur = this.currentSong?.durationSec || this.positionSec + offset;
      this.mediaActions?.onSeek(Math.min(dur, this.positionSec + offset));
    });
  }

  private loadHtmlImage(src: string, useCors: boolean): Promise<HTMLImageElement | null> {
    if (typeof Image === 'undefined') return Promise.resolve(null);
    return new Promise((resolve) => {
      const img = new Image();
      if (useCors) {
        img.crossOrigin = 'anonymous';
      }
      const timer = window.setTimeout(() => {
        img.onload = null;
        img.onerror = null;
        resolve(null);
      }, 4500);
      img.onload = () => {
        window.clearTimeout(timer);
        resolve(img);
      };
      img.onerror = () => {
        window.clearTimeout(timer);
        resolve(null);
      };
      img.src = src;
    });
  }

  private getBrandBadgeImage(): Promise<HTMLImageElement | null> {
    if (!this.brandBadgeImgPromise) {
      const iconHref =
        typeof window !== 'undefined'
          ? new URL('/pwa-192x192.png', window.location.origin).href
          : '/pwa-192x192.png';
      this.brandBadgeImgPromise = this.loadHtmlImage(iconHref, false);
    }
    return this.brandBadgeImgPromise;
  }

  private async generateBrandedMediaArtworkUrl(song: Song): Promise<string | null> {
    if (typeof document === 'undefined' || typeof window === 'undefined') return null;
    const cacheKey = song.artworkUrl || '__default_ngaf__';
    const existing = this.brandedArtCache.get(cacheKey);
    if (existing) return existing;

    const badgeImgPromise = this.getBrandBadgeImage();
    let coverImg: HTMLImageElement | null = null;

    if (song.artworkUrl) {
      let resolvedUrl = song.artworkUrl;
      try {
        resolvedUrl = new URL(song.artworkUrl, window.location.origin).href;
      } catch {
        resolvedUrl = song.artworkUrl;
      }
      const isSameOriginOrLocal =
        resolvedUrl.startsWith(window.location.origin) ||
        resolvedUrl.startsWith('blob:') ||
        resolvedUrl.startsWith('data:');

      coverImg = await this.loadHtmlImage(resolvedUrl, !isSameOriginOrLocal);
      if (!coverImg && /^https:\/\//i.test(resolvedUrl) && !isSameOriginOrLocal) {
        coverImg = await this.loadHtmlImage(
          apiUrl(`/api/artwork?url=${encodeURIComponent(resolvedUrl)}`),
          false,
        );
      }
    }

    const badgeImg = await badgeImgPromise;
    const sizePx = 256;
    const canvas = document.createElement('canvas');
    canvas.width = sizePx;
    canvas.height = sizePx;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // 1. Background / Center-cropped track cover
    if (coverImg && coverImg.naturalWidth > 0 && coverImg.naturalHeight > 0) {
      const sw = coverImg.naturalWidth;
      const sh = coverImg.naturalHeight;
      const scale = Math.max(sizePx / sw, sizePx / sh);
      const dw = sw * scale;
      const dh = sh * scale;
      ctx.drawImage(coverImg, (sizePx - dw) / 2, (sizePx - dh) / 2, dw, dh);
    } else {
      const grad = ctx.createLinearGradient(0, 0, sizePx, sizePx);
      grad.addColorStop(0, '#18181f');
      grad.addColorStop(0.55, '#111116');
      grad.addColorStop(1, '#2b0b13');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, sizePx, sizePx);
      if (badgeImg) {
        ctx.drawImage(badgeImg, 48, 48, 160, 160);
      }
    }

    // 2. Subtle bottom-right contrast vignette so the app icon stands out clearly
    const shadowGrad = ctx.createRadialGradient(220, 220, 10, 220, 220, 88);
    shadowGrad.addColorStop(0, 'rgba(0,0,0,0.72)');
    shadowGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = shadowGrad;
    ctx.fillRect(128, 128, 128, 128);

    // 3. Draw official app brand corner badge (NGAF logo)
    if (badgeImg && (coverImg || !song.artworkUrl)) {
      const size = 54;
      const x = sizePx - size - 11;
      const y = sizePx - size - 11;
      const r = 12;

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.78)';
      ctx.shadowBlur = 9;
      ctx.shadowOffsetY = 2.5;
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + size, y, x + size, y + size, r);
      ctx.arcTo(x + size, y + size, x, y + size, r);
      ctx.arcTo(x, y + size, x, y, r);
      ctx.arcTo(x, y, x + size, y, r);
      ctx.closePath();
      ctx.fillStyle = '#09090B';
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + size, y, x + size, y + size, r);
      ctx.arcTo(x + size, y + size, x, y + size, r);
      ctx.arcTo(x, y + size, x, y, r);
      ctx.arcTo(x, y, x + size, y, r);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(badgeImg, x + 3, y + 3, size - 6, size - 6);
      ctx.restore();

      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + size, y, x + size, y + size, r);
      ctx.arcTo(x + size, y + size, x, y + size, r);
      ctx.arcTo(x, y + size, x, y, r);
      ctx.arcTo(x, y, x + size, y, r);
      ctx.closePath();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(250, 45, 72, 0.9)';
      ctx.stroke();
    }

    try {
      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      this.brandedArtCache.set(cacheKey, dataUrl);
      if (this.brandedArtCache.size > 50) {
        const oldest = this.brandedArtCache.keys().next().value;
        if (oldest) this.brandedArtCache.delete(oldest);
      }
      return dataUrl;
    } catch {
      return null;
    }
  }

  public updateMediaSessionMetadata(song: Song | null, playing: boolean): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    ms.playbackState = song ? (playing ? 'playing' : 'paused') : 'none';
    if (!song) return;

    const albumLabel = song.album && song.album !== 'NGAF' ? `${song.album} · NGAF` : 'NGAF';
    const artKey = song.artworkUrl || '__default_ngaf__';
    const cachedBranded = this.brandedArtCache.get(artKey);

    let artHref = song.artworkUrl || '/pwa-512x512.png';
    try {
      artHref = new URL(artHref, window.location.origin).href;
    } catch {
      artHref = '/pwa-512x512.png';
    }

    let brandIconHref = '/pwa-192x192.png';
    try {
      brandIconHref = new URL('/pwa-192x192.png', window.location.origin).href;
    } catch {
      brandIconHref = '/pwa-192x192.png';
    }

    const lowerArt = artHref.split('?')[0].toLowerCase();
    const mimeType = lowerArt.endsWith('.png')
      ? 'image/png'
      : lowerArt.endsWith('.webp')
        ? 'image/webp'
        : lowerArt.endsWith('.jpg') || lowerArt.endsWith('.jpeg')
          ? 'image/jpeg'
          : undefined;

    const fallbackArtEntry: MediaImage[] = /^https?:\/\//i.test(artHref)
      ? [
          mimeType
            ? { src: artHref, sizes: '256x256', type: mimeType }
            : { src: artHref, sizes: '256x256' },
        ]
      : [];

    const initialArtwork: MediaImage[] = cachedBranded
      ? [{ src: cachedBranded, sizes: '256x256', type: 'image/jpeg' }, ...fallbackArtEntry]
      : [
          ...(mimeType
            ? [
                { src: artHref, sizes: '192x192', type: mimeType },
                { src: artHref, sizes: '256x256', type: mimeType },
              ]
            : [
                { src: artHref, sizes: '192x192' },
                { src: artHref, sizes: '256x256' },
              ]),
          { src: brandIconHref, sizes: '192x192', type: 'image/png' },
        ];

    try {
      ms.metadata = new MediaMetadata({
        title: song.title,
        artist: song.artist,
        album: albumLabel,
        artwork: initialArtwork,
      });
    } catch {
      // ignore on unsupported browsers
    }

    if (!cachedBranded) {
      const targetSongId = song.id;
      void this.generateBrandedMediaArtworkUrl(song).then((brandedDataUrl) => {
        if (!brandedDataUrl || this.currentSong?.id !== targetSongId) return;
        try {
          ms.metadata = new MediaMetadata({
            title: song.title,
            artist: song.artist,
            album: albumLabel,
            artwork: [{ src: brandedDataUrl, sizes: '256x256', type: 'image/jpeg' }, ...fallbackArtEntry],
          });
          this.syncMediaPositionState(song.durationSec, true);
        } catch {
          // ignore
        }
      });
    }
  }

  private syncMediaPositionState(durationSec: number, force = false): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !this.currentSong) return;
    if (!('setPositionState' in navigator.mediaSession)) return;

    const audioDur =
      Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0 ? this.audioEl.duration : 0;
    const candidateDur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
    const dur = Math.max(audioDur, candidateDur, this.currentSong.durationSec || 0);
    if (!(dur > 0)) return;

    const now = Date.now();
    if (!force && now - this.lastPositionSyncAt < 950) return;
    this.lastPositionSyncAt = now;

    const playbackRate = this.isPlaying
      ? Math.max(0.25, Math.min(4, this.isIosDevice ? 1 : this.dsp.playbackRate || 1))
      : 0;

    try {
      navigator.mediaSession.setPositionState({
        duration: dur,
        playbackRate,
        position: Math.max(0, Math.min(dur, this.positionSec || 0)),
      });
    } catch {
      // ignore invalid position state errors
    }
  }

  /**
   * Lazily initializes WebAudio DSP graph ONLY when EQ/Spatial is actively enabled and
   * direct hardware bypass is NOT requested. Preserves native <audio> bypass on mobile.
   */
  private ensureDspGraph(attachMediaElement: boolean): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();

      ctx.onstatechange = () => {
        if (this.isPlaying && ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
      };

      const inputBus = ctx.createGain();
      const preampNode = ctx.createGain();

      const eqNodes = EQ_FREQUENCIES.map((freq) => {
        const filter = ctx.createBiquadFilter();
        filter.type = 'peaking';
        filter.frequency.value = freq;
        filter.Q.value = 1.41;
        filter.gain.value = 0;
        return filter;
      });

      const spatialDryGain = ctx.createGain();
      const spatialWetGain = ctx.createGain();
      const splitter = ctx.createChannelSplitter(2);
      const merger = ctx.createChannelMerger(2);
      const delayL = ctx.createDelay(0.05);
      const delayR = ctx.createDelay(0.05);
      delayL.delayTime.value = 0.00065;
      delayR.delayTime.value = 0.00095;

      const sideInvL = ctx.createGain();
      sideInvL.gain.value = -0.32;
      const sideInvR = ctx.createGain();
      sideInvR.gain.value = -0.32;

      const masterGain = ctx.createGain();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.78;

      inputBus.connect(preampNode);
      let head: AudioNode = preampNode;
      for (const node of eqNodes) {
        head.connect(node);
        head = node;
      }

      head.connect(spatialDryGain);
      spatialDryGain.connect(masterGain);

      head.connect(splitter);
      splitter.connect(delayL, 0);
      splitter.connect(delayR, 1);
      delayL.connect(sideInvL);
      delayR.connect(sideInvR);
      splitter.connect(merger, 0, 0);
      splitter.connect(merger, 1, 1);
      sideInvR.connect(merger, 0, 0);
      sideInvL.connect(merger, 0, 1);
      merger.connect(spatialWetGain);
      spatialWetGain.connect(masterGain);

      masterGain.connect(analyser);
      analyser.connect(ctx.destination);

      this.ctx = ctx;
      this.inputBus = inputBus;
      this.preampNode = preampNode;
      this.eqNodes = eqNodes;
      this.spatialDryGain = spatialDryGain;
      this.spatialWetGain = spatialWetGain;
      this.splitter = splitter;
      this.merger = merger;
      this.crossfeedDelayL = delayL;
      this.crossfeedDelayR = delayR;
      this.masterGain = masterGain;
      this.analyser = analyser;
    }

    if (attachMediaElement && !this.mediaSource && this.inputBus) {
      this.mediaSource = this.ctx.createMediaElementSource(this.audioEl);
      this.mediaSource.connect(this.inputBus);
    }

    this.applyDsp(this.dsp);
    return this.ctx;
  }

  public applyDsp(next: DspConfig): void {
    this.dsp = next;
    const directBypass = this.shouldUseDirectBypass();

    if (!this.keepAliveActive) {
      // If MediaElementSource is wired, volume is handled by masterGain unless bypassed;
      // when NOT wired (`mediaSource === null`), <audio> runs 100% natively in hardware bypass.
      this.audioEl.volume = this.mediaSource ? 1 : clamp01(next.volume);
      this.audioEl.playbackRate = next.playbackRate;
    }

    // Lazily wire WebAudio DSP only if user turns EQ/Spatial ON without direct bypass
    if (!directBypass && this.activePipeline !== 'yt' && !this.mediaSource && this.currentSong && buildSongStreamUrl(this.currentSong)) {
      const ctx = this.ensureDspGraph(true);
      this.activePipeline = 'dsp';
      if (this.isPlaying && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      this.audioEl.volume = 1;
    }

    if (this.ytPlayer && this.ytPlayerReady && this.activePipeline === 'yt') {
      try {
        this.ytPlayer.setVolume(Math.round(clamp01(next.volume) * 100));
        this.ytPlayer.setPlaybackRate(clampYtPlaybackRate(next.playbackRate));
      } catch {
        // ignore transient YT player state errors
      }
    }

    if (!this.ctx || !this.preampNode || !this.masterGain || !this.spatialDryGain || !this.spatialWetGain) {
      return;
    }

    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(clamp01(next.volume), now, 0.02);

    // Direct unity bypass whenever EQ is turned off or backgroundSafeAudio/bitPerfect is enabled
    if (directBypass || !next.eqEnabled) {
      this.preampNode.gain.setTargetAtTime(1.0, now, 0.02);
      for (const node of this.eqNodes) {
        node.gain.setTargetAtTime(0, now, 0.02);
      }
    } else {
      const preampLinear = Math.pow(10, next.eqProfile.preamp / 20);
      this.preampNode.gain.setTargetAtTime(preampLinear, now, 0.02);
      this.eqNodes.forEach((node, idx) => {
        const band = next.eqProfile.bands[idx] ?? next.eqProfile.bands[next.eqProfile.bands.length - 1];
        if (band) {
          node.frequency.setTargetAtTime(Math.max(20, Math.min(20000, band.frequency)), now, 0.02);
          node.Q.setTargetAtTime(Math.max(0.2, Math.min(12, band.q || 1.41)), now, 0.02);
          node.gain.setTargetAtTime(Math.max(-12, Math.min(12, band.gain)), now, 0.02);
        } else {
          node.gain.setTargetAtTime(0, now, 0.02);
        }
      });
    }

    if (directBypass || !next.spatialEnabled) {
      this.spatialDryGain.gain.setTargetAtTime(1.0, now, 0.03);
      this.spatialWetGain.gain.setTargetAtTime(0.0, now, 0.03);
    } else {
      this.spatialDryGain.gain.setTargetAtTime(0.45, now, 0.03);
      this.spatialWetGain.gain.setTargetAtTime(0.68, now, 0.03);
    }
  }

  private getFreshResolved(song: Song): ResolvedTrackEntry | null {
    const key = getTrackCacheKey(song);
    const entry = this.resolvedCache.get(key);
    if (!entry) return null;
    const ttlMs =
      entry.status === 'failed' || entry.status === 'yt-fallback'
        ? FAILED_RESOLVE_TTL_MS
        : RESOLVE_CACHE_TTL_MS;
    if (Date.now() - entry.resolvedAt > ttlMs) {
      this.resolvedCache.delete(key);
      return null;
    }
    return entry;
  }

  private resolveTrackInBackground(song: Song): Promise<ResolvedTrackEntry> {
    if (song.localObjectUrl) {
      return Promise.resolve({
        status: 'ready',
        streamUrl: song.localObjectUrl,
        resolvedAt: Date.now(),
      });
    }
    if (song.streamUrl) {
      return Promise.resolve({
        status: 'ready',
        streamUrl: song.streamUrl,
        resolvedAt: Date.now(),
      });
    }

    const existing = this.getFreshResolved(song);
    if (existing && existing.status !== 'failed') {
      return Promise.resolve(existing);
    }

    const key = getTrackCacheKey(song);
    const inflight = this.inFlightResolves.get(key);
    if (inflight) return inflight;

    const resolveUrl = buildSongResolveUrl(song);
    if (!resolveUrl) {
      const fb: ResolvedTrackEntry = {
        status: 'failed',
        streamUrl: null,
        resolvedAt: Date.now(),
      };
      this.resolvedCache.set(key, fb);
      return Promise.resolve(fb);
    }

    const ctrl = new AbortController();
    this.resolveAbortControllers.add(ctrl);
    const timer = window.setTimeout(() => ctrl.abort(), RESOLVE_TIMEOUT_MS);

    const work = (async (): Promise<ResolvedTrackEntry> => {
      try {
        const res = await fetch(resolveUrl, { signal: ctrl.signal });
        if (!res.ok) {
          // Render returned 403 / 502 / 404 / 5xx -> fail cleanly to fallback provider
          const failedEntry: ResolvedTrackEntry = {
            status: 'failed',
            streamUrl: null,
            resolvedVideoId: isValidYouTubeVideoId(song.videoId) ? song.videoId : undefined,
            resolvedAt: Date.now(),
          };
          this.resolvedCache.set(key, failedEntry);
          return failedEntry;
        }

        const data = (await res.json()) as {
          ok?: boolean;
          ready?: boolean;
          streamUrl?: string;
          url?: string;
          videoId?: string;
          resolvedVideoId?: string;
          id?: string;
        };

        const resolvedVid = [data.resolvedVideoId, data.videoId, data.id, song.videoId].find((v) =>
          isValidYouTubeVideoId(v),
        );

        if (data.ready === false || data.ok === false) {
          const ytEntry: ResolvedTrackEntry = {
            status: 'yt-fallback',
            streamUrl: null,
            resolvedVideoId: resolvedVid,
            resolvedAt: Date.now(),
          };
          this.resolvedCache.set(key, ytEntry);
          if (resolvedVid) {
            loadYouTubeIframeApi().catch(() => {});
          }
          return ytEntry;
        }

        const rawUrl = (data.streamUrl || data.url || '').trim();
        const streamUrl = rawUrl
          ? apiUrl(rawUrl)
          : buildSongStreamUrl(song, resolvedVid);

        const readyEntry: ResolvedTrackEntry = {
          status: streamUrl ? 'ready' : 'failed',
          streamUrl,
          resolvedVideoId: resolvedVid,
          resolvedAt: Date.now(),
        };
        this.resolvedCache.set(key, readyEntry);
        if (this.resolvedCache.size > 200) {
          const oldest = this.resolvedCache.keys().next().value;
          if (oldest) this.resolvedCache.delete(oldest);
        }
        return readyEntry;
      } catch {
        // Network error or timeout on /api/resolve
        const failedEntry: ResolvedTrackEntry = {
          status: 'failed',
          streamUrl: null,
          resolvedVideoId: isValidYouTubeVideoId(song.videoId) ? song.videoId : undefined,
          resolvedAt: Date.now(),
        };
        this.resolvedCache.set(key, failedEntry);
        return failedEntry;
      } finally {
        window.clearTimeout(timer);
        this.resolveAbortControllers.delete(ctrl);
        this.inFlightResolves.delete(key);
      }
    })();

    this.inFlightResolves.set(key, work);
    return work;
  }

  private isBlobUrlCurrentlyActive(blobUrl: string): boolean {
    if (!blobUrl) return false;
    return this.audioEl.getAttribute('data-convx-url') === blobUrl || this.audioEl.src === blobUrl;
  }

  private scheduleSafeBlobRevoke(blobUrl: string): void {
    if (!blobUrl || !blobUrl.startsWith('blob:')) return;
    if (this.isBlobUrlCurrentlyActive(blobUrl)) {
      this.pendingRevokeBlobUrls.add(blobUrl);
      return;
    }
    try {
      URL.revokeObjectURL(blobUrl);
    } catch {
      // ignore
    }
  }

  private flushPendingBlobRevokes(): void {
    if (this.pendingRevokeBlobUrls.size === 0) return;
    for (const url of [...this.pendingRevokeBlobUrls]) {
      if (!this.isBlobUrlCurrentlyActive(url)) {
        this.pendingRevokeBlobUrls.delete(url);
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      }
    }
  }

  private evictBlobCacheIfNeeded(): void {
    let totalBytes = 0;
    for (const item of this.preloadedBlobCache.values()) {
      totalBytes += item.sizeBytes;
    }
    for (const [k, entry] of [...this.preloadedBlobCache.entries()]) {
      if (this.preloadedBlobCache.size <= MAX_BLOB_CACHE_ENTRIES && totalBytes <= MAX_BLOB_CACHE_BYTES) {
        break;
      }
      if (this.isBlobUrlCurrentlyActive(entry.blobUrl)) continue;
      this.preloadedBlobCache.delete(k);
      totalBytes -= entry.sizeBytes;
      this.scheduleSafeBlobRevoke(entry.blobUrl);
    }
  }

  private getPreferredPlayableUrl(song: Song, resolvedStreamUrl?: string | null): string | null {
    if (song.localObjectUrl) return song.localObjectUrl;
    if (song.streamUrl) return song.streamUrl;
    const preloaded = this.preloadedBlobCache.get(getTrackCacheKey(song));
    if (preloaded) return preloaded.blobUrl;
    return resolvedStreamUrl || buildSongStreamUrl(song);
  }

  private hasInstantPrebufferedNextSong(): boolean {
    for (const s of this.upcomingSongs) {
      const entry = this.getFreshResolved(s);
      if (entry && (entry.status === 'failed' || entry.status === 'yt-fallback')) continue;
      if (s.localObjectUrl || s.streamUrl || this.preloadedBlobCache.has(getTrackCacheKey(s))) {
        return true;
      }
      return false;
    }
    return false;
  }

  private hasPlayableOrUnresolvedUpcoming(): boolean {
    return this.upcomingSongs.some((s) => {
      if (s.localObjectUrl || s.streamUrl || this.preloadedBlobCache.has(getTrackCacheKey(s))) {
        return true;
      }
      const entry = this.getFreshResolved(s);
      return !entry || entry.status === 'ready';
    });
  }

  private async prefetchAudioBlob(song: Song, streamUrl: string): Promise<void> {
    if (typeof fetch === 'undefined' || typeof URL === 'undefined' || typeof Blob === 'undefined') return;
    if (song.localObjectUrl || song.streamUrl) return;
    const key = getTrackCacheKey(song);
    if (this.preloadedBlobCache.has(key)) return;
    const inflight = this.inFlightBlobPrefetches.get(key);
    if (inflight) return inflight;

    const ctrl = new AbortController();
    this.resolveAbortControllers.add(ctrl);
    const timer = window.setTimeout(() => ctrl.abort(), 16000);

    const job = (async () => {
      try {
        const res = await fetch(streamUrl, { signal: ctrl.signal });
        if (!res.ok) return;
        const headerMime = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        const rawBlob = await res.blob();
        if (rawBlob.size < 8192 || rawBlob.size > 24 * 1024 * 1024) return;
        const mimeType = headerMime.startsWith('audio/')
          ? headerMime
          : rawBlob.type && rawBlob.type.startsWith('audio/')
            ? rawBlob.type
            : 'audio/mp4';
        const typedBlob = rawBlob.type === mimeType ? rawBlob : new Blob([rawBlob], { type: mimeType });
        const blobUrl = URL.createObjectURL(typedBlob);

        this.preloadedBlobCache.set(key, {
          blobUrl,
          streamUrl,
          sizeBytes: typedBlob.size,
          createdAt: Date.now(),
        });
        this.evictBlobCacheIfNeeded();
      } catch {
        // ignore prefetch errors (streaming fallback still works)
      } finally {
        window.clearTimeout(timer);
        this.resolveAbortControllers.delete(ctrl);
        this.inFlightBlobPrefetches.delete(key);
      }
    })();

    this.inFlightBlobPrefetches.set(key, job);
    return job;
  }

  private scheduleUpcomingPreload(delayMs = 0): void {
    if (!this.isPlaying || this.upcomingSongs.length === 0) return;
    if (this.preloadDeferTimer !== null) {
      window.clearTimeout(this.preloadDeferTimer);
      this.preloadDeferTimer = null;
    }
    if (delayMs <= 0) {
      this.triggerUpcomingBlobPrefetches();
      return;
    }
    this.preloadDeferTimer = window.setTimeout(() => {
      this.preloadDeferTimer = null;
      if (this.isPlaying && this.upcomingSongs.length > 0) {
        this.triggerUpcomingBlobPrefetches();
      }
    }, delayMs);
  }

  private triggerUpcomingBlobPrefetches(): void {
    if (this.blobPrefetchQueueRunning) return;
    this.blobPrefetchQueueRunning = true;

    void (async () => {
      try {
        let readyHandled = 0;
        for (const candidate of this.upcomingSongs.slice(0, 6)) {
          if (readyHandled >= MAX_BLOB_PREFETCH_AHEAD) break;
          if (candidate.localObjectUrl || candidate.streamUrl) {
            readyHandled++;
            continue;
          }
          const key = getTrackCacheKey(candidate);
          if (this.preloadedBlobCache.has(key)) {
            readyHandled++;
            continue;
          }
          const resolved = await this.resolveTrackInBackground(candidate);
          if (resolved.status === 'ready' && resolved.streamUrl) {
            readyHandled++;
            await this.prefetchAudioBlob(candidate, resolved.streamUrl);
          }
        }
      } finally {
        this.blobPrefetchQueueRunning = false;
      }
    })();
  }

  /**
   * Preloads the next tracks in queue via `/api/resolve?id=...` and downloads audio bytes into
   * memory Blob URLs for the next 2 ready songs so background/locked transitions require zero HTTP latency.
   * Defers background network work briefly if the current track is still buffering so first-tap playback gets full bandwidth.
   */
  public preloadQueue(upcoming: Song[]): void {
    const queueList = upcoming.filter((s): s is Song => Boolean(s)).slice(0, 8);
    this.upcomingSongs = queueList;
    if (!this.isPlaying || queueList.length === 0) return;

    if (this.currentTrackBuffered) {
      this.scheduleUpcomingPreload(150);
    } else {
      this.scheduleUpcomingPreload(1800);
    }
  }

  public preloadNext(
    nextSong: Song | null,
    secondNextSong: Song | null = null,
    thirdNextSong: Song | null = null,
  ): void {
    const queueList = [nextSong, secondNextSong, thirdNextSong].filter((s): s is Song => Boolean(s));
    this.preloadQueue(queueList);
  }

  public setCrossfadeLookaheadSec(_sec: number): void {
    // Single persistent <audio> mode swaps synchronously on `ended` for mobile background reliability
  }

  private startKeepAliveOnSingleAudio(): void {
    // On mobile (iOS AVAudioSession & Android AudioFocus), a looping silent <audio> competes
    // with the YouTube iframe for audio focus, causing pause/resume loops until OS suspends playback.
    if (this.isMobileDevice) return;
    if (!this.ytKeepAliveUrl) {
      this.ytKeepAliveUrl = createSilentKeepAliveWavUrl();
    }
    if (!this.ytKeepAliveUrl) return;
    this.keepAliveActive = true;
    if (this.audioEl.getAttribute('data-convx-keepalive') !== '1') {
      this.audioEl.setAttribute('data-convx-keepalive', '1');
      this.audioEl.loop = true;
      this.audioEl.volume = 0.01;
      this.audioEl.src = this.ytKeepAliveUrl;
    }
    if (this.audioEl.paused) {
      this.audioEl.play().catch(() => {});
    }
  }

  private stopKeepAliveOnSingleAudio(): void {
    if (!this.keepAliveActive && this.audioEl.getAttribute('data-convx-keepalive') !== '1') return;
    this.keepAliveActive = false;
    this.audioEl.removeAttribute('data-convx-keepalive');
    this.audioEl.loop = false;
    if (!this.audioEl.paused) {
      this.audioEl.pause();
    }
  }

  private stopYouTubePlayer(preserveKeepAlive = false): void {
    this.ytPendingPlay = null;
    if (!preserveKeepAlive) {
      this.stopKeepAliveOnSingleAudio();
    }
    if (this.ytPlayer && this.ytPlayerReady) {
      try {
        this.ytPlayer.pauseVideo();
      } catch {
        // ignore
      }
    }
  }

  private playUrlOnSingleAudio(
    song: Song,
    streamUrl: string,
    startAtSec: number,
    crossfadeSec: number,
    token: number,
  ): void {
    if (token !== this.playToken) return;

    this.stopYouTubePlayer();
    this.keepAliveActive = false;
    this.audioEl.removeAttribute('data-convx-keepalive');
    this.audioEl.loop = false;
    this.ensureAudioSessionPlayback();

    const useBypass = this.shouldUseDirectBypass();
    if (!useBypass) {
      const ctx = this.ensureDspGraph(true);
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      this.activePipeline = 'dsp';
      this.audioEl.volume = 1;
    } else {
      this.activePipeline = this.mediaSource ? 'dsp' : 'hw';
      this.audioEl.volume = this.mediaSource ? 1 : clamp01(this.dsp.volume);
    }

    this.clearPendingSeekHandler();
    if (this.audioEl.getAttribute('data-convx-url') !== streamUrl) {
      this.setBuffering(!streamUrl.startsWith('blob:'));
      this.isInternalAudioTransition = true;
      this.internalTransitionUntilMs = Date.now() + 350;
      try {
        this.audioEl.setAttribute('data-convx-url', streamUrl);
        this.audioEl.src = streamUrl;
      } finally {
        this.isInternalAudioTransition = false;
      }
      this.flushPendingBlobRevokes();
      if (startAtSec > 0) {
        const targetSec = Math.max(0, startAtSec);
        const applySeek = () => {
          this.pendingSeekHandler = null;
          if (token !== this.playToken) return;
          try {
            this.audioEl.currentTime = targetSec;
          } catch {
            // ignore
          }
        };
        this.pendingSeekHandler = applySeek;
        this.audioEl.addEventListener('loadedmetadata', applySeek, { once: true });
      }
    } else {
      this.setBuffering(this.audioEl.readyState < 2);
      if (startAtSec > 0 || this.audioEl.currentTime > 0.2) {
        try {
          this.audioEl.currentTime = Math.max(0, startAtSec);
        } catch {
          // ignore if metadata not loaded yet
        }
      }
    }

    const targetRate = this.isIosDevice ? 1 : this.dsp.playbackRate;
    if (Math.abs(this.audioEl.playbackRate - targetRate) > 0.001) {
      this.audioEl.playbackRate = targetRate;
    }
    this.startStreamLoadWatchdog(song, token);

    if (crossfadeSec > 0 && this.activePipeline === 'dsp' && this.ctx && this.inputBus) {
      const now = this.ctx.currentTime;
      this.inputBus.gain.cancelScheduledValues(now);
      this.inputBus.gain.setValueAtTime(0.05, now);
      this.inputBus.gain.linearRampToValueAtTime(1.0, now + Math.min(crossfadeSec, 4));
    }

    void this.audioEl.play().catch((err: unknown) => {
      const errName = (err as { name?: string })?.name;
      if (errName === 'AbortError') return;
      if (errName === 'NotAllowedError') {
        this.setBuffering(false);
        this.isPlaying = false;
        if (this.currentSong) {
          this.updateMediaSessionMetadata(this.currentSong, false);
        }
        this.onPlayStateChange?.(false);
        return;
      }
      if (token === this.playToken && this.isPlaying && this.fallbackAttemptedToken !== token) {
        this.markTrackFailed(song);
        this.handleStreamFailure(song, token);
      }
    });
  }

  private startYtStallWatchdog(song: Song, videoId: string, token: number): void {
    this.clearYtStallTimer();
    this.ytStallTimer = window.setTimeout(() => {
      this.ytStallTimer = null;
      if (
        token !== this.playToken ||
        !this.isPlaying ||
        this.activePipeline !== 'yt' ||
        this.ytHasStartedCurrentVideo
      ) {
        return;
      }
      void this.handleYouTubePlaybackFailure(song, videoId, token);
    }, YT_STALL_TIMEOUT_MS);
  }

  private async fetchAlternativeVideoIds(song: Song, excludeIds: string[]): Promise<string[]> {
    if (!song.title) return [];
    const cacheKey = getTrackCacheKey(song);
    const cached = this.ytAlternativesCache.get(cacheKey);
    if (cached && cached.length > 0) {
      return cached.filter((id) => !excludeIds.includes(id));
    }
    const params = new URLSearchParams({ title: song.title });
    if (song.videoId) params.set('id', song.videoId);
    if (song.artist) params.set('artist', song.artist);
    if (song.durationSec) params.set('duration', String(Math.max(0, Math.round(song.durationSec))));
    if (excludeIds.length > 0) params.set('exclude', excludeIds.join(','));

    try {
      const res = await fetch(apiUrl(`/api/ytm/alternatives?${params.toString()}`), {
        signal: AbortSignal.timeout(2800),
      });
      if (!res.ok) return [];
      const data = (await res.json()) as { videoIds?: string[] };
      const list = (data.videoIds || []).filter((id) => isValidYouTubeVideoId(id));
      if (list.length > 0) {
        this.ytAlternativesCache.set(cacheKey, list);
      }
      return list.filter((id) => !excludeIds.includes(id));
    } catch {
      return [];
    }
  }

  private async handleYouTubePlaybackFailure(song: Song, failedVideoId: string, token: number): Promise<void> {
    if (token !== this.playToken || !this.isPlaying || this.activePipeline !== 'yt') return;
    if (this.ytRecoveryInFlight) return;
    this.ytRecoveryInFlight = true;
    this.clearYtStallTimer();
    if (isValidYouTubeVideoId(failedVideoId)) {
      this.ytTriedVideoIds.add(failedVideoId);
    }

    try {
      // 1) Check if background /api/resolve completed or finishes very quickly with a direct stream
      const key = getTrackCacheKey(song);
      let resolved = this.getFreshResolved(song);
      if ((!resolved || resolved.status !== 'ready') && this.inFlightResolves.has(key)) {
        const inflight = this.inFlightResolves.get(key)!;
        resolved = await Promise.race([
          inflight,
          new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1200)),
        ]);
      }
      if (token !== this.playToken || !this.isPlaying) return;
      if (resolved && resolved.status === 'ready' && resolved.streamUrl) {
        this.ytRecoveryInFlight = false;
        this.playUrlOnSingleAudio(song, resolved.streamUrl, this.positionSec, 0, token);
        return;
      }

      // 2) Try up to 2 alternative embeddable YouTube video IDs for the same song
      if (this.ytTriedVideoIds.size < 3 && song.title) {
        const alts = await this.fetchAlternativeVideoIds(song, [...this.ytTriedVideoIds]);
        if (token !== this.playToken || !this.isPlaying) return;
        const nextVid = alts.find((id) => !this.ytTriedVideoIds.has(id));
        if (nextVid) {
          this.resolvedCache.set(key, {
            status: 'yt-fallback',
            streamUrl: null,
            resolvedVideoId: nextVid,
            resolvedAt: Date.now(),
          });
          this.ytRecoveryInFlight = false;
          await this.playWithYouTubePlayer(song, this.positionSec, token, nextVid);
          return;
        }
      }
    } finally {
      this.ytRecoveryInFlight = false;
    }

    if (token === this.playToken && this.isPlaying) {
      this.advancePastFailedTrack(song);
    }
  }

  private async playWithYouTubePlayer(
    song: Song,
    startAtSec: number,
    token: number,
    overrideVideoId?: string,
  ): Promise<void> {
    const targetVideoId = overrideVideoId || song.videoId;
    if (!isValidYouTubeVideoId(targetVideoId)) {
      this.advancePastFailedTrack(song);
      return;
    }
    if (token !== this.playToken || !this.isPlaying) return;

    this.clearStreamLoadTimer();
    this.activePipeline = 'yt';
    this.isUserPausing = false;
    this.ytAutoResumeCount = 0;
    this.ytCurrentVideoId = targetVideoId;
    this.ytTriedVideoIds.add(targetVideoId);
    this.ytHasStartedCurrentVideo = false;
    this.startKeepAliveOnSingleAudio();
    this.setBuffering(true);
    this.startYtStallWatchdog(song, targetVideoId, token);

    try {
      const YT = await loadYouTubeIframeApi();
      if (token !== this.playToken || !this.isPlaying) return;

      if (this.ytPlayer && this.ytPlayerReady) {
        this.ytPendingPlay = null;
        this.ytPlayer.unMute?.();
        this.ytPlayer.setVolume(Math.round(clamp01(this.dsp.volume) * 100));
        this.ytPlayer.setPlaybackRate(clampYtPlaybackRate(this.dsp.playbackRate));
        this.ytPlayer.loadVideoById({
          videoId: targetVideoId,
          startSeconds: Math.max(0, startAtSec),
        });
        this.ytPlayer.playVideo();
        return;
      }

      this.ytPendingPlay = {
        videoId: targetVideoId,
        startSec: Math.max(0, startAtSec),
        token,
      };

      if (this.ytPlayer) {
        return;
      }

      if (!this.ytHostContainer && typeof document !== 'undefined') {
        const container = document.createElement('div');
        container.id = 'convx-yt-audio-container';
        container.setAttribute('aria-hidden', 'true');
        container.style.cssText =
          'position:fixed;bottom:0;right:0;width:24px;height:24px;opacity:0.015;pointer-events:none;z-index:0;overflow:hidden;';
        const targetEl = document.createElement('div');
        targetEl.id = 'convx-yt-audio-target';
        container.appendChild(targetEl);
        document.body.appendChild(container);
        this.ytHostContainer = container;
      }

      const mountEl = this.ytHostContainer?.querySelector('#convx-yt-audio-target') as HTMLElement | null;
      if (!mountEl) {
        throw new Error('Could not mount YouTube audio container');
      }

      this.ytPlayer = new YT.Player(mountEl, {
        width: '24',
        height: '24',
        videoId: targetVideoId,
        playerVars: {
          autoplay: 1,
          controls: 0,
          disablekb: 1,
          fs: 0,
          iv_load_policy: 3,
          modestbranding: 1,
          playsinline: 1,
          rel: 0,
          enablejsapi: 1,
          origin: typeof window !== 'undefined' ? window.location.origin : '',
          start: Math.floor(Math.max(0, startAtSec)),
        },
        events: {
          onReady: () => {
            this.ytPlayerReady = true;
            try {
              this.ytPlayer?.getIframe?.()?.setAttribute('allow', 'autoplay; encrypted-media');
              this.ytPlayer?.unMute?.();
              this.ytPlayer?.setVolume(Math.round(clamp01(this.dsp.volume) * 100));
              this.ytPlayer?.setPlaybackRate(clampYtPlaybackRate(this.dsp.playbackRate));
            } catch {
              // ignore
            }
            const pending = this.ytPendingPlay;
            this.ytPendingPlay = null;
            if (pending && pending.token === this.playToken && this.isPlaying && this.activePipeline === 'yt') {
              try {
                if (pending.videoId !== targetVideoId || pending.startSec > 0) {
                  this.ytPlayer?.loadVideoById({
                    videoId: pending.videoId,
                    startSeconds: pending.startSec,
                  });
                }
                this.ytPlayer?.playVideo();
              } catch {
                // ignore
              }
            } else if (!this.isPlaying) {
              try {
                this.ytPlayer?.pauseVideo();
              } catch {
                // ignore
              }
            }
          },
          onStateChange: (event) => {
            if (this.activePipeline !== 'yt') return;
            const state = event.data;
            if (state === 3) {
              this.setBuffering(true);
            } else if (state === 1) {
              this.ytAutoResumeCount = 0;
              this.ytHasStartedCurrentVideo = true;
              this.clearYtStallTimer();
              this.setBuffering(false);
              this.startKeepAliveOnSingleAudio();
              try {
                this.ytPlayer?.setVolume(Math.round(clamp01(this.dsp.volume) * 100));
                this.ytPlayer?.setPlaybackRate(clampYtPlaybackRate(this.dsp.playbackRate));
                const cur = Number(this.ytPlayer?.getCurrentTime?.() || 0);
                const ytDur = Number(this.ytPlayer?.getDuration?.() || 0);
                const dur = ytDur > 0 ? ytDur : this.currentSong?.durationSec || 0;
                this.positionSec = cur;
                this.onTimeUpdate?.(cur, dur > 0 ? dur : undefined);
                if (dur > 0) this.syncMediaPositionState(dur);
              } catch {
                // ignore
              }
            } else if (state === 2 && this.isPlaying && !this.isUserPausing) {
              const maxAttempts = this.ytHasStartedCurrentVideo ? 8 : 2;
              if (this.ytAutoResumeCount < maxAttempts) {
                this.ytAutoResumeCount += 1;
                if (this.ytAutoResumeTimer !== null) window.clearTimeout(this.ytAutoResumeTimer);
                this.ytAutoResumeTimer = window.setTimeout(() => {
                  this.ytAutoResumeTimer = null;
                  if (this.isPlaying && !this.isUserPausing && this.activePipeline === 'yt') {
                    try {
                      this.startKeepAliveOnSingleAudio();
                      this.ytPlayer?.playVideo();
                    } catch {
                      // ignore
                    }
                  }
                }, 220);
              } else if (!this.ytHasStartedCurrentVideo) {
                // Browser blocked unmuted async autoplay on this fallback iframe; stop spinning so a direct tap resumes cleanly.
                this.clearYtStallTimer();
                this.setBuffering(false);
                this.isPlaying = false;
                if (this.currentSong) {
                  this.updateMediaSessionMetadata(this.currentSong, false);
                }
                this.onPlayStateChange?.(false);
              }
            } else if (state === 5 && this.isPlaying) {
              try {
                this.ytPlayer?.playVideo();
              } catch {
                // ignore
              }
            } else if (state === 0) {
              this.handleYtFinished();
            }
          },
          onError: () => {
            if (this.activePipeline !== 'yt' || !this.isPlaying || !this.currentSong) return;
            const failedId = this.ytCurrentVideoId || this.currentSong.videoId || '';
            void this.handleYouTubePlaybackFailure(this.currentSong, failedId, this.playToken);
          },
        },
      });
    } catch {
      if (token !== this.playToken || !this.isPlaying) return;
      void this.handleYouTubePlaybackFailure(song, targetVideoId, token);
    }
  }

  private handleYtFinished(): void {
    if (this.handledEndedToken === this.playToken || this.isAdvancing) return;
    this.handledEndedToken = this.playToken;
    this.isPlaying = false;
    this.setBuffering(false);
    this.onTrackEnded?.();
  }

  public async loadAndPlay(song: Song, startAtSec = 0, crossfadeSec = 0): Promise<void> {
    this.clearTrackTimers();
    const token = ++this.playToken;
    this.handledEndedToken = -1;
    this.fallbackAttemptedToken = -1;
    this.isUserPausing = false;
    this.isAdvancing = false;
    this.consecutiveBackgroundSkips = 0;
    this.currentTrackBuffered = Boolean(
      song.localObjectUrl ||
        song.streamUrl ||
        this.preloadedBlobCache.has(getTrackCacheKey(song)),
    );
    this.ytCurrentVideoId = null;
    this.ytTriedVideoIds.clear();
    this.ytRecoveryInFlight = false;
    this.ytHasStartedCurrentVideo = false;

    // Stop YouTube fallback if active, but DO NOT call audioEl.pause() when switching
    // between native <audio> streams so iOS preserves the lock-screen audio session.
    this.activePipeline = 'hw';
    this.stopYouTubePlayer(this.keepAliveActive);

    this.currentSong = song;
    this.positionSec = Math.max(0, startAtSec);
    this.stepIndex = Math.floor(this.positionSec * 2);
    this.isPlaying = true;
    this.lastTickMs = performance.now();

    this.onTimeUpdate?.(this.positionSec, song.durationSec);
    this.ensureAudioSessionPlayback();
    this.updateMediaSessionMetadata(song, true);
    this.syncMediaPositionState(song.durationSec, true);

    const directUrl = song.localObjectUrl || song.streamUrl;
    if (directUrl) {
      this.playUrlOnSingleAudio(song, directUrl, startAtSec, crossfadeSec, token);
      this.startClock();
      return;
    }

    const fallbackStreamUrl = buildSongStreamUrl(song);
    if (fallbackStreamUrl) {
      const cached = this.getFreshResolved(song);
      if (cached && cached.status === 'ready' && cached.streamUrl) {
        const preferredUrl = this.getPreferredPlayableUrl(song, cached.streamUrl) || cached.streamUrl;
        this.currentTrackBuffered = preferredUrl.startsWith('blob:');
        this.playUrlOnSingleAudio(song, preferredUrl, startAtSec, crossfadeSec, token);
        this.scheduleUpcomingPreload(this.currentTrackBuffered ? 200 : 1200);
      } else if (cached && (cached.status === 'failed' || cached.status === 'yt-fallback')) {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          this.advancePastFailedTrack(song);
          return;
        }
        if (!this.keepAliveActive && !this.audioEl.paused) {
          this.audioEl.pause();
        }
        const ytVid = cached.resolvedVideoId || (isValidYouTubeVideoId(song.videoId) ? song.videoId : undefined);
        await this.playWithYouTubePlayer(song, startAtSec, token, ytVid);
      } else {
        // Synchronously start streaming inside the user-gesture call stack while /api/resolve
        // warms/reports readiness in parallel so we fall over immediately if ready:false.
        const preferredUrl = this.getPreferredPlayableUrl(song, fallbackStreamUrl) || fallbackStreamUrl;
        this.playUrlOnSingleAudio(song, preferredUrl, startAtSec, crossfadeSec, token);
        void this.resolveTrackInBackground(song).then((entry) => {
          if (token !== this.playToken || !this.isPlaying || this.activePipeline === 'yt') return;
          if (entry.status === 'ready') {
            this.scheduleUpcomingPreload(300);
            return;
          }
          if (
            (entry.status === 'yt-fallback' || entry.status === 'failed') &&
            this.audioEl.readyState < 2 &&
            this.fallbackAttemptedToken !== token
          ) {
            this.handleStreamFailure(song, token);
          }
        });
      }
    } else {
      if (!this.keepAliveActive && !this.audioEl.paused) {
        this.audioEl.pause();
      }
      this.stopYouTubePlayer();
      this.activePipeline = 'dsp';
      this.currentTrackBuffered = true;
      this.setBuffering(false);
      this.ensureDspGraph(false);
      if (this.ctx?.state === 'suspended') {
        await this.ctx.resume().catch(() => {});
      }
      this.startSynthSequencer(song);
    }

    if (token === this.playToken) {
      this.startClock();
    }
  }

  public async pause(): Promise<void> {
    this.isUserPausing = true;
    this.internalTransitionUntilMs = 0;
    this.isPlaying = false;
    this.clearTrackTimers();
    if (!this.audioEl.paused) {
      this.audioEl.pause();
    }
    this.stopYouTubePlayer();
    this.stopClock();
    this.updateMediaSessionMetadata(this.currentSong, false);
    if (this.currentSong) {
      this.syncMediaPositionState(this.currentSong.durationSec, true);
    }
  }

  public async stop(): Promise<void> {
    ++this.playToken;
    this.isUserPausing = true;
    this.internalTransitionUntilMs = 0;
    this.isPlaying = false;
    this.clearTrackTimers();
    this.stopClock();
    this.stopYouTubePlayer(false);

    this.isInternalAudioTransition = true;
    try {
      this.audioEl.pause();
      this.audioEl.removeAttribute('data-convx-url');
      this.audioEl.removeAttribute('src');
      this.audioEl.load();
    } finally {
      this.isInternalAudioTransition = false;
    }
    this.flushPendingBlobRevokes();

    this.positionSec = 0;
    this.stepIndex = 0;
    this.setBuffering(false);

    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      const ms = navigator.mediaSession;
      ms.playbackState = 'none';
      try {
        ms.metadata = null;
      } catch {
        // ignore
      }
      try {
        (ms as unknown as { setPositionState?: (state?: MediaPositionState) => void }).setPositionState?.();
      } catch {
        // ignore
      }
    }

    this.onTimeUpdate?.(0, this.currentSong?.durationSec);
    this.onPlayStateChange?.(false);
  }

  public async resume(): Promise<void> {
    if (!this.currentSong) return;
    this.isUserPausing = false;
    this.ytAutoResumeCount = 0;
    this.isPlaying = true;
    this.lastTickMs = performance.now();
    this.ensureAudioSessionPlayback();
    this.updateMediaSessionMetadata(this.currentSong, true);
    this.syncMediaPositionState(this.currentSong.durationSec, true);

    if (this.activePipeline === 'yt') {
      if (this.ytPlayer && this.ytPlayerReady) {
        this.startKeepAliveOnSingleAudio();
        try {
          this.ytPlayer.setVolume(Math.round(clamp01(this.dsp.volume) * 100));
          this.ytPlayer.setPlaybackRate(clampYtPlaybackRate(this.dsp.playbackRate));
          this.ytPlayer.playVideo();
        } catch {
          // ignore
        }
        this.startClock();
      } else {
        await this.loadAndPlay(this.currentSong, this.positionSec, 0);
      }
      return;
    }

    const streamUrl = buildSongStreamUrl(this.currentSong);
    if (streamUrl) {
      if (!this.audioEl.getAttribute('data-convx-url') || !this.audioEl.src) {
        await this.loadAndPlay(this.currentSong, this.positionSec, 0);
        return;
      }
      if (this.activePipeline === 'dsp' && this.ctx?.state === 'suspended') {
        await this.ctx.resume().catch(() => {});
      }
      this.audioEl.playbackRate = this.isIosDevice ? 1 : this.dsp.playbackRate;
      this.audioEl.volume = this.mediaSource ? 1 : clamp01(this.dsp.volume);
      await this.audioEl.play().catch(() => {});
    } else {
      this.ensureDspGraph(false);
      if (this.ctx?.state === 'suspended') {
        await this.ctx.resume().catch(() => {});
      }
      this.startSynthSequencer(this.currentSong);
    }
    this.startClock();
  }

  public seek(sec: number): void {
    if (!this.currentSong) return;
    if (this.activePipeline === 'yt') {
      let ytDur = 0;
      try {
        ytDur = Number(this.ytPlayer?.getDuration?.() || 0);
      } catch {
        // ignore
      }
      const knownDur = ytDur > 0 ? ytDur : this.currentSong.durationSec;
      this.positionSec = Math.max(0, Math.min(knownDur, sec));
      this.stepIndex = Math.floor(this.positionSec * 2);
      try {
        this.ytPlayer?.seekTo(this.positionSec, true);
      } catch {
        // ignore
      }
      this.onTimeUpdate?.(this.positionSec, knownDur);
      this.syncMediaPositionState(knownDur);
      return;
    }

    const knownDur =
      Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0
        ? this.audioEl.duration
        : this.currentSong.durationSec;
    this.positionSec = Math.max(0, Math.min(knownDur, sec));
    this.stepIndex = Math.floor(this.positionSec * 2);

    if (buildSongStreamUrl(this.currentSong)) {
      this.audioEl.currentTime = this.positionSec;
    }
    this.onTimeUpdate?.(this.positionSec, knownDur);
    this.syncMediaPositionState(knownDur);
  }

  public getSpectrumData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.isPlaying) {
      target.fill(0);
      return false;
    }
    if (this.activePipeline === 'dsp' && this.analyser && !this.shouldUseDirectBypass()) {
      this.analyser.getByteFrequencyData(target);
      return true;
    }
    const t = performance.now() / 180;
    for (let i = 0; i < target.length; i++) {
      const wave = 0.5 + 0.5 * Math.sin(t + i * 0.45) * Math.cos(t * 0.6 - i * 0.2);
      target[i] = Math.round(45 + wave * 140 * Math.max(0.25, 1 - i / target.length));
    }
    return true;
  }

  public destroy(): void {
    this.clearTrackTimers();
    this.stopClock();
    this.audioEventsAbort.abort();
    for (const ctrl of this.resolveAbortControllers) {
      ctrl.abort();
    }
    this.resolveAbortControllers.clear();
    this.inFlightResolves.clear();

    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }

    this.stopKeepAliveOnSingleAudio();
    this.audioEl.pause();
    this.audioEl.removeAttribute('data-convx-url');
    this.audioEl.removeAttribute('src');
    this.audioEl.load();
    this.audioEl.remove();

    for (const entry of this.preloadedBlobCache.values()) {
      try {
        URL.revokeObjectURL(entry.blobUrl);
      } catch {
        // ignore
      }
    }
    this.preloadedBlobCache.clear();
    for (const u of this.pendingRevokeBlobUrls) {
      try {
        URL.revokeObjectURL(u);
      } catch {
        // ignore
      }
    }
    this.pendingRevokeBlobUrls.clear();
    this.inFlightBlobPrefetches.clear();

    if (this.ytKeepAliveUrl) {
      URL.revokeObjectURL(this.ytKeepAliveUrl);
      this.ytKeepAliveUrl = null;
    }
    if (this.ytPlayer) {
      try {
        this.ytPlayer.destroy();
      } catch {
        // ignore
      }
      this.ytPlayer = null;
      this.ytPlayerReady = false;
    }
    if (this.ytHostContainer) {
      this.ytHostContainer.remove();
      this.ytHostContainer = null;
    }
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    if (this.workerUrl) {
      URL.revokeObjectURL(this.workerUrl);
      this.workerUrl = null;
    }
    if (this.fallbackInterval !== null) {
      window.clearInterval(this.fallbackInterval);
      this.fallbackInterval = null;
    }
    if (this.mediaSource) {
      try {
        this.mediaSource.disconnect();
      } catch {
        // ignore
      }
      this.mediaSource = null;
    }
    if (this.splitter && this.merger && this.crossfeedDelayL && this.crossfeedDelayR) {
      this.splitter.disconnect();
      this.merger.disconnect();
      this.crossfeedDelayL.disconnect();
      this.crossfeedDelayR.disconnect();
    }
    if (this.ctx && this.ctx.state !== 'closed') {
      this.ctx.close().catch(() => {});
    }
  }

  /**
   * Synchronous `ended` handoff on the single persistent `<audio>` element.
   * Zero `await`, zero `fetch()` inside `ended` — uses cached pre-resolved `/api/stream?id=...` URLs.
   */
  private handleAudioEnded(): void {
    if (this.handledEndedToken === this.playToken || this.isAdvancing) return;
    this.handledEndedToken = this.playToken;
    this.isAdvancing = true;

    try {
      this.clearTrackTimers();

      let chosenIdx = -1;
      let candidate: Song | null = null;
      let cached: ResolvedTrackEntry | null = null;
      let nextUrl: string | null = null;

      for (let i = 0; i < this.upcomingSongs.length; i++) {
        const s = this.upcomingSongs[i];
        const entry = this.getFreshResolved(s);
        if (entry && (entry.status === 'failed' || entry.status === 'yt-fallback')) {
          continue;
        }
        const url = this.getPreferredPlayableUrl(
          s,
          entry?.status === 'ready' ? entry.streamUrl : buildSongStreamUrl(s, entry?.resolvedVideoId),
        );
        if (url) {
          chosenIdx = i;
          candidate = s;
          cached = entry;
          nextUrl = url;
          break;
        }
      }

      if (!candidate || !nextUrl) {
        this.isPlaying = false;
        this.onTrackEnded?.();
        return;
      }

      const nextToken = ++this.playToken;
      this.handledEndedToken = -1;
      this.fallbackAttemptedToken = -1;
      this.isUserPausing = false;
      this.currentSong = candidate;
      this.positionSec = 0;
      this.isPlaying = true;
      this.setBuffering(false);

      this.ensureAudioSessionPlayback();
      this.keepAliveActive = false;
      this.audioEl.removeAttribute('data-convx-keepalive');
      this.audioEl.loop = false;
      if (this.audioEl.getAttribute('data-convx-url') === nextUrl && this.audioEl.readyState >= 1) {
        this.audioEl.currentTime = 0;
      } else {
        this.isInternalAudioTransition = true;
        this.internalTransitionUntilMs = Date.now() + 350;
        try {
          this.audioEl.setAttribute('data-convx-url', nextUrl);
          this.audioEl.src = nextUrl;
        } finally {
          this.isInternalAudioTransition = false;
        }
        this.flushPendingBlobRevokes();
      }
      const targetRate = this.isIosDevice ? 1 : this.dsp.playbackRate;
      if (Math.abs(this.audioEl.playbackRate - targetRate) > 0.001) {
        this.audioEl.playbackRate = targetRate;
      }
      this.audioEl.volume = this.mediaSource ? 1 : clamp01(this.dsp.volume);
      this.currentTrackBuffered = Boolean(
        candidate.localObjectUrl || candidate.streamUrl || nextUrl.startsWith('blob:'),
      );
      this.startStreamLoadWatchdog(candidate, nextToken);

      this.updateMediaSessionMetadata(candidate, true);
      this.syncMediaPositionState(candidate.durationSec, true);
      void this.audioEl.play().catch((err: unknown) => {
        const errName = (err as { name?: string })?.name;
        if (errName === 'AbortError') return;
        if (errName === 'NotAllowedError') {
          this.setBuffering(false);
          this.isPlaying = false;
          if (this.currentSong) {
            this.updateMediaSessionMetadata(this.currentSong, false);
          }
          this.onPlayStateChange?.(false);
          return;
        }
        if (nextToken === this.playToken && this.isPlaying && this.fallbackAttemptedToken !== nextToken) {
          this.markTrackFailed(candidate, cached?.resolvedVideoId);
          this.handleStreamFailure(candidate, nextToken);
        }
      });

      // Immediately advance upcoming queue cache & trigger sequential background resolve + blob pre-buffering
      this.upcomingSongs = this.upcomingSongs.slice(chosenIdx + 1);
      this.scheduleUpcomingPreload(this.currentTrackBuffered ? 250 : 1800);

      this.onTimeUpdate?.(0, candidate.durationSec);
      this.onAutoAdvanced?.(candidate);
    } finally {
      this.isAdvancing = false;
    }
  }

  private onBackgroundTick(): void {
    if (!this.isPlaying || !this.currentSong) return;

    if (this.activePipeline === 'yt') {
      if (this.ytPlayerReady && this.ytPlayer) {
        try {
          const state = this.ytPlayer.getPlayerState?.();
          const cur = Number(this.ytPlayer.getCurrentTime?.() || 0);
          const ytDur = Number(this.ytPlayer.getDuration?.() || 0);
          const dur = ytDur > 0 ? ytDur : this.currentSong.durationSec;
          if (state === 0 || (ytDur > 15 && cur >= ytDur - 0.5 && state !== 1)) {
            this.handleYtFinished();
            return;
          }
          this.positionSec = cur;
          this.onTimeUpdate?.(cur, dur);
          this.syncMediaPositionState(dur);
        } catch {
          // ignore transient YT query error
        }
      }
      return;
    }

    const streamUrl = buildSongStreamUrl(this.currentSong);
    if (streamUrl && !this.keepAliveActive) {
      if (this.audioEl.ended) {
        this.handleAudioEnded();
        return;
      }

      const dur =
        Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0
          ? this.audioEl.duration
          : this.currentSong.durationSec;
      const cur = this.audioEl.currentTime || 0;
      this.positionSec = cur;

      if (
        !this.isUserPausing &&
        !this.isAdvancing &&
        !this.audioEl.paused &&
        this.handledEndedToken !== this.playToken &&
        dur > 15 &&
        cur >= dur - 0.55 &&
        this.hasInstantPrebufferedNextSong()
      ) {
        this.handleAudioEnded();
        return;
      }

      this.onTimeUpdate?.(cur, dur);
      this.syncMediaPositionState(dur);
      return;
    }

    // Synth fallback track timing driven by Web Worker
    const now = performance.now();
    const dt = (now - this.lastTickMs) / 1000;
    this.lastTickMs = now;
    this.positionSec += dt * this.dsp.playbackRate;
    if (this.positionSec >= this.currentSong.durationSec) {
      this.positionSec = this.currentSong.durationSec;
      this.isPlaying = false;
      this.stopSynthTimer();
      this.onTimeUpdate?.(this.positionSec, this.currentSong.durationSec);
      this.onTrackEnded?.();
      return;
    }
    this.onTimeUpdate?.(this.positionSec, this.currentSong.durationSec);
    this.syncMediaPositionState(this.currentSong.durationSec);
  }

  private stopSynthTimer(): void {
    if (this.stepTimer !== null) {
      window.clearInterval(this.stepTimer);
      this.stepTimer = null;
    }
  }

  private startSynthSequencer(song: Song): void {
    this.stopSynthTimer();
    const patch: SynthPatch = song.synthPatch ?? {
      rootMidi: 57,
      scaleIntervals: [0, 2, 3, 5, 7, 8, 10],
      progression: [0, 5, 3, 4],
      timbre: 'warm-pad',
      drumGroove: 'downtempo',
    };
    const bpm = Math.max(60, Math.min(150, song.beatGrid.bpm || 110));
    const eighthMs = Math.round(((60 / bpm) / 2 / this.dsp.playbackRate) * 1000);

    this.triggerSynthStep(patch);
    this.stepTimer = window.setInterval(() => {
      if (!this.isPlaying) return;
      this.stepIndex++;
      this.triggerSynthStep(patch);
    }, Math.max(110, eighthMs));
  }

  private triggerSynthStep(patch: SynthPatch): void {
    if (!this.ctx || !this.inputBus) return;
    const now = this.ctx.currentTime;
    const barStep = this.stepIndex % 8;
    const chordIdx = Math.floor(this.stepIndex / 8) % patch.progression.length;
    const degree = patch.progression[chordIdx];
    const scale = patch.scaleIntervals;
    const root = patch.rootMidi + scale[degree % scale.length];

    if (barStep === 0) {
      const chordNotes = [
        root,
        root + scale[(degree + 2) % scale.length] - (degree + 2 >= scale.length ? 12 : 0) + 12,
        root + scale[(degree + 4) % scale.length] + 12,
      ];
      chordNotes.forEach((midi, idx) => {
        this.playVoice(
          midiToFreq(midi),
          patch.timbre === 'glass-bell' ? 'sine' : patch.timbre === 'rhodes-keys' ? 'triangle' : 'sawtooth',
          0.055 - idx * 0.008,
          1.45,
          patch.timbre === 'kinetic-lead' ? 1800 : 1100,
          now,
        );
      });
    }

    if (barStep === 0 || barStep === 3 || barStep === 6) {
      this.playVoice(midiToFreq(root - 12), 'triangle', 0.14, 0.36, 380, now);
    }

    if (barStep % 2 === 0 || patch.timbre === 'kinetic-lead') {
      const arpNote = root + 12 + scale[(degree + barStep) % scale.length];
      this.playVoice(
        midiToFreq(arpNote),
        patch.timbre === 'glass-bell' ? 'sine' : 'triangle',
        0.042,
        0.28,
        2400,
        now,
      );
    }

    if (patch.drumGroove === 'four-on-floor' && barStep % 2 === 0) {
      this.playKick(now);
    } else if (patch.drumGroove === 'halftime' && (barStep === 0 || barStep === 5)) {
      this.playKick(now);
    } else if (patch.drumGroove === 'breakbeat' && (barStep === 0 || barStep === 3 || barStep === 6)) {
      this.playKick(now);
    } else if (patch.drumGroove === 'downtempo' && barStep === 0) {
      this.playKick(now);
    }

    if (barStep % 2 === 1 && patch.drumGroove !== 'ambient-pulse') {
      this.playHat(now, patch.drumGroove === 'breakbeat' ? 0.025 : 0.015);
    }
  }

  private playVoice(
    freq: number,
    type: OscillatorType,
    peakGain: number,
    durationSec: number,
    cutoffHz: number,
    startTime: number,
  ): void {
    if (!this.ctx || !this.inputBus) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, startTime);
    filter.Q.value = 1.1;

    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peakGain, startTime + 0.025);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.inputBus);

    osc.start(startTime);
    osc.stop(startTime + durationSec + 0.05);
  }

  private playKick(startTime: number): void {
    if (!this.ctx || !this.inputBus) return;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118, startTime);
    osc.frequency.exponentialRampToValueAtTime(42, startTime + 0.14);
    env.gain.setValueAtTime(0.18, startTime);
    env.gain.exponentialRampToValueAtTime(0.001, startTime + 0.2);
    osc.connect(env);
    env.connect(this.inputBus);
    osc.start(startTime);
    osc.stop(startTime + 0.22);
  }

  private playHat(startTime: number, gain: number): void {
    if (!this.ctx || !this.inputBus) return;
    const bufferSize = Math.floor(this.ctx.sampleRate * 0.04);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6800;
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(gain, startTime);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.04);
    noise.connect(hp);
    hp.connect(env);
    env.connect(this.inputBus);
    noise.start(startTime);
  }
}
