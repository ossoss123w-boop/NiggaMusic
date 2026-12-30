import React, { useEffect, useMemo, useState } from 'react';
import { Clock, Loader2, Search as SearchIcon, Trash2, X } from 'lucide-react';
import { Artwork } from '../components/Artwork';
import { SongRow } from '../components/SongRow';
import { usePlayer } from '../context/PlayerContext';
import { MOODS_AND_GENRES } from '../data/catalog';
import { Album, Artist, Song } from '../types/music';

interface SearchScreenProps {
  onOpenAlbum: (album: Album) => void;
  onOpenArtist: (artist: Artist) => void;
  onAddToPlaylist: (song: Song) => void;
}

export const SearchScreen: React.FC<SearchScreenProps> = ({
  onOpenAlbum,
  onOpenArtist,
  onAddToPlaylist,
}) => {
  const {
    allSongs,
    albums,
    artists,
    searchHistory,
    addSearchHistory,
    clearSearchHistory,
    searchOnline,
    settings,
  } = usePlayer();
  const [query, setQuery] = useState('');
  const [onlineResults, setOnlineResults] = useState<Song[]>([]);
  const [onlineSource, setOnlineSource] = useState<string>('');
  const [searching, setSearching] = useState(false);

  const q = query.trim().toLowerCase();

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed || trimmed.length < 2 || settings.localOnlyMode) {
      setOnlineResults([]);
      setOnlineSource('');
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      const res = await searchOnline(trimmed);
      if (!cancelled) {
        setOnlineResults(res.tracks);
        setOnlineSource(res.source);
        setSearching(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, settings.localOnlyMode, searchOnline]);

  const localResults = useMemo(() => {
    if (!q) return null;
    return {
      songs: allSongs.filter(
        (s) =>
          s.title.toLowerCase().includes(q) ||
          s.artist.toLowerCase().includes(q) ||
          s.album.toLowerCase().includes(q) ||
          s.genre.toLowerCase().includes(q)
      ),
      albums: albums.filter(
        (a) => a.title.toLowerCase().includes(q) || a.artist.toLowerCase().includes(q)
      ),
      artists: artists.filter(
        (a) => a.name.toLowerCase().includes(q) || a.genre.toLowerCase().includes(q)
      ),
    };
  }, [q, allSongs, albums, artists]);

  const mergedSongs = useMemo(() => {
    if (!q) return [];
    const map = new Map<string, Song>();
    for (const s of onlineResults) map.set(s.id, s);
    for (const s of localResults?.songs ?? []) {
      if (!map.has(s.id)) map.set(s.id, s);
    }
    return Array.from(map.values());
  }, [q, onlineResults, localResults]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) addSearchHistory(query.trim());
  };

  return (
    <div className="px-4 md:px-7 py-5 max-w-5xl mx-auto space-y-6 pb-36">
      {/* Liquid Glass Search Input */}
      <form onSubmit={handleSubmit} className="relative">
        <SearchIcon className="w-5 h-5 absolute left-4 top-1/2 -translate-y-1/2 text-[var(--convx-text-tertiary)]" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar cualquier canción, artista o álbum en YouTube Music..."
          className="w-full pl-12 pr-12 py-3.5 rounded-full convx-glass-subtle text-[15px] outline-none focus:border-white/30 placeholder:text-[var(--convx-text-tertiary)]"
        />
        {searching && (
          <Loader2 className="w-4 h-4 animate-spin absolute right-11 top-1/2 -translate-y-1/2 text-[var(--convx-text-secondary)]" />
        )}
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            className="absolute right-3.5 top-1/2 -translate-y-1/2 p-1 rounded-full hover:bg-white/10 text-[var(--convx-text-secondary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </form>

      {/* Search Results */}
      {q ? (
        <div className="space-y-6">
          {searching && mergedSongs.length === 0 ? (
            <div className="text-center py-16 text-[var(--convx-text-secondary)] flex items-center justify-center gap-2">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span>Buscando en YouTube Music...</span>
            </div>
          ) : mergedSongs.length === 0 &&
            (localResults?.albums.length ?? 0) === 0 &&
            (localResults?.artists.length ?? 0) === 0 ? (
            <div className="text-center py-16 text-[var(--convx-text-secondary)]">
              No hay resultados para &ldquo;{query}&rdquo;
            </div>
          ) : (
            <>
              {mergedSongs.length > 0 && (
                <section className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[18px] font-bold">Canciones</h3>
                    {onlineSource && (
                      <span className="text-[11.5px] uppercase tracking-wider text-[var(--convx-text-tertiary)] font-semibold">
                        Motor: {onlineSource}
                      </span>
                    )}
                  </div>
                  <div className="convx-glass-subtle rounded-[20px] p-2 space-y-0.5">
                    {mergedSongs.map((song) => (
                      <SongRow
                        key={song.id}
                        song={song}
                        queueContext={mergedSongs}
                        onAddToPlaylist={onAddToPlaylist}
                      />
                    ))}
                  </div>
                </section>
              )}

              {localResults && localResults.albums.length > 0 && (
                <section className="space-y-3">
                  <h3 className="text-[18px] font-bold">Albums</h3>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                    {localResults.albums.map((album) => (
                      <button
                        key={album.id}
                        onClick={() => onOpenAlbum(album)}
                        className="text-left group cursor-pointer"
                      >
                        <Artwork
                          palette={album.palette}
                          seed={album.artworkSvgSeed}
                          thumbnailUrl={album.thumbnailUrl}
                          title={album.title}
                          className="w-full aspect-square mb-2 group-hover:scale-[1.02] transition-transform"
                          rounded="md"
                        />
                        <div className="text-[14px] font-semibold truncate">{album.title}</div>
                        <div className="text-[12px] text-[var(--convx-text-secondary)] truncate">
                          {album.artist}
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {localResults && localResults.artists.length > 0 && (
                <section className="space-y-3">
                  <h3 className="text-[18px] font-bold">Artists</h3>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                    {localResults.artists.map((artist) => (
                      <button
                        key={artist.id}
                        onClick={() => onOpenArtist(artist)}
                        className="flex flex-col items-center p-4 rounded-2xl convx-glass-subtle hover:bg-white/12 transition-colors cursor-pointer"
                      >
                        <Artwork
                          palette={artist.palette}
                          seed={artist.artworkSvgSeed}
                          thumbnailUrl={artist.thumbnailUrl}
                          title={artist.name}
                          className="w-24 h-24 mb-2.5"
                          rounded="full"
                        />
                        <div className="text-[14px] font-semibold text-center">{artist.name}</div>
                        <div className="text-[12px] text-[var(--convx-text-secondary)]">
                          {artist.genre}
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      ) : (
        <>
          {/* Recent Searches */}
          {searchHistory.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-[16px] font-bold">Recent Searches</h3>
                <button
                  onClick={clearSearchHistory}
                  className="text-[12.5px] text-[var(--convx-text-secondary)] hover:text-[var(--convx-text)] flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {searchHistory.map((item) => (
                  <button
                    key={item}
                    onClick={() => setQuery(item)}
                    className="px-3.5 py-1.5 rounded-full convx-glass-subtle hover:bg-white/15 text-[13px] font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <Clock className="w-3.5 h-3.5 text-[var(--convx-text-tertiary)]" />
                    {item}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Browse Moods & Genres */}
          <section className="space-y-3">
            <h3 className="text-[20px] font-bold">Browse Categories</h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
              {MOODS_AND_GENRES.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => {
                    setQuery(cat.title);
                    addSearchHistory(cat.title);
                  }}
                  className="relative overflow-hidden h-24 rounded-2xl p-4 text-left border border-white/10 hover:scale-[1.02] transition-transform cursor-pointer"
                  style={{
                    background: `linear-gradient(135deg, ${cat.bg} 0%, ${cat.color}44 100%)`,
                  }}
                >
                  <span className="text-[15px] font-bold text-white relative z-10">{cat.title}</span>
                  <div
                    className="absolute -right-4 -bottom-4 w-20 h-20 rounded-full opacity-40 blur-md"
                    style={{ backgroundColor: cat.color }}
                  />
                </button>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
};
