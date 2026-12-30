import React, { useMemo } from 'react';
import { Loader2, Play, Radio, RefreshCw, Sparkles, TrendingUp } from 'lucide-react';
import { useMusic } from '../state/MusicContext';
import { RADIO_STATIONS } from '../data/catalog';
import { ArtworkImage } from '../components/ArtworkImage';
import { SongRow } from '../components/SongRow';
import { YtmCardItem, ytmCardToSong, ytmTrackToSong } from '../services/ytmClient';
import { joinByBullet } from '../utils/format';
import { buildTasteDiscoveryQueries, LANGUAGE_LABELS } from '../utils/tasteAlgorithm';

export const ExploreScreen: React.FC = () => {
  const {
    songs,
    artists,
    albums,
    settings,
    playSong,
    setDetailRoute,
    remoteExplore,
    remoteLoading,
    setActiveTab,
    setPendingSearchQuery,
    tasteProfile,
    personalizedSongs,
    personalizedLoading,
    refreshPersonalizedFeed,
  } = useMusic();

  const charts = useMemo(() => {
    if (remoteExplore?.trending && remoteExplore.trending.length > 0) {
      return remoteExplore.trending.map(ytmTrackToSong);
    }
    return [...songs].sort((a, b) => (b.playCount ?? 0) - (a.playCount ?? 0));
  }, [remoteExplore, songs]);

  const prioritizedMoods = useMemo(() => {
    const tasteQueries = buildTasteDiscoveryQueries(tasteProfile);
    const tasteTags = [
      ...tasteQueries,
      ...tasteProfile.topGenres.map((g) => g.label.split(' & ')[0]),
      ...tasteProfile.dominantLanguages.map((l) => LANGUAGE_LABELS[l]),
    ];
    const baseMoods = remoteExplore?.moods || [];
    const seen = new Set<string>();
    const combined: string[] = [];

    for (const tag of [...tasteTags, ...baseMoods]) {
      const clean = tag.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        combined.push(clean);
      }
    }
    return combined.slice(0, 24);
  }, [remoteExplore?.moods, tasteProfile]);

  const startStation = (seedSongIds: string[]) => {
    const stationQueue = seedSongIds
      .map((id) => songs.find((s) => s.id === id))
      .filter((s): s is NonNullable<typeof s> => Boolean(s));
    if (stationQueue[0]) playSong(stationQueue[0], stationQueue);
  };

  const openCard = (card: YtmCardItem) => {
    if (card.type === 'song' || card.videoId) {
      playSong(ytmCardToSong(card));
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
    <div className="space-y-9">
      <div>
        <div className="flex items-center gap-2.5">
          <h1 className="text-3xl sm:text-[34px] font-extrabold tracking-tight">Explore</h1>
          {(remoteLoading || personalizedLoading) && (
            <Loader2 className="w-4 h-4 animate-spin text-[var(--convx-accent)]" />
          )}
        </div>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
          {tasteProfile.hasPersonalSignals
            ? `Descubrimiento personalizado (${tasteProfile.summaryBadge}) y tendencias globales`
            : 'Live YouTube Music global charts, new releases, moods, and radio stations'}
        </p>
      </div>

      {/* Personalized Taste Discovery */}
      {!settings.localOnlyMode && personalizedSongs.length > 0 && (
        <section>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-5 h-5 text-[var(--convx-accent)] shrink-0" />
              <div className="min-w-0">
                <h2 className="text-xl font-bold tracking-tight">Para ti en Explorar</h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                  {joinByBullet(
                    tasteProfile.summaryBadge,
                    tasteProfile.topArtists[0] ? `Como ${tasteProfile.topArtists[0].name}` : undefined,
                  )}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => refreshPersonalizedFeed(true)}
                aria-label="Actualizar recomendaciones"
                className="p-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-neutral-500"
              >
                <RefreshCw className={`w-4 h-4 ${personalizedLoading ? 'animate-spin text-[var(--convx-accent)]' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => personalizedSongs[0] && playSong(personalizedSongs[0], personalizedSongs)}
                className="text-xs font-semibold text-[var(--convx-accent)] hover:underline"
              >
                Reproducir Mix
              </button>
            </div>
          </div>
          <div className="rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-2 sm:p-3 grid grid-cols-1 md:grid-cols-2 gap-x-4">
            {personalizedSongs.slice(0, 8).map((song) => (
              <SongRow key={`explore-taste-${song.id}`} song={song} queueContext={personalizedSongs} />
            ))}
          </div>
        </section>
      )}

      {/* Live Trending Global Charts */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-[var(--convx-accent)]" />
            <h2 className="text-xl font-bold tracking-tight">Top · Global Charts</h2>
          </div>
          <button
            type="button"
            onClick={() => charts[0] && playSong(charts[0], charts)}
            className="text-xs font-semibold text-[var(--convx-accent)] hover:underline"
          >
            Play Chart
          </button>
        </div>
        <div className="rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-2 sm:p-3">
          {charts.slice(0, 10).map((song, idx) => (
            <SongRow key={song.id} song={song} index={idx} queueContext={charts} />
          ))}
        </div>
      </section>

      {/* New Releases from YouTube Music */}
      {remoteExplore && remoteExplore.newReleases.length > 0 && (
        <section>
          <h2 className="text-xl font-bold tracking-tight mb-4">New Albums &amp; Singles</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            {remoteExplore.newReleases.slice(0, 12).map((alb) => (
              <button
                key={alb.id}
                type="button"
                onClick={() => openCard(alb)}
                className="group text-left"
              >
                <div className="aspect-square rounded-2xl overflow-hidden bg-neutral-200 dark:bg-neutral-800 mb-2">
                  <ArtworkImage
                    src={alb.artworkUrl}
                    alt={alb.title}
                    className="w-full h-full transition-transform duration-300 group-hover:scale-105"
                  />
                </div>
                <p className="text-[14px] font-semibold truncate">{alb.title}</p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                  {alb.subtitle}
                </p>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Moods & Genres from YouTube Music + Taste Shortcuts */}
      {prioritizedMoods.length > 0 && (
        <section>
          <h2 className="text-xl font-bold tracking-tight mb-3">Moods &amp; Genres</h2>
          <div className="flex flex-wrap gap-2">
            {prioritizedMoods.map((mood) => (
              <button
                key={mood}
                type="button"
                onClick={() => {
                  setPendingSearchQuery(mood);
                  setActiveTab('search');
                }}
                className="px-3.5 py-2 rounded-xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] text-xs font-semibold hover:border-[var(--convx-accent)] transition"
              >
                {mood}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Radio Stations */}
      <section>
        <div className="flex items-center gap-2 mb-4">
          <Radio className="w-5 h-5 text-[var(--convx-accent)]" />
          <h2 className="text-xl font-bold tracking-tight">Radio Stations</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {RADIO_STATIONS.map((station) => (
            <button
              key={station.id}
              type="button"
              onClick={() => startStation(station.seedSongIds)}
              className="group relative overflow-hidden rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-4 text-left hover:border-black/15 dark:hover:border-white/20 transition"
            >
              <div className="relative aspect-[4/3] rounded-xl overflow-hidden mb-3">
                <ArtworkImage
                  src={station.artworkUrl}
                  alt={station.title}
                  className="w-full h-full transition-transform duration-300 group-hover:scale-105"
                />
                <div className="absolute right-2.5 bottom-2.5 w-9 h-9 rounded-full bg-black/70 text-white flex items-center justify-center">
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                </div>
              </div>
              <p className="text-[15px] font-semibold truncate">{station.title}</p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 line-clamp-2">
                {station.subtitle}
              </p>
            </button>
          ))}
        </div>
      </section>

      {/* Featured Local Artists & Collections */}
      <section>
        <h2 className="text-xl font-bold tracking-tight mb-4">Featured Artists</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          {artists.map((artist) => (
            <button
              key={artist.id}
              type="button"
              onClick={() => setDetailRoute({ type: 'artist', id: artist.id })}
              className="group text-center"
            >
              <div className="aspect-square rounded-full overflow-hidden bg-neutral-200 dark:bg-neutral-800 mb-2.5 mx-auto">
                <ArtworkImage
                  src={artist.artworkUrl}
                  alt={artist.name}
                  className="w-full h-full transition-transform duration-300 group-hover:scale-105"
                />
              </div>
              <p className="text-[14px] font-semibold truncate">{artist.name}</p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                {artist.monthlyListeners}
              </p>
            </button>
          ))}
        </div>
      </section>

      <section>
        <h2 className="text-xl font-bold tracking-tight mb-4">Curated Collections</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
          {albums.map((alb) => (
            <button
              key={alb.id}
              type="button"
              onClick={() => setDetailRoute({ type: 'album', id: alb.id })}
              className="flex items-center gap-3 p-3 rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] hover:border-black/15 dark:hover:border-white/20 text-left transition"
            >
              <ArtworkImage src={alb.artworkUrl} alt={alb.genre} className="w-12 h-12 rounded-xl shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold truncate">{alb.genre}</p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                  {joinByBullet(alb.title, alb.artist)}
                </p>
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};
