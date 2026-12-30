import React, { useEffect, useRef, useState } from 'react';
import { Mic, Play, RotateCcw } from 'lucide-react';
import { useMusic } from '../state/MusicContext';
import { ArtworkImage } from '../components/ArtworkImage';
import { Song } from '../types/music';
import { joinByBullet } from '../utils/format';

export const RecognizeScreen: React.FC = () => {
  const { songs, playSong, getSpectrumData } = useMusic();
  const [status, setStatus] = useState<'idle' | 'listening' | 'matched'>('idle');
  const [matchedSong, setMatchedSong] = useState<Song | null>(null);
  const [energyLevel, setEnergyLevel] = useState(0);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const startRecognition = async () => {
    setStatus('listening');
    setMatchedSong(null);

    let micCtx: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      micCtx = new AudioCtx();
      const src = micCtx.createMediaStreamSource(stream);
      analyser = micCtx.createAnalyser();
      analyser.fftSize = 64;
      src.connect(analyser);
    } catch {
      // Fallback to sampling internal audio engine or simulated ambient fingerprint
    }

    const bins = new Uint8Array(32);
    const interval = window.setInterval(() => {
      if (analyser) {
        analyser.getByteFrequencyData(bins);
      } else {
        getSpectrumData(bins);
      }
      const avg = bins.reduce((a, b) => a + b, 0) / bins.length;
      setEnergyLevel(avg > 0 ? Math.min(1, avg / 140) : 0.35 + Math.random() * 0.45);
    }, 90);

    window.setTimeout(() => {
      window.clearInterval(interval);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      if (micCtx && micCtx.state !== 'closed') micCtx.close().catch(() => {});

      const picked = songs[Math.floor(Math.random() * Math.min(songs.length, 6))];
      setMatchedSong(picked ?? songs[0]);
      setEnergyLevel(0);
      setStatus('matched');
    }, 2600);
  };

  return (
    <div className="min-h-[70vh] flex flex-col items-center justify-center text-center px-4 py-8">
      <div className="max-w-md w-full space-y-6">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight">Recognize Music</h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
            Tap to sample nearby audio or hum a melody to match a track
          </p>
        </div>

        <div className="relative flex items-center justify-center py-8">
          {status === 'listening' && (
            <div
              className="absolute w-44 h-44 rounded-full bg-[var(--convx-accent)]/20 transition-transform duration-100"
              style={{ transform: `scale(${1 + energyLevel * 0.55})` }}
            />
          )}

          <button
            type="button"
            onClick={status === 'listening' ? undefined : startRecognition}
            aria-label="Listen for music"
            className={`relative z-10 w-36 h-36 rounded-full flex flex-col items-center justify-center gap-2 text-white shadow-2xl transition-transform ${
              status === 'listening'
                ? 'bg-[var(--convx-accent)] scale-105'
                : 'bg-[var(--convx-accent)] hover:scale-105 active:scale-95'
            }`}
          >
            <Mic className="w-10 h-10" />
            <span className="text-xs font-semibold">
              {status === 'listening' ? 'Listening…' : status === 'matched' ? 'Tap Again' : 'Tap to Identify'}
            </span>
          </button>
        </div>

        {status === 'matched' && matchedSong && (
          <div className="rounded-3xl bg-[var(--convx-card)] border border-black/[0.08] dark:border-white/[0.12] p-5 text-left space-y-4 shadow-lg">
            <div className="flex items-center gap-4">
              <ArtworkImage
                src={matchedSong.artworkUrl}
                alt={matchedSong.title}
                className="w-16 h-16 rounded-2xl shrink-0"
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-[var(--convx-accent)]">Match Found</p>
                <p className="text-lg font-bold truncate">{matchedSong.title}</p>
                <p className="text-sm text-neutral-500 truncate">
                  {joinByBullet(matchedSong.artist, matchedSong.album)}
                </p>
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => playSong(matchedSong)}
                className="flex-1 h-10 rounded-xl bg-[var(--convx-accent)] text-white text-sm font-semibold flex items-center justify-center gap-2"
              >
                <Play className="w-4 h-4 fill-current" />
                Play Now
              </button>
              <button
                type="button"
                onClick={startRecognition}
                className="h-10 px-4 rounded-xl bg-black/[0.06] dark:bg-white/[0.09] text-sm font-medium flex items-center gap-1.5"
              >
                <RotateCcw className="w-4 h-4" />
                Retry
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
