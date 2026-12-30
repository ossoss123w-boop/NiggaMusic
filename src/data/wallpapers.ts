import { WallpaperPresetId } from '../types/music';

export interface WallpaperPreset {
  id: WallpaperPresetId;
  label: string;
  backgroundCss: string;
}

export const WALLPAPER_PRESETS: readonly WallpaperPreset[] = [
  {
    id: 'bruma',
    label: 'Bruma',
    backgroundCss:
      'radial-gradient(circle at 20% 20%, rgba(16, 185, 129, 0.28), transparent 45%), radial-gradient(circle at 80% 75%, rgba(56, 189, 248, 0.22), transparent 50%), linear-gradient(145deg, #071117 0%, #090b10 55%, #05070b 100%)',
  },
  {
    id: 'nocturno',
    label: 'Nocturno',
    backgroundCss:
      'radial-gradient(circle at 75% 15%, rgba(99, 102, 241, 0.34), transparent 48%), radial-gradient(circle at 18% 82%, rgba(250, 45, 72, 0.24), transparent 48%), linear-gradient(155deg, #090a14 0%, #0c0d16 55%, #060609 100%)',
  },
  {
    id: 'brasa',
    label: 'Brasa',
    backgroundCss:
      'radial-gradient(circle at 24% 25%, rgba(250, 45, 72, 0.35), transparent 50%), radial-gradient(circle at 78% 78%, rgba(249, 115, 22, 0.25), transparent 50%), linear-gradient(150deg, #16070a 0%, #0d0709 60%, #070506 100%)',
  },
  {
    id: 'niebla',
    label: 'Niebla',
    backgroundCss:
      'radial-gradient(circle at 50% 10%, rgba(148, 163, 184, 0.22), transparent 52%), radial-gradient(circle at 80% 80%, rgba(71, 85, 105, 0.22), transparent 55%), linear-gradient(160deg, #0f131a 0%, #0a0c10 60%, #060709 100%)',
  },
  {
    id: 'marea',
    label: 'Marea',
    backgroundCss:
      'radial-gradient(circle at 20% 80%, rgba(6, 182, 212, 0.3), transparent 48%), radial-gradient(circle at 85% 20%, rgba(168, 85, 247, 0.26), transparent 48%), linear-gradient(145deg, #06131c 0%, #0a0b15 58%, #05060b 100%)',
  },
];

export function resolveWallpaperPreset(id?: WallpaperPresetId): WallpaperPreset {
  return WALLPAPER_PRESETS.find((p) => p.id === id) ?? WALLPAPER_PRESETS[1];
}
