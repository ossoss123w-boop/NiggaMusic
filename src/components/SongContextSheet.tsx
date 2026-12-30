import React, { useState } from 'react';
import {
  CheckCircle2,
  Disc3,
  Download,
  Heart,
  ListEnd,
  ListPlus,
  Loader2,
  Play,
  Plus,
  Radio,
  User,
  X,
} from 'lucide-react';
import { useMusic } from '../state/MusicContext';
import { ArtworkImage } from './ArtworkImage';
import { formatTime, joinByBullet } from '../utils/format';

export const SongContextSheet: React.FC = () => {
  const {
    contextSong,
    setContextSong,
    playNextInQueue,
    addToQueue,
    likedSongIds,
    toggleLikeSong,
    startRadioFromSong,
    setDetailRoute,
    playlists,
    addSongToPlaylist,
    createPlaylist,
    offlineSongIds,
    downloadingOfflineIds,
    toggleSongOffline,
  } = useMusic();

  const [pickingPlaylist, setPickingPlaylist] = useState(false);
  const [newPlaylistTitle, setNewPlaylistTitle] = useState('');

  if (!contextSong) return null;

  const isLiked = likedSongIds.includes(contextSong.id);
  const isOfflineSaved = offlineSongIds.includes(contextSong.id);
  const isDownloadingOffline = downloadingOfflineIds.includes(contextSong.id);

  const close = () => {
    setPickingPlaylist(false);
    setNewPlaylistTitle('');
    setContextSong(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={close}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[var(--convx-card)] border border-black/10 dark:border-white/12 p-5 shadow-2xl max-h-[85vh] overflow-y-auto"
      >
        <div className="w-10 h-1 rounded-full bg-neutral-400/40 mx-auto mb-4 sm:hidden" />

        {/* Header */}
        <div className="flex items-center gap-3.5 pb-4 border-b border-black/[0.07] dark:border-white/[0.08]">
          <ArtworkImage src={contextSong.artworkUrl} alt={contextSong.title} className="w-14 h-14 rounded-xl shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-base font-semibold text-neutral-900 dark:text-white truncate">{contextSong.title}</p>
            <p className="text-sm text-neutral-500 dark:text-neutral-400 truncate">
              {joinByBullet(contextSong.artist, contextSong.album)}
            </p>
            <p className="text-xs text-neutral-400 dark:text-neutral-500 mt-0.5 tabular-nums">
              {joinByBullet(contextSong.codecLabel, `${Math.round(contextSong.beatGrid.bpm)} BPM`, formatTime(contextSong.durationSec))}
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Close menu"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {!pickingPlaylist ? (
          <div className="mt-2 flex flex-col divide-y divide-black/[0.05] dark:divide-white/[0.06]">
            <button
              type="button"
              onClick={() => {
                playNextInQueue(contextSong);
                close();
              }}
              className="flex items-center gap-3.5 py-3.5 px-2 text-left text-[15px] hover:bg-black/[0.03] dark:hover:bg-white/[0.05] rounded-xl"
            >
              <Play className="w-5 h-5 text-neutral-500" />
              <span>Play Next</span>
            </button>

            <button
              type="button"
              onClick={() => {
                addToQueue(contextSong);
                close();
              }}
              className="flex items-center gap-3.5 py-3.5 px-2 text-left text-[15px] hover:bg-black/[0.03] dark:hover:bg-white/[0.05] rounded-xl"
            >
              <ListEnd className="w-5 h-5 text-neutral-500" />
              <span>Add to Queue</span>
            </button>

            <button
              type="button"
              onClick={() => {
                toggleLikeSong(contextSong.id);
                close();
              }}
              className="flex items-center gap-3.5 py-3.5 px-2 text-left text-[15px] hover:bg-black/[0.03] dark:hover:bg-white/[0.05] rounded-xl"
            >
              <Heart
                className={`w-5 h-5 ${isLiked ? 'fill-[var(--convx-accent)] text-[var(--convx-accent)]' : 'text-neutral-500'}`}
              />
              <span>{isLiked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}</span>
            </button>

            <button
              type="button"
              onClick={() => setPickingPlaylist(true)}
              className="flex items-center gap-3.5 py-3.5 px-2 text-left text-[15px] hover:bg-black/[0.03] dark:hover:bg-white/[0.05] rounded-xl"
            >
              <ListPlus className="w-5 h-5 text-neutral-500" />
              <span>Add to a Playlist…</span>
            </button>

            <button
              type="button"
              disabled={isDownloadingOffline}
              onClick={() => {
                void toggleSongOffline(contextSong);
                close();
              }}
              className="flex items-center gap-3.5 py-3.5 px-2 text-left text-[15px] hover:bg-black/[0.03] dark:hover:bg-white/[0.05] rounded-xl disabled:opacity-60"
            >
              {isDownloadingOffline ? (
                <Loader2 className="w-5 h-5 text-[var(--convx-accent)] animate-spin" />
              ) : isOfflineSaved ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
              ) : (
                <Download className="w-5 h-5 text-neutral-500" />
              )}
              <span>
                {isDownloadingOffline
                  ? 'Guardando en offline…'
                  : isOfflineSaved
                    ? 'Guardada en offline · Quitar'
                    : 'Guardar en offline (sin internet)'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                startRadioFromSong(contextSong);
                close();
              }}
              className="flex items-center gap-3.5 py-3.5 px-2 text-left text-[15px] hover:bg-black/[0.03] dark:hover:bg-white/[0.05] rounded-xl"
            >
              <Radio className="w-5 h-5 text-neutral-500" />
              <span>Create Station</span>
            </button>

            {!contextSong.isLocal && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setDetailRoute({ type: 'album', id: contextSong.albumId });
                    close();
                  }}
                  className="flex items-center gap-3.5 py-3.5 px-2 text-left text-[15px] hover:bg-black/[0.03] dark:hover:bg-white/[0.05] rounded-xl"
                >
                  <Disc3 className="w-5 h-5 text-neutral-500" />
                  <span>Go to Album</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setDetailRoute({ type: 'artist', id: contextSong.artistId });
                    close();
                  }}
                  className="flex items-center gap-3.5 py-3.5 px-2 text-left text-[15px] hover:bg-black/[0.03] dark:hover:bg-white/[0.05] rounded-xl"
                >
                  <User className="w-5 h-5 text-neutral-500" />
                  <span>Go to Artist</span>
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold">Choose Playlist</p>
              <button
                type="button"
                onClick={() => setPickingPlaylist(false)}
                className="text-xs font-medium text-[var(--convx-accent)]"
              >
                Back
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newPlaylistTitle.trim()) return;
                createPlaylist(newPlaylistTitle.trim(), 'Personal Playlist', [contextSong.id]);
                close();
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={newPlaylistTitle}
                onChange={(e) => setNewPlaylistTitle(e.target.value)}
                placeholder="New playlist name…"
                className="flex-1 h-10 px-3 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--convx-accent)]"
              />
              <button
                type="submit"
                className="px-4 h-10 rounded-xl bg-[var(--convx-accent)] text-white text-sm font-medium flex items-center gap-1.5 shrink-0"
              >
                <Plus className="w-4 h-4" />
                Create
              </button>
            </form>

            <div className="space-y-1 max-h-56 overflow-y-auto">
              {playlists.map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => {
                    addSongToPlaylist(pl.id, contextSong.id);
                    close();
                  }}
                  className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-black/[0.04] dark:hover:bg-white/[0.06] text-left"
                >
                  <ArtworkImage src={pl.artworkUrl} alt={pl.title} className="w-10 h-10 rounded-lg shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate">{pl.title}</p>
                    <p className="text-xs text-neutral-500 tabular-nums">{pl.songIds.length} songs</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
