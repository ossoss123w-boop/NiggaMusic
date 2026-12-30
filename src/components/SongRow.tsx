import React from 'react';
import { Heart, ListPlus, Play, PlusCircle } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { Song } from '../types/music';
import { formatDuration } from '../utils/format';
import { Artwork } from './Artwork';

interface SongRowProps {
  song: Song;
  queueContext?: Song[];
  index?: number;
  onAddToPlaylist?: (song: Song) => void;
  trailingAction?: React.ReactNode;
}

export const SongRow: React.FC<SongRowProps> = ({
  song,
  queueContext,
  index,
  onAddToPlaylist,
  trailingAction,
}) => {
  const {
    currentSong,
    isPlaying,
    playSong,
    togglePlayPause,
    toggleLike,
    isLiked,
    addToQueueNext,
    settings,
  } = usePlayer();

  const active = currentSong?.id === song.id;
  const liked = isLiked(song.id);

  const handleRowClick = () => {
    if (active) {
      togglePlayPause();
    } else {
      playSong(song, queueContext);
    }
  };

  return (
    <div
      className={`group flex items-center gap-3 px-3 py-2 rounded-2xl transition-colors ${
        active ? 'bg-white/12' : 'hover:bg-white/7'
      }`}
    >
      {typeof index === 'number' && (
        <span className="w-5 text-center text-[12px] font-semibold tabular-nums text-[var(--convx-text-tertiary)]">
          {index + 1}
        </span>
      )}

      <button
        onClick={handleRowClick}
        className="flex items-center gap-3 flex-1 min-w-0 text-left cursor-pointer"
      >
        <div className="relative">
          <Artwork
            palette={song.palette}
            seed={song.artworkSvgSeed}
            thumbnailUrl={song.thumbnailUrl}
            title={song.title}
            className="w-12 h-12"
            rounded="sm"
            isActive={active}
            isPlaying={active && isPlaying}
          />
          {!active && (
            <div className="absolute inset-0 bg-black/35 rounded-[8px] opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
              <Play className="w-4 h-4 text-white fill-current ml-0.5" />
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div
            className="text-[14.5px] font-semibold truncate"
            style={active ? { color: settings.accentColor } : undefined}
          >
            {song.title}
          </div>
          <div className="text-[12.5px] text-[var(--convx-text-secondary)] truncate">
            {song.artist} · {song.album}
          </div>
        </div>
      </button>

      <div className="flex items-center gap-1 shrink-0">
        <span className="hidden sm:inline text-[12px] tabular-nums text-[var(--convx-text-tertiary)] mr-2">
          {formatDuration(song.durationSec)}
        </span>
        <button
          onClick={() => toggleLike(song.id)}
          className="p-1.5 rounded-full hover:bg-white/10 transition-colors cursor-pointer"
          title={liked ? 'Unlike' : 'Like'}
        >
          <Heart
            className={`w-4 h-4 ${
              liked ? 'fill-[#FF453A] text-[#FF453A]' : 'text-[var(--convx-text-tertiary)]'
            }`}
          />
        </button>
        <button
          onClick={() => addToQueueNext(song)}
          className="p-1.5 rounded-full hover:bg-white/10 text-[var(--convx-text-tertiary)] hover:text-[var(--convx-text)] transition-colors cursor-pointer"
          title="Play Next"
        >
          <ListPlus className="w-4 h-4" />
        </button>
        {onAddToPlaylist && (
          <button
            onClick={() => onAddToPlaylist(song)}
            className="p-1.5 rounded-full hover:bg-white/10 text-[var(--convx-text-tertiary)] hover:text-[var(--convx-text)] transition-colors cursor-pointer"
            title="Add to Playlist"
          >
            <PlusCircle className="w-4 h-4" />
          </button>
        )}
        {trailingAction}
      </div>
    </div>
  );
};
