import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Gauge,
  Heart,
  ListMusic,
  Mic2,
  Moon,
  Pause,
  Play,
  PlusCircle,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
} from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import { usePlayer } from '../context/PlayerContext';
import { Song } from '../types/music';
import { formatDuration } from '../utils/format';
import { Artwork } from './Artwork';

interface ExpandedPlayerProps {
  onAddToPlaylist: (song: Song) => void;
}

export const ExpandedPlayer: React.FC<ExpandedPlayerProps> = ({ onAddToPlaylist }) => {
  const {
    currentSong,
    queue,
    queueIndex,
    isPlaying,
    currentTimeSec,
    volume,
    playbackRate,
    shuffle,
    repeatMode,
    sleepTimerMin,
    playerExpanded,
    playerTab,
    settings,
    togglePlayPause,
    nextTrack,
    prevTrack,
    seek,
    setVolume,
    setPlaybackRate,
    toggleShuffle,
    cycleRepeat,
    setSleepTimer,
    setPlayerExpanded,
    setPlayerTab,
    toggleLike,
    isLiked,
    jumpToQueueIndex,
    removeFromQueue,
  } = usePlayer();

  const [bins, setBins] = useState<number[]>(new Array(16).fill(0));
  const [showSleepMenu, setShowSleepMenu] = useState(false);
  const lyricsEndRef = useRef<HTMLDivElement | null>(null);

  // Live audio frequency spectrum animation
  useEffect(() => {
    if (!playerExpanded || !isPlaying) return;
    let raf = 0;
    const tick = () => {
      const data = audioEngine.getFrequencyBins();
      const sampled = Array.from({ length: 16 }, (_, i) => data[i] ?? 0);
      setBins(sampled);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playerExpanded, isPlaying]);

  if (!playerExpanded || !currentSong) return null;

  const [bg, accent, wash] = currentSong.palette;
  const liked = isLiked(currentSong.id);

  // Active lyric index
  const lyrics = currentSong.lyrics ?? [];
  let activeLyricIdx = -1;
  for (let i = 0; i < lyrics.length; i++) {
    if (currentTimeSec >= lyrics[i].timeSec) activeLyricIdx = i;
  }

  const fontSizeClass =
    settings.lyricsFontSize === 'sm'
      ? 'text-[19px] md:text-[22px]'
      : settings.lyricsFontSize === 'lg'
        ? 'text-[26px] md:text-[32px]'
        : 'text-[22px] md:text-[26px]';

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col text-white overflow-hidden transition-all duration-500"
      style={{
        background: `radial-gradient(circle at 22% 18%, ${accent}55 0%, transparent 55%),
                     radial-gradient(circle at 80% 78%, ${bg}cc 0%, transparent 60%),
                     linear-gradient(160deg, ${bg} 0%, ${wash} 55%, #09090b 100%)`,
      }}
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between px-5 md:px-10 pt-5 pb-3 shrink-0">
        <button
          onClick={() => setPlayerExpanded(false)}
          className="p-2 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-md transition-colors cursor-pointer"
          title="Collapse player"
        >
          <ChevronDown className="w-5 h-5" />
        </button>

        {/* View Switcher Pill (Cover / Lyrics / Queue) */}
        <div className="flex items-center p-1 rounded-full bg-white/10 backdrop-blur-md border border-white/15">
          {(['cover', 'lyrics', 'queue'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setPlayerTab(tab)}
              className={`px-4 py-1.5 rounded-full text-[12.5px] font-semibold capitalize transition-all cursor-pointer ${
                playerTab === tab ? 'bg-white text-black shadow-sm' : 'text-white/75 hover:text-white'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Quality Badge */}
        <div className="hidden sm:flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-semibold tracking-wide text-white/90">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
          {currentSong.quality}
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row items-center justify-center px-6 md:px-14 py-4 gap-8 max-w-6xl w-full mx-auto">
        {playerTab === 'cover' && (
          <div className="w-full max-w-md flex flex-col items-center">
            <div
              className={`relative w-[min(76vw,340px)] h-[min(76vw,340px)] transition-transform duration-500 ${
                isPlaying ? 'scale-100' : 'scale-[0.93]'
              }`}
            >
              <Artwork
                palette={currentSong.palette}
                seed={currentSong.artworkSvgSeed}
                thumbnailUrl={currentSong.thumbnailUrl}
                title={currentSong.title}
                className="w-full h-full shadow-[0_24px_60px_rgba(0,0,0,0.55)]"
                rounded="lg"
              />
            </div>

            {/* Subtle Audio-Reactive Visualizer Strip */}
            <div className="flex items-end justify-center gap-1.5 h-6 mt-5 w-48">
              {bins.map((val, i) => (
                <div
                  key={i}
                  className="w-1.5 rounded-full bg-white/70 transition-all duration-75"
                  style={{
                    height: `${Math.max(4, Math.round((val / 255) * 24))}px`,
                    opacity: isPlaying ? 0.45 + (val / 255) * 0.55 : 0.25,
                  }}
                />
              ))}
            </div>
          </div>
        )}

        {playerTab === 'lyrics' && (
          <div className="w-full max-w-2xl h-full overflow-y-auto py-6 pr-2 space-y-5 no-scrollbar">
            {lyrics.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-white/60 space-y-2 py-20">
                <Mic2 className="w-10 h-10 opacity-50" />
                <p className="text-[16px] font-medium">No synchronized lyrics available for this track</p>
                <p className="text-[13px] opacity-75">
                  Try playing &ldquo;Refraction in Blue&rdquo;, &ldquo;Velvet Neon&rdquo;, or &ldquo;Crimson Telemetry&rdquo;.
                </p>
              </div>
            ) : (
              lyrics.map((line, i) => {
                const isActive = i === activeLyricIdx;
                const isPast = i < activeLyricIdx;
                return (
                  <button
                    key={`${line.timeSec}_${i}`}
                    onClick={() => seek(line.timeSec)}
                    className={`block w-full transition-all duration-300 cursor-pointer ${
                      settings.lyricsAlign === 'center' ? 'text-center' : 'text-left'
                    } ${fontSizeClass} font-bold leading-snug ${
                      isActive
                        ? 'text-white scale-[1.01] drop-shadow-[0_2px_12px_rgba(255,255,255,0.35)]'
                        : isPast
                          ? 'text-white/40 hover:text-white/75'
                          : 'text-white/55 hover:text-white/85'
                    }`}
                  >
                    {line.text}
                  </button>
                );
              })
            )}
            <div ref={lyricsEndRef} />
          </div>
        )}

        {playerTab === 'queue' && (
          <div className="w-full max-w-xl h-full overflow-y-auto py-2 space-y-2 pr-1">
            <div className="flex items-center justify-between px-2 pb-2">
              <h3 className="text-[16px] font-bold">Up Next ({queue.length} tracks)</h3>
              <span className="text-[12px] text-white/60">
                Playing {queueIndex + 1} of {queue.length}
              </span>
            </div>
            {queue.map((item, idx) => {
              const active = idx === queueIndex;
              return (
                <div
                  key={`${item.id}_${idx}`}
                  className={`flex items-center gap-3 p-2.5 rounded-2xl transition-colors ${
                    active ? 'bg-white/18 border border-white/20' : 'hover:bg-white/10'
                  }`}
                >
                  <button
                    onClick={() => jumpToQueueIndex(idx)}
                    className="flex items-center gap-3 flex-1 min-w-0 text-left cursor-pointer"
                  >
                    <Artwork
                      palette={item.palette}
                      seed={item.artworkSvgSeed}
                      thumbnailUrl={item.thumbnailUrl}
                      title={item.title}
                      className="w-11 h-11"
                      rounded="sm"
                      isActive={active}
                      isPlaying={active && isPlaying}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-semibold truncate">{item.title}</div>
                      <div className="text-[12px] text-white/65 truncate">
                        {item.artist} · {formatDuration(item.durationSec)}
                      </div>
                    </div>
                  </button>
                  {queue.length > 1 && (
                    <button
                      onClick={() => removeFromQueue(idx)}
                      className="p-2 rounded-full hover:bg-white/10 text-white/50 hover:text-white cursor-pointer"
                      title="Remove from queue"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Controls Dock */}
      <div className="w-full max-w-xl mx-auto px-6 pb-8 pt-2 space-y-4 shrink-0">
        {/* Track Meta + Actions */}
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="text-[20px] md:text-[22px] font-bold truncate">{currentSong.title}</div>
            <div className="text-[14px] text-white/75 truncate">
              {currentSong.artist} — {currentSong.album}
            </div>
            <div className="text-[11px] text-white/55 mt-0.5 flex items-center gap-2">
              <span>{currentSong.bpm} BPM</span>
              <span>•</span>
              <span>Key {currentSong.musicalKey}</span>
              <span>•</span>
              <span>{currentSong.genre}</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => toggleLike(currentSong.id)}
              className="p-2.5 rounded-full bg-white/10 hover:bg-white/18 transition-colors cursor-pointer"
              title={liked ? 'Remove from Liked' : 'Like song'}
            >
              <Heart
                className={`w-5 h-5 ${liked ? 'fill-[#FF453A] text-[#FF453A]' : 'text-white/85'}`}
              />
            </button>
            <button
              onClick={() => onAddToPlaylist(currentSong)}
              className="p-2.5 rounded-full bg-white/10 hover:bg-white/18 transition-colors cursor-pointer"
              title="Add to playlist"
            >
              <PlusCircle className="w-5 h-5 text-white/85" />
            </button>
          </div>
        </div>

        {/* Scrubber */}
        <div className="space-y-1.5">
          <input
            type="range"
            min={0}
            max={currentSong.durationSec || 1}
            step={0.5}
            value={currentTimeSec}
            onChange={(e) => seek(Number(e.target.value))}
            className="w-full accent-white h-1.5 rounded-full bg-white/20 cursor-pointer"
          />
          <div className="flex justify-between text-[11.5px] font-medium text-white/65 tabular-nums">
            <span>{formatDuration(currentTimeSec)}</span>
            <span>-{formatDuration(Math.max(0, currentSong.durationSec - currentTimeSec))}</span>
          </div>
        </div>

        {/* Transport Controls */}
        <div className="flex items-center justify-between px-2">
          <button
            onClick={toggleShuffle}
            className={`p-2 rounded-full transition-colors cursor-pointer ${
              shuffle ? 'text-white bg-white/15' : 'text-white/55 hover:text-white'
            }`}
            title="Shuffle"
          >
            <Shuffle className="w-5 h-5" />
          </button>

          <button
            onClick={prevTrack}
            className="p-2.5 rounded-full hover:bg-white/12 transition-colors cursor-pointer"
            title="Previous"
          >
            <SkipBack className="w-7 h-7 fill-current" />
          </button>

          <button
            onClick={togglePlayPause}
            className="w-16 h-16 rounded-full bg-white text-black flex items-center justify-center shadow-lg hover:scale-105 active:scale-95 transition-transform cursor-pointer"
            title={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? (
              <Pause className="w-7 h-7 fill-current" />
            ) : (
              <Play className="w-7 h-7 fill-current ml-0.5" />
            )}
          </button>

          <button
            onClick={nextTrack}
            className="p-2.5 rounded-full hover:bg-white/12 transition-colors cursor-pointer"
            title="Next"
          >
            <SkipForward className="w-7 h-7 fill-current" />
          </button>

          <button
            onClick={cycleRepeat}
            className={`p-2 rounded-full transition-colors cursor-pointer ${
              repeatMode !== 'off' ? 'text-white bg-white/15' : 'text-white/55 hover:text-white'
            }`}
            title={`Repeat: ${repeatMode}`}
          >
            {repeatMode === 'one' ? <Repeat1 className="w-5 h-5" /> : <Repeat className="w-5 h-5" />}
          </button>
        </div>

        {/* Volume + Speed + Sleep Timer */}
        <div className="flex items-center justify-between gap-4 pt-1 relative">
          <div className="flex items-center gap-2.5 flex-1">
            <Volume2 className="w-4 h-4 text-white/65 shrink-0" />
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={volume}
              onChange={(e) => setVolume(Number(e.target.value))}
              className="w-full accent-white h-1 bg-white/20 rounded-full cursor-pointer"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                const speeds = [0.75, 1.0, 1.25, 1.5];
                const next = speeds[(speeds.indexOf(playbackRate) + 1) % speeds.length];
                setPlaybackRate(next);
              }}
              className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-[12px] font-semibold flex items-center gap-1 cursor-pointer"
              title="Playback speed"
            >
              <Gauge className="w-3.5 h-3.5" />
              {playbackRate}x
            </button>

            <button
              onClick={() => setShowSleepMenu((s) => !s)}
              className={`px-2.5 py-1 rounded-full text-[12px] font-semibold flex items-center gap-1 cursor-pointer ${
                sleepTimerMin ? 'bg-white text-black' : 'bg-white/10 hover:bg-white/20'
              }`}
              title="Sleep timer"
            >
              <Moon className="w-3.5 h-3.5" />
              {sleepTimerMin ? `${sleepTimerMin}m` : 'Sleep'}
            </button>

            <button
              onClick={() => setPlayerTab(playerTab === 'queue' ? 'cover' : 'queue')}
              className="p-2 rounded-full bg-white/10 hover:bg-white/20 cursor-pointer"
              title="Queue"
            >
              <ListMusic className="w-4 h-4" />
            </button>
          </div>

          {showSleepMenu && (
            <div className="absolute right-0 bottom-11 p-2 rounded-2xl convx-glass flex items-center gap-1.5 z-10">
              {[null, 5, 15, 30, 60].map((m) => (
                <button
                  key={String(m)}
                  onClick={() => {
                    setSleepTimer(m);
                    setShowSleepMenu(false);
                  }}
                  className={`px-2.5 py-1 rounded-full text-[12px] font-semibold cursor-pointer ${
                    sleepTimerMin === m ? 'bg-white text-black' : 'hover:bg-white/15'
                  }`}
                >
                  {m === null ? 'Off' : `${m}m`}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
