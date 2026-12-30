import React, { useState } from 'react';
import { Disc3, Play, Sparkles } from 'lucide-react';
import { Artwork } from '../components/Artwork';
import { usePlayer } from '../context/PlayerContext';
import { Song } from '../types/music';

export const RecognitionScreen: React.FC = () => {
  const { allSongs, currentSong, playSong, settings } = usePlayer();
  const [scanning, setScanning] = useState(false);
  const [matched, setMatched] = useState<Song | null>(null);

  const startRecognition = () => {
    setScanning(true);
    setMatched(null);
    window.setTimeout(() => {
      const target = currentSong ?? allSongs[Math.floor(Math.random() * allSongs.length)];
      setScanning(false);
      setMatched(target ?? null);
    }, 1800);
  };

  return (
    <div className="px-4 md:px-7 py-8 max-w-2xl mx-auto flex flex-col items-center text-center space-y-7 pb-36">
      <div className="space-y-1.5">
        <h2 className="text-[24px] font-extrabold">Sound Recognition</h2>
        <p className="text-[14px] text-[var(--convx-text-secondary)]">
          Identify playing audio and jump straight into synchronized lyrics or radio.
        </p>
      </div>

      {/* Animated Recognition Orb */}
      <button
        onClick={startRecognition}
        disabled={scanning}
        className="relative w-48 h-48 rounded-full flex items-center justify-center cursor-pointer group"
      >
        <span
          className={`absolute inset-0 rounded-full opacity-25 ${
            scanning ? 'animate-ping' : 'group-hover:scale-105 transition-transform'
          }`}
          style={{ backgroundColor: settings.accentColor }}
        />
        <span
          className="absolute inset-4 rounded-full opacity-35"
          style={{ backgroundColor: settings.accentColor }}
        />
        <div
          className="relative w-32 h-32 rounded-full convx-glass flex flex-col items-center justify-center gap-1.5 shadow-2xl"
          style={{ backgroundColor: settings.accentColor }}
        >
          <Disc3 className={`w-10 h-10 text-white ${scanning ? 'animate-spin' : ''}`} />
          <span className="text-[12px] font-bold text-white uppercase tracking-wider">
            {scanning ? 'Listening...' : 'Tap to Identify'}
          </span>
        </div>
      </button>

      {matched && (
        <div className="w-full convx-glass-subtle rounded-[24px] p-5 flex items-center justify-between gap-4 text-left">
          <div className="flex items-center gap-4 min-w-0">
            <Artwork
              palette={matched.palette}
              seed={matched.artworkSvgSeed}
              className="w-16 h-16 shadow-lg"
              rounded="md"
            />
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                <Sparkles className="w-3 h-3" />
                Match Found
              </div>
              <div className="text-[17px] font-bold truncate">{matched.title}</div>
              <div className="text-[13px] text-[var(--convx-text-secondary)] truncate">
                {matched.artist} · {matched.album}
              </div>
            </div>
          </div>

          <button
            onClick={() => playSong(matched)}
            className="px-4 py-2 rounded-full text-white text-[13.5px] font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer"
            style={{ backgroundColor: settings.accentColor }}
          >
            <Play className="w-4 h-4 fill-current" />
            Play
          </button>
        </div>
      )}
    </div>
  );
};
