import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Play, RefreshCw, Shuffle, Sparkles } from 'lucide-react';
import { useMusic } from '../state/MusicContext';
import { MoodFilter, Song } from '../types/music';
import { ArtworkImage } from '../components/ArtworkImage';
import { SongRow } from '../components/SongRow';
import { joinByBullet } from '../utils/format';
import {
  searchYtmCatalog,
  YtmCardItem,
  ytmCardToSong,
  ytmTrackToSong,
} from '../services/ytmClient';
import { LANGUAGE_LABELS, rankTracksByTaste } from '../utils/tasteAlgorithm';

const MOOD_OPTIONS: MoodFilter[] = ['All', 'Energize', 'Relax', 'Focus', 'Workout', 'Commute'];

const MOOD_QUERIES: Record<Exclude<MoodFilter, 'All'>, string> = {
  Energize: 'Energize Upbeat Pop Dance Hits',
  Relax: 'Chill Acoustic Ambient Relaxing Music',
  Focus: 'Deep Focus Lo-Fi Instrumental Study Beats',
  Workout: 'High Energy Workout Gym Phonk Electronic',
  Commute: 'Feel Good Road Trip Drive Hits',
};

export const HomeScreen: React.FC = () => {
  const {
    songs,
    albums,
    playlists,
    settings,
    playSong,
    setDetailRoute,
    setWrappedOpen,
    remoteHome,
    remoteLoading,
    refreshRemoteFeeds,
    registerSongs,
    tasteProfile,
    personalizedSongs,
    personalizedLoading,
    refreshPersonalizedFeed,
  } = useMusic();

  const [mood, setMood] = useState<MoodFilter>('All');
  const [moodSongs, setMoodSongs] = useState<Song[] | null>(null);
  const [moodLoading, setMoodLoading] = useState(false);

  // Fetch mood-matched YouTube Music tracks tailored to user's dominant language & genre
  useEffect(() => {
    if (mood === 'All' || settings.localOnlyMode) {
      setMoodSongs(null);
      return;
    }
    let cancelled = false;
    setMoodLoading(true);
    const langHint =
      tasteProfile.isStrictSingleLanguage && tasteProfile.primaryLanguage
        ? ` ${LANGUAGE_LABELS[tasteProfile.primaryLanguage]}`
        : '';
    const genreHint = tasteProfile.topGenres[0]
      ? ` ${tasteProfile.topGenres[0].label.split(' & ')[0]}`
      : '';
    const tailoredQuery = `${MOOD_QUERIES[mood]}${genreHint}${langHint}`.trim();

    searchYtmCatalog(tailoredQuery, 'songs')
      .then((res) => {
        if (cancelled) return;
        const mapped = res.songs.map(ytmTrackToSong);
        registerSongs(mapped);
        setMoodSongs(
          rankTracksByTaste(mapped, tasteProfile, {
            limit: 16,
            maxPerArtist: 3,
            strictLanguageFilter: tasteProfile.isStrictSingleLanguage,
          }),
        );
      })
      .catch(() => {
        if (!cancelled) setMoodSongs(null);
      })
      .finally(() => {
        if (!cancelled) setMoodLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mood, settings.localOnlyMode, registerSongs, tasteProfile]);

  const ytmQuickPicks = useMemo(
    () => (remoteHome?.quickPicks || []).map(ytmTrackToSong),
    [remoteHome],
  );

  const visibleSongs = useMemo(() => {
    if (settings.localOnlyMode) {
      const localBase = songs.filter((s) => s.isLocal);
      const filtered = mood === 'All' ? localBase : localBase.filter((s) => s.moods.includes(mood));
      return rankTracksByTaste(filtered, tasteProfile, { limit: 20, strictLanguageFilter: false });
    }
    if (mood !== 'All' && moodSongs && moodSongs.length > 0) {
      return moodSongs;
    }
    if (personalizedSongs.length > 0) {
      return personalizedSongs;
    }
    if (ytmQuickPicks.length > 0) {
      return rankTracksByTaste(ytmQuickPicks, tasteProfile, { limit: 20 });
    }
    const base = mood === 'All' ? songs : songs.filter((s) => s.moods.includes(mood));
    return rankTracksByTaste(base, tasteProfile, { limit: 20 });
  }, [songs, ytmQuickPicks, personalizedSongs, mood, moodSongs, settings.localOnlyMode, tasteProfile]);

  const openRemoteCard = (card: YtmCardItem) => {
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

  const heroAlbum = albums[0];
  const heroRemote = remoteHome?.sections[0]?.items[0];
  const heroSongs = useMemo(
    () => songs.filter((s) => heroAlbum.songIds.includes(s.id)),
    [songs, heroAlbum],
  );

  const visibleSections = settings.homeSections.filter((s) => s.visible);

  const renderSection = (id: string) => {
    switch (id) {
      case 'hero':
        if (settings.localOnlyMode) return null;
        return (
          <section key="hero" className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <div className="lg:col-span-7 relative overflow-hidden rounded-3xl bg-neutral-900 text-white min-h-[260px] flex flex-col justify-end p-6 sm:p-8 group">
              <ArtworkImage
                src={heroRemote?.artworkUrl || heroAlbum.artworkUrl}
                alt={heroRemote?.title || heroAlbum.title}
                className="absolute inset-0 w-full h-full opacity-75 transition-transform duration-500 group-hover:scale-[1.03]"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/15" />
              <div className="relative z-10 max-w-xl">
                <p className="text-xs font-medium text-white/75 mb-1.5">
                  {heroRemote
                    ? joinByBullet('YouTube Music Featured', remoteHome?.sections[0]?.title)
                    : joinByBullet('Featured Release', heroAlbum.genre, String(heroAlbum.year))}
                </p>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-balance">
                  {heroRemote?.title || heroAlbum.title}
                </h2>
                <p className="text-sm text-white/80 mt-1.5 line-clamp-2">
                  {heroRemote?.subtitle || heroAlbum.description}
                </p>
                <div className="flex flex-wrap items-center gap-3 mt-5">
                  <button
                    type="button"
                    onClick={() => {
                      if (heroRemote) {
                        openRemoteCard(heroRemote);
                      } else if (heroSongs[0]) {
                        playSong(heroSongs[0], heroSongs);
                      }
                    }}
                    className="h-10 px-5 rounded-xl bg-[var(--convx-accent)] text-white text-sm font-semibold flex items-center gap-2 hover:brightness-110 transition"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    {heroRemote ? 'Open Mix' : 'Play Album'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const pool = visibleSongs.length > 0 ? visibleSongs : songs;
                      if (pool[0]) playSong(pool[0], pool);
                    }}
                    className="h-10 px-4 rounded-xl bg-white/15 backdrop-blur-md text-white text-sm font-medium hover:bg-white/25 transition"
                  >
                    Play Quick Picks
                  </button>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 rounded-3xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-lg font-bold tracking-tight">Quick Picks</h3>
                  <button
                    type="button"
                    onClick={() => {
                      const pool = visibleSongs.length > 0 ? visibleSongs : songs;
                      const shuffled = [...pool].sort(() => Math.random() - 0.5);
                      if (shuffled[0]) playSong(shuffled[0], shuffled);
                    }}
                    className="text-xs font-medium text-[var(--convx-accent)] flex items-center gap-1 hover:underline"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    Shuffle All
                  </button>
                </div>
                <div className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                  {(visibleSongs.length > 0 ? visibleSongs : songs).slice(0, 4).map((song) => (
                    <SongRow key={song.id} song={song} queueContext={visibleSongs} />
                  ))}
                </div>
              </div>
            </div>
          </section>
        );

      case 'top_picks':
        return (
          <section key="top_picks">
            <div className="flex items-baseline justify-between mb-4">
              <div className="flex items-center gap-2">
                <h2 className="text-xl sm:text-[22px] font-bold tracking-tight">
                  {mood === 'All' ? 'Para ti · Top Picks' : `${mood} Mix`}
                </h2>
                {(moodLoading || personalizedLoading) && (
                  <Loader2 className="w-4 h-4 animate-spin text-[var(--convx-accent)]" />
                )}
              </div>
              <span className="text-xs text-neutral-500 dark:text-neutral-400 truncate max-w-[55%]">
                {joinByBullet(
                  tasteProfile.hasPersonalSignals ? tasteProfile.summaryBadge : 'Tu selección',
                  `${visibleSongs.length} canciones`,
                )}
              </span>
            </div>
            {visibleSongs.length === 0 ? (
              <div className="rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-8 text-center">
                <p className="text-sm text-neutral-500 dark:text-neutral-400">
                  No tracks match this filter yet. Import local audio files or switch mood filter.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                {visibleSongs.slice(0, 5).map((song) => (
                  <button
                    key={song.id}
                    type="button"
                    onClick={() => playSong(song, visibleSongs)}
                    className="group text-left focus:outline-none"
                  >
                    <div className="relative aspect-square rounded-2xl overflow-hidden bg-neutral-200 dark:bg-neutral-800 mb-2.5">
                      <ArtworkImage
                        src={song.artworkUrl}
                        alt={song.title}
                        className="w-full h-full transition-transform duration-300 group-hover:scale-105"
                      />
                      <div className="absolute right-2.5 bottom-2.5 w-9 h-9 rounded-full bg-black/65 backdrop-blur-md text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      </div>
                    </div>
                    <p className="text-[15px] font-semibold truncate text-neutral-900 dark:text-white">
                      {song.title}
                    </p>
                    <p className="text-[13px] text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                      {song.artist}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </section>
        );

      case 'quick_picks': {
        const keepListeningPool =
          visibleSongs.length > 8 ? visibleSongs.slice(5, 13) : visibleSongs.slice(0, 8);
        return (
          <section key="quick_picks">
            <div className="flex items-baseline justify-between mb-3">
              <h2 className="text-xl sm:text-[22px] font-bold tracking-tight">Keep Listening</h2>
              {tasteProfile.hasPersonalSignals && (
                <span className="text-xs text-neutral-500 dark:text-neutral-400">
                  {tasteProfile.languageModeLabel}
                </span>
              )}
            </div>
            <div className="rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-2 sm:p-3 grid grid-cols-1 md:grid-cols-2 gap-x-4">
              {keepListeningPool.map((song) => (
                <SongRow key={song.id} song={song} queueContext={visibleSongs} />
              ))}
            </div>
          </section>
        );
      }

      case 'new_releases':
        if (settings.localOnlyMode) return null;
        if (remoteHome && remoteHome.sections.length > 0) {
          return (
            <div key="new_releases" className="space-y-8">
              {remoteHome.sections.slice(0, 3).map((sec) => (
                <section key={sec.title}>
                  <h2 className="text-xl sm:text-[22px] font-bold tracking-tight mb-4">{sec.title}</h2>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                    {sec.items.slice(0, 6).map((item) => (
                      <button
                        key={`${sec.title}-${item.id}`}
                        type="button"
                        onClick={() => openRemoteCard(item)}
                        className="group text-left"
                      >
                        <div className="aspect-square rounded-2xl overflow-hidden bg-neutral-200 dark:bg-neutral-800 mb-2">
                          <ArtworkImage
                            src={item.artworkUrl}
                            alt={item.title}
                            className="w-full h-full transition-transform duration-300 group-hover:scale-105"
                          />
                        </div>
                        <p className="text-[14px] font-semibold truncate">{item.title}</p>
                        <p className="text-[12px] text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                          {item.subtitle || 'YouTube Music'}
                        </p>
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          );
        }
        return (
          <section key="new_releases">
            <h2 className="text-xl sm:text-[22px] font-bold tracking-tight mb-4">New Release Albums</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
              {albums.map((album) => (
                <button
                  key={album.id}
                  type="button"
                  onClick={() => setDetailRoute({ type: 'album', id: album.id })}
                  className="group text-left"
                >
                  <div className="aspect-square rounded-2xl overflow-hidden bg-neutral-200 dark:bg-neutral-800 mb-2">
                    <ArtworkImage
                      src={album.artworkUrl}
                      alt={album.title}
                      className="w-full h-full transition-transform duration-300 group-hover:scale-105"
                    />
                  </div>
                  <p className="text-[14px] font-semibold truncate">{album.title}</p>
                  <p className="text-[12px] text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                    {joinByBullet(album.artist, String(album.year))}
                  </p>
                </button>
              ))}
            </div>
          </section>
        );

      case 'playlists':
        return (
          <section key="playlists">
            <h2 className="text-xl sm:text-[22px] font-bold tracking-tight mb-4">Your Playlists</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {playlists.map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => setDetailRoute({ type: 'playlist', id: pl.id })}
                  className="flex items-center gap-3.5 p-3 rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] hover:border-black/15 dark:hover:border-white/20 transition-colors text-left"
                >
                  <ArtworkImage src={pl.artworkUrl} alt={pl.title} className="w-16 h-16 rounded-xl shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-semibold truncate">{pl.title}</p>
                    <p className="text-[13px] text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                      {pl.subtitle}
                    </p>
                    <p className="text-xs text-neutral-400 tabular-nums mt-1">{pl.songIds.length} songs</p>
                  </div>
                </button>
              ))}
            </div>
          </section>
        );

      case 'wrapped':
        if (!settings.showWrappedCard) return null;
        return (
          <section key="wrapped">
            <div className="rounded-3xl bg-gradient-to-r from-neutral-900 via-[#1f1322] to-[#2b1019] text-white p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border border-white/10">
              <div>
                <p className="text-xs font-medium text-white/70 mb-1">2025 Year in Music</p>
                <h3 className="text-xl sm:text-2xl font-bold tracking-tight">Your NGAF Wrapped is ready</h3>
                <p className="text-sm text-white/75 mt-1">
                  Explore your top artists, most-played albums, and listening minutes.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWrappedOpen(true)}
                className="h-11 px-5 rounded-xl bg-white text-black text-sm font-semibold flex items-center gap-2 shrink-0 hover:bg-neutral-100 transition"
              >
                <Sparkles className="w-4 h-4" />
                Open Wrapped
              </button>
            </div>
          </section>
        );

      default:
        return null;
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-3xl sm:text-[34px] font-extrabold tracking-tight leading-tight">
              Listen Now
            </h1>
            {!settings.localOnlyMode && (
              <button
                type="button"
                onClick={() => {
                  refreshRemoteFeeds();
                  refreshPersonalizedFeed(true);
                }}
                aria-label="Refresh YouTube Music feed"
                className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-neutral-500"
              >
                <RefreshCw
                  className={`w-4 h-4 ${
                    remoteLoading || personalizedLoading ? 'animate-spin text-[var(--convx-accent)]' : ''
                  }`}
                />
              </button>
            )}
          </div>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
            {tasteProfile.hasPersonalSignals
              ? `Algoritmo NGAF activo · ${tasteProfile.summaryBadge}`
              : 'YouTube Music catalog with background-proof dual-deck Auto-DJ playback'}
          </p>
        </div>

        {settings.showMoodFilters && (
          <div className="flex items-center gap-1 p-1 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] overflow-x-auto max-w-full">
            {MOOD_OPTIONS.map((option) => {
              const active = mood === option;
              return (
                <button
                  key={option}
                  type="button"
                  onClick={() => setMood(option)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-[var(--convx-card)] text-neutral-900 dark:text-white shadow-sm'
                      : 'text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white'
                  }`}
                >
                  {option}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {visibleSections.map((sec) => renderSection(sec.id))}
    </div>
  );
};
