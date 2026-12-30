import React from 'react';
import { Flame, Play, TrendingUp } from 'lucide-react';
import { Artwork } from '../components/Artwork';
import { SongRow } from '../components/SongRow';
import { usePlayer } from '../context/PlayerContext';
import { MOODS_AND_GENRES } from '../data/catalog';
import { Album, Song } from '../types/music';

interface ExploreScreenProps {
  onOpenAlbum: (album: Album) => void;
  onAddToPlaylist: (song: Song) => void;
}

export const ExploreScreen: React.FC<ExploreScreenProps> = ({ onOpenAlbum, onAddToPlaylist }) => {
  const { allSongs, onlineTrending, onlineQuickPicks, albums, playSong, startRadioFromTrack, settings } =
    usePlayer();

  const chartTracks =
    !settings.localOnlyMode && (onlineTrending.length > 0 || onlineQuickPicks.length > 0)
      ? [...onlineTrending, ...onlineQuickPicks].slice(0, 12)
      : allSongs.slice(0, 8);

  return (
    <div className="px-4 md:px-7 py-5 max-w-6xl mx-auto space-y-8 pb-36">
      {/* Charts Section */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-5 h-5" style={{ color: settings.accentColor }} />
            <h2 className="text-[20px] font-bold tracking-tight">Convx Top Charts</h2>
          </div>
          <button
            onClick={() => chartTracks[0] && playSong(chartTracks[0], chartTracks)}
            className="px-3.5 py-1.5 rounded-full convx-glass-subtle hover:bg-white/15 text-[13px] font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            Play Chart
          </button>
        </div>

        <div className="convx-glass-subtle rounded-[20px] p-2 grid grid-cols-1 md:grid-cols-2 gap-1">
          {chartTracks.slice(0, 10).map((song, idx) => (
            <SongRow
              key={song.id}
              song={song}
              index={idx}
              queueContext={chartTracks}
              onAddToPlaylist={onAddToPlaylist}
            />
          ))}
        </div>
      </section>

      {/* New Release Albums */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Flame className="w-5 h-5" style={{ color: settings.accentColor }} />
          <h2 className="text-[20px] font-bold tracking-tight">New Releases</h2>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
          {albums.map((album) => (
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
                className="w-full aspect-square mb-2 shadow-md group-hover:scale-[1.02] transition-transform"
                rounded="md"
              />
              <div className="text-[14px] font-semibold truncate">{album.title}</div>
              <div className="text-[12px] text-[var(--convx-text-secondary)] truncate">
                {album.artist} · {album.year}
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Moods & Genres */}
      <section className="space-y-3">
        <h2 className="text-[20px] font-bold tracking-tight">Moods & Genres</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {MOODS_AND_GENRES.map((m, i) => (
            <button
              key={m.id}
              onClick={() => {
                const seed = chartTracks[i % chartTracks.length] ?? allSongs[0];
                if (seed) void startRadioFromTrack(seed);
              }}
              className="p-4 rounded-2xl border border-white/10 text-left hover:scale-[1.01] transition-transform cursor-pointer"
              style={{
                background: `linear-gradient(135deg, ${m.bg} 0%, ${m.color}33 100%)`,
              }}
            >
              <div className="text-[15px] font-bold text-white">{m.title}</div>
              <div className="text-[12px] text-white/70 mt-0.5">Up Next Radio Mix</div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};
