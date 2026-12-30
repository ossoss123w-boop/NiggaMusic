import { EQ_FREQUENCIES } from '../data/catalog';
import { Song } from '../types/music';

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  setVolume: (volume: number) => void;
  setPlaybackRate: (rate: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  loadVideoById: (videoId: string) => void;
  cueVideoById: (videoId: string) => void;
  getVideoData?: () => { video_id?: string };
}

interface YTGlobal {
  Player: new (
    el: HTMLElement | string,
    opts: {
      width?: number;
      height?: number;
      videoId?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: () => void;
        onStateChange?: (e: { data: number }) => void;
        onError?: (e: { data: number }) => void;
      };
    }
  ) => YTPlayerInstance;
}

declare global {
  interface Window {
    YT?: YTGlobal;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTGlobal> | null = null;

function loadYouTubeIframeApi(): Promise<YTGlobal> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('No window'));
  }
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (!ytApiPromise) {
    ytApiPromise = new Promise<YTGlobal>((resolve, reject) => {
      const prevReady = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        prevReady?.();
        if (window.YT?.Player) {
          resolve(window.YT);
        } else {
          ytApiPromise = null;
          reject(new Error('YouTube API failed to initialize'));
        }
      };

      const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
      if (!existing) {
        const script = document.createElement('script');
        script.src = 'https://www.youtube.com/iframe_api';
        script.async = true;
        script.onerror = () => {
          ytApiPromise = null;
          reject(new Error('Failed to load YouTube IFrame API'));
        };
        document.head.appendChild(script);
      }
    });
  }
  return ytApiPromise;
}

/**
 * Unified Audio Engine for Convx Music:
 * - Full-length YouTube Integrated Player (YT.Player) for YouTube Music tracks (zero 30s limits).
 * - Persistent HTMLAudioElement + 10-Band Web Audio EQ for local files and Audius/direct MP3 tracks.
 * - Background-ready Media Session API integration & procedural Web Audio fallback.
 */
export class ConvxAudioEngine {
  private ctx: AudioContext | null = null;
  private eqFilters: BiquadFilterNode[] = [];
  private preampNode: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private spatialDelay: DelayNode | null = null;
  private spatialWet: GainNode | null = null;

  private audioEl: HTMLAudioElement | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private preloadedTrackId: string | null = null;

  private ytPlayer: YTPlayerInstance | null = null;
  private ytReady = false;
  private ytInitializing = false;
  private pendingYtLoad: { videoId: string; autoplay: boolean } | null = null;
  private ytProgressInterval: number | null = null;
  private activeMode: 'audio' | 'youtube' | 'synth' = 'synth';
  private ytKnownDurationSec = 0;

  private synthInterval: number | null = null;
  private progressInterval: number | null = null;
  private currentSong: Song | null = null;
  private isPlayingState = false;
  private currentTimeSec = 0;
  private volume = 0.85;
  private playbackRate = 1.0;
  private stepIndex = 0;
  private eqBands = new Array(10).fill(0);
  private preampDb = 0;
  private spatialEnabled = false;

  private onTimeUpdate?: (sec: number) => void;
  private onDurationUpdate?: (sec: number) => void;
  private onEnded?: () => void;
  private onNextAction?: () => void;
  private onPrevAction?: () => void;
  private onPlayStateChange?: (playing: boolean) => void;
  private onStreamError?: (song: Song) => void;

  public setCallbacks(handlers: {
    onTimeUpdate: (sec: number) => void;
    onDurationUpdate: (sec: number) => void;
    onEnded: () => void;
    onNextAction: () => void;
    onPrevAction: () => void;
    onPlayStateChange: (playing: boolean) => void;
    onStreamError: (song: Song) => void;
  }) {
    this.onTimeUpdate = handlers.onTimeUpdate;
    this.onDurationUpdate = handlers.onDurationUpdate;
    this.onEnded = handlers.onEnded;
    this.onNextAction = handlers.onNextAction;
    this.onPrevAction = handlers.onPrevAction;
    this.onPlayStateChange = handlers.onPlayStateChange;
    this.onStreamError = handlers.onStreamError;
    this.registerMediaSessionHandlers();
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      this.preampNode = this.ctx.createGain();
      this.masterGain = this.ctx.createGain();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 64;
      this.analyser.smoothingTimeConstant = 0.82;

      this.spatialDelay = this.ctx.createDelay(0.1);
      this.spatialDelay.delayTime.value = 0.018;
      this.spatialWet = this.ctx.createGain();
      this.spatialWet.gain.value = this.spatialEnabled ? 0.16 : 0;

      this.eqFilters = EQ_FREQUENCIES.map((freq, idx) => {
        const filter = this.ctx!.createBiquadFilter();
        filter.type =
          idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
        filter.frequency.value = freq;
        filter.Q.value = 1.2;
        filter.gain.value = this.eqBands[idx] ?? 0;
        return filter;
      });

      let prev: AudioNode = this.preampNode;
      for (const f of this.eqFilters) {
        prev.connect(f);
        prev = f;
      }
      prev.connect(this.masterGain);
      prev.connect(this.spatialDelay);
      this.spatialDelay.connect(this.spatialWet);
      this.spatialWet.connect(this.masterGain);

      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      this.applyPreamp();
      this.applyVolume();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private ensureAudioElement(): HTMLAudioElement {
    if (!this.audioEl) {
      const audio = new Audio();
      audio.preload = 'auto';
      audio.setAttribute('playsinline', 'true');

      audio.addEventListener('timeupdate', () => {
        if (this.activeMode !== 'audio') return;
        this.currentTimeSec = audio.currentTime;
        this.onTimeUpdate?.(this.currentTimeSec);
        this.updateMediaSessionPosition();
      });

      audio.addEventListener('loadedmetadata', () => {
        if (this.activeMode !== 'audio') return;
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          this.onDurationUpdate?.(Math.round(audio.duration));
          this.updateMediaSessionPosition();
        }
      });

      audio.addEventListener('play', () => {
        if (this.activeMode !== 'audio') return;
        if (this.ctx?.state === 'suspended') {
          void this.ctx.resume();
        }
        this.isPlayingState = true;
        this.onPlayStateChange?.(true);
        this.updateMediaSessionPlaybackState('playing');
      });

      audio.addEventListener('pause', () => {
        if (this.activeMode !== 'audio') return;
        if (!audio.ended) {
          this.isPlayingState = false;
          this.onPlayStateChange?.(false);
          this.updateMediaSessionPlaybackState('paused');
        }
      });

      audio.addEventListener('ended', () => {
        if (this.activeMode !== 'audio') return;
        this.onEnded?.();
      });

      audio.addEventListener('error', () => {
        if (this.activeMode !== 'audio' || !this.currentSong) return;
        if (this.currentSong.synth) {
          this.activeMode = 'synth';
          this.startSynthLoop();
        } else {
          this.onStreamError?.(this.currentSong);
        }
      });

      this.audioEl = audio;
    }

    if (this.ctx && this.preampNode && !this.mediaSource) {
      try {
        this.mediaSource = this.ctx.createMediaElementSource(this.audioEl);
        this.mediaSource.connect(this.preampNode);
      } catch {
        // already connected
      }
    }

    return this.audioEl;
  }

  private usesYouTubeEmbed(song: Song | null = this.currentSong): boolean {
    if (!song) return false;
    if (song.audioUrl || song.isLocal || song.provider === 'audius' || song.provider === 'synth') {
      return false;
    }
    return /^[A-Za-z0-9_-]{11}$/.test(song.id);
  }

  private usesAudioElement(song: Song | null = this.currentSong): boolean {
    if (!song || this.usesYouTubeEmbed(song)) return false;
    return Boolean(song.audioUrl || song.provider === 'audius');
  }

  private getMediaSrc(song: Song): string {
    if (song.audioUrl) return song.audioUrl;
    const params = new URLSearchParams();
    if (song.title) params.set('title', song.title);
    if (song.artist) params.set('artist', song.artist);
    return `/api/music/stream/${encodeURIComponent(song.id)}?${params.toString()}`;
  }

  private startYtProgressLoop() {
    this.stopYtProgressLoop();
    this.ytProgressInterval = window.setInterval(() => {
      if (this.activeMode !== 'youtube' || !this.isPlayingState || !this.ytPlayer || !this.ytReady) {
        return;
      }
      try {
        const cur = this.ytPlayer.getCurrentTime();
        const dur = this.ytPlayer.getDuration();
        if (Number.isFinite(dur) && dur > 0) {
          const rounded = Math.round(dur);
          if (Math.abs(rounded - this.ytKnownDurationSec) > 1) {
            this.ytKnownDurationSec = rounded;
            this.onDurationUpdate?.(rounded);
          }
        }
        if (Number.isFinite(cur) && cur >= 0) {
          this.currentTimeSec = cur;
          this.onTimeUpdate?.(cur);
          this.updateMediaSessionPosition(dur > 0 ? dur : undefined);
        }
      } catch {
        // player not ready
      }
    }, 250);
  }

  private stopYtProgressLoop() {
    if (this.ytProgressInterval !== null) {
      window.clearInterval(this.ytProgressInterval);
      this.ytProgressInterval = null;
    }
  }

  private async loadYouTubeTrack(videoId: string, autoplay: boolean) {
    this.pendingYtLoad = { videoId, autoplay };
    this.ytKnownDurationSec = 0;

    if (this.ytPlayer && this.ytReady) {
      try {
        this.ytPlayer.setVolume(Math.round(this.volume * 100));
        this.ytPlayer.setPlaybackRate(this.playbackRate);
        if (autoplay) {
          this.ytPlayer.loadVideoById(videoId);
        } else {
          this.ytPlayer.cueVideoById(videoId);
        }
      } catch {
        if (this.currentSong) this.onStreamError?.(this.currentSong);
      }
      return;
    }

    if (this.ytInitializing) return;
    this.ytInitializing = true;

    try {
      const YT = await loadYouTubeIframeApi();
      if (this.ytPlayer) return;

      let host = document.getElementById('convx-yt-host');
      if (!host) {
        host = document.createElement('div');
        host.id = 'convx-yt-host';
        host.setAttribute('aria-hidden', 'true');
        host.style.position = 'fixed';
        host.style.right = '0';
        host.style.bottom = '0';
        host.style.width = '240px';
        host.style.height = '135px';
        host.style.opacity = '0.001';
        host.style.pointerEvents = 'none';
        host.style.zIndex = '-1';
        host.style.overflow = 'hidden';
        const inner = document.createElement('div');
        inner.id = 'convx-yt-iframe';
        host.appendChild(inner);
        document.body.appendChild(host);
      }

      const initial = this.pendingYtLoad ?? { videoId, autoplay };
      this.ytPlayer = new YT.Player('convx-yt-iframe', {
        width: 240,
        height: 135,
        videoId: initial.videoId,
        playerVars: {
          autoplay: initial.autoplay ? 1 : 0,
          controls: 0,
          disablekb: 1,
          fs: 0,
          iv_load_policy: 3,
          modestbranding: 1,
          playsinline: 1,
          rel: 0,
          origin: window.location.origin,
        },
        events: {
          onReady: () => {
            this.ytReady = true;
            this.ytInitializing = false;
            if (!this.ytPlayer) return;
            this.ytPlayer.setVolume(Math.round(this.volume * 100));
            this.ytPlayer.setPlaybackRate(this.playbackRate);
            const latest = this.pendingYtLoad;
            if (latest && latest.videoId !== initial.videoId) {
              if (latest.autoplay) {
                this.ytPlayer.loadVideoById(latest.videoId);
              } else {
                this.ytPlayer.cueVideoById(latest.videoId);
              }
            } else if (latest?.autoplay) {
              this.ytPlayer.playVideo();
            }
          },
          onStateChange: (event) => {
            if (this.activeMode !== 'youtube') return;
            const loadedId = this.ytPlayer?.getVideoData?.()?.video_id;
            if (loadedId && this.currentSong && loadedId !== this.currentSong.id) {
              return;
            }
            if (event.data === 1) {
              // PLAYING
              this.isPlayingState = true;
              this.onPlayStateChange?.(true);
              this.updateMediaSessionPlaybackState('playing');
              const dur = this.ytPlayer?.getDuration?.() ?? 0;
              if (Number.isFinite(dur) && dur > 0) {
                const rounded = Math.round(dur);
                this.ytKnownDurationSec = rounded;
                this.onDurationUpdate?.(rounded);
              }
              this.startYtProgressLoop();
            } else if (event.data === 2) {
              // PAUSED
              this.isPlayingState = false;
              this.onPlayStateChange?.(false);
              this.updateMediaSessionPlaybackState('paused');
              this.stopYtProgressLoop();
            } else if (event.data === 0) {
              // ENDED
              this.stopYtProgressLoop();
              this.onEnded?.();
            }
          },
          onError: () => {
            if (this.activeMode !== 'youtube' || !this.currentSong) return;
            this.stopYtProgressLoop();
            this.onStreamError?.(this.currentSong);
          },
        },
      });
    } catch {
      this.ytInitializing = false;
      if (this.currentSong) {
        this.onStreamError?.(this.currentSong);
      }
    }
  }

  public preloadTrack(song: Song | null) {
    if (!song || !this.usesAudioElement(song) || song.audioUrl) return;
    if (this.preloadedTrackId === song.id) return;
    this.preloadedTrackId = song.id;
    void fetch(this.getMediaSrc(song), {
      headers: { Range: 'bytes=0-65535' },
    }).catch(() => {});
  }

  public loadSong(song: Song, autoplay = true) {
    this.stopLoops();
    this.stopYtProgressLoop();
    if (this.audioEl) {
      this.audioEl.pause();
    }
    if (this.ytPlayer && this.ytReady && !this.usesYouTubeEmbed(song)) {
      try {
        this.ytPlayer.pauseVideo();
      } catch {
        // ignore
      }
    }

    this.currentSong = song;
    this.currentTimeSec = 0;
    this.stepIndex = 0;
    this.onTimeUpdate?.(0);
    this.updateMediaSessionMetadata(song);

    if (this.usesYouTubeEmbed(song)) {
      this.activeMode = 'youtube';
      this.isPlayingState = autoplay;
      this.updateMediaSessionPlaybackState(autoplay ? 'playing' : 'paused');
      void this.loadYouTubeTrack(song.id, autoplay);
      return;
    }

    if (this.usesAudioElement(song)) {
      this.activeMode = 'audio';
      if (autoplay) {
        this.ensureContext();
      }
      const el = this.ensureAudioElement();
      el.src = this.getMediaSrc(song);
      el.playbackRate = this.playbackRate;
      el.volume = this.volume;
      el.currentTime = 0;
      if (autoplay) {
        this.play();
      } else {
        this.isPlayingState = false;
        this.updateMediaSessionPlaybackState('paused');
      }
      return;
    }

    this.activeMode = 'synth';
    if (autoplay) {
      this.play();
    } else {
      this.isPlayingState = false;
      this.updateMediaSessionPlaybackState('paused');
    }
  }

  public play() {
    if (!this.currentSong) return;
    this.isPlayingState = true;
    this.updateMediaSessionPlaybackState('playing');

    if (this.activeMode === 'youtube') {
      if (this.ytPlayer && this.ytReady) {
        try {
          this.ytPlayer.playVideo();
          this.startYtProgressLoop();
        } catch {
          void this.loadYouTubeTrack(this.currentSong.id, true);
        }
      } else {
        void this.loadYouTubeTrack(this.currentSong.id, true);
      }
      return;
    }

    this.ensureContext();

    if (this.activeMode === 'audio') {
      const el = this.ensureAudioElement();
      el.playbackRate = this.playbackRate;
      el.volume = this.volume;
      void el.play().catch(() => {
        if (this.currentSong?.synth) {
          this.activeMode = 'synth';
          this.startSynthLoop();
        }
      });
    } else {
      this.startSynthLoop();
    }
  }

  public pause() {
    this.isPlayingState = false;
    this.stopLoops();
    this.stopYtProgressLoop();
    if (this.audioEl) {
      this.audioEl.pause();
    }
    if (this.ytPlayer && this.ytReady) {
      try {
        this.ytPlayer.pauseVideo();
      } catch {
        // ignore
      }
    }
    this.updateMediaSessionPlaybackState('paused');
  }

  public seek(sec: number) {
    if (!this.currentSong) return;
    const maxDur =
      this.activeMode === 'youtube' && this.ytKnownDurationSec > 0
        ? this.ytKnownDurationSec
        : this.currentSong.durationSec || sec;
    const clamped = Math.max(0, Math.min(sec, maxDur));
    this.currentTimeSec = clamped;
    this.onTimeUpdate?.(clamped);

    if (this.activeMode === 'youtube' && this.ytPlayer && this.ytReady) {
      try {
        this.ytPlayer.seekTo(clamped, true);
      } catch {
        // ignore
      }
    } else if (this.activeMode === 'audio' && this.audioEl) {
      this.audioEl.currentTime = clamped;
    }
    this.updateMediaSessionPosition(maxDur);
  }

  public setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, vol));
    this.applyVolume();
    if (this.audioEl) {
      this.audioEl.volume = this.volume;
    }
    if (this.ytPlayer && this.ytReady) {
      try {
        this.ytPlayer.setVolume(Math.round(this.volume * 100));
      } catch {
        // ignore
      }
    }
  }

  private applyVolume() {
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
  }

  public setPlaybackRate(rate: number) {
    this.playbackRate = rate;
    if (this.audioEl) {
      this.audioEl.playbackRate = rate;
    }
    if (this.ytPlayer && this.ytReady) {
      try {
        this.ytPlayer.setPlaybackRate(rate);
      } catch {
        // ignore
      }
    }
    if (this.isPlayingState && this.activeMode === 'synth') {
      this.startSynthLoop();
    }
    this.updateMediaSessionPosition();
  }

  public setEqBands(bands: number[], preampDb: number) {
    this.eqBands = [...bands];
    this.preampDb = preampDb;
    if (this.ctx) {
      this.eqFilters.forEach((f, idx) => {
        f.gain.setTargetAtTime(this.eqBands[idx] ?? 0, this.ctx!.currentTime, 0.03);
      });
      this.applyPreamp();
    }
  }

  public setSpatialAudio(enabled: boolean) {
    this.spatialEnabled = enabled;
    if (this.spatialWet && this.ctx) {
      this.spatialWet.gain.setTargetAtTime(enabled ? 0.16 : 0, this.ctx.currentTime, 0.04);
    }
  }

  private applyPreamp() {
    if (this.preampNode && this.ctx) {
      const linear = Math.pow(10, this.preampDb / 20);
      this.preampNode.gain.setTargetAtTime(linear, this.ctx.currentTime, 0.03);
    }
  }

  public getFrequencyBins(): Uint8Array {
    if (!this.isPlayingState) {
      return new Uint8Array(16);
    }
    if (this.activeMode === 'youtube') {
      const t = performance.now() / 180;
      const out = new Uint8Array(16);
      for (let i = 0; i < 16; i++) {
        const wave = Math.sin(t + i * 0.65) * 0.5 + Math.cos(t * 0.7 - i * 0.4) * 0.5;
        out[i] = Math.round(70 + ((wave + 1) / 2) * 140);
      }
      return out;
    }
    if (!this.analyser) {
      return new Uint8Array(16);
    }
    const data = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(data);
    return data;
  }

  private updateMediaSessionMetadata(song: Song) {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      const artwork: MediaImage[] = song.thumbnailUrl
        ? [
            { src: song.thumbnailUrl, sizes: '512x512', type: 'image/jpeg' },
            { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          ]
        : [
            { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
            { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          ];
      navigator.mediaSession.metadata = new MediaMetadata({
        title: song.title,
        artist: song.artist,
        album: song.album,
        artwork,
      });
    } catch {
      // Ignore unsupported MediaMetadata environments
    }
  }

  private updateMediaSessionPlaybackState(state: MediaSessionPlaybackState) {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState = state;
    } catch {
      // ignore
    }
  }

  private updateMediaSessionPosition(explicitDuration?: number) {
    if (
      typeof navigator === 'undefined' ||
      !('mediaSession' in navigator) ||
      typeof navigator.mediaSession.setPositionState !== 'function'
    ) {
      return;
    }
    const duration =
      explicitDuration && Number.isFinite(explicitDuration) && explicitDuration > 0
        ? explicitDuration
        : this.activeMode === 'audio' && this.audioEl && Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0
          ? this.audioEl.duration
          : this.ytKnownDurationSec > 0 && this.activeMode === 'youtube'
            ? this.ytKnownDurationSec
            : this.currentSong?.durationSec ?? 0;
    if (duration <= 0) return;
    try {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: this.playbackRate,
        position: Math.min(this.currentTimeSec, duration),
      });
    } catch {
      // ignore invalid position
    }
  }

  private registerMediaSessionHandlers() {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const safeSet = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // unsupported action
      }
    };
    safeSet('play', () => {
      this.play();
      this.onPlayStateChange?.(true);
    });
    safeSet('pause', () => {
      this.pause();
      this.onPlayStateChange?.(false);
    });
    safeSet('previoustrack', () => this.onPrevAction?.());
    safeSet('nexttrack', () => this.onNextAction?.());
    safeSet('seekto', (details) => {
      if (typeof details.seekTime === 'number') {
        this.seek(details.seekTime);
      }
    });
    safeSet('seekbackward', (details) => {
      this.seek(this.currentTimeSec - (details.seekOffset ?? 10));
    });
    safeSet('seekforward', (details) => {
      this.seek(this.currentTimeSec + (details.seekOffset ?? 10));
    });
  }

  private stopLoops() {
    if (this.synthInterval !== null) {
      window.clearInterval(this.synthInterval);
      this.synthInterval = null;
    }
    if (this.progressInterval !== null) {
      window.clearInterval(this.progressInterval);
      this.progressInterval = null;
    }
  }

  private startSynthLoop() {
    this.stopLoops();
    if (!this.currentSong) return;

    const spec = this.currentSong.synth ?? {
      bpm: 96,
      rootMidi: 60,
      scale: [0, 2, 4, 5, 7, 9, 11],
      chords: [
        [0, 4, 7, 11],
        [-3, 0, 4, 7],
      ],
      waveform: 'sine' as const,
      padCutoff: 1200,
      mood: 'ambient' as const,
    };

    const beatMs = 60_000 / (spec.bpm * this.playbackRate) / 2;
    this.triggerSynthStep(spec);

    this.synthInterval = window.setInterval(() => {
      if (!this.isPlayingState) return;
      this.triggerSynthStep(spec);
    }, beatMs);

    let lastTick = performance.now();
    this.progressInterval = window.setInterval(() => {
      if (!this.isPlayingState || !this.currentSong) return;
      const now = performance.now();
      const dt = ((now - lastTick) / 1000) * this.playbackRate;
      lastTick = now;
      this.currentTimeSec += dt;
      if (this.currentTimeSec >= this.currentSong.durationSec) {
        this.currentTimeSec = this.currentSong.durationSec;
        this.onTimeUpdate?.(this.currentTimeSec);
        this.onEnded?.();
      } else {
        this.onTimeUpdate?.(this.currentTimeSec);
      }
    }, 100);
  }

  private triggerSynthStep(spec: NonNullable<Song['synth']>) {
    if (!this.ctx || !this.preampNode) return;
    const now = this.ctx.currentTime;
    const step = this.stepIndex++;
    const chordIdx = Math.floor(step / 8) % spec.chords.length;
    const chord = spec.chords[chordIdx];

    if (step % 8 === 0) {
      const padDuration = (60 / (spec.bpm * this.playbackRate)) * 4;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = spec.padCutoff;

      const padGain = this.ctx.createGain();
      padGain.gain.setValueAtTime(0.0001, now);
      padGain.gain.exponentialRampToValueAtTime(0.065, now + 0.18);
      padGain.gain.exponentialRampToValueAtTime(0.0001, now + padDuration);

      filter.connect(padGain);
      padGain.connect(this.preampNode);

      chord.forEach((semi) => {
        const osc = this.ctx!.createOscillator();
        osc.type = spec.waveform;
        osc.frequency.value = midiToFreq(spec.rootMidi + semi - 12);
        osc.connect(filter);
        osc.start(now);
        osc.stop(now + padDuration + 0.05);
      });

      const bassOsc = this.ctx.createOscillator();
      const bassGain = this.ctx.createGain();
      bassOsc.type = 'sine';
      bassOsc.frequency.value = midiToFreq(spec.rootMidi + chord[0] - 24);
      bassGain.gain.setValueAtTime(0.0001, now);
      bassGain.gain.exponentialRampToValueAtTime(0.11, now + 0.08);
      bassGain.gain.exponentialRampToValueAtTime(0.0001, now + padDuration * 0.9);
      bassOsc.connect(bassGain);
      bassGain.connect(this.preampNode);
      bassOsc.start(now);
      bassOsc.stop(now + padDuration);
    }

    if (step % 2 === 0 || spec.mood === 'electronic' || spec.mood === 'upbeat') {
      const noteOffset = spec.scale[(step * 3 + chordIdx) % spec.scale.length];
      const octaveBoost = step % 4 === 0 ? 12 : 0;
      const freq = midiToFreq(spec.rootMidi + noteOffset + octaveBoost);

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = spec.mood === 'electronic' ? 'triangle' : 'sine';
      osc.frequency.value = freq;

      const pluckLen = spec.mood === 'ambient' ? 0.85 : 0.42;
      const peak = spec.mood === 'ambient' ? 0.045 : 0.06;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(peak, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + pluckLen);

      osc.connect(gain);
      gain.connect(this.preampNode);
      osc.start(now);
      osc.stop(now + pluckLen + 0.03);
    }
  }
}

export const audioEngine = new ConvxAudioEngine();
