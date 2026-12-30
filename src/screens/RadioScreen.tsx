import React, { useMemo, useState } from 'react';
import { Disc3, Loader2, Play, Radio, Sparkles } from 'lucide-react';
import { useMusic } from '../state/MusicContext';
import { RADIO_STATIONS } from '../data/catalog';
import { ArtworkImage } from '../components/ArtworkImage';
import { planDjMix } from '../utils/djPlanner';
import { joinByBullet } from '../utils/format';
import { searchYtmCatalog, ytmTrackToSong } from '../services/ytmClient';
import { Song } from '../types/music';
import { buildTasteDiscoveryQueries, rankTracksByTaste } from '../utils/tasteAlgorithm';

export const RadioScreen: React.FC = () => {
  const {
    songs,
    playSong,
    createPlaylist,
    registerSongs,
    showToast,
    tasteProfile,
    personalizedSongs,
  } = useMusic();

  const [vibe, setVibe] = useState('');
  const [concertMode, setConcertMode] = useState(true);
  const [targetCount, setTargetCount] = useState(6);
  const [building, setBuilding] = useState(false);
  const [generatedSet, setGeneratedSet] = useState<Song[]>([]);

  const quickTasteVibes = useMemo(() => buildTasteDiscoveryQueries(tasteProfile), [tasteProfile]);

  const buildSetFromQuery = async (customQuery?: string) => {
    const q = (customQuery ?? vibe).trim();
    if (customQuery) setVibe(customQuery);
    const qLower = q.toLowerCase();

    let pool: Song[] = [];
    if (q) {
      setBuilding(true);
      try {
        const res = await searchYtmCatalog(q, 'songs');
        if (res.songs.length > 0) {
          pool = rankTracksByTaste(res.songs.map(ytmTrackToSong), tasteProfile, {
            limit: 16,
            maxPerArtist: 3,
            strictLanguageFilter: tasteProfile.isStrictSingleLanguage,
          });
          registerSongs(pool);
        }
      } catch {
        // fallback to local pool
      } finally {
        setBuilding(false);
      }
    }

    if (pool.length === 0) {
      pool = qLower
        ? songs.filter(
            (s) =>
              s.genre.toLowerCase().includes(qLower) ||
              s.title.toLowerCase().includes(qLower) ||
              s.artist.toLowerCase().includes(qLower) ||
              s.moods.some((m) => m.toLowerCase().includes(qLower)),
          )
        : personalizedSongs.length > 0
          ? [...personalizedSongs]
          : [...songs];
    }

    if (pool.length === 0) pool = [...songs];

    if (concertMode) {
      const sorted = [...pool].sort((a, b) => a.beatGrid.bpm - b.beatGrid.bpm);
      const mid = sorted.slice(0, Math.max(2, targetCount - 1));
      const closer = sorted[Math.max(0, Math.floor(sorted.length / 3))];
      setGeneratedSet([...mid, closer].slice(0, targetCount));
    } else {
      const ordered = [pool[0]];
      const remaining = pool.slice(1);
      while (remaining.length > 0 && ordered.length < targetCount) {
        const last = ordered[ordered.length - 1];
        let bestIdx = 0;
        let bestScore = Infinity;
        remaining.forEach((cand, idx) => {
          const diff = Math.abs(cand.beatGrid.bpm - last.beatGrid.bpm);
          if (diff < bestScore) {
            bestScore = diff;
            bestIdx = idx;
          }
        });
        ordered.push(remaining.splice(bestIdx, 1)[0]);
      }
      setGeneratedSet(ordered);
    }
    showToast('DJ Set built from YouTube Music & beat-grid analysis');
  };

  const handleGenerateSet = async (e: React.FormEvent) => {
    e.preventDefault();
    await buildSetFromQuery();
  };

  const playPersonalizedMix = () => {
    const pool = personalizedSongs.length > 0 ? personalizedSongs : songs;
    if (pool.length === 0) return;
    const sorted = [...pool].sort((a, b) => a.beatGrid.bpm - b.beatGrid.bpm);
    setGeneratedSet(sorted.slice(0, Math.max(targetCount, 8)));
    playSong(sorted[0], sorted);
    showToast(`Reproduciendo Mix Personalizado · ${tasteProfile.summaryBadge}`);
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl sm:text-[34px] font-extrabold tracking-tight">Radio &amp; DJ Mix</h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
          Continuous stations and YouTube Music Auto-DJ set builder
        </p>
      </div>

      {/* Personalized Algorithm Radio */}
      <section className="rounded-3xl bg-gradient-to-r from-[#231018] via-[#1a141d] to-[#131822] text-white border border-white/10 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--convx-accent)] mb-1">
            <Sparkles className="w-4 h-4" />
            Radio Inteligente NGAF
          </div>
          <h2 className="text-xl font-bold tracking-tight truncate">
            Tu Mix: {tasteProfile.summaryBadge}
          </h2>
          <p className="text-xs sm:text-sm text-white/75 mt-1">
            Se adapta automáticamente a tus géneros, artistas e idiomas ({tasteProfile.languageModeLabel}).
          </p>
        </div>
        <button
          type="button"
          onClick={playPersonalizedMix}
          className="h-11 px-5 rounded-xl bg-[var(--convx-accent)] text-white text-sm font-semibold flex items-center justify-center gap-2 shrink-0 hover:brightness-110 transition"
        >
          <Play className="w-4 h-4 fill-current" />
          Iniciar Mix
        </button>
      </section>

      {/* DJ Set Builder */}
      <section className="rounded-3xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <Disc3 className="w-5 h-5 text-[var(--convx-accent)]" />
          <div>
            <h2 className="text-lg font-bold tracking-tight">DJ Set Builder</h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Pulls real tracks from YouTube Music and sequences by BPM for smooth Auto-DJ transitions
            </p>
          </div>
        </div>

        <form onSubmit={handleGenerateSet} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-5">
            <label className="block text-xs font-medium text-neutral-500 mb-1.5">Vibe, artist, or genre</label>
            <input
              type="text"
              value={vibe}
              onChange={(e) => setVibe(e.target.value)}
              placeholder={quickTasteVibes[0] || 'e.g. Rap español, Rock, Arabic rap…'}
              className="w-full h-10 px-3.5 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--convx-accent)]"
            />
          </div>

          <div className="sm:col-span-3">
            <label className="block text-xs font-medium text-neutral-500 mb-1.5">
              Tracks ({targetCount})
            </label>
            <input
              type="range"
              min={3}
              max={12}
              value={targetCount}
              onChange={(e) => setTargetCount(parseInt(e.target.value, 10))}
              className="w-full accent-[var(--convx-accent)] h-10"
            />
          </div>

          <div className="sm:col-span-2 flex items-center h-10">
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={concertMode}
                onChange={(e) => setConcertMode(e.target.checked)}
                className="accent-[var(--convx-accent)] w-4 h-4"
              />
              Concert arc
            </label>
          </div>

          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={building}
              className="w-full h-10 px-4 rounded-xl bg-[var(--convx-accent)] text-white text-sm font-semibold flex items-center justify-center gap-1.5 hover:brightness-110 transition disabled:opacity-60"
            >
              {building ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              Build Set
            </button>
          </div>
        </form>

        {quickTasteVibes.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-neutral-500">Para ti:</span>
            {quickTasteVibes.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => void buildSetFromQuery(q)}
                className="px-3 py-1.5 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] text-xs font-medium hover:text-[var(--convx-accent)] transition"
              >
                {q}
              </button>
            ))}
          </div>
        )}

        {generatedSet.length > 0 && (
          <div className="pt-4 border-t border-black/[0.06] dark:border-white/[0.08] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold tabular-nums">
                Generated Set · {generatedSet.length} songs
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => playSong(generatedSet[0], generatedSet)}
                  className="h-9 px-4 rounded-xl bg-[var(--convx-accent)] text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Play Now
                </button>
                <button
                  type="button"
                  onClick={() =>
                    createPlaylist(
                      vibe.trim() ? `${vibe.trim()} DJ Set` : 'Auto-DJ Set',
                      'Built with NGAF DJ Planner',
                      generatedSet.map((s) => s.id),
                    )
                  }
                  className="h-9 px-4 rounded-xl bg-black/[0.06] dark:bg-white/[0.09] text-xs font-medium"
                >
                  Save as Playlist
                </button>
              </div>
            </div>

            <div className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
              {generatedSet.map((song, idx) => {
                const next = generatedSet[idx + 1];
                const transition = next ? planDjMix(song.beatGrid, next.beatGrid) : null;
                return (
                  <div key={`${song.id}-${idx}`} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-5 text-xs tabular-nums text-neutral-400">{idx + 1}</span>
                      <ArtworkImage src={song.artworkUrl} alt={song.title} className="w-10 h-10 rounded-lg shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{song.title}</p>
                        <p className="text-xs text-neutral-500 truncate">
                          {joinByBullet(song.artist, `${Math.round(song.beatGrid.bpm)} BPM`)}
                        </p>
                      </div>
                    </div>
                    {transition && (
                      <span className="hidden md:inline text-xs text-neutral-400 shrink-0">
                        → {transition.tier === 'FULL_DJ' ? 'Beat-Locked Mix' : transition.tier === 'SMART_CROSSFADE' ? 'Tempo Nudge' : 'Crossfade'}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Stations */}
      <section>
        <div className="flex items-center gap-2 mb-4">
          <Radio className="w-5 h-5 text-[var(--convx-accent)]" />
          <h2 className="text-xl font-bold tracking-tight">Curated Stations</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {RADIO_STATIONS.map((station) => {
            const stationSongs = station.seedSongIds
              .map((id) => songs.find((s) => s.id === id))
              .filter((s): s is NonNullable<typeof s> => Boolean(s));
            return (
              <button
                key={station.id}
                type="button"
                onClick={() => stationSongs[0] && playSong(stationSongs[0], stationSongs)}
                className="group rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-4 text-left hover:border-black/15 dark:hover:border-white/20 transition"
              >
                <div className="relative aspect-square rounded-xl overflow-hidden mb-3">
                  <ArtworkImage
                    src={station.artworkUrl}
                    alt={station.title}
                    className="w-full h-full transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="absolute right-2.5 bottom-2.5 w-10 h-10 rounded-full bg-black/70 text-white flex items-center justify-center">
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  </div>
                </div>
                <p className="text-[15px] font-semibold truncate">{station.title}</p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 line-clamp-2">
                  {station.subtitle}
                </p>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
