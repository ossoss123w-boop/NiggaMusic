import React, { useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Disc,
  FolderOpen,
  Heart,
  ListMusic,
  Mic2,
  Music,
  Pin,
  Play,
  Plus,
  Shuffle,
  Trash2,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { Artwork } from '../components/Artwork';
import { SongRow } from '../components/SongRow';
import { usePlayer } from '../context/PlayerContext';
import { Album, Artist, LibrarySubView, Playlist, Song } from '../types/music';

interface LibraryScreenProps {
  subView: LibrarySubView;
  selectedPlaylist: Playlist | null;
  selectedAlbum: Album | null;
  selectedArtist: Artist | null;
  onChangeSubView: (view: LibrarySubView) => void;
  onOpenPlaylist: (pl: Playlist) => void;
  onOpenAlbum: (album: Album) => void;
  onOpenArtist: (artist: Artist) => void;
  onAddToPlaylist: (song: Song) => void;
}

export const LibraryScreen: React.FC<LibraryScreenProps> = ({
  subView,
  selectedPlaylist,
  selectedAlbum,
  selectedArtist,
  onChangeSubView,
  onOpenPlaylist,
  onOpenAlbum,
  onOpenArtist,
  onAddToPlaylist,
}) => {
  const {
    allSongs,
    localSongs,
    albums,
    artists,
    playlists,
    likedIds,
    history,
    playSong,
    createPlaylist,
    togglePinPlaylist,
    deletePlaylist,
    removeSongFromPlaylist,
    importLocalFiles,
    settings,
  } = usePlayer();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [creatingPl, setCreatingPl] = useState(false);
  const [newPlName, setNewPlName] = useState('');

  const likedSongs = useMemo(
    () => allSongs.filter((s) => likedIds.includes(s.id)),
    [allSongs, likedIds]
  );

  const topPlayedSongs = useMemo(() => {
    const counts = new Map<string, number>();
    history.forEach((h) => counts.set(h.songId, (counts.get(h.songId) ?? 0) + 1));
    return [...allSongs].sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0));
  }, [allSongs, history]);

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const added = importLocalFiles(e.target.files);
      if (added[0]) playSong(added[0], added);
    }
  };

  const handleCreatePlaylist = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlName.trim()) return;
    const pl = createPlaylist(newPlName);
    setNewPlName('');
    setCreatingPl(false);
    onOpenPlaylist(pl);
  };

  const BackHeader: React.FC<{ title: string; right?: React.ReactNode }> = ({ title, right }) => (
    <div className="flex items-center justify-between mb-5">
      <button
        onClick={() => onChangeSubView('root')}
        className="flex items-center gap-1 text-[15px] font-semibold hover:opacity-80 cursor-pointer"
        style={{ color: settings.accentColor }}
      >
        <ChevronLeft className="w-5 h-5" />
        Library
      </button>
      <h2 className="text-[18px] font-bold truncate px-2">{title}</h2>
      <div className="w-16 flex justify-end">{right}</div>
    </div>
  );

  // Playlist Detail
  if (subView === 'playlist_detail' && selectedPlaylist) {
    const currentPl = playlists.find((p) => p.id === selectedPlaylist.id) ?? selectedPlaylist;
    const songs = currentPl.songIds
      .map((id) => allSongs.find((s) => s.id === id))
      .filter(Boolean) as Song[];

    return (
      <div className="px-4 md:px-7 py-5 max-w-5xl mx-auto pb-36">
        <BackHeader
          title={currentPl.name}
          right={
            <button
              onClick={() => togglePinPlaylist(currentPl.id)}
              className="p-2 rounded-full hover:bg-white/10 cursor-pointer"
              title={currentPl.pinned ? 'Unpin' : 'Pin to sidebar'}
            >
              <Pin
                className="w-4 h-4"
                style={currentPl.pinned ? { color: settings.accentColor } : undefined}
              />
            </button>
          }
        />

        <div className="flex flex-col sm:flex-row items-center sm:items-end gap-6 mb-7">
          <Artwork
            palette={currentPl.palette}
            seed={currentPl.artworkSvgSeed}
            className="w-44 h-44 shadow-2xl"
            rounded="lg"
          />
          <div className="space-y-2 text-center sm:text-left flex-1">
            <h2 className="text-[26px] font-extrabold">{currentPl.name}</h2>
            <p className="text-[14px] text-[var(--convx-text-secondary)]">{currentPl.description}</p>
            <div className="text-[12.5px] text-[var(--convx-text-tertiary)]">
              {songs.length} songs
            </div>
            <div className="flex flex-wrap justify-center sm:justify-start gap-2.5 pt-2">
              <button
                onClick={() => songs[0] && playSong(songs[0], songs)}
                disabled={songs.length === 0}
                className="px-5 py-2.5 rounded-full text-white font-semibold text-[14px] flex items-center gap-2 disabled:opacity-40 cursor-pointer"
                style={{ backgroundColor: settings.accentColor }}
              >
                <Play className="w-4 h-4 fill-current" />
                Play
              </button>
              <button
                onClick={() => {
                  const sh = [...songs].sort(() => Math.random() - 0.5);
                  if (sh[0]) playSong(sh[0], sh);
                }}
                disabled={songs.length === 0}
                className="px-5 py-2.5 rounded-full convx-glass-subtle hover:bg-white/15 font-semibold text-[14px] flex items-center gap-2 disabled:opacity-40 cursor-pointer"
              >
                <Shuffle className="w-4 h-4" />
                Shuffle
              </button>
              <button
                onClick={() => {
                  deletePlaylist(currentPl.id);
                  onChangeSubView('playlists');
                }}
                className="p-2.5 rounded-full convx-glass-subtle hover:bg-red-500/20 text-[var(--convx-text-secondary)] hover:text-red-400 cursor-pointer"
                title="Delete playlist"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        <div className="convx-glass-subtle rounded-[20px] p-2 space-y-0.5">
          {songs.length === 0 ? (
            <div className="py-10 text-center text-[var(--convx-text-secondary)] text-[14px]">
              This playlist is empty. Tap + on any song to add tracks here.
            </div>
          ) : (
            songs.map((song, i) => (
              <SongRow
                key={song.id}
                song={song}
                index={i}
                queueContext={songs}
                onAddToPlaylist={onAddToPlaylist}
                trailingAction={
                  <button
                    onClick={() => removeSongFromPlaylist(currentPl.id, song.id)}
                    className="p-1.5 rounded-full hover:bg-white/10 text-[var(--convx-text-tertiary)] hover:text-red-400 cursor-pointer"
                    title="Remove from playlist"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                }
              />
            ))
          )}
        </div>
      </div>
    );
  }

  // Album Detail
  if (subView === 'album_detail' && selectedAlbum) {
    const songs = allSongs.filter((s) => s.albumId === selectedAlbum.id);
    return (
      <div className="px-4 md:px-7 py-5 max-w-5xl mx-auto pb-36">
        <BackHeader title={selectedAlbum.title} />
        <div className="flex flex-col sm:flex-row items-center sm:items-end gap-6 mb-7">
          <Artwork
            palette={selectedAlbum.palette}
            seed={selectedAlbum.artworkSvgSeed}
            className="w-44 h-44 shadow-2xl"
            rounded="lg"
          />
          <div className="space-y-2 text-center sm:text-left">
            <h2 className="text-[26px] font-extrabold">{selectedAlbum.title}</h2>
            <div className="text-[15px] font-semibold" style={{ color: settings.accentColor }}>
              {selectedAlbum.artist}
            </div>
            <div className="text-[13px] text-[var(--convx-text-secondary)]">
              {selectedAlbum.genre} · {selectedAlbum.year} · {songs.length} tracks
            </div>
            <div className="flex justify-center sm:justify-start gap-2.5 pt-2">
              <button
                onClick={() => songs[0] && playSong(songs[0], songs)}
                className="px-5 py-2.5 rounded-full text-white font-semibold text-[14px] flex items-center gap-2 cursor-pointer"
                style={{ backgroundColor: settings.accentColor }}
              >
                <Play className="w-4 h-4 fill-current" />
                Play Album
              </button>
            </div>
          </div>
        </div>

        <div className="convx-glass-subtle rounded-[20px] p-2 space-y-0.5">
          {songs.map((song, i) => (
            <SongRow
              key={song.id}
              song={song}
              index={i}
              queueContext={songs}
              onAddToPlaylist={onAddToPlaylist}
            />
          ))}
        </div>
      </div>
    );
  }

  // Artist Detail
  if (subView === 'artist_detail' && selectedArtist) {
    const songs = allSongs.filter((s) => s.artistId === selectedArtist.id);
    const artistAlbums = albums.filter((a) => a.artistId === selectedArtist.id);
    return (
      <div className="px-4 md:px-7 py-5 max-w-5xl mx-auto pb-36 space-y-7">
        <BackHeader title={selectedArtist.name} />
        <div className="flex flex-col sm:flex-row items-center gap-6">
          <Artwork
            palette={selectedArtist.palette}
            seed={selectedArtist.artworkSvgSeed}
            className="w-40 h-40 shadow-2xl"
            rounded="full"
          />
          <div className="space-y-2 text-center sm:text-left">
            <h2 className="text-[28px] font-extrabold">{selectedArtist.name}</h2>
            <p className="text-[14px] text-[var(--convx-text-secondary)] max-w-xl">
              {selectedArtist.bio}
            </p>
            <div className="text-[12.5px] text-[var(--convx-text-tertiary)]">
              {selectedArtist.genre} · {selectedArtist.monthlyListeners} monthly listeners
            </div>
            <div className="pt-2">
              <button
                onClick={() => songs[0] && playSong(songs[0], songs)}
                className="px-5 py-2.5 rounded-full text-white font-semibold text-[14px] inline-flex items-center gap-2 cursor-pointer"
                style={{ backgroundColor: settings.accentColor }}
              >
                <Play className="w-4 h-4 fill-current" />
                Play Top Songs
              </button>
            </div>
          </div>
        </div>

        <section className="space-y-2">
          <h3 className="text-[18px] font-bold">Top Songs</h3>
          <div className="convx-glass-subtle rounded-[20px] p-2 space-y-0.5">
            {songs.map((s, i) => (
              <SongRow key={s.id} song={s} index={i} queueContext={songs} onAddToPlaylist={onAddToPlaylist} />
            ))}
          </div>
        </section>

        {artistAlbums.length > 0 && (
          <section className="space-y-3">
            <h3 className="text-[18px] font-bold">Albums</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
              {artistAlbums.map((a) => (
                <button key={a.id} onClick={() => onOpenAlbum(a)} className="text-left cursor-pointer">
                  <Artwork palette={a.palette} seed={a.artworkSvgSeed} className="w-full aspect-square mb-2" rounded="md" />
                  <div className="text-[14px] font-semibold truncate">{a.title}</div>
                  <div className="text-[12px] text-[var(--convx-text-secondary)]">{a.year}</div>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    );
  }

  // Sub-lists
  if (subView === 'playlists') {
    return (
      <div className="px-4 md:px-7 py-5 max-w-5xl mx-auto pb-36 space-y-4">
        <BackHeader
          title="Playlists"
          right={
            <button
              onClick={() => setCreatingPl((s) => !s)}
              className="p-2 rounded-full bg-white/10 hover:bg-white/20 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          }
        />
        {creatingPl && (
          <form onSubmit={handleCreatePlaylist} className="flex gap-2 mb-4">
            <input
              type="text"
              value={newPlName}
              onChange={(e) => setNewPlName(e.target.value)}
              placeholder="New playlist name..."
              autoFocus
              className="flex-1 px-4 py-2.5 rounded-full convx-glass-subtle text-[14px] outline-none"
            />
            <button
              type="submit"
              className="px-5 py-2.5 rounded-full text-white font-semibold text-[14px] cursor-pointer"
              style={{ backgroundColor: settings.accentColor }}
            >
              Create
            </button>
          </form>
        )}
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
          {playlists.map((pl) => (
            <button key={pl.id} onClick={() => onOpenPlaylist(pl)} className="text-left group cursor-pointer">
              <Artwork
                palette={pl.palette}
                seed={pl.artworkSvgSeed}
                className="w-full aspect-square mb-2 group-hover:scale-[1.02] transition-transform"
                rounded="md"
              />
              <div className="text-[14px] font-semibold truncate">{pl.name}</div>
              <div className="text-[12px] text-[var(--convx-text-secondary)]">{pl.songIds.length} songs</div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (subView === 'albums') {
    return (
      <div className="px-4 md:px-7 py-5 max-w-5xl mx-auto pb-36">
        <BackHeader title="Albums" />
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
          {albums.map((a) => (
            <button key={a.id} onClick={() => onOpenAlbum(a)} className="text-left group cursor-pointer">
              <Artwork palette={a.palette} seed={a.artworkSvgSeed} className="w-full aspect-square mb-2" rounded="md" />
              <div className="text-[14px] font-semibold truncate">{a.title}</div>
              <div className="text-[12px] text-[var(--convx-text-secondary)] truncate">{a.artist}</div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (subView === 'artists') {
    return (
      <div className="px-4 md:px-7 py-5 max-w-5xl mx-auto pb-36">
        <BackHeader title="Artists" />
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
          {artists.map((artist) => (
            <button
              key={artist.id}
              onClick={() => onOpenArtist(artist)}
              className="flex flex-col items-center p-4 rounded-2xl convx-glass-subtle hover:bg-white/12 cursor-pointer"
            >
              <Artwork palette={artist.palette} seed={artist.artworkSvgSeed} className="w-24 h-24 mb-2.5" rounded="full" />
              <div className="text-[14px] font-semibold text-center">{artist.name}</div>
              <div className="text-[12px] text-[var(--convx-text-secondary)]">{artist.genre}</div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (subView === 'songs' || subView === 'liked' || subView === 'top' || subView === 'local') {
    const list =
      subView === 'liked'
        ? likedSongs
        : subView === 'top'
          ? topPlayedSongs
          : subView === 'local'
            ? localSongs
            : allSongs;
    const label =
      subView === 'liked'
        ? 'Liked Songs'
        : subView === 'top'
          ? 'Most Played'
          : subView === 'local'
            ? 'Local Audio Files'
            : 'All Songs';

    return (
      <div className="px-4 md:px-7 py-5 max-w-5xl mx-auto pb-36 space-y-4">
        <BackHeader
          title={label}
          right={
            subView === 'local' ? (
              <button
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-1.5 rounded-full text-white text-[12px] font-semibold flex items-center gap-1 cursor-pointer"
                style={{ backgroundColor: settings.accentColor }}
              >
                <Upload className="w-3.5 h-3.5" />
                Add
              </button>
            ) : undefined
          }
        />
        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*"
          multiple
          onChange={handleFileImport}
          className="hidden"
        />

        <div className="convx-glass-subtle rounded-[20px] p-2 space-y-0.5">
          {list.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <p className="text-[14px] text-[var(--convx-text-secondary)]">
                {subView === 'local'
                  ? 'Import MP3, FLAC, WAV, M4A, or OGG files from your device to play with Convx EQ.'
                  : 'No songs in this collection yet.'}
              </p>
              {subView === 'local' && (
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="px-5 py-2.5 rounded-full text-white text-[13.5px] font-semibold inline-flex items-center gap-2 cursor-pointer"
                  style={{ backgroundColor: settings.accentColor }}
                >
                  <Upload className="w-4 h-4" />
                  Import Audio Files
                </button>
              )}
            </div>
          ) : (
            list.map((song, i) => (
              <SongRow
                key={song.id}
                song={song}
                index={i}
                queueContext={list}
                onAddToPlaylist={onAddToPlaylist}
              />
            ))
          )}
        </div>
      </div>
    );
  }

  // Root Apple Library Screen (matching AppleLibraryScreen.kt)
  const categories: {
    id: LibrarySubView;
    label: string;
    count: number;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'playlists', label: 'Playlists', count: playlists.length, icon: ListMusic },
    { id: 'artists', label: 'Artists', count: artists.length, icon: Mic2 },
    { id: 'albums', label: 'Albums', count: albums.length, icon: Disc },
    { id: 'songs', label: 'Songs', count: allSongs.length, icon: Music },
    { id: 'local', label: 'Local Audio Files', count: localSongs.length, icon: FolderOpen },
    { id: 'liked', label: 'Liked Songs', count: likedSongs.length, icon: Heart },
    { id: 'top', label: 'Most Played', count: topPlayedSongs.length, icon: TrendingUp },
  ];

  return (
    <div className="px-4 md:px-7 py-5 max-w-5xl mx-auto space-y-7 pb-36">
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*"
        multiple
        onChange={handleFileImport}
        className="hidden"
      />

      {/* Category Links List (Apple Music Library style) */}
      <div className="convx-glass-subtle rounded-[20px] divide-y divide-[var(--convx-border)] overflow-hidden">
        {categories.map(({ id, label, count, icon: Icon }) => (
          <button
            key={id}
            onClick={() => onChangeSubView(id)}
            className="w-full flex items-center justify-between px-4 py-3.5 hover:bg-white/8 transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-3.5">
              <Icon className="w-5 h-5" />
              <span className="text-[16px] font-medium">{label}</span>
            </div>
            <div className="flex items-center gap-2 text-[var(--convx-text-tertiary)]">
              <span className="text-[14px] tabular-nums">{count}</span>
              <ChevronRight className="w-4 h-4" />
            </div>
          </button>
        ))}
      </div>

      {/* Local File Import Banner */}
      <div className="convx-glass-subtle rounded-[20px] p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="text-[15px] font-bold">Play Your Local Audio</div>
          <div className="text-[13px] text-[var(--convx-text-secondary)]">
            Load MP3, WAV, FLAC, M4A, or OGG files directly in your browser with full 10-band EQ.
          </div>
        </div>
        <button
          onClick={() => fileInputRef.current?.click()}
          className="px-4 py-2 rounded-full text-white text-[13.5px] font-semibold flex items-center gap-2 shrink-0 cursor-pointer"
          style={{ backgroundColor: settings.accentColor }}
        >
          <Upload className="w-4 h-4" />
          Import Files
        </button>
      </div>

      {/* Recently Added / Playlists Grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-[20px] font-bold">Playlists & Albums</h3>
          <button
            onClick={() => onChangeSubView('playlists')}
            className="text-[13px] font-semibold cursor-pointer"
            style={{ color: settings.accentColor }}
          >
            New Playlist
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
          {playlists.map((pl) => (
            <button
              key={pl.id}
              onClick={() => onOpenPlaylist(pl)}
              className="text-left group cursor-pointer"
            >
              <Artwork
                palette={pl.palette}
                seed={pl.artworkSvgSeed}
                className="w-full aspect-square mb-2 shadow-md group-hover:scale-[1.02] transition-transform"
                rounded="md"
              />
              <div className="text-[14px] font-semibold truncate">{pl.name}</div>
              <div className="text-[12px] text-[var(--convx-text-secondary)]">
                Playlist · {pl.songIds.length} songs
              </div>
            </button>
          ))}
          {albums.slice(0, 4).map((a) => (
            <button
              key={a.id}
              onClick={() => onOpenAlbum(a)}
              className="text-left group cursor-pointer"
            >
              <Artwork
                palette={a.palette}
                seed={a.artworkSvgSeed}
                className="w-full aspect-square mb-2 shadow-md group-hover:scale-[1.02] transition-transform"
                rounded="md"
              />
              <div className="text-[14px] font-semibold truncate">{a.title}</div>
              <div className="text-[12px] text-[var(--convx-text-secondary)] truncate">{a.artist}</div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};
