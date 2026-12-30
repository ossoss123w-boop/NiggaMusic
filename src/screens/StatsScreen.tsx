import React, { useMemo } from 'react';
import { BarChart3, Clock, Sparkles } from 'lucide-react';
import { useMusic } from '../state/MusicContext';
import { ArtworkImage } from '../components/ArtworkImage';
import { SongRow } from '../components/SongRow';
import { joinByBullet } from '../utils/format';

export const StatsScreen: React.FC = () => {
  const { songs, artists, albums, listenHistory, setWrappedOpen, playSong, setDetailRoute } = useMusic();

  const totalMinutes = useMemo(
    () => Math.round(listenHistory.reduce((acc, ev) => acc + ev.listenedSec, 0) / 60),
    [listenHistory],
  );

  const topSongs = useMemo(
    () => [...songs].sort((a, b) => (b.playCount ?? 0) - (a.playCount ?? 0)).slice(0, 5),
    [songs],
  );

  const historyGroups = useMemo(() => {
    const now = Date.now();
    const oneDay = 86400_000;
    const today = listenHistory.filter((e) => now - e.playedAt < oneDay);
    const earlier = listenHistory.filter((e) => now - e.playedAt >= oneDay);
    return { today, earlier };
  }, [listenHistory]);

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl sm:text-[34px] font-extrabold tracking-tight">Replay Stats &amp; History</h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1 tabular-nums">
            {joinByBullet(`${totalMinutes} minutes listened`, `${listenHistory.length} recent sessions`)}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setWrappedOpen(true)}
          className="h-10 px-4 rounded-xl bg-[var(--convx-accent)] text-white text-sm font-semibold flex items-center gap-2 self-start"
        >
          <Sparkles className="w-4 h-4" />
          Open Wrapped 2025
        </button>
      </div>

      {/* Summary metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {[
          { label: 'Minutes Listened', value: String(totalMinutes) },
          { label: 'Unique Artists', value: String(artists.length) },
          { label: 'Albums Explored', value: String(albums.length) },
          { label: 'Top BPM', value: `${Math.round(topSongs[0]?.beatGrid.bpm ?? 128)}` },
        ].map((metric) => (
          <div
            key={metric.label}
            className="rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-4"
          >
            <p className="text-xs text-neutral-500 dark:text-neutral-400">{metric.label}</p>
            <p className="text-2xl font-bold tabular-nums mt-1">{metric.value}</p>
          </div>
        ))}
      </div>

      {/* Most Played Songs */}
      <section>
        <div className="flex items-center gap-2 mb-3">
          <BarChart3 className="w-5 h-5 text-[var(--convx-accent)]" />
          <h2 className="text-xl font-bold tracking-tight">Most Played Songs</h2>
        </div>
        <div className="rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-2">
          {topSongs.map((song, idx) => (
            <SongRow key={song.id} song={song} index={idx} queueContext={topSongs} />
          ))}
        </div>
      </section>

      {/* Most Played Artists */}
      <section>
        <h2 className="text-xl font-bold tracking-tight mb-3">Top Artists</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          {artists.map((artist) => (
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

      {/* Listening History */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Clock className="w-5 h-5 text-[var(--convx-accent)]" />
          <h2 className="text-xl font-bold tracking-tight">Listening History</h2>
        </div>

        {[
          { label: 'Today', items: historyGroups.today },
          { label: 'Earlier This Week', items: historyGroups.earlier },
        ].map(
          (group) =>
            group.items.length > 0 && (
              <div key={group.label} className="space-y-2">
                <p className="text-xs font-semibold text-neutral-500">{group.label}</p>
                <div className="rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                  {group.items.map((ev) => {
                    const song = songs.find((s) => s.id === ev.songId);
                    if (!song) return null;
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => playSong(song)}
                        className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <ArtworkImage src={song.artworkUrl} alt={song.title} className="w-10 h-10 rounded-lg shrink-0" />
                          <div className="min-w-0">
                            <p className="text-sm font-medium truncate">{song.title}</p>
                            <p className="text-xs text-neutral-500 truncate">{song.artist}</p>
                          </div>
                        </div>
                        <span className="text-xs text-neutral-400 tabular-nums shrink-0">
                          {new Date(ev.playedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ),
        )}
      </section>
    </div>
  );
};
