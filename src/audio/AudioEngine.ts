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
  onNext: () => void;
  onPrev: () => void;
  onSeek: (sec: number) => void;
}

type DeckSlot = 'A' | 'B';
type StreamMode = 'full' | 'preview-or-none';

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

let ytApiPromise: Promise<YTNamespace> | null = null;

function isValidYouTubeVideoId(id?: string): id is string {
  return Boolean(id && /^[a-zA-Z0-9_-]{11}$/.test(id));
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
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate, true);
    view.setUint16(32, 1, true);
    view.setUint16(34, 8, true);
    writeStr(36, 'data');
    view.setUint32(40, numSamples, true);
    new Uint8Array(buffer, 44).fill(128); // 8-bit unsigned silence = 0x80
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

export function buildSongStreamUrl(song: Song): string | null {
  if (song.localObjectUrl) return song.localObjectUrl;
  if (song.streamUrl) return song.streamUrl;
  if (song.videoId) {
    const params = new URLSearchParams({
      videoId: song.videoId,
      title: song.title,
      artist: song.artist,
      duration: String(Math.max(0, Math.round(song.durationSec || 0))),
    });
    return apiUrl(`/api/music/stream?${params.toString()}`);
  }
  return null;
}

/**
 * Background-proof Dual-Deck Audio Engine with Web Worker clock & Web Audio DSP.
 *
 * Key anti-suspension guarantees:
 * 1. Dual persistent <audio> decks preload Track N+1 into browser buffers BEFORE Track N ends.
 * 2. Synchronous deck handoff inside the native `ended` event (or Worker crossfade lookahead)
 *    with zero async fetch delay so Mobile Chrome / iOS Safari never drops OS audio focus.
 * 3. Web Worker 350ms heartbeat replaces requestAnimationFrame for background tab/screen-off reliability.
 * 4. Optional Hardware-Direct <audio> pipeline (backgroundSafeAudio) bypasses WebAudio node graph
 *    on mobile devices so OS MediaPlayer keeps playing even when screen locks or switching apps.
 * 5. Automatic official YouTube IFrame fallback when no verified unedited full audio file exists on server.
 */
export class ConvxAudioEngine {
  private ctx: AudioContext | null = null;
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

  // Hardware-direct persistent <audio> decks (never wired to AudioContext)
  private hwDecks: Record<DeckSlot, HTMLAudioElement>;
  // WebAudio-wired persistent <audio> decks (for 10-band EQ + Spatial + FFT)
  private dspDecks: Record<DeckSlot, HTMLAudioElement> | null = null;
  private dspSources: Record<DeckSlot, MediaElementAudioSourceNode> | null = null;

  // Official headless YouTube IFrame fallback player
  private ytHostContainer: HTMLDivElement | null = null;
  private ytPlayer: YTPlayer | null = null;
  private ytPlayerReady = false;
  private ytPendingPlay: { videoId: string; startSec: number; gen: number } | null = null;
  private ytEndedForGen = -1;
  private ytAutoResumeCount = 0;
  private ytAutoResumeTimer: number | null = null;
  private isUserPausing = false;
  private ytKeepAliveUrl: string | null = null;
  private ytKeepAliveAudio: HTMLAudioElement | null = null;

  private activeSlot: DeckSlot = 'A';
  private activePipeline: 'hw' | 'dsp' | 'yt' = 'hw';
  private preloadedSong: Song | null = null;
  private preloadedUrl: string | null = null;
  private preloadedBlobs = new Map<string, string>();
  private streamModeCache = new Map<string, StreamMode>();
  private resolvedVideoIdCache = new Map<string, string>();
  private prefetchController: AbortController | null = null;
  private activeBlobInUse: string | null = null;
  private crossfadeInProgress = false;
  private crossfadeDurationSec = 0;
  private loadGen = 0;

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
  private onBufferingChange?: (buffering: boolean) => void;
  private onError?: (msg: string) => void;
  private mediaActions?: MediaSessionActions;

  constructor(
    initialDsp: DspConfig,
    callbacks?: {
      onTimeUpdate?: (sec: number, durationSec?: number) => void;
      onTrackEnded?: () => void;
      onAutoAdvanced?: (nextSong: Song) => void;
      onBufferingChange?: (buffering: boolean) => void;
      onError?: (msg: string) => void;
      mediaActions?: MediaSessionActions;
    },
  ) {
    this.dsp = initialDsp;
    this.onTimeUpdate = callbacks?.onTimeUpdate;
    this.onTrackEnded = callbacks?.onTrackEnded;
    this.onAutoAdvanced = callbacks?.onAutoAdvanced;
    this.onBufferingChange = callbacks?.onBufferingChange;
    this.onError = callbacks?.onError;
    this.mediaActions = callbacks?.mediaActions;

    this.hwDecks = {
      A: this.createAudioElement('hw', 'A'),
      B: this.createAudioElement('hw', 'B'),
    };

    this.initWorkerClock();
    this.registerVisibilityListener();
    this.registerMediaSessionHandlers();
  }

  private createAudioElement(pipeline: 'hw' | 'dsp', slot: DeckSlot): HTMLAudioElement {
    const el = new Audio();
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    el.setAttribute('playsinline', '');
    el.setAttribute('webkit-playsinline', '');

    el.addEventListener('timeupdate', () => {
      if (!this.isActiveElement(pipeline, slot)) return;
      if (this.currentSong && buildSongStreamUrl(this.currentSong)) {
        this.positionSec = el.currentTime || 0;
        const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : undefined;
        this.onTimeUpdate?.(this.positionSec, dur);
        this.syncMediaPositionState(dur ?? this.currentSong.durationSec);
      }
    });

    el.addEventListener('waiting', () => {
      if (!this.isActiveElement(pipeline, slot)) return;
      this.setBuffering(true);
    });

    el.addEventListener('playing', () => {
      if (!this.isActiveElement(pipeline, slot)) return;
      this.setBuffering(false);
    });

    el.addEventListener('canplay', () => {
      if (!this.isActiveElement(pipeline, slot)) return;
      this.setBuffering(false);
    });

    el.addEventListener('error', () => {
      if (!this.isActiveElement(pipeline, slot)) return;
      this.setBuffering(false);
      const declaredUrl = el.getAttribute('data-convx-url') || '';
      const activeStreamUrl = this.currentSong ? buildSongStreamUrl(this.currentSong) : null;
      if (!declaredUrl || !activeStreamUrl || declaredUrl !== activeStreamUrl) return;

      // If an in-RAM blob URL failed, fall back once to the direct stream URL
      if (el.src.startsWith('blob:') && !declaredUrl.startsWith('blob:')) {
        this.preloadedBlobs.delete(declaredUrl);
        this.activeBlobInUse = null;
        el.src = declaredUrl;
        el.play().catch(() => {
          if (this.isPlaying && this.currentSong) {
            this.onError?.(`Could not stream "${this.currentSong.title}". Skipping to next track…`);
            this.handleDeckFinished();
          }
        });
        return;
      }

      if (this.isPlaying && this.currentSong) {
        this.onError?.(`Could not stream "${this.currentSong.title}". Skipping to next track…`);
        this.handleDeckFinished();
      }
    });

    el.addEventListener('ended', () => {
      if (!this.isActiveElement(pipeline, slot)) return;
      this.handleDeckFinished();
    });

    return el;
  }

  private isActiveElement(pipeline: 'hw' | 'dsp', slot: DeckSlot): boolean {
    return this.activePipeline === pipeline && this.activeSlot === slot;
  }

  private setBuffering(next: boolean): void {
    if (this.isBuffering === next) return;
    this.isBuffering = next;
    this.onBufferingChange?.(next);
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
    // Fallback interval if Blob Worker blocked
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
    if (this.activePipeline === 'yt') {
      this.startYtKeepAlive();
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
      window.setTimeout(ensureYtPlaying, 160);
      window.setTimeout(ensureYtPlaying, 700);
      return;
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    const activeEl = this.getActiveAudioElement();
    if (activeEl && activeEl.src) {
      if (activeEl.ended) {
        this.handleDeckFinished();
        return;
      }
      if (activeEl.paused) {
        activeEl.play().catch(() => {});
      } else {
        this.positionSec = activeEl.currentTime || this.positionSec;
        const dur = Number.isFinite(activeEl.duration) && activeEl.duration > 0 ? activeEl.duration : undefined;
        this.onTimeUpdate?.(this.positionSec, dur);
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

  public updateMediaSessionMetadata(song: Song | null, playing: boolean): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    ms.playbackState = playing ? 'playing' : 'paused';
    if (!song) return;

    let artHref = song.artworkUrl || '/pwa-512x512.png';
    try {
      artHref = new URL(artHref, window.location.origin).href;
    } catch {
      artHref = '/pwa-512x512.png';
    }

    try {
      ms.metadata = new MediaMetadata({
        title: song.title,
        artist: song.artist,
        album: song.album || 'NGAF',
        artwork: [
          { src: artHref, sizes: '192x192', type: 'image/jpeg' },
          { src: artHref, sizes: '512x512', type: 'image/jpeg' },
        ],
      });
    } catch {
      // ignore on unsupported browsers
    }
  }

  private syncMediaPositionState(durationSec: number): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    if (!('setPositionState' in navigator.mediaSession)) return;
    if (!Number.isFinite(durationSec) || durationSec <= 0) return;
    try {
      navigator.mediaSession.setPositionState({
        duration: durationSec,
        playbackRate: Math.max(0.25, Math.min(4, this.dsp.playbackRate || 1)),
        position: Math.max(0, Math.min(durationSec, this.positionSec || 0)),
      });
    } catch {
      // ignore invalid position state errors
    }
  }

  private shouldUseHwPipeline(): boolean {
    if (this.dsp.backgroundSafeAudio || this.dsp.bitPerfect) return true;
    const dspNeeded = this.dsp.eqEnabled || this.dsp.spatialEnabled;
    return !dspNeeded;
  }

  private ensureDspGraph(): AudioContext {
    if (this.ctx && this.dspDecks) return this.ctx;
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

    const deckA = this.createAudioElement('dsp', 'A');
    const deckB = this.createAudioElement('dsp', 'B');
    const srcA = ctx.createMediaElementSource(deckA);
    const srcB = ctx.createMediaElementSource(deckB);
    srcA.connect(inputBus);
    srcB.connect(inputBus);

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
    this.dspDecks = { A: deckA, B: deckB };
    this.dspSources = { A: srcA, B: srcB };

    this.applyDsp(this.dsp);
    return ctx;
  }

  private getDecks(pipeline: 'hw' | 'dsp' = this.activePipeline === 'dsp' ? 'dsp' : 'hw'): Record<DeckSlot, HTMLAudioElement> {
    if (pipeline === 'dsp' && this.dspDecks) return this.dspDecks;
    return this.hwDecks;
  }

  private getActiveAudioElement(): HTMLAudioElement {
    return this.getDecks()[this.activeSlot];
  }

  private getStandbySlot(): DeckSlot {
    return this.activeSlot === 'A' ? 'B' : 'A';
  }

  private getStandbyAudioElement(): HTMLAudioElement {
    return this.getDecks()[this.getStandbySlot()];
  }

  public applyDsp(next: DspConfig): void {
    this.dsp = next;

    // Update HW deck volume / rate directly
    for (const slot of ['A', 'B'] as DeckSlot[]) {
      if (!this.crossfadeInProgress) {
        this.hwDecks[slot].volume = slot === this.activeSlot ? Math.max(0, Math.min(1, next.volume)) : 0;
      }
      this.hwDecks[slot].playbackRate = next.playbackRate;
      if (this.dspDecks) {
        if (!this.crossfadeInProgress) {
          this.dspDecks[slot].volume = slot === this.activeSlot ? 1 : 0;
        }
        this.dspDecks[slot].playbackRate = next.playbackRate;
      }
    }

    if (this.ytPlayer && this.ytPlayerReady && this.activePipeline === 'yt') {
      try {
        this.ytPlayer.setVolume(Math.round(Math.max(0, Math.min(1, next.volume)) * 100));
        this.ytPlayer.setPlaybackRate(clampYtPlaybackRate(next.playbackRate));
      } catch {
        // ignore transient YT player state errors
      }
    }

    if (!this.ctx || !this.preampNode || !this.masterGain || !this.spatialDryGain || !this.spatialWetGain) {
      return;
    }

    const now = this.ctx.currentTime;
    const bypassAll = next.bitPerfect || next.backgroundSafeAudio;

    this.masterGain.gain.setTargetAtTime(Math.max(0, Math.min(1, next.volume)), now, 0.02);

    if (bypassAll || !next.eqEnabled) {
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

    if (bypassAll || !next.spatialEnabled) {
      this.spatialDryGain.gain.setTargetAtTime(1.0, now, 0.03);
      this.spatialWetGain.gain.setTargetAtTime(0.0, now, 0.03);
    } else {
      this.spatialDryGain.gain.setTargetAtTime(0.45, now, 0.03);
      this.spatialWetGain.gain.setTargetAtTime(0.68, now, 0.03);
    }
  }

  private cacheStreamMode(streamUrl: string, mode: StreamMode, resolvedVideoId?: string): void {
    this.streamModeCache.set(streamUrl, mode);
    if (resolvedVideoId && isValidYouTubeVideoId(resolvedVideoId)) {
      this.resolvedVideoIdCache.set(streamUrl, resolvedVideoId);
    }
    if (this.streamModeCache.size > 200) {
      const first = this.streamModeCache.keys().next().value;
      if (first) {
        this.streamModeCache.delete(first);
        this.resolvedVideoIdCache.delete(first);
      }
    }
  }

  private async probeStreamMode(
    song: Song,
    streamUrl: string,
    externalSignal?: AbortSignal,
  ): Promise<{ mode: StreamMode; resolvedVideoId?: string }> {
    if (song.localObjectUrl || song.streamUrl) return { mode: 'full' };
    if (this.preloadedBlobs.has(streamUrl)) return { mode: 'full', resolvedVideoId: song.videoId };
    const cached = this.streamModeCache.get(streamUrl);
    if (cached) {
      return {
        mode: cached,
        resolvedVideoId: this.resolvedVideoIdCache.get(streamUrl) || (isValidYouTubeVideoId(song.videoId) ? song.videoId : undefined),
      };
    }

    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 6500);
    const onAbort = () => ctrl.abort();
    externalSignal?.addEventListener('abort', onAbort, { once: true });

    try {
      const res = await fetch(apiUrl('/api/music/prepare'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tracks: [
            {
              videoId: song.videoId,
              title: song.title,
              artist: song.artist,
              durationSec: song.durationSec,
            },
          ],
        }),
        signal: ctrl.signal,
      });

      if (!res.ok) {
        const fbVid = isValidYouTubeVideoId(song.videoId) ? song.videoId : undefined;
        this.cacheStreamMode(streamUrl, 'preview-or-none', fbVid);
        return { mode: 'preview-or-none', resolvedVideoId: fbVid };
      }
      const data = (await res.json()) as {
        prepared?: Array<{ videoId?: string; resolvedVideoId?: string; ready?: boolean; isPreview?: boolean }>;
      };
      const entry =
        data.prepared?.find((p) => p?.videoId === song.videoId) ?? data.prepared?.[0];
      const resolvedVid = isValidYouTubeVideoId(entry?.resolvedVideoId)
        ? entry.resolvedVideoId
        : isValidYouTubeVideoId(song.videoId)
          ? song.videoId
          : undefined;
      const mode: StreamMode = entry?.ready && !entry.isPreview ? 'full' : 'preview-or-none';
      this.cacheStreamMode(streamUrl, mode, resolvedVid);
      return { mode, resolvedVideoId: resolvedVid };
    } catch {
      const fbVid = isValidYouTubeVideoId(song.videoId) ? song.videoId : undefined;
      return { mode: 'preview-or-none', resolvedVideoId: fbVid };
    } finally {
      window.clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onAbort);
    }
  }

  /**
   * Preloads the next song into RAM as a Blob URL (and standby <audio> deck on desktop)
   * when a verified full server audio stream exists, or pre-warms YouTube IFrame API otherwise.
   */
  public preloadNext(nextSong: Song | null): void {
    if (!nextSong) {
      this.prefetchController?.abort();
      this.prefetchController = null;
      this.preloadedSong = null;
      this.preloadedUrl = null;
      return;
    }
    const url = buildSongStreamUrl(nextSong);
    if (!url) {
      this.preloadedSong = nextSong;
      this.preloadedUrl = null;
      return;
    }
    if (this.preloadedSong?.id === nextSong.id && this.preloadedUrl === url) {
      return;
    }

    this.preloadedSong = nextSong;
    this.preloadedUrl = url;

    if (!url.startsWith('blob:') && !url.startsWith('data:') && !this.preloadedBlobs.has(url)) {
      this.prefetchController?.abort();
      const ctrl = new AbortController();
      this.prefetchController = ctrl;
      void this.prefetchStreamToBlob(nextSong, url, ctrl.signal);
    } else if (!this.dsp.backgroundSafeAudio && (this.preloadedBlobs.has(url) || !isValidYouTubeVideoId(nextSong.videoId))) {
      this.warmStandbyDeck(url);
    }
  }

  private warmStandbyDeck(streamUrl: string): void {
    if (this.dsp.backgroundSafeAudio) return;
    const standby = this.getStandbyAudioElement();
    const cachedBlob = this.preloadedBlobs.get(streamUrl);
    const deckSrc = cachedBlob || streamUrl;
    if (standby.getAttribute('data-convx-url') !== streamUrl) {
      standby.pause();
      standby.setAttribute('data-convx-url', streamUrl);
      standby.src = deckSrc;
      standby.preload = 'auto';
      standby.volume = 0;
      standby.load();
    }
  }

  private async prefetchStreamToBlob(song: Song, streamUrl: string, signal: AbortSignal): Promise<void> {
    try {
      const { mode, resolvedVideoId } = await this.probeStreamMode(song, streamUrl, signal);
      if (signal.aborted) return;

      if (mode !== 'full') {
        if (isValidYouTubeVideoId(resolvedVideoId || song.videoId)) {
          loadYouTubeIframeApi().catch(() => {});
        }
        return;
      }

      this.warmStandbyDeck(streamUrl);

      const res = await fetch(streamUrl, { signal });
      if (!res.ok || signal.aborted) return;

      const isPreviewHeader = res.headers.get('x-convx-preview') === '1';
      if (isPreviewHeader) {
        this.cacheStreamMode(streamUrl, 'preview-or-none');
        return;
      }

      const ct = res.headers.get('content-type') || '';
      if (ct.includes('text/html') || ct.includes('application/json')) return;

      const blob = await res.blob();
      if (signal.aborted || !blob || blob.size < 4096) return;

      const blobUrl = URL.createObjectURL(blob);
      this.preloadedBlobs.set(streamUrl, blobUrl);
      this.prunePreloadedBlobs();

      // If desktop standby deck is still waiting on this URL, upgrade its src to the instant RAM Blob
      if (!this.dsp.backgroundSafeAudio && this.preloadedUrl === streamUrl) {
        const standby = this.getStandbyAudioElement();
        if (standby.getAttribute('data-convx-url') === streamUrl && standby.paused && standby.readyState < 3) {
          standby.src = blobUrl;
          standby.load();
        }
      }
    } catch {
      // Ignore abort or transient network errors; direct streamUrl remains fallback
    }
  }

  private prunePreloadedBlobs(): void {
    while (this.preloadedBlobs.size > 3) {
      const oldest = this.preloadedBlobs.entries().next().value as [string, string] | undefined;
      if (!oldest) break;
      const [key, blobUrl] = oldest;
      if (key === this.preloadedUrl || blobUrl === this.activeBlobInUse) {
        // Re-insert at end so we don't evict active/next blob
        this.preloadedBlobs.delete(key);
        this.preloadedBlobs.set(key, blobUrl);
        if (this.preloadedBlobs.size <= 3) break;
        continue;
      }
      this.preloadedBlobs.delete(key);
      URL.revokeObjectURL(blobUrl);
    }
  }

  public setCrossfadeLookaheadSec(sec: number): void {
    this.crossfadeDurationSec = Math.max(0, sec);
  }

  private startYtKeepAlive(): void {
    if (typeof Audio === 'undefined') return;
    if (!this.ytKeepAliveUrl) {
      this.ytKeepAliveUrl = createSilentKeepAliveWavUrl();
    }
    if (!this.ytKeepAliveUrl) return;
    if (!this.ytKeepAliveAudio) {
      const ka = new Audio(this.ytKeepAliveUrl);
      ka.loop = true;
      ka.volume = 0.01;
      ka.setAttribute('playsinline', '');
      ka.setAttribute('webkit-playsinline', '');
      this.ytKeepAliveAudio = ka;
    }
    if (this.ytKeepAliveAudio.paused) {
      this.ytKeepAliveAudio.play().catch(() => {});
    }
  }

  private stopYtKeepAlive(): void {
    if (this.ytAutoResumeTimer !== null) {
      window.clearTimeout(this.ytAutoResumeTimer);
      this.ytAutoResumeTimer = null;
    }
    if (this.ytKeepAliveAudio && !this.ytKeepAliveAudio.paused) {
      this.ytKeepAliveAudio.pause();
    }
  }

  private stopYouTubePlayer(): void {
    this.ytPendingPlay = null;
    this.stopYtKeepAlive();
    if (this.ytPlayer && this.ytPlayerReady) {
      try {
        this.ytPlayer.pauseVideo();
      } catch {
        // ignore
      }
    }
  }

  private async playViaAudioElement(
    _song: Song,
    streamUrl: string,
    startAtSec: number,
    crossfadeSec: number,
    gen: number,
  ): Promise<void> {
    if (gen !== this.loadGen) return;

    this.stopYouTubePlayer();
    const useHw = this.shouldUseHwPipeline();
    if (!useHw) {
      const ctx = this.ensureDspGraph();
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
    }

    const nextPipeline: 'hw' | 'dsp' = useHw ? 'hw' : 'dsp';
    this.activePipeline = nextPipeline;

    const decks = this.getDecks();
    if (!this.dsp.backgroundSafeAudio) {
      const standbySlot = this.getStandbySlot();
      if (decks[standbySlot].getAttribute('data-convx-url') === streamUrl && decks[standbySlot].readyState >= 2) {
        this.activeSlot = standbySlot;
      }
    }

    this.pauseOtherDecks(nextPipeline, this.activeSlot);

    const activeEl = this.getActiveAudioElement();
    const cachedBlob = this.preloadedBlobs.get(streamUrl);
    const targetSrc = cachedBlob || streamUrl;

    if (activeEl.getAttribute('data-convx-url') !== streamUrl || (cachedBlob && activeEl.src !== cachedBlob)) {
      this.setBuffering(!cachedBlob);
      activeEl.setAttribute('data-convx-url', streamUrl);
      this.activeBlobInUse = cachedBlob || null;
      activeEl.src = targetSrc;
    } else {
      this.setBuffering(activeEl.readyState < 2);
    }

    if (startAtSec > 0 || activeEl.currentTime > 0.2) {
      try {
        activeEl.currentTime = this.positionSec;
      } catch {
        // ignore if metadata not loaded yet
      }
    }
    activeEl.playbackRate = this.dsp.playbackRate;
    activeEl.volume = this.activePipeline === 'hw' ? Math.max(0, Math.min(1, this.dsp.volume)) : 1;

    if (crossfadeSec > 0 && this.activePipeline === 'dsp' && this.ctx && this.inputBus) {
      const now = this.ctx.currentTime;
      this.inputBus.gain.cancelScheduledValues(now);
      this.inputBus.gain.setValueAtTime(0.05, now);
      this.inputBus.gain.linearRampToValueAtTime(1.0, now + Math.min(crossfadeSec, 4));
    }

    await activeEl.play().catch((err) => {
      console.warn('Audio play interrupted:', err);
    });
  }

  private async playWithYouTubePlayer(song: Song, startAtSec: number, gen: number, overrideVideoId?: string): Promise<void> {
    const targetVideoId = overrideVideoId || song.videoId;
    if (!isValidYouTubeVideoId(targetVideoId)) {
      this.setBuffering(false);
      this.onError?.(`No se encontró "${song.title}" en YouTube Music. Saltando…`);
      this.handleYtFinished();
      return;
    }
    if (gen !== this.loadGen || !this.isPlaying) return;

    this.pauseAllDecks();
    this.activePipeline = 'yt';
    this.isUserPausing = false;
    this.ytAutoResumeCount = 0;
    this.startYtKeepAlive();
    this.setBuffering(true);

    try {
      const YT = await loadYouTubeIframeApi();
      if (gen !== this.loadGen || !this.isPlaying) return;

      if (this.ytPlayer && this.ytPlayerReady) {
        this.ytPendingPlay = null;
        this.ytPlayer.unMute?.();
        this.ytPlayer.setVolume(Math.round(Math.max(0, Math.min(1, this.dsp.volume)) * 100));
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
        gen,
      };

      if (this.ytPlayer) {
        return;
      }

      if (!this.ytHostContainer && typeof document !== 'undefined') {
        const container = document.createElement('div');
        container.id = 'convx-yt-audio-container';
        container.setAttribute('aria-hidden', 'true');
        container.style.cssText =
          'position:fixed;bottom:0;right:0;width:2px;height:2px;opacity:0.002;pointer-events:none;z-index:0;overflow:hidden;';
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
        width: '2',
        height: '2',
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
              this.ytPlayer?.setVolume(Math.round(Math.max(0, Math.min(1, this.dsp.volume)) * 100));
              this.ytPlayer?.setPlaybackRate(clampYtPlaybackRate(this.dsp.playbackRate));
            } catch {
              // ignore
            }
            const pending = this.ytPendingPlay;
            this.ytPendingPlay = null;
            if (pending && pending.gen === this.loadGen && this.isPlaying && this.activePipeline === 'yt') {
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
              this.setBuffering(false);
              this.startYtKeepAlive();
              try {
                this.ytPlayer?.setVolume(Math.round(Math.max(0, Math.min(1, this.dsp.volume)) * 100));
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
              // OS / browser throttled or paused iframe while screen locked or tab backgrounded: auto-recover
              if (this.ytAutoResumeCount < 4) {
                this.ytAutoResumeCount += 1;
                if (this.ytAutoResumeTimer !== null) window.clearTimeout(this.ytAutoResumeTimer);
                this.ytAutoResumeTimer = window.setTimeout(() => {
                  this.ytAutoResumeTimer = null;
                  if (this.isPlaying && !this.isUserPausing && this.activePipeline === 'yt') {
                    try {
                      this.startYtKeepAlive();
                      this.ytPlayer?.playVideo();
                    } catch {
                      // ignore
                    }
                  }
                }, 180);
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
            this.setBuffering(false);
            const fallbackUrl = buildSongStreamUrl(this.currentSong);
            if (fallbackUrl && this.streamModeCache.get(fallbackUrl) === 'full') {
              void this.playViaAudioElement(this.currentSong, fallbackUrl, this.positionSec, 0, this.loadGen);
            } else {
              this.onError?.(`No se pudo reproducir "${this.currentSong.title}" desde YouTube Music. Saltando…`);
              this.handleYtFinished();
            }
          },
        },
      });
    } catch {
      if (gen !== this.loadGen || !this.isPlaying) return;
      const fallbackUrl = buildSongStreamUrl(song);
      if (fallbackUrl && this.streamModeCache.get(fallbackUrl) === 'full') {
        await this.playViaAudioElement(song, fallbackUrl, startAtSec, 0, gen);
      } else {
        this.setBuffering(false);
        this.onError?.(`No se pudo cargar YouTube Music para "${song.title}". Saltando…`);
        this.handleYtFinished();
      }
    }
  }

  private handleYtFinished(): void {
    if (this.ytEndedForGen === this.loadGen) return;
    this.ytEndedForGen = this.loadGen;
    this.isPlaying = false;
    this.setBuffering(false);
    this.onTrackEnded?.();
  }

  public async loadAndPlay(song: Song, startAtSec = 0, crossfadeSec = 0): Promise<void> {
    this.stopSynthTimer();
    this.crossfadeInProgress = false;
    const gen = ++this.loadGen;

    const streamUrl = buildSongStreamUrl(song);
    this.currentSong = song;
    this.positionSec = Math.max(0, startAtSec);
    this.stepIndex = Math.floor(this.positionSec * 2);
    this.isPlaying = true;
    this.lastTickMs = performance.now();
    this.updateMediaSessionMetadata(song, true);

    if (streamUrl) {
      // Local files, offline blobs, and custom explicit stream URLs always play on <audio>
      if (song.localObjectUrl || song.streamUrl) {
        await this.playViaAudioElement(song, streamUrl, startAtSec, crossfadeSec, gen);
      } else {
        const cachedMode = this.preloadedBlobs.has(streamUrl)
          ? 'full'
          : this.streamModeCache.get(streamUrl);
        const cachedVid = this.resolvedVideoIdCache.get(streamUrl);

        if (cachedMode === 'full') {
          await this.playViaAudioElement(song, streamUrl, startAtSec, crossfadeSec, gen);
        } else if (cachedMode === 'preview-or-none') {
          await this.playWithYouTubePlayer(song, startAtSec, gen, cachedVid);
        } else {
          this.pauseAllDecks();
          this.stopYouTubePlayer();
          this.setBuffering(true);
          const { mode, resolvedVideoId } = await this.probeStreamMode(song, streamUrl);
          if (gen !== this.loadGen || !this.isPlaying) return;
          if (mode === 'full') {
            await this.playViaAudioElement(song, streamUrl, startAtSec, crossfadeSec, gen);
          } else {
            await this.playWithYouTubePlayer(song, startAtSec, gen, resolvedVideoId);
          }
        }
      }
    } else {
      this.stopYouTubePlayer();
      this.pauseAllDecks();
      this.activePipeline = 'dsp';
      this.setBuffering(false);
      this.ensureDspGraph();
      if (this.ctx?.state === 'suspended') {
        await this.ctx.resume().catch(() => {});
      }
      this.startSynthSequencer(song);
    }

    if (gen === this.loadGen) {
      this.startClock();
    }
  }

  private pauseOtherDecks(keepPipeline: 'hw' | 'dsp', keepSlot: DeckSlot): void {
    for (const slot of ['A', 'B'] as DeckSlot[]) {
      if (keepPipeline !== 'hw' || keepSlot !== slot) {
        if (!this.hwDecks[slot].paused) this.hwDecks[slot].pause();
      }
      if (this.dspDecks && (keepPipeline !== 'dsp' || keepSlot !== slot)) {
        if (!this.dspDecks[slot].paused) this.dspDecks[slot].pause();
      }
    }
  }

  private pauseAllDecks(): void {
    for (const el of [this.hwDecks.A, this.hwDecks.B]) {
      if (!el.paused) el.pause();
    }
    if (this.dspDecks) {
      for (const el of [this.dspDecks.A, this.dspDecks.B]) {
        if (!el.paused) el.pause();
      }
    }
  }

  public async pause(): Promise<void> {
    this.isUserPausing = true;
    this.isPlaying = false;
    this.crossfadeInProgress = false;
    this.stopSynthTimer();
    this.pauseAllDecks();
    this.stopYouTubePlayer();
    this.stopClock();
    this.updateMediaSessionMetadata(this.currentSong, false);
  }

  public async resume(): Promise<void> {
    if (!this.currentSong) return;
    this.isUserPausing = false;
    this.ytAutoResumeCount = 0;
    this.isPlaying = true;
    this.lastTickMs = performance.now();
    this.updateMediaSessionMetadata(this.currentSong, true);

    if (this.activePipeline === 'yt') {
      if (this.ytPlayer && this.ytPlayerReady) {
        this.startYtKeepAlive();
        try {
          this.ytPlayer.setVolume(Math.round(Math.max(0, Math.min(1, this.dsp.volume)) * 100));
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
      if (this.activePipeline === 'dsp' && this.ctx?.state === 'suspended') {
        await this.ctx.resume().catch(() => {});
      }
      const activeEl = this.getActiveAudioElement();
      activeEl.playbackRate = this.dsp.playbackRate;
      activeEl.volume = this.activePipeline === 'hw' ? Math.max(0, Math.min(1, this.dsp.volume)) : 1;
      await activeEl.play().catch(() => {});
    } else {
      this.ensureDspGraph();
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

    const activeEl = this.getActiveAudioElement();
    const knownDur =
      Number.isFinite(activeEl.duration) && activeEl.duration > 0
        ? activeEl.duration
        : this.currentSong.durationSec;
    this.positionSec = Math.max(0, Math.min(knownDur, sec));
    this.stepIndex = Math.floor(this.positionSec * 2);

    if (buildSongStreamUrl(this.currentSong)) {
      activeEl.currentTime = this.positionSec;
    }
    this.onTimeUpdate?.(this.positionSec, knownDur);
    this.syncMediaPositionState(knownDur);
  }

  public getSpectrumData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.isPlaying) {
      target.fill(0);
      return false;
    }
    if (this.activePipeline === 'dsp' && this.analyser) {
      this.analyser.getByteFrequencyData(target);
      return true;
    }
    // Gentle musical spectrum animation when Hardware-Direct or YouTube pipeline is active
    const t = performance.now() / 180;
    for (let i = 0; i < target.length; i++) {
      const wave = 0.5 + 0.5 * Math.sin(t + i * 0.45) * Math.cos(t * 0.6 - i * 0.2);
      target[i] = Math.round(45 + wave * 140 * Math.max(0.25, 1 - i / target.length));
    }
    return true;
  }

  public destroy(): void {
    this.stopSynthTimer();
    this.stopClock();
    this.prefetchController?.abort();
    for (const blobUrl of this.preloadedBlobs.values()) {
      URL.revokeObjectURL(blobUrl);
    }
    this.preloadedBlobs.clear();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    this.stopYtKeepAlive();
    if (this.ytKeepAliveAudio) {
      this.ytKeepAliveAudio.src = '';
      this.ytKeepAliveAudio = null;
    }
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
    for (const el of [this.hwDecks.A, this.hwDecks.B]) {
      el.pause();
      el.removeAttribute('data-convx-url');
      el.src = '';
    }
    if (this.dspDecks) {
      for (const el of [this.dspDecks.A, this.dspDecks.B]) {
        el.pause();
        el.removeAttribute('data-convx-url');
        el.src = '';
      }
    }
    if (this.dspSources) {
      this.dspSources.A.disconnect();
      this.dspSources.B.disconnect();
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
   * Synchronously advances to the next track inside the native `ended` event.
   *
   * On mobile (`backgroundSafeAudio`), we reuse the exact same gesture-unlocked
   * `<audio>` element (`activeEl`) with the RAM-cached Blob URL so iOS Safari and
   * Android Chrome continue playback while locked without dropping OS audio focus.
   */
  private handleDeckFinished(): void {
    this.crossfadeInProgress = false;
    if (this.activePipeline === 'yt') {
      this.handleYtFinished();
      return;
    }
    const activeEl = this.getActiveAudioElement();
    const candidate = this.preloadedSong;
    const candidateUrl = this.preloadedUrl;
    const candidateIsYtOnly =
      candidate &&
      candidateUrl &&
      !candidate.localObjectUrl &&
      !candidate.streamUrl &&
      isValidYouTubeVideoId(candidate.videoId) &&
      !this.preloadedBlobs.has(candidateUrl) &&
      this.streamModeCache.get(candidateUrl) === 'preview-or-none';

    if (candidateIsYtOnly) {
      this.isPlaying = false;
      this.onTrackEnded?.();
      return;
    }

    // Repeat-one synchronous loop on the same unlocked element
    if (
      candidate &&
      candidateUrl &&
      this.currentSong &&
      candidate.id === this.currentSong.id &&
      activeEl.getAttribute('data-convx-url') === candidateUrl
    ) {
      this.positionSec = 0;
      this.isPlaying = true;
      this.setBuffering(false);
      activeEl.currentTime = 0;
      activeEl.playbackRate = this.dsp.playbackRate;
      activeEl.volume = this.activePipeline === 'hw' ? Math.max(0, Math.min(1, this.dsp.volume)) : 1;
      this.updateMediaSessionMetadata(candidate, true);
      activeEl.play().catch(() => {
        this.onTrackEnded?.();
      });
      this.onTimeUpdate?.(0, candidate.durationSec);
      this.onAutoAdvanced?.(candidate);
      return;
    }

    if (candidate && candidateUrl) {
      const cachedBlob = this.preloadedBlobs.get(candidateUrl);
      const playableUrl = cachedBlob || candidateUrl;

      // Mobile / lock-screen safe path: stay on the already-unlocked activeEl!
      if (this.dsp.backgroundSafeAudio || this.activePipeline === 'hw') {
        this.currentSong = candidate;
        this.preloadedSong = null;
        this.preloadedUrl = null;
        this.positionSec = 0;
        this.isPlaying = true;
        this.setBuffering(!cachedBlob);
        this.activeBlobInUse = cachedBlob || null;

        this.updateMediaSessionMetadata(candidate, true);
        activeEl.setAttribute('data-convx-url', candidateUrl);
        activeEl.src = playableUrl;
        activeEl.playbackRate = this.dsp.playbackRate;
        activeEl.volume = this.activePipeline === 'hw' ? Math.max(0, Math.min(1, this.dsp.volume)) : 1;
        activeEl.play().catch(() => {
          this.onTrackEnded?.();
        });

        this.onTimeUpdate?.(0, candidate.durationSec);
        this.onAutoAdvanced?.(candidate);
        return;
      }

      // Desktop / DSP path: swap to pre-buffered standby deck
      const standby = this.getStandbyAudioElement();
      if (standby.getAttribute('data-convx-url') === candidateUrl && standby.readyState >= 1) {
        const nextSlot = this.getStandbySlot();
        this.activeSlot = nextSlot;
        this.currentSong = candidate;
        this.preloadedSong = null;
        this.preloadedUrl = null;
        this.positionSec = 0;
        this.isPlaying = true;
        this.setBuffering(false);
        this.activeBlobInUse = cachedBlob || null;

        if (standby.currentTime > 0.2) standby.currentTime = 0;
        standby.playbackRate = this.dsp.playbackRate;
        standby.volume = 1;

        this.updateMediaSessionMetadata(candidate, true);
        standby.play().catch(() => {
          // Fall back to already-unlocked primary element
          activeEl.setAttribute('data-convx-url', candidateUrl);
          activeEl.src = playableUrl;
          activeEl.play().catch(() => this.onTrackEnded?.());
        });

        this.onTimeUpdate?.(0, candidate.durationSec);
        this.onAutoAdvanced?.(candidate);
        return;
      }
    }

    this.isPlaying = false;
    this.onTrackEnded?.();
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
    if (streamUrl) {
      const activeEl = this.getActiveAudioElement();

      // Missed-ended watchdog if OS suspended timer right at track completion
      if (activeEl.ended) {
        this.handleDeckFinished();
        return;
      }

      const dur = Number.isFinite(activeEl.duration) && activeEl.duration > 0 ? activeEl.duration : this.currentSong.durationSec;
      const cur = activeEl.currentTime || 0;
      this.positionSec = cur;

      // Dual-deck crossfade lookahead (desktop/DSP only; skipped in backgroundSafeAudio mobile mode)
      if (
        !this.dsp.backgroundSafeAudio &&
        this.activePipeline === 'dsp' &&
        this.crossfadeDurationSec > 0 &&
        !this.crossfadeInProgress &&
        dur > this.crossfadeDurationSec + 6 &&
        dur - cur <= this.crossfadeDurationSec &&
        this.preloadedSong &&
        this.preloadedUrl
      ) {
        const standby = this.getStandbyAudioElement();
        if (standby.getAttribute('data-convx-url') === this.preloadedUrl && standby.readyState >= 2) {
          this.crossfadeInProgress = true;
          standby.currentTime = 0;
          standby.volume = 0.04;
          standby.play().catch(() => {});
        }
      }

      if (this.crossfadeInProgress && dur > 0 && !this.dsp.backgroundSafeAudio) {
        const standby = this.getStandbyAudioElement();
        const remaining = Math.max(0, dur - cur);
        const progress = 1 - Math.min(1, remaining / Math.max(1, this.crossfadeDurationSec));
        activeEl.volume = Math.max(0, 1 - progress);
        standby.volume = Math.min(1, progress);
      }

      this.onTimeUpdate?.(cur, dur);
      this.syncMediaPositionState(dur);
      return;
    }

    // Synth track timing driven by Web Worker (survives background tabs too!)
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
