import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Globe, Loader2, Search, X } from 'lucide-react';
import { useMusic } from '../state/MusicContext';
import { ArtworkImage } from '../components/ArtworkImage';
import { SongRow } from '../components/SongRow';
import { joinByBullet } from '../utils/format';
import {
  fetchYtmSuggestions,
  searchYtmCatalog,
  YtmCardItem,
  ytmCardToSong,
  ytmTrackToSong,
} from '../services/ytmClient';
import { Song } from '../types/music';
import { buildTasteDiscoveryQueries } from '../utils/tasteAlgorithm';

type SearchScope = 'all' | 'songs' | 'albums' | 'artists' | 'playlists';

export const SearchScreen: React.FC = () => {
  const {
    songs,
    albums,
    artists,
    playlists,
    searchHistory,
    addSearchQuery,
    clearSearchHistory,
    setDetailRoute,
    pendingSearchQuery,
    setPendingSearchQuery,
    registerSongs,
    playSong,
    settings,
    tasteProfile,
  } = useMusic();

  const tasteSuggestions = useMemo(() => buildTasteDiscoveryQueries(tasteProfile), [tasteProfile]);

  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<SearchScope>('all');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [remoteSongs, setRemoteSongs] = useState<Song[]>([]);
  const [remoteAlbums, setRemoteAlbums] = useState<YtmCardItem[]>([]);
  const [remoteArtists, setRemoteArtists] = useState<YtmCardItem[]>([]);
  const [remotePlaylists, setRemotePlaylists] = useState<YtmCardItem[]>([]);

  const instantNextSearchRef = useRef(false);

  // Pick up quick search from desktop Sidebar
  useEffect(() => {
    if (pendingSearchQuery.trim()) {
      instantNextSearchRef.current = true;
      setQuery(pendingSearchQuery.trim());
      setPendingSearchQuery('');
    }
  }, [pendingSearchQuery, setPendingSearchQuery]);

  const q = query.trim();
  const qLower = q.toLowerCase();

  // Live YouTube Music search suggestions + abortable debounced full search
  useEffect(() => {
    if (!q || settings.localOnlyMode) {
      setSuggestions([]);
      setSearchError(null);
      setRemoteSongs([]);
      setRemoteAlbums([]);
      setRemoteArtists([]);
      setRemotePlaylists([]);
      return;
    }

    const controller = new AbortController();
    let active = true;
    setSearchError(null);
    const isInstant = instantNextSearchRef.current;
    instantNextSearchRef.current = false;

    const suggestTimer = window.setTimeout(() => {
      fetchYtmSuggestions(q, controller.signal)
        .then((list) => {
          if (active) setSuggestions(list);
        })
        .catch(() => {});
    }, isInstant ? 0 : 70);

    const searchTimer = window.setTimeout(() => {
      setLoadingRemote(true);
      searchYtmCatalog(q, scope, controller.signal)
        .then((res) => {
          if (!active) return;
          const mappedSongs = res.songs.map(ytmTrackToSong);
          registerSongs(mappedSongs);
          setRemoteSongs(mappedSongs);
          setRemoteAlbums(res.albums);
          setRemoteArtists(res.artists);
          setRemotePlaylists(res.playlists);
        })
        .catch((err) => {
          if (!active || controller.signal.aborted) return;
          setSearchError(err instanceof Error ? err.message : 'Error buscando en el catálogo');
          setRemoteSongs([]);
          setRemoteAlbums([]);
          setRemoteArtists([]);
          setRemotePlaylists([]);
        })
        .finally(() => {
          if (active) setLoadingRemote(false);
        });
    }, isInstant ? 0 : 85);

    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(suggestTimer);
      window.clearTimeout(searchTimer);
    };
  }, [q, scope, settings.localOnlyMode, registerSongs]);

  // Instant matches (local files + already loaded catalog/history songs)
  const localMatchedSongs = useMemo(
    () =>
      qLower
        ? songs.filter(
            (s) =>
              (!settings.localOnlyMode || s.isLocal) &&
              (s.title.toLowerCase().includes(qLower) ||
                s.artist.toLowerCase().includes(qLower) ||
                s.album.toLowerCase().includes(qLower)),
          )
        : [],
    [songs, qLower, settings.localOnlyMode],
  );

  const localMatchedAlbums = useMemo(
    () =>
      qLower
        ? albums.filter(
            (a) =>
              a.title.toLowerCase().includes(qLower) ||
              a.artist.toLowerCase().includes(qLower) ||
              a.genre.toLowerCase().includes(qLower),
          )
        : [],
    [albums, qLower],
  );

  const localMatchedArtists = useMemo(
    () => (qLower ? artists.filter((a) => a.name.toLowerCase().includes(qLower)) : []),
    [artists, qLower],
  );

  const localMatchedPlaylists = useMemo(
    () =>
      qLower
        ? playlists.filter(
            (p) => p.title.toLowerCase().includes(qLower) || p.subtitle.toLowerCase().includes(qLower),
          )
        : [],
    [playlists, qLower],
  );

  const combinedSongs = useMemo(() => {
    const map = new Map<string, Song>();
    for (const s of [...localMatchedSongs, ...remoteSongs]) {
      if (!map.has(s.id)) map.set(s.id, s);
    }
    return Array.from(map.values());
  }, [localMatchedSongs, remoteSongs]);

  const scopes: { id: SearchScope; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'songs', label: 'Songs' },
    { id: 'albums', label: 'Albums' },
    { id: 'artists', label: 'Artists' },
    { id: 'playlists', label: 'Playlists' },
  ];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) addSearchQuery(query.trim());
  };

  const openRemoteCard = (card: YtmCardItem) => {
    if (q) addSearchQuery(q);
    if (card.type === 'song' || card.videoId) {
      const s = ytmCardToSong(card);
      playSong(s);
      return;
    }
    setDetailRoute({
      type: card.type === 'artist' ? 'artist' : card.type === 'album' ? 'album' : 'playlist',
      id: card.browseId || card.id,
      remote: true,
      title: card.title,
      artworkUrl: card.artworkUrl,
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-3xl sm:text-[34px] font-extrabold tracking-tight">Search</h1>
          {!settings.localOnlyMode && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--convx-accent)]/12 text-[var(--convx-accent)]">
              <Globe className="w-3 h-3" />
              YouTube Music
            </span>
          )}
        </div>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
          Search millions of songs, albums, artists, and playlists worldwide plus your local library
        </p>
      </div>

      <form onSubmit={handleSubmit} className="relative">
        <Search className="w-5 h-5 absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search any song, artist, album, or vibe…"
          className="w-full h-12 pl-12 pr-11 rounded-2xl bg-[var(--convx-card)] border border-black/[0.08] dark:border-white/[0.12] text-[15px] focus:outline-none focus:ring-2 focus:ring-[var(--convx-accent)]"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear search"
            className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-full hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </form>

      {/* Autocomplete Suggestions */}
      {q && suggestions.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {suggestions.map((sug) => (
            <button
              key={sug}
              type="button"
              onClick={() => {
                instantNextSearchRef.current = true;
                setQuery(sug);
                addSearchQuery(sug);
              }}
              className="px-3 py-1.5 rounded-full bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.09] dark:hover:bg-white/[0.14] text-xs font-medium whitespace-nowrap shrink-0 transition"
            >
              {sug}
            </button>
          ))}
        </div>
      )}

      <div className="flex items-center gap-1 p-1 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] overflow-x-auto w-fit max-w-full">
        {scopes.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setScope(s.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              scope === s.id
                ? 'bg-[var(--convx-card)] text-neutral-900 dark:text-white shadow-sm'
                : 'text-neutral-600 dark:text-neutral-300'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {!q ? (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">Recent Searches</h2>
            {searchHistory.length > 0 && (
              <button
                type="button"
                onClick={clearSearchHistory}
                className="text-xs font-medium text-[var(--convx-accent)] hover:underline"
              >
                Clear
              </button>
            )}
          </div>

          {searchHistory.length === 0 ? (
            <p className="text-sm text-neutral-500">No recent searches yet.</p>
          ) : (
            <div className="rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] divide-y divide-black/[0.05] dark:divide-white/[0.06]">
              {searchHistory.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => {
                    instantNextSearchRef.current = true;
                    setQuery(item);
                  }}
                  className="w-full flex items-center gap-3 px-4 py-3 text-left text-sm hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
                >
                  <Clock className="w-4 h-4 text-neutral-400 shrink-0" />
                  <span className="truncate">{item}</span>
                </button>
              ))}
            </div>
          )}

          {tasteSuggestions.length > 0 && (
            <div className="pt-2 space-y-2.5">
              <h3 className="text-sm font-bold text-neutral-500 dark:text-neutral-400">
                Sugerencias para tu gusto ({tasteProfile.summaryBadge})
              </h3>
              <div className="flex flex-wrap gap-2">
                {tasteSuggestions.map((sug) => (
                  <button
                    key={sug}
                    type="button"
                    onClick={() => {
                      instantNextSearchRef.current = true;
                      setQuery(sug);
                    }}
                    className="px-3.5 py-2 rounded-xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] text-xs font-semibold hover:border-[var(--convx-accent)] transition"
                  >
                    {sug}
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      ) : (
        <div className="space-y-7">
          {loadingRemote && (
            <div className="flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--convx-accent)]" />
              Searching global music catalog…
            </div>
          )}

          {!loadingRemote && searchError && (
            <div className="rounded-2xl bg-[var(--convx-card)] border border-red-500/25 p-6 text-center space-y-2">
              <p className="text-sm text-red-400">{searchError}</p>
            </div>
          )}

          {!loadingRemote &&
            !searchError &&
            combinedSongs.length === 0 &&
            remoteAlbums.length === 0 &&
            localMatchedAlbums.length === 0 &&
            remoteArtists.length === 0 &&
            localMatchedArtists.length === 0 &&
            remotePlaylists.length === 0 &&
            localMatchedPlaylists.length === 0 && (
              <div className="rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-8 text-center">
                <p className="text-sm text-neutral-500">No results found for &ldquo;{q}&rdquo;</p>
              </div>
            )}

          {(scope === 'all' || scope === 'songs') && combinedSongs.length > 0 && (
            <section>
              <h2 className="text-lg font-bold mb-2">Songs</h2>
              <div className="rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-2">
                {combinedSongs.map((song) => (
                  <SongRow key={song.id} song={song} queueContext={combinedSongs} />
                ))}
              </div>
            </section>
          )}

          {(scope === 'all' || scope === 'albums') && (remoteAlbums.length > 0 || localMatchedAlbums.length > 0) && (
            <section>
              <h2 className="text-lg font-bold mb-3">Albums</h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {remoteAlbums.map((alb) => (
                  <button
                    key={alb.id}
                    type="button"
                    onClick={() => openRemoteCard(alb)}
                    className="text-left group"
                  >
                    <ArtworkImage src={alb.artworkUrl} alt={alb.title} className="aspect-square rounded-2xl mb-2 group-hover:scale-[1.02] transition-transform" />
                    <p className="text-sm font-semibold truncate">{alb.title}</p>
                    <p className="text-xs text-neutral-500 truncate">{alb.subtitle}</p>
                  </button>
                ))}
                {localMatchedAlbums.map((alb) => (
                  <button
                    key={alb.id}
                    type="button"
                    onClick={() => setDetailRoute({ type: 'album', id: alb.id })}
                    className="text-left"
                  >
                    <ArtworkImage src={alb.artworkUrl} alt={alb.title} className="aspect-square rounded-2xl mb-2" />
                    <p className="text-sm font-semibold truncate">{alb.title}</p>
                    <p className="text-xs text-neutral-500 truncate">
                      {joinByBullet(alb.artist, String(alb.year))}
                    </p>
                  </button>
                ))}
              </div>
            </section>
          )}

          {(scope === 'all' || scope === 'artists') && (remoteArtists.length > 0 || localMatchedArtists.length > 0) && (
            <section>
              <h2 className="text-lg font-bold mb-3">Artists</h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {remoteArtists.map((artist) => (
                  <button
                    key={artist.id}
                    type="button"
                    onClick={() => openRemoteCard(artist)}
                    className="text-center group"
                  >
                    <ArtworkImage src={artist.artworkUrl} alt={artist.title} className="aspect-square rounded-full mb-2 group-hover:scale-[1.02] transition-transform" />
                    <p className="text-sm font-semibold truncate">{artist.title}</p>
                    <p className="text-xs text-neutral-500 truncate">{artist.subtitle}</p>
                  </button>
                ))}
                {localMatchedArtists.map((artist) => (
                  <button
                    key={artist.id}
                    type="button"
                    onClick={() => setDetailRoute({ type: 'artist', id: artist.id })}
                    className="text-center"
                  >
                    <ArtworkImage src={artist.artworkUrl} alt={artist.name} className="aspect-square rounded-full mb-2" />
                    <p className="text-sm font-semibold truncate">{artist.name}</p>
                    <p className="text-xs text-neutral-500 truncate">{artist.monthlyListeners}</p>
                  </button>
                ))}
              </div>
            </section>
          )}

          {(scope === 'all' || scope === 'playlists') && (remotePlaylists.length > 0 || localMatchedPlaylists.length > 0) && (
            <section>
              <h2 className="text-lg font-bold mb-3">Playlists</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {remotePlaylists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => openRemoteCard(pl)}
                    className="flex items-center gap-3 p-3 rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] text-left hover:border-black/15 dark:hover:border-white/20 transition"
                  >
                    <ArtworkImage src={pl.artworkUrl} alt={pl.title} className="w-12 h-12 rounded-xl shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{pl.title}</p>
                      <p className="text-xs text-neutral-500 truncate">{pl.subtitle || 'YouTube Music Playlist'}</p>
                    </div>
                  </button>
                ))}
                {localMatchedPlaylists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => setDetailRoute({ type: 'playlist', id: pl.id })}
                    className="flex items-center gap-3 p-3 rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] text-left"
                  >
                    <ArtworkImage src={pl.artworkUrl} alt={pl.title} className="w-12 h-12 rounded-xl shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{pl.title}</p>
                      <p className="text-xs text-neutral-500 tabular-nums">{pl.songIds.length} songs</p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
