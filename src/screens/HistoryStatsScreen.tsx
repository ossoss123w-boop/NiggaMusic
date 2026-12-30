import React, { useMemo } from 'react';
import { BarChart3, Clock, Disc, Music, Trash2 } from 'lucide-react';
import { Artwork } from '../components/Artwork';
import { SongRow } from '../components/SongRow';
import { usePlayer } from '../context/PlayerContext';
import { Song } from '../types/music';
import { formatTimeAgo } from '../utils/format';

interface HistoryStatsScreenProps {
  mode: 'history' | 'stats';
  onAddToPlaylist: (song: Song) => void;
}

export const HistoryStatsScreen: React.FC<HistoryStatsScreenProps> = ({
  mode,
  onAddToPlaylist,
}) => {
  const { history, allSongs, clearListenHistory, playSong, settings } = usePlayer();

  const stats = useMemo(() => {
    const songCounts = new Map<string, number>();
    const artistCounts = new Map<string, number>();
    let totalSec = 0;

    history.forEach((ev) => {
      totalSec += ev.durationListenedSec;
      songCounts.set(ev.songId, (songCounts.get(ev.songId) ?? 0) + 1);
      const song = allSongs.find((s) => s.id === ev.songId);
      if (song) {
        artistCounts.set(song.artist, (artistCounts.get(song.artist) ?? 0) + 1);
      }
    });

    const topSongs = [...songCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([id, count]) => ({ song: allSongs.find((s) => s.id === id), count }))
      .filter((x): x is { song: Song; count: number } => Boolean(x.song));

    const topArtists = [...artistCounts.entries()].sort((a, b) => b[1] - a[1]);

    return {
      totalMinutes: Math.max(1, Math.round(totalSec / 60)),
      totalPlays: history.length,
      topSongs,
      topArtists,
    };
  }, [history, allSongs]);

  if (mode === 'stats') {
    return (
      <div className="px-4 md:px-7 py-5 max-w-5xl mx-auto space-y-6 pb-36">
        {/* Replay Story Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="convx-glass-subtle rounded-[20px] p-5 space-y-1">
            <div className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wider text-[var(--convx-text-tertiary)]">
              <Clock className="w-4 h-4" style={{ color: settings.accentColor }} />
              Time Listened
            </div>
            <div className="text-[32px] font-extrabold tabular-nums">{stats.totalMinutes} min</div>
            <div className="text-[12.5px] text-[var(--convx-text-secondary)]">
              Across {stats.totalPlays} sessions
            </div>
          </div>

          <div className="convx-glass-subtle rounded-[20px] p-5 space-y-1">
            <div className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wider text-[var(--convx-text-tertiary)]">
              <Disc className="w-4 h-4" style={{ color: settings.accentColor }} />
              Top Artist
            </div>
            <div className="text-[22px] font-extrabold truncate pt-1">
              {stats.topArtists[0]?.[0] ?? 'Kairo Solis'}
            </div>
            <div className="text-[12.5px] text-[var(--convx-text-secondary)]">
              {stats.topArtists[0]?.[1] ?? 0} plays
            </div>
          </div>

          <div className="convx-glass-subtle rounded-[20px] p-5 space-y-1">
            <div className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wider text-[var(--convx-text-tertiary)]">
              <BarChart3 className="w-4 h-4" style={{ color: settings.accentColor }} />
              Unique Tracks
            </div>
            <div className="text-[32px] font-extrabold tabular-nums">{stats.topSongs.length}</div>
            <div className="text-[12.5px] text-[var(--convx-text-secondary)]">
              Convx Replay Analytics
            </div>
          </div>
        </div>

        {/* Most Played Songs */}
        <section className="space-y-3">
          <h3 className="text-[20px] font-bold">Most Played Tracks</h3>
          <div className="convx-glass-subtle rounded-[20px] p-2 space-y-0.5">
            {stats.topSongs.length === 0 ? (
              <div className="py-10 text-center text-[var(--convx-text-secondary)] text-[14px]">
                Play a few tracks to build your listening stats.
              </div>
            ) : (
              stats.topSongs.map(({ song, count }, idx) => (
                <SongRow
                  key={song.id}
                  song={song}
                  index={idx}
                  queueContext={stats.topSongs.map((t) => t.song)}
                  onAddToPlaylist={onAddToPlaylist}
                  trailingAction={
                    <span className="text-[11.5px] font-semibold px-2.5 py-0.5 rounded-full bg-white/10 text-[var(--convx-text-secondary)]">
                      {count}×
                    </span>
                  }
                />
              ))
            )}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="px-4 md:px-7 py-5 max-w-5xl mx-auto space-y-4 pb-36">
      <div className="flex items-center justify-between">
        <h2 className="text-[20px] font-bold">Listen History</h2>
        {history.length > 0 && (
          <button
            onClick={clearListenHistory}
            className="px-3.5 py-1.5 rounded-full convx-glass-subtle hover:bg-white/15 text-[13px] font-semibold flex items-center gap-1.5 text-[var(--convx-text-secondary)] cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear History
          </button>
        )}
      </div>

      <div className="convx-glass-subtle rounded-[20px] p-2 space-y-1">
        {history.length === 0 ? (
          <div className="py-12 text-center text-[var(--convx-text-secondary)] space-y-2">
            <Music className="w-8 h-8 mx-auto opacity-40" />
            <p className="text-[14px]">No playback history recorded yet.</p>
          </div>
        ) : (
          history.map((ev) => {
            const song = allSongs.find((s) => s.id === ev.songId);
            if (!song) return null;
            return (
              <button
                key={ev.id}
                onClick={() => playSong(song)}
                className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-2xl hover:bg-white/8 transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Artwork palette={song.palette} seed={song.artworkSvgSeed} className="w-11 h-11" rounded="sm" />
                  <div className="min-w-0">
                    <div className="text-[14px] font-semibold truncate">{song.title}</div>
                    <div className="text-[12px] text-[var(--convx-text-secondary)] truncate">
                      {song.artist} · {song.album}
                    </div>
                  </div>
                </div>
                <span className="text-[12px] text-[var(--convx-text-tertiary)] shrink-0">
                  {formatTimeAgo(ev.playedAt)}
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
