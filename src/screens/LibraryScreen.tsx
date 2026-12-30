import React, { useMemo, useRef, useState } from 'react';
import { Download, Grid, Heart, Link2, List, Play, Plus, Trash2, Upload } from 'lucide-react';
import { useMusic } from '../state/MusicContext';
import { ArtworkImage } from '../components/ArtworkImage';
import { SongRow } from '../components/SongRow';
import { PlaylistImportModal, PlaylistModalInitialTab } from '../components/PlaylistImportModal';
import { joinByBullet } from '../utils/format';

type LibraryChip = 'all' | 'offline' | 'songs' | 'albums' | 'artists' | 'playlists' | 'local';
type SortKey = 'title' | 'recent' | 'count';

export const LibraryScreen: React.FC = () => {
  const {
    songs,
    albums,
    artists,
    playlists,
    likedSongIds,
    savedAlbumIds,
    subscribedArtistIds,
    importLocalFiles,
    setDetailRoute,
    playSong,
    offlineSongs,
    offlineTotalBytes,
    clearAllOfflineAction,
  } = useMusic();

  const [chip, setChip] = useState<LibraryChip>('all');
  const [sortBy, setSortBy] = useState<SortKey>('recent');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [playlistModalOpen, setPlaylistModalOpen] = useState(false);
  const [playlistModalTab, setPlaylistModalTab] = useState<PlaylistModalInitialTab>('create');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const likedSongs = useMemo(
    () => songs.filter((s) => likedSongIds.includes(s.id)),
    [songs, likedSongIds],
  );
  const localSongs = useMemo(() => songs.filter((s) => s.isLocal), [songs]);
  const savedAlbums = useMemo(
    () => albums.filter((a) => savedAlbumIds.includes(a.id)),
    [albums, savedAlbumIds],
  );
  const subscribedArtists = useMemo(
    () => artists.filter((a) => subscribedArtistIds.includes(a.id)),
    [artists, subscribedArtistIds],
  );

  const sortedPlaylists = useMemo(() => {
    const copy = [...playlists];
    if (sortBy === 'title') return copy.sort((a, b) => a.title.localeCompare(b.title));
    if (sortBy === 'count') return copy.sort((a, b) => b.songIds.length - a.songIds.length);
    return copy.sort((a, b) => b.updatedAt - a.updatedAt);
  }, [playlists, sortBy]);

  const chips: { id: LibraryChip; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'offline', label: `Offline (${offlineSongs.length})` },
    { id: 'playlists', label: 'Playlists' },
    { id: 'songs', label: 'Liked Songs' },
    { id: 'albums', label: 'Albums' },
    { id: 'artists', label: 'Artists' },
    { id: 'local', label: 'Local Music' },
  ];

  const offlineSizeLabel = `${(offlineTotalBytes / (1024 * 1024)).toFixed(1)} MB`;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl sm:text-[34px] font-extrabold tracking-tight">Library</h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1 tabular-nums">
            {joinByBullet(
              `${offlineSongs.length} offline`,
              `${playlists.length} playlists`,
              `${likedSongs.length} liked`,
              `${localSongs.length} local files`,
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,.mp3,.flac,.wav,.m4a,.ogg"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                importLocalFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="h-10 px-4 rounded-xl glass-btn hover:bg-white/20 text-sm font-medium flex items-center gap-2 transition"
          >
            <Upload className="w-4 h-4" />
            Import Audio
          </button>

          <button
            type="button"
            onClick={() => {
              setPlaylistModalTab('import-link');
              setPlaylistModalOpen(true);
            }}
            className="h-10 px-4 rounded-xl glass-btn hover:bg-white/20 text-sm font-medium flex items-center gap-2 transition"
          >
            <Link2 className="w-4 h-4 text-[var(--convx-accent)]" />
            Importar enlace
          </button>

          <button
            type="button"
            onClick={() => {
              setPlaylistModalTab('create');
              setPlaylistModalOpen(true);
            }}
            className="h-10 px-4 rounded-xl bg-[var(--convx-accent)] text-white text-sm font-semibold flex items-center gap-2 hover:brightness-110 transition"
          >
            <Plus className="w-4 h-4" />
            New Playlist
          </button>
        </div>
      </div>

      {/* Filter chips + Sort/View toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] overflow-x-auto max-w-full">
          {chips.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setChip(c.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                chip === c.id
                  ? 'bg-[var(--convx-card)] text-neutral-900 dark:text-white shadow-sm'
                  : 'text-neutral-600 dark:text-neutral-300'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
            aria-label="Sort library"
            className="h-9 px-3 rounded-xl bg-[var(--convx-card)] border border-black/[0.08] dark:border-white/[0.12] text-xs font-medium focus:outline-none"
          >
            <option value="recent">Recently Updated</option>
            <option value="title">Title</option>
            <option value="count">Song Count</option>
          </select>

          <div className="flex items-center p-1 rounded-xl bg-black/[0.05] dark:bg-white/[0.08]">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              className={`p-1.5 rounded-lg ${viewMode === 'grid' ? 'bg-[var(--convx-card)] shadow-sm' : 'text-neutral-500'}`}
            >
              <Grid className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-label="List view"
              className={`p-1.5 rounded-lg ${viewMode === 'list' ? 'bg-[var(--convx-card)] shadow-sm' : 'text-neutral-500'}`}
            >
              <List className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Unified Create / Import Playlist Modal */}
      <PlaylistImportModal
        open={playlistModalOpen}
        initialTab={playlistModalTab}
        onClose={() => setPlaylistModalOpen(false)}
      />

      {/* Offline Downloaded Music Section */}
      {(chip === 'all' || chip === 'offline') && (
        <section>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <div>
              <h2 className="text-lg font-bold tracking-tight flex items-center gap-2">
                <Download className="w-4 h-4 text-emerald-400" />
                Música Offline (Sin internet)
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums mt-0.5">
                {offlineSongs.length} canciones guardadas · {offlineSizeLabel} en este dispositivo
              </p>
            </div>
            {offlineSongs.length > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => playSong(offlineSongs[0], offlineSongs)}
                  className="h-9 px-3.5 rounded-xl bg-[var(--convx-accent)] text-white text-xs font-semibold flex items-center gap-1.5 hover:brightness-110 transition whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Reproducir
                </button>
                <button
                  type="button"
                  onClick={() => void clearAllOfflineAction()}
                  className="h-9 px-3 rounded-xl glass-btn hover:bg-white/20 text-xs font-medium text-red-400 flex items-center gap-1.5 transition whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Limpiar
                </button>
              </div>
            )}
          </div>

          {offlineSongs.length === 0 ? (
            <div className="rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-5 flex items-center gap-4">
              <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center shrink-0">
                <Download className="w-5 h-5 text-emerald-400" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium">Guarda canciones para escucharlas sin Wi-Fi ni datos</p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  Pulsa el menú de 3 puntos (•••) en cualquier canción o el botón Offline del reproductor para guardarla en el móvil.
                </p>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-2">
              {offlineSongs.map((song) => (
                <SongRow key={song.id} song={song} queueContext={offlineSongs} />
              ))}
            </div>
          )}
        </section>
      )}

      {/* Playlists Section */}
      {(chip === 'all' || chip === 'playlists') && (
        <section>
          <h2 className="text-lg font-bold tracking-tight mb-3">Playlists</h2>
          <div
            className={
              viewMode === 'grid'
                ? 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4'
                : 'space-y-2'
            }
          >
            {/* Liked Auto-Playlist Card */}
            <button
              type="button"
              onClick={() => setChip('songs')}
              className={
                viewMode === 'grid'
                  ? 'text-left group'
                  : 'w-full flex items-center gap-3.5 p-3 rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] text-left'
              }
            >
              <div
                className={
                  viewMode === 'grid'
                    ? 'aspect-square rounded-2xl bg-gradient-to-br from-[#FA2D48] to-[#9B1B30] flex items-center justify-center mb-2'
                    : 'w-12 h-12 rounded-xl bg-gradient-to-br from-[#FA2D48] to-[#9B1B30] flex items-center justify-center shrink-0'
                }
              >
                <Heart className="w-6 h-6 text-white fill-white" />
              </div>
              <div className="min-w-0">
                <p className="text-[15px] font-semibold truncate">Liked Songs</p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
                  {likedSongs.length} songs
                </p>
              </div>
            </button>

            {sortedPlaylists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                onClick={() => setDetailRoute({ type: 'playlist', id: pl.id })}
                className={
                  viewMode === 'grid'
                    ? 'text-left group'
                    : 'w-full flex items-center gap-3.5 p-3 rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] text-left'
                }
              >
                <ArtworkImage
                  src={pl.artworkUrl}
                  alt={pl.title}
                  className={
                    viewMode === 'grid'
                      ? 'aspect-square w-full rounded-2xl mb-2 transition-transform duration-300 group-hover:scale-[1.03]'
                      : 'w-12 h-12 rounded-xl shrink-0'
                  }
                />
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold truncate">{pl.title}</p>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
                    {joinByBullet(`${pl.songIds.length} songs`, pl.pinned ? 'Pinned' : undefined)}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Liked Songs Section */}
      {(chip === 'all' || chip === 'songs') && (
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-bold tracking-tight">Liked Songs</h2>
            {likedSongs[0] && (
              <button
                type="button"
                onClick={() => playSong(likedSongs[0], likedSongs)}
                className="text-xs font-semibold text-[var(--convx-accent)] hover:underline"
              >
                Play All
              </button>
            )}
          </div>
          {likedSongs.length === 0 ? (
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              Tap the heart icon on any song to save it here.
            </p>
          ) : (
            <div className="rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-2">
              {likedSongs.map((song) => (
                <SongRow key={song.id} song={song} queueContext={likedSongs} />
              ))}
            </div>
          )}
        </section>
      )}

      {/* Saved Albums */}
      {(chip === 'all' || chip === 'albums') && savedAlbums.length > 0 && (
        <section>
          <h2 className="text-lg font-bold tracking-tight mb-3">Saved Albums</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            {savedAlbums.map((alb) => (
              <button
                key={alb.id}
                type="button"
                onClick={() => setDetailRoute({ type: 'album', id: alb.id })}
                className="text-left group"
              >
                <ArtworkImage
                  src={alb.artworkUrl}
                  alt={alb.title}
                  className="aspect-square w-full rounded-2xl mb-2 transition-transform duration-300 group-hover:scale-[1.03]"
                />
                <p className="text-sm font-semibold truncate">{alb.title}</p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">{alb.artist}</p>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Subscribed Artists */}
      {(chip === 'all' || chip === 'artists') && subscribedArtists.length > 0 && (
        <section>
          <h2 className="text-lg font-bold tracking-tight mb-3">Artists</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4">
            {subscribedArtists.map((artist) => (
              <button
                key={artist.id}
                type="button"
                onClick={() => setDetailRoute({ type: 'artist', id: artist.id })}
                className="text-center group"
              >
                <ArtworkImage
                  src={artist.artworkUrl}
                  alt={artist.name}
                  className="aspect-square w-full rounded-full mb-2 transition-transform duration-300 group-hover:scale-[1.03]"
                />
                <p className="text-sm font-semibold truncate">{artist.name}</p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                  {artist.monthlyListeners}
                </p>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Local Music on Device */}
      {(chip === 'all' || chip === 'local') && (
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-bold tracking-tight">Music on This Device</h2>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="text-xs font-semibold text-[var(--convx-accent)] hover:underline"
            >
              Add Audio Files
            </button>
          </div>
          {localSongs.length === 0 ? (
            <div className="rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium">Play MP3, FLAC, WAV, M4A, or OGG files directly</p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  Local files are routed through Convx&apos;s 10-band equalizer and spatial audio engine without leaving your browser.
                </p>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="h-10 px-4 rounded-xl bg-black/[0.06] dark:bg-white/[0.09] text-sm font-medium shrink-0"
              >
                Choose Files
              </button>
            </div>
          ) : (
            <div className="rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-2">
              {localSongs.map((song) => (
                <SongRow key={song.id} song={song} queueContext={localSongs} />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
