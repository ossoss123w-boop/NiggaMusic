import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Download,
  Image as ImageIcon,
  Moon,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Type,
  Upload,
} from 'lucide-react';
import { useMusic } from '../state/MusicContext';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { FirebaseAccountCard } from '../components/FirebaseAccountCard';
import { LYRICS_FONTS, resolveLyricsFontStack } from '../data/lyricsFonts';
import { ANIME_VIDEO_CLIPS } from '../data/animeClips';
import {
  AnimeClipId,
  AppFontChoice,
  LyricsAnimationStyle,
  LyricsFontChoice,
  PlayerBackgroundStyle,
  PlayerLook,
} from '../types/music';

const ACCENT_PRESETS = [
  { name: 'Convx Red', hex: '#FA2D48' },
  { name: 'System Blue', hex: '#0A84FF' },
  { name: 'Indigo', hex: '#5E5CE6' },
  { name: 'Teal', hex: '#30B0C7' },
  { name: 'Emerald', hex: '#30D158' },
  { name: 'Amber', hex: '#FF9F0A' },
];

export const SettingsScreen: React.FC = () => {
  const {
    settings,
    updateSettings,
    updateGlassSettings,
    resetAllSettings,
    setEqModalOpen,
    setWallpaperDialogOpen,
    exportBackupJson,
    importBackupJson,
  } = useMusic();

  const [query, setQuery] = useState('');
  const [showAdvancedGlass, setShowAdvancedGlass] = useState(false);
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const q = query.trim().toLowerCase();
  const matches = (keywords: string) => !q || keywords.toLowerCase().includes(q);

  const handleExportBackup = () => {
    const json = exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `convx-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    importBackupJson(text);
    e.target.value = '';
  };

  const moveHomeSection = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= settings.homeSections.length) return;
    const copy = [...settings.homeSections];
    const [item] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, item);
    updateSettings({ homeSections: copy });
  };

  const wallpaperLabel =
    settings.wallpaper.kind === 'none'
      ? 'Oscuro clásico'
      : settings.wallpaper.kind === 'preset'
        ? `Estilo (${settings.wallpaper.presetId})`
        : settings.wallpaper.kind === 'url'
          ? 'Imagen por URL'
          : 'Imagen personalizada';

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-3xl sm:text-[34px] font-extrabold tracking-tight">Settings</h1>
        <p className="text-sm text-neutral-400 mt-1">
          Cuenta Google, fondo personalizado, transparencia de botones, tipografías, audio DSP y Auto-DJ
        </p>
      </div>

      {/* Searchable Settings bar */}
      <div className="relative">
        <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar ajustes (google, firebase, fondo, transparencia, letra, anime, crossfade)…"
          className="w-full h-10 pl-10 pr-4 rounded-xl bg-[var(--convx-card)] border border-white/[0.12] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--convx-accent)]"
        />
      </div>

      {/* Top Card: Google / Firebase ready-to-connect slot */}
      {matches('google firebase cuenta account cloud sync') && <FirebaseAccountCard />}

      {/* Appearance, Wallpaper, Button Transparency & Fonts */}
      {matches('appearance theme dark oled pure black wallpaper fondo transparencia botones glass liquid font letra tipografia accent chillax') && (
        <section className="rounded-3xl bg-[var(--convx-card)] border border-white/[0.08] p-5 sm:p-6 space-y-5">
          <h2 className="text-lg font-bold tracking-tight">Apariencia, Fondo y Transparencia</h2>

          {/* Always Dark Mode + Pure Black OLED */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl bg-white/[0.04] border border-white/[0.06] p-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl glass-btn flex items-center justify-center">
                <Moon className="w-4 h-4 text-[var(--convx-accent)]" />
              </div>
              <div>
                <p className="text-sm font-semibold">Modo Oscuro Permanente</p>
                <p className="text-xs text-neutral-400">
                  La interfaz se mantiene siempre en modo oscuro para cuidar la vista y resaltar el cristal
                </p>
              </div>
            </div>
            <label className="flex items-center gap-2.5 cursor-pointer shrink-0">
              <span className="text-xs font-medium text-neutral-300">Negro Puro OLED</span>
              <input
                type="checkbox"
                checked={settings.pureBlack}
                onChange={(e) => updateSettings({ pureBlack: e.target.checked })}
                className="accent-[var(--convx-accent)] w-4 h-4"
              />
            </label>
          </div>

          {/* Custom Wallpaper & Button Transparency */}
          <div className="space-y-4 pt-3 border-t border-white/[0.06]">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium">Fondo de pantalla personalizado</p>
                <p className="text-xs text-neutral-400">Actual: {wallpaperLabel}</p>
              </div>
              <button
                type="button"
                onClick={() => setWallpaperDialogOpen(true)}
                className="h-10 px-4 rounded-xl glass-btn hover:bg-white/20 text-xs font-semibold flex items-center gap-2 transition whitespace-nowrap self-start sm:self-auto"
              >
                <ImageIcon className="w-4 h-4 text-[var(--convx-accent)]" />
                Elegir fondo y transparencia
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5 rounded-2xl bg-white/[0.04] p-3.5">
                <div className="flex justify-between text-xs">
                  <span className="font-medium flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[var(--convx-accent)]" />
                    Transparencia de botones
                  </span>
                  <span className="tabular-nums text-neutral-300">
                    {Math.round(settings.buttonOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.04}
                  max={0.55}
                  step={0.02}
                  value={settings.buttonOpacity}
                  onChange={(e) => updateSettings({ buttonOpacity: parseFloat(e.target.value) })}
                  className="w-full accent-[var(--convx-accent)]"
                />
              </div>

              <div className="space-y-1.5 rounded-2xl bg-white/[0.04] p-3.5">
                <div className="flex justify-between text-xs">
                  <span className="font-medium">Opacidad del cristal / tarjetas</span>
                  <span className="tabular-nums text-neutral-300">
                    {Math.round(settings.glass.tintOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.18}
                  max={0.95}
                  step={0.02}
                  value={settings.glass.tintOpacity}
                  onChange={(e) => updateGlassSettings({ tintOpacity: parseFloat(e.target.value) })}
                  className="w-full accent-[var(--convx-accent)]"
                />
              </div>
            </div>
          </div>

          {/* Accent Color */}
          <div className="space-y-2 pt-3 border-t border-white/[0.06]">
            <p className="text-sm font-medium">Color de acento</p>
            <div className="flex flex-wrap gap-2.5">
              {ACCENT_PRESETS.map((preset) => (
                <button
                  key={preset.hex}
                  type="button"
                  onClick={() => updateSettings({ accentColor: preset.hex })}
                  aria-label={preset.name}
                  className={`h-9 px-3 rounded-xl border text-xs font-medium flex items-center gap-2 transition ${
                    settings.accentColor === preset.hex
                      ? 'border-white bg-white/10'
                      : 'border-white/[0.1] glass-btn'
                  }`}
                >
                  <span className="w-3.5 h-3.5 rounded-full" style={{ backgroundColor: preset.hex }} />
                  {preset.name}
                </button>
              ))}
            </div>
          </div>

          {/* App Font & Lyrics Font */}
          <div className="space-y-4 pt-3 border-t border-white/[0.06]">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <p className="text-sm font-medium">Tipografía general de la app</p>
                <p className="text-xs text-neutral-400 mb-2">Menús, tarjetas y listas</p>
                <select
                  value={settings.appFont}
                  onChange={(e) => updateSettings({ appFont: e.target.value as AppFontChoice })}
                  aria-label="App Font"
                  className="w-full h-10 px-3 rounded-xl glass-btn bg-neutral-900/80 text-xs font-medium"
                >
                  <option value="sf-pro" className="bg-neutral-900">SF Pro Text</option>
                  <option value="plus-jakarta" className="bg-neutral-900">Plus Jakarta Sans</option>
                  <option value="outfit" className="bg-neutral-900">Outfit</option>
                  <option value="dm-sans" className="bg-neutral-900">DM Sans</option>
                  <option value="figtree" className="bg-neutral-900">Figtree</option>
                  <option value="google-sans" className="bg-neutral-900">Google Sans Flex</option>
                  <option value="system" className="bg-neutral-900">System Default</option>
                </select>
              </div>

              <div>
                <p className="text-sm font-medium flex items-center gap-1.5">
                  <Type className="w-3.5 h-3.5 text-[var(--convx-accent)]" />
                  Tipografía de Letras (Lyrics, Video y Anime)
                </p>
                <p className="text-xs text-neutral-400 mb-2">16 estilos para letras sincronizadas</p>
                <select
                  value={settings.lyricsFont}
                  onChange={(e) => updateSettings({ lyricsFont: e.target.value as LyricsFontChoice })}
                  aria-label="Tipografía de Letras"
                  className="w-full h-10 px-3 rounded-xl glass-btn bg-neutral-900/80 text-xs font-medium"
                >
                  {LYRICS_FONTS.map((font) => (
                    <option key={font.id} value={font.id} className="bg-neutral-900">
                      {font.label} · {font.category}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="rounded-2xl bg-white/[0.04] p-4 space-y-1">
              <p
                className="text-lg font-bold"
                style={{ fontFamily: resolveLyricsFontStack(settings.lyricsFont) }}
              >
                &ldquo;Suena en el reproductor con tu estilo de letra favorito · 128 BPM&rdquo;
              </p>
              <p className="text-xs text-neutral-400">
                Vista previa en vivo de la letra sobre Portada, Video y Anime
              </p>
            </div>

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-sm font-medium">Display font (Chillax)</p>
                <p className="text-xs text-neutral-400">Use Chillax for the CONVX wordmark and artist titles</p>
              </div>
              <input
                type="checkbox"
                checked={settings.useChillaxDisplay}
                onChange={(e) => updateSettings({ useChillaxDisplay: e.target.checked })}
                className="accent-[var(--convx-accent)] w-4 h-4"
              />
            </label>
          </div>

          {/* Liquid Glass Simple Toggle + Advanced Dials */}
          <div className="space-y-3 pt-3 border-t border-white/[0.06]">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium">Liquid Glass</p>
                <p className="text-xs text-neutral-400">
                  Applies translucent refraction to the navigation bar and mini player
                </p>
              </div>
              <input
                type="checkbox"
                checked={settings.glass.enabled}
                onChange={(e) => updateGlassSettings({ enabled: e.target.checked })}
                className="accent-[var(--convx-accent)] w-4 h-4"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowAdvancedGlass((s) => !s)}
              className="text-xs font-semibold text-[var(--convx-accent)] hover:underline"
            >
              {showAdvancedGlass ? 'Hide Advanced Liquid Glass' : 'Advanced Liquid Glass'}
            </button>

            {showAdvancedGlass && (
              <div className="rounded-2xl bg-white/[0.04] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium">Style</span>
                  <div className="flex gap-1.5">
                    {(['liquid', 'blur', 'transparent'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => updateGlassSettings({ style: st })}
                        className={`px-2.5 py-1 rounded-lg text-xs capitalize ${
                          settings.glass.style === st
                            ? 'bg-[var(--convx-accent)] text-white'
                            : 'glass-btn'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span>Blur radius</span>
                    <span className="tabular-nums">{settings.glass.blurPx}px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={40}
                    value={settings.glass.blurPx}
                    onChange={(e) => updateGlassSettings({ blurPx: parseInt(e.target.value, 10) })}
                    className="w-full accent-[var(--convx-accent)]"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span>Vibrancy / Saturation</span>
                    <span className="tabular-nums">{settings.glass.saturation.toFixed(1)}x</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={2.4}
                    step={0.1}
                    value={settings.glass.saturation}
                    onChange={(e) => updateGlassSettings({ saturation: parseFloat(e.target.value) })}
                    className="w-full accent-[var(--convx-accent)]"
                  />
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Player, Video, Anime, Auto-DJ & Audio DSP */}
      {matches('player audio background lock screen chrome tab dual deck crossfade auto dj spatial bit perfect equalizer waveform mini bar lyrics video anime artwork vinyl') && (
        <section className="rounded-3xl bg-[var(--convx-card)] border border-white/[0.08] p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold tracking-tight">Player, Video, Anime &amp; Audio</h2>
            <button
              type="button"
              onClick={() => setEqModalOpen(true)}
              className="h-9 px-3.5 rounded-xl glass-btn hover:bg-white/20 text-xs font-semibold flex items-center gap-1.5"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Open Equalizer
            </button>
          </div>

          {/* Anime & Video Overlay Preferences */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <p className="text-xs font-medium text-neutral-400 mb-1.5">Escena Anime predeterminada</p>
              <select
                value={settings.animeClipId}
                onChange={(e) => updateSettings({ animeClipId: e.target.value as AnimeClipId })}
                className="w-full h-9 px-3 rounded-xl glass-btn bg-neutral-900/80 text-xs font-medium"
              >
                {ANIME_VIDEO_CLIPS.map((clip) => (
                  <option key={clip.id} value={clip.id} className="bg-neutral-900">
                    {clip.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2.5 flex flex-col justify-center">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-xs font-medium">Mostrar letras sobre Video</span>
                <input
                  type="checkbox"
                  checked={settings.videoLyricsOverlay}
                  onChange={(e) => updateSettings({ videoLyricsOverlay: e.target.checked })}
                  className="accent-[var(--convx-accent)] w-4 h-4"
                />
              </label>
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-xs font-medium">Mostrar letras sobre Anime</span>
                <input
                  type="checkbox"
                  checked={settings.animeLyricsOverlay}
                  onChange={(e) => updateSettings({ animeLyricsOverlay: e.target.checked })}
                  className="accent-[var(--convx-accent)] w-4 h-4"
                />
              </label>
            </div>
          </div>

          {/* Crossfade & Auto-DJ Mixing */}
          <div className="space-y-3 pt-3 border-t border-white/[0.06]">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-sm font-medium">Crossfade</p>
                <p className="text-xs text-neutral-400">Blend outgoing and incoming songs smoothly</p>
              </div>
              <input
                type="checkbox"
                checked={settings.crossfadeEnabled}
                onChange={(e) => updateSettings({ crossfadeEnabled: e.target.checked })}
                className="accent-[var(--convx-accent)] w-4 h-4"
              />
            </label>

            {settings.crossfadeEnabled && (
              <div className="space-y-3 pl-3 border-l border-white/10">
                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span>Crossfade duration</span>
                    <span className="tabular-nums">{settings.crossfadeDurationSec}s</span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={10}
                    value={settings.crossfadeDurationSec}
                    onChange={(e) => updateSettings({ crossfadeDurationSec: parseInt(e.target.value, 10) })}
                    className="w-full accent-[var(--convx-accent)]"
                  />
                </div>

                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <p className="text-sm font-medium">Auto-DJ Mixing</p>
                    <p className="text-xs text-neutral-400">
                      Nudges incoming track tempo to match the outgoing beat grid
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.autoDjEnabled}
                    onChange={(e) => updateSettings({ autoDjEnabled: e.target.checked })}
                    className="accent-[var(--convx-accent)] w-4 h-4"
                  />
                </label>
              </div>
            )}
          </div>

          <div className="space-y-3 pt-3 border-t border-white/[0.06]">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-sm font-medium">Spatial audio</p>
                <p className="text-xs text-neutral-400">
                  {settings.bitPerfectEnabled
                    ? 'Disabled because Bit Perfect is active'
                    : 'Widens stereo tracks for an immersive out-of-head stage'}
                </p>
              </div>
              <input
                type="checkbox"
                disabled={settings.bitPerfectEnabled}
                checked={settings.spatialAudioEnabled && !settings.bitPerfectEnabled}
                onChange={(e) => updateSettings({ spatialAudioEnabled: e.target.checked })}
                className="accent-[var(--convx-accent)] w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-sm font-medium">Bit Perfect</p>
                <p className="text-xs text-neutral-400">Bypasses EQ and spatial widening for untouched samples</p>
              </div>
              <input
                type="checkbox"
                checked={settings.bitPerfectEnabled}
                onChange={(e) => updateSettings({ bitPerfectEnabled: e.target.checked })}
                className="accent-[var(--convx-accent)] w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-sm font-medium">Background Lock-Proof Audio · Direct OS Pipeline</p>
                <p className="text-xs text-neutral-400">
                  Keeps Dual-Deck playback &amp; automatic next-track handoffs on the OS media pipeline when locking your phone or leaving Chrome
                </p>
              </div>
              <input
                type="checkbox"
                checked={settings.backgroundSafeAudio}
                onChange={(e) => updateSettings({ backgroundSafeAudio: e.target.checked })}
                className="accent-[var(--convx-accent)] w-4 h-4"
              />
            </label>
          </div>

          {/* Player Look & Background */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-white/[0.06]">
            <div>
              <p className="text-xs font-medium text-neutral-400 mb-1.5">Artwork Shape</p>
              <select
                value={settings.playerLook}
                onChange={(e) => updateSettings({ playerLook: e.target.value as PlayerLook })}
                className="w-full h-9 px-3 rounded-xl glass-btn bg-neutral-900/80 text-xs font-medium"
              >
                <option value="squared" className="bg-neutral-900">Squared (Classic)</option>
                <option value="card" className="bg-neutral-900">Card</option>
                <option value="vinyl" className="bg-neutral-900">Vinyl (Spinning Disc)</option>
                <option value="clover" className="bg-neutral-900">Clover</option>
              </select>
            </div>
            <div>
              <p className="text-xs font-medium text-neutral-400 mb-1.5">Player Background</p>
              <select
                value={settings.playerBackground}
                onChange={(e) => updateSettings({ playerBackground: e.target.value as PlayerBackgroundStyle })}
                className="w-full h-9 px-3 rounded-xl glass-btn bg-neutral-900/80 text-xs font-medium"
              >
                <option value="live-mesh" className="bg-neutral-900">Live Artwork Mesh</option>
                <option value="gradient" className="bg-neutral-900">Static Artwork Gradient</option>
                <option value="solid" className="bg-neutral-900">Solid Dark</option>
              </select>
            </div>
          </div>

          {/* Mini Player & Lyrics Toggles */}
          <div className="space-y-3 pt-3 border-t border-white/[0.06]">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-sm font-medium">Mini player waveform seek bar</p>
                <p className="text-xs text-neutral-400">Show interactive waveform scrubbing inside the mini bar</p>
              </div>
              <input
                type="checkbox"
                checked={settings.miniPlayerWaveform}
                onChange={(e) => updateSettings({ miniPlayerWaveform: e.target.checked })}
                className="accent-[var(--convx-accent)] w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-sm font-medium">Multi-icon mini bar</p>
                <p className="text-xs text-neutral-400">Show shuffle, previous, repeat, lyrics, and queue controls</p>
              </div>
              <input
                type="checkbox"
                checked={settings.miniPlayerMultiIcon}
                onChange={(e) => updateSettings({ miniPlayerMultiIcon: e.target.checked })}
                className="accent-[var(--convx-accent)] w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-sm font-medium">Blur inactive lyrics lines</p>
                <p className="text-xs text-neutral-400">Softens surrounding lyrics to keep focus on the active line</p>
              </div>
              <input
                type="checkbox"
                checked={settings.lyricsBlurInactive}
                onChange={(e) => updateSettings({ lyricsBlurInactive: e.target.checked })}
                className="accent-[var(--convx-accent)] w-4 h-4"
              />
            </label>

            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-medium">Lyrics animation style</p>
              <select
                value={settings.lyricsAnimationStyle}
                onChange={(e) => updateSettings({ lyricsAnimationStyle: e.target.value as LyricsAnimationStyle })}
                className="h-9 px-3 rounded-xl glass-btn bg-neutral-900/80 text-xs font-medium"
              >
                <option value="convx-fluid" className="bg-neutral-900">Convx (Fluid)</option>
                <option value="apple-music" className="bg-neutral-900">Apple Music</option>
                <option value="karaoke" className="bg-neutral-900">Karaoke</option>
                <option value="glow" className="bg-neutral-900">Glow</option>
                <option value="none" className="bg-neutral-900">None</option>
              </select>
            </div>
          </div>
        </section>
      )}

      {/* Content, Home Feed & Backup */}
      {matches('content home feed mood local backup restore reset') && (
        <section className="rounded-3xl bg-[var(--convx-card)] border border-white/[0.08] p-5 sm:p-6 space-y-5">
          <h2 className="text-lg font-bold tracking-tight">Content &amp; Storage</h2>

          <div className="space-y-3">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-sm font-medium">Mood filters on Home</p>
                <p className="text-xs text-neutral-400">Show Energize, Relax, Focus, and Workout filters</p>
              </div>
              <input
                type="checkbox"
                checked={settings.showMoodFilters}
                onChange={(e) => updateSettings({ showMoodFilters: e.target.checked })}
                className="accent-[var(--convx-accent)] w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-sm font-medium">Local-only mode</p>
                <p className="text-xs text-neutral-400">Show only imported on-device audio files on Home</p>
              </div>
              <input
                type="checkbox"
                checked={settings.localOnlyMode}
                onChange={(e) => updateSettings({ localOnlyMode: e.target.checked })}
                className="accent-[var(--convx-accent)] w-4 h-4"
              />
            </label>
          </div>

          {/* Arrange Home Feed */}
          <div className="pt-3 border-t border-white/[0.06] space-y-2">
            <p className="text-sm font-medium">Arrange Home Feed</p>
            <div className="space-y-1.5">
              {settings.homeSections.map((sec, idx) => (
                <div
                  key={sec.id}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.04]"
                >
                  <label className="flex items-center gap-2.5 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sec.visible}
                      onChange={() => {
                        const next = settings.homeSections.map((s) =>
                          s.id === sec.id ? { ...s, visible: !s.visible } : s,
                        );
                        updateSettings({ homeSections: next });
                      }}
                      className="accent-[var(--convx-accent)] w-4 h-4"
                    />
                    <span>{sec.label}</span>
                  </label>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => moveHomeSection(idx, -1)}
                      aria-label={`Move ${sec.label} up`}
                      className="p-1.5 rounded-lg hover:bg-white/10"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveHomeSection(idx, 1)}
                      aria-label={`Move ${sec.label} down`}
                      className="p-1.5 rounded-lg hover:bg-white/10"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Install App (PWA) & Backup / Restore */}
          <div className="pt-3 border-t border-white/[0.06] space-y-3">
            <div className="max-w-xs">
              <PWAInstallButton showGuideFallback />
            </div>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={handleExportBackup}
                className="h-10 px-4 rounded-xl glass-btn hover:bg-white/20 text-xs font-semibold flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                Export Backup (.json)
              </button>

              <input
                ref={backupInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={handleImportBackup}
              />
              <button
                type="button"
                onClick={() => backupInputRef.current?.click()}
                className="h-10 px-4 rounded-xl glass-btn hover:bg-white/20 text-xs font-semibold flex items-center gap-2"
              >
                <Upload className="w-4 h-4" />
                Restore Backup
              </button>

              <button
                type="button"
                onClick={resetAllSettings}
                className="h-10 px-4 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-400 text-xs font-semibold flex items-center gap-2 ml-auto"
              >
                <RotateCcw className="w-4 h-4" />
                Reset Settings
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
