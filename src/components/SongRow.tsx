import React from 'react';
import { CheckCircle2, Heart, Loader2, MoreHorizontal, Pause, Play } from 'lucide-react';
import { Song } from '../types/music';
import { useMusic } from '../state/MusicContext';
import { ArtworkImage } from './ArtworkImage';
import { formatTime, joinByBullet } from '../utils/format';

interface SongRowProps {
  song: Song;
  index?: number;
  queueContext?: Song[];
  showArtwork?: boolean;
  trailingAction?: React.ReactNode;
}

export const SongRow: React.FC<SongRowProps> = ({
  song,
  index,
  queueContext,
  showArtwork = true,
  trailingAction,
}) => {
  const {
    currentSong,
    isPlaying,
    playSong,
    togglePlayPause,
    likedSongIds,
    toggleLikeSong,
    setContextSong,
    offlineSongIds,
    downloadingOfflineIds,
  } = useMusic();

  const isCurrent = currentSong?.id === song.id;
  const isLiked = likedSongIds.includes(song.id);
  const isOfflineSaved = offlineSongIds.includes(song.id);
  const isDownloadingOffline = downloadingOfflineIds.includes(song.id);

  const handleRowClick = () => {
    if (isCurrent) {
      togglePlayPause();
    } else {
      playSong(song, queueContext);
    }
  };

  return (
    <div
      onClick={handleRowClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleRowClick();
        }
      }}
      className={`group flex items-center gap-3.5 px-3 py-2.5 rounded-xl cursor-pointer transition-colors duration-150 border-b border-black/[0.05] dark:border-white/[0.06] last:border-b-0 ${
        isCurrent
          ? 'bg-black/[0.05] dark:bg-white/[0.08]'
          : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
      }`}
    >
      {index !== undefined && (
        <div className="w-6 text-center shrink-0 tabular-nums text-xs font-medium text-neutral-500 dark:text-neutral-400">
          {isCurrent && isPlaying ? (
            <Pause className="w-3.5 h-3.5 mx-auto text-[var(--convx-accent)]" />
          ) : isCurrent ? (
            <Play className="w-3.5 h-3.5 mx-auto text-[var(--convx-accent)]" />
          ) : (
            <span>{index + 1}</span>
          )}
        </div>
      )}

      {showArtwork && (
        <div className="relative w-12 h-12 rounded-lg overflow-hidden shrink-0 bg-neutral-200 dark:bg-neutral-800">
          <ArtworkImage src={song.artworkUrl} alt={song.title} className="w-full h-full" />
          {isCurrent && (
            <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
              {isPlaying ? (
                <Pause className="w-4 h-4 text-white fill-white" />
              ) : (
                <Play className="w-4 h-4 text-white fill-white" />
              )}
            </div>
          )}
        </div>
      )}

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          <p
            className={`text-[15px] font-medium truncate ${
              isCurrent ? 'text-[var(--convx-accent)]' : 'text-neutral-900 dark:text-white'
            }`}
          >
            {song.title}
          </p>
          {song.explicit && (
            <span
              className="text-[10px] font-semibold px-1 rounded bg-neutral-200 dark:bg-neutral-700 text-neutral-600 dark:text-neutral-300 shrink-0"
              title="Explicit"
            >
              E
            </span>
          )}
          {isDownloadingOffline ? (
            <span title="Guardando en offline" className="inline-flex shrink-0">
              <Loader2 className="w-3.5 h-3.5 text-[var(--convx-accent)] animate-spin" />
            </span>
          ) : isOfflineSaved ? (
            <span title="Disponible sin internet" className="inline-flex shrink-0">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            </span>
          ) : null}
        </div>
        <p className="text-[13px] text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
          {joinByBullet(
            song.artist,
            song.album,
            `${Math.round(song.beatGrid.bpm)} BPM`,
            song.lossless ? 'Lossless' : undefined,
          )}
        </p>
      </div>

      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          onClick={() => toggleLikeSong(song.id)}
          aria-label={isLiked ? 'Unlike song' : 'Like song'}
          className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-neutral-400 hover:text-[var(--convx-accent)] transition-colors"
        >
          <Heart
            className={`w-4 h-4 ${isLiked ? 'fill-[var(--convx-accent)] text-[var(--convx-accent)]' : ''}`}
          />
        </button>

        <span className="hidden sm:inline-block w-11 text-right text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
          {formatTime(song.durationSec)}
        </span>

        {trailingAction}

        <button
          type="button"
          onClick={() => setContextSong(song)}
          aria-label={`More options for ${song.title}`}
          className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors"
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
