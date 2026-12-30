import React, { useMemo, useState } from 'react';
import { ChevronRight, Loader2, Play, RefreshCw, Shuffle, Sparkles } from 'lucide-react';
import { Artwork } from '../components/Artwork';
import { SongRow } from '../components/SongRow';
import { usePlayer } from '../context/PlayerContext';
import { MOOD_FILTERS } from '../data/catalog';
import { Album, ScreenRoute, Song } from '../types/music';

interface HomeScreenProps {
  onNavigate: (route: ScreenRoute) => void;
  onOpenAlbum: (album: Album) => void;
  onAddToPlaylist: (song: Song) => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  onNavigate,
  onOpenAlbum,
  onAddToPlaylist,
}) => {
  const {
    allSongs,
    onlineQuickPicks,
    onlineTrending,
    homeLoading,
    musicSource,
    refreshHomeFeed,
    albums,
    playlists,
    history,
    currentSong,
    isPlaying,
    playSong,
    settings,
  } = usePlayer();
  const [selectedMood, setSelectedMood] = useState<string>('All');

  const topPicks = useMemo(() => {
    const base =
      !settings.localOnlyMode && onlineQuickPicks.length > 0 ? onlineQuickPicks : allSongs;
    if (selectedMood === 'All') return base;
    const filtered = allSongs.filter((s) => s.genre.toLowerCase() === selectedMood.toLowerCase());
    return filtered.length > 0 ? filtered : base;
  }, [allSongs, onlineQuickPicks, selectedMood, settings.localOnlyMode]);

  const recentSongs = useMemo(() => {
    const seen = new Set<string>();
    const list: Song[] = [];
    for (const ev of history) {
      if (seen.has(ev.songId)) continue;
      const found = allSongs.find((s) => s.id === ev.songId);
      if (found) {
        seen.add(ev.songId);
        list.push(found);
      }
      if (list.length >= 6) break;
    }
    return list.length > 0 ? list : topPicks.slice(0, 6);
  }, [history, allSongs, topPicks]);

  const heroTrack = topPicks[0] ?? allSongs[0];

  const handleShuffleAll = () => {
    if (topPicks.length === 0) return;
    const shuffled = [...topPicks].sort(() => Math.random() - 0.5);
    playSong(shuffled[0], shuffled);
  };

  const sourceLabel =
    settings.localOnlyMode
      ? 'Local Library'
      : musicSource === 'innertube'
        ? 'YouTube Music · Full'
        : musicSource === 'piped'
          ? 'YouTube Music · Piped'
          : musicSource === 'audius'
            ? 'Audius Full'
            : 'Convx Catalog';

  return (
    <div className="px-4 md:px-7 py-5 space-y-8 pb-36 max-w-6xl mx-auto">
      {/* Mood Filter Chips + Engine Status */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {MOOD_FILTERS.map((mood) => {
            const active = selectedMood === mood;
            return (
              <button
                key={mood}
                onClick={() => setSelectedMood(mood)}
                className={`px-4 py-1.5 rounded-full text-[13.5px] font-semibold whitespace-nowrap transition-all cursor-pointer ${
                  active
                    ? 'text-white shadow-sm'
                    : 'convx-glass-subtle text-[var(--convx-text-secondary)] hover:text-[var(--convx-text)]'
                }`}
                style={active ? { backgroundColor: settings.accentColor } : undefined}
              >
                {mood}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => void refreshHomeFeed()}
          className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full convx-glass-subtle text-[12px] font-medium text-[var(--convx-text-secondary)] hover:text-[var(--convx-text)] shrink-0 cursor-pointer"
          title="Actualizar recomendaciones"
        >
          {homeLoading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
          <span>{sourceLabel}</span>
        </button>
      </div>

      {/* Hero Spotlight Card */}
      {heroTrack && (
        <section
          className="relative overflow-hidden rounded-[24px] p-5 md:p-7 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5 border border-white/12 shadow-xl"
          style={{
            background: `linear-gradient(135deg, ${heroTrack.palette[0]} 0%, ${heroTrack.palette[1]}44 55%, ${heroTrack.palette[2]} 100%)`,
          }}
        >
          <div className="flex items-center gap-5 min-w-0">
            <Artwork
              palette={heroTrack.palette}
              seed={heroTrack.artworkSvgSeed}
              thumbnailUrl={heroTrack.thumbnailUrl}
              title={heroTrack.title}
              className="w-24 h-24 md:w-32 md:h-32 shadow-2xl"
              rounded="lg"
              isActive={currentSong?.id === heroTrack.id}
              isPlaying={isPlaying && currentSong?.id === heroTrack.id}
            />
            <div className="min-w-0 space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-white/80">
                <Sparkles className="w-3.5 h-3.5" />
                Top Pick For You
              </div>
              <h2 className="text-[22px] md:text-[28px] font-extrabold text-white truncate">
                {heroTrack.title}
              </h2>
              <p className="text-[14px] text-white/75 truncate">
                {heroTrack.artist} · {heroTrack.album} · {heroTrack.quality}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={() => playSong(heroTrack, topPicks)}
              className="px-5 py-2.5 rounded-full bg-white text-black font-bold text-[14px] flex items-center gap-2 shadow-md hover:scale-105 active:scale-95 transition-transform cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              Play Now
            </button>
            <button
              onClick={handleShuffleAll}
              className="px-4 py-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white font-semibold text-[14px] flex items-center gap-2 backdrop-blur-md transition-colors cursor-pointer"
            >
              <Shuffle className="w-4 h-4" />
              Shuffle
            </button>
          </div>
        </section>
      )}

      {/* Top Picks Horizontal Rail */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <button
            onClick={() => onNavigate('explore')}
            className="flex items-center gap-1 text-[20px] font-bold tracking-tight hover:opacity-80 cursor-pointer"
          >
            <span>Top Picks</span>
            <ChevronRight className="w-5 h-5 text-[var(--convx-text-tertiary)]" />
          </button>
          {homeLoading && (
            <span className="text-[12px] text-[var(--convx-text-secondary)] flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Cargando catálogo...
            </span>
          )}
        </div>

        <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2">
          {topPicks.map((song) => {
            const active = currentSong?.id === song.id;
            return (
              <button
                key={song.id}
                onClick={() => playSong(song, topPicks)}
                className="w-[162px] shrink-0 text-left group cursor-pointer"
              >
                <div className="relative mb-2">
                  <Artwork
                    palette={song.palette}
                    seed={song.artworkSvgSeed}
                    thumbnailUrl={song.thumbnailUrl}
                    title={song.title}
                    className="w-[162px] h-[162px] shadow-md group-hover:scale-[1.02] transition-transform"
                    rounded="lg"
                    isActive={active}
                    isPlaying={active && isPlaying}
                  />
                </div>
                <div
                  className="text-[14px] font-semibold truncate"
                  style={active ? { color: settings.accentColor } : undefined}
                >
                  {song.title}
                </div>
                <div className="text-[12.5px] text-[var(--convx-text-secondary)] truncate">
                  {song.artist}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Live Trending Rail */}
      {!settings.localOnlyMode && onlineTrending.length > 0 && (
        <section className="space-y-3">
          <button
            onClick={() => onNavigate('explore')}
            className="flex items-center gap-1 text-[20px] font-bold tracking-tight hover:opacity-80 cursor-pointer"
          >
            <span>Trending Now</span>
            <ChevronRight className="w-5 h-5 text-[var(--convx-text-tertiary)]" />
          </button>

          <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2">
            {onlineTrending.map((song) => {
              const active = currentSong?.id === song.id;
              return (
                <button
                  key={song.id}
                  onClick={() => playSong(song, onlineTrending)}
                  className="w-[154px] shrink-0 text-left group cursor-pointer"
                >
                  <Artwork
                    palette={song.palette}
                    seed={song.artworkSvgSeed}
                    thumbnailUrl={song.thumbnailUrl}
                    title={song.title}
                    className="w-[154px] h-[154px] mb-2 shadow-md group-hover:scale-[1.02] transition-transform"
                    rounded="md"
                    isActive={active}
                    isPlaying={active && isPlaying}
                  />
                  <div
                    className="text-[14px] font-semibold truncate"
                    style={active ? { color: settings.accentColor } : undefined}
                  >
                    {song.title}
                  </div>
                  <div className="text-[12.5px] text-[var(--convx-text-secondary)] truncate">
                    {song.artist}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* New Releases Albums Rail */}
      {!settings.localOnlyMode && (
        <section className="space-y-3">
          <button
            onClick={() => onNavigate('explore')}
            className="flex items-center gap-1 text-[20px] font-bold tracking-tight hover:opacity-80 cursor-pointer"
          >
            <span>New Releases</span>
            <ChevronRight className="w-5 h-5 text-[var(--convx-text-tertiary)]" />
          </button>

          <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2">
            {albums.map((album) => (
              <button
                key={album.id}
                onClick={() => onOpenAlbum(album)}
                className="w-[154px] shrink-0 text-left group cursor-pointer"
              >
                <Artwork
                  palette={album.palette}
                  seed={album.artworkSvgSeed}
                  thumbnailUrl={album.thumbnailUrl}
                  title={album.title}
                  className="w-[154px] h-[154px] mb-2 shadow-md group-hover:scale-[1.02] transition-transform"
                  rounded="md"
                />
                <div className="text-[14px] font-semibold truncate">{album.title}</div>
                <div className="text-[12.5px] text-[var(--convx-text-secondary)] truncate">
                  {album.artist} · {album.year}
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Quick Speed Dial + Recently Played */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="space-y-3">
          <h3 className="text-[20px] font-bold tracking-tight">Speed Dial</h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {playlists.slice(0, 3).map((pl) => {
              const firstSong = allSongs.find((s) => s.id === pl.songIds[0]);
              return (
                <button
                  key={pl.id}
                  onClick={() => {
                    const songs = pl.songIds
                      .map((id) => allSongs.find((s) => s.id === id))
                      .filter(Boolean) as Song[];
                    if (songs[0]) playSong(songs[0], songs);
                  }}
                  className="convx-glass-subtle p-2.5 rounded-2xl text-left hover:bg-white/12 transition-colors cursor-pointer"
                >
                  <Artwork
                    palette={pl.palette}
                    seed={pl.artworkSvgSeed}
                    thumbnailUrl={firstSong?.thumbnailUrl}
                    title={pl.name}
                    className="w-full aspect-square mb-2"
                    rounded="md"
                    isActive={Boolean(firstSong && currentSong?.id === firstSong.id)}
                    isPlaying={Boolean(isPlaying && firstSong && currentSong?.id === firstSong.id)}
                  />
                  <div className="text-[13px] font-semibold truncate">{pl.name}</div>
                  <div className="text-[11px] text-[var(--convx-text-secondary)]">
                    {pl.songIds.length} tracks
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-[20px] font-bold tracking-tight">Recently Played</h3>
            <button
              onClick={() => onNavigate('history')}
              className="text-[13px] font-semibold hover:opacity-80 cursor-pointer"
              style={{ color: settings.accentColor }}
            >
              See All
            </button>
          </div>
          <div className="convx-glass-subtle rounded-[20px] p-2 space-y-0.5">
            {recentSongs.slice(0, 4).map((song) => (
              <SongRow
                key={song.id}
                song={song}
                queueContext={recentSongs}
                onAddToPlaylist={onAddToPlaylist}
              />
            ))}
          </div>
        </div>
      </section>
    </div>
  );
};
