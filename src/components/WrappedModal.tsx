import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, ListPlus, X } from 'lucide-react';
import { useMusic } from '../state/MusicContext';
import { ArtworkImage } from './ArtworkImage';

export const WrappedModal: React.FC = () => {
  const { wrappedOpen, setWrappedOpen, songs, artists, albums, createPlaylist } = useMusic();
  const [slide, setSlide] = useState(0);
  const [saved, setSaved] = useState(false);

  if (!wrappedOpen) return null;

  const topSongs = [...songs].sort((a, b) => (b.playCount ?? 0) - (a.playCount ?? 0)).slice(0, 5);
  const topArtist = artists[0];
  const topAlbum = albums[0];

  const slides = [
    {
      kicker: 'Convx Wrapped 2025',
      title: 'It is time to see what you have been listening to.',
      body: `You explored ${artists.length} unique artists and ${albums.length} albums with lossless precision.`,
      artwork: topAlbum.artworkUrl,
    },
    {
      kicker: 'Your Top Artist',
      title: topArtist.name,
      body: `${topArtist.monthlyListeners} · Your most-played sonic signature this year.`,
      artwork: topArtist.artworkUrl,
    },
    {
      kicker: 'Your Most Played Song',
      title: topSongs[0]?.title ?? 'Crimson Observatory',
      body: `By ${topSongs[0]?.artist ?? 'Kairo Vance'} · ${topSongs[0]?.playCount ?? 42} plays`,
      artwork: topSongs[0]?.artworkUrl ?? topAlbum.artworkUrl,
    },
    {
      kicker: 'Your Top 5 Songs',
      title: 'Your Personal Rotation',
      body: topSongs.map((s, i) => `${i + 1}. ${s.title} — ${s.artist}`).join('\n'),
      artwork: topSongs[1]?.artworkUrl ?? topAlbum.artworkUrl,
    },
    {
      kicker: 'Thanks for listening with Convx',
      title: 'Your 2025 Wrapped Playlist is ready',
      body: 'Save your top rotation directly to your library.',
      artwork: topAlbum.artworkUrl,
    },
  ];

  const current = slides[slide];

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="relative w-full max-w-md rounded-3xl overflow-hidden bg-gradient-to-br from-[#17121e] via-[#121622] to-[#260e18] text-white border border-white/15 shadow-2xl p-6 sm:p-8 space-y-6">
        {/* Progress segments */}
        <div className="flex items-center gap-1.5">
          {slides.map((_, idx) => (
            <div
              key={idx}
              className={`h-1 flex-1 rounded-full transition-colors ${
                idx <= slide ? 'bg-white' : 'bg-white/25'
              }`}
            />
          ))}
          <button
            type="button"
            onClick={() => setWrappedOpen(false)}
            aria-label="Close Wrapped"
            className="ml-2 p-1.5 rounded-full bg-white/10 hover:bg-white/20"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="aspect-square max-w-[220px] mx-auto rounded-2xl overflow-hidden shadow-2xl border border-white/15">
          <ArtworkImage src={current.artwork} alt={current.title} className="w-full h-full" />
        </div>

        <div className="text-center space-y-2">
          <p className="text-xs font-medium text-white/70">{current.kicker}</p>
          <h2 className="font-display-convx text-2xl font-bold tracking-tight text-balance">
            {current.title}
          </h2>
          <p className="text-sm text-white/80 whitespace-pre-line leading-relaxed">{current.body}</p>
        </div>

        {slide === slides.length - 1 && (
          <button
            type="button"
            disabled={saved}
            onClick={() => {
              createPlaylist('Your 2025 Wrapped', 'Top songs of the year', topSongs.map((s) => s.id));
              setSaved(true);
            }}
            className="w-full h-11 rounded-xl bg-white text-black text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-70"
          >
            <ListPlus className="w-4 h-4" />
            {saved ? 'Playlist Saved' : 'Create Your Wrapped Playlist'}
          </button>
        )}

        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            disabled={slide === 0}
            onClick={() => setSlide((s) => Math.max(0, s - 1))}
            className="h-10 px-4 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-35 text-xs font-semibold flex items-center gap-1"
          >
            <ChevronLeft className="w-4 h-4" />
            Previous
          </button>
          <button
            type="button"
            onClick={() => (slide < slides.length - 1 ? setSlide((s) => s + 1) : setWrappedOpen(false))}
            className="h-10 px-4 rounded-xl bg-[#FA2D48] text-white text-xs font-semibold flex items-center gap-1"
          >
            {slide < slides.length - 1 ? 'Next' : 'Done'}
            {slide < slides.length - 1 && <ChevronRight className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  );
};
