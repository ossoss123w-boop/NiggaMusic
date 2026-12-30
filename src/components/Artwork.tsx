import React, { useEffect, useState } from 'react';

interface ArtworkProps {
  palette: [string, string, string];
  seed: number;
  thumbnailUrl?: string;
  title?: string;
  size?: number;
  className?: string;
  rounded?: 'sm' | 'md' | 'lg' | 'full';
  isPlaying?: boolean;
  isActive?: boolean;
}

export const Artwork: React.FC<ArtworkProps> = ({
  palette,
  seed,
  thumbnailUrl,
  title = '',
  className = '',
  rounded = 'md',
  isPlaying = false,
  isActive = false,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => {
    setImgFailed(false);
  }, [thumbnailUrl]);
  const [bg, accent, wash] = palette;
  const angle = (seed * 37) % 360;
  const cx1 = 22 + ((seed * 19) % 56);
  const cy1 = 20 + ((seed * 23) % 50);
  const cx2 = 78 - ((seed * 13) % 45);
  const cy2 = 75 - ((seed * 29) % 45);

  const radiusClass =
    rounded === 'full'
      ? 'rounded-full'
      : rounded === 'lg'
        ? 'rounded-[20px]'
        : rounded === 'sm'
          ? 'rounded-[8px]'
          : 'rounded-[12px]';

  const showImg = Boolean(thumbnailUrl) && !imgFailed;

  return (
    <div
      className={`relative overflow-hidden select-none shrink-0 ${radiusClass} ${className}`}
      style={{
        background: `linear-gradient(${angle}deg, ${bg} 0%, ${wash} 100%)`,
      }}
      aria-label={title}
    >
      {showImg ? (
        <img
          src={thumbnailUrl}
          alt={title}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover block"
        />
      ) : (
        <svg
          viewBox="0 0 200 200"
          className="w-full h-full block"
          preserveAspectRatio="xMidYMid slice"
        >
          <defs>
            <radialGradient id={`g1-${seed}`} cx={`${cx1}%`} cy={`${cy1}%`} r="68%">
              <stop offset="0%" stopColor={accent} stopOpacity="0.88" />
              <stop offset="60%" stopColor={bg} stopOpacity="0.35" />
              <stop offset="100%" stopColor={wash} stopOpacity="0" />
            </radialGradient>
            <radialGradient id={`g2-${seed}`} cx={`${cx2}%`} cy={`${cy2}%`} r="58%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.28" />
              <stop offset="100%" stopColor={accent} stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="200" height="200" fill={`url(#g1-${seed})`} />
          <rect width="200" height="200" fill={`url(#g2-${seed})`} />
          <circle
            cx={cx1 * 2}
            cy={cy1 * 2}
            r={48 + (seed % 28)}
            fill="none"
            stroke="rgba(255,255,255,0.16)"
            strokeWidth="1.2"
          />
          <circle
            cx={cx2 * 2}
            cy={cy2 * 2}
            r={32 + (seed % 22)}
            fill="none"
            stroke="rgba(255,255,255,0.1)"
            strokeWidth="1"
          />
        </svg>
      )}

      <div
        className={`pointer-events-none absolute inset-0 ${radiusClass}`}
        style={{
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.22), inset 0 0 0 1px rgba(255,255,255,0.08)',
        }}
      />

      {isActive && (
        <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px] flex items-center justify-center">
          <div className="flex items-end gap-[3px] h-4">
            <span
              className={`w-[3px] rounded-full bg-white transition-all ${
                isPlaying ? 'animate-pulse h-4' : 'h-1.5'
              }`}
            />
            <span
              className={`w-[3px] rounded-full bg-white transition-all ${
                isPlaying ? 'animate-bounce h-2.5' : 'h-2.5'
              }`}
            />
            <span
              className={`w-[3px] rounded-full bg-white transition-all ${
                isPlaying ? 'animate-pulse h-3.5' : 'h-1.5'
              }`}
            />
          </div>
        </div>
      )}
    </div>
  );
};
