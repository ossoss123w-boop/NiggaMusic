import React from 'react';
import { Play, Radio as RadioIcon } from 'lucide-react';
import { Artwork } from '../components/Artwork';
import { SongRow } from '../components/SongRow';
import { usePlayer } from '../context/PlayerContext';
import { Song } from '../types/music';

interface RadioScreenProps {
  onAddToPlaylist: (song: Song) => void;
}

export const RadioScreen: React.FC<RadioScreenProps> = ({ onAddToPlaylist }) => {
  const { allSongs, onlineQuickPicks, currentSong, isPlaying, startRadioFromTrack, settings } =
    usePlayer();

  const stationSeeds =
    !settings.localOnlyMode && onlineQuickPicks.length > 0
      ? onlineQuickPicks.slice(0, 8)
      : allSongs.slice(0, 8);

  return (
    <div className="px-4 md:px-7 py-5 max-w-6xl mx-auto space-y-8 pb-36">
      {/* Radio Station Cards Grid — powered by InnerTube Up Next / Automix */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[20px] font-bold tracking-tight">Artist & Mood Stations</h2>
          <span className="text-[12px] text-[var(--convx-text-secondary)]">
            Cola automática · Up Next Radio
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
          {stationSeeds.map((song) => {
            const active = currentSong?.id === song.id && isPlaying;
            return (
              <div
                key={song.id}
                onClick={() => void startRadioFromTrack(song)}
                className="relative aspect-square rounded-[18px] overflow-hidden cursor-pointer group shadow-lg border border-white/10"
              >
                <Artwork
                  palette={song.palette}
                  seed={song.artworkSvgSeed}
                  thumbnailUrl={song.thumbnailUrl}
                  title={song.title}
                  className="w-full h-full group-hover:scale-105 transition-transform duration-500"
                  rounded="lg"
                />
                <div
                  className="absolute inset-0"
                  style={{
                    background:
                      'linear-gradient(180deg, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.32) 48%, rgba(0,0,0,0.84) 100%)',
                  }}
                />
                <div className="absolute top-3 left-3 w-8 h-8 rounded-full bg-white/18 backdrop-blur-md flex items-center justify-center">
                  <RadioIcon className="w-4 h-4 text-white" />
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    void startRadioFromTrack(song);
                  }}
                  className="absolute top-2.5 right-2.5 w-9 h-9 rounded-full bg-white/20 hover:bg-white/30 backdrop-blur-md flex items-center justify-center transition-colors cursor-pointer"
                  title="Play Station"
                >
                  <Play className="w-4 h-4 text-white fill-current ml-0.5" />
                </button>
                <div className="absolute bottom-3 left-3 right-3 text-white">
                  <div className="text-[14.5px] font-bold leading-tight line-clamp-2">
                    {song.artist} Radio
                  </div>
                  <div className="text-[12px] text-white/75 truncate mt-0.5">
                    {active ? 'Now Streaming' : `Based on ${song.title}`}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Tracks for Quick Radio */}
      <section className="space-y-3">
        <h2 className="text-[20px] font-bold tracking-tight">Start Station From Track</h2>
        <div className="convx-glass-subtle rounded-[20px] p-2 space-y-0.5">
          {allSongs.slice(0, 16).map((song) => (
            <SongRow
              key={song.id}
              song={song}
              onAddToPlaylist={onAddToPlaylist}
            />
          ))}
        </div>
      </section>
    </div>
  );
};
