import React from 'react';
import { useMusic } from '../state/MusicContext';
import { resolveWallpaperPreset } from '../data/wallpapers';

export const WallpaperLayer: React.FC = () => {
  const { settings } = useMusic();
  const { wallpaper, pureBlack } = settings;

  if (wallpaper.kind === 'none') {
    return null;
  }

  const isImage =
    (wallpaper.kind === 'url' || wallpaper.kind === 'upload') && Boolean(wallpaper.imageUrl);
  const preset = resolveWallpaperPreset(wallpaper.presetId);

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden select-none"
    >
      {isImage ? (
        <img
          src={wallpaper.imageUrl}
          alt=""
          className="w-full h-full object-cover scale-105 transition-all duration-300"
          style={{
            filter: wallpaper.blurPx > 0 ? `blur(${wallpaper.blurPx}px)` : undefined,
          }}
        />
      ) : (
        <div
          className="w-full h-full scale-105 transition-all duration-300"
          style={{
            backgroundImage: preset.backgroundCss,
            filter: wallpaper.blurPx > 0 ? `blur(${wallpaper.blurPx}px)` : undefined,
          }}
        />
      )}

      {/* Controlled contrast scrim so dark Liquid Glass surfaces always stay legible */}
      <div
        className="absolute inset-0 transition-opacity duration-200"
        style={{
          backgroundColor: pureBlack
            ? `rgba(0, 0, 0, ${Math.max(0.25, wallpaper.dimOpacity)})`
            : `rgba(8, 8, 12, ${wallpaper.dimOpacity})`,
        }}
      />
    </div>
  );
};
