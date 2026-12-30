import React from 'react';
import { Check, Moon, Palette, RotateCcw, Sliders, Sparkles, Sun, Type } from 'lucide-react';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { usePlayer } from '../context/PlayerContext';
import { ACCENT_SWATCHES } from '../data/catalog';

export const SettingsScreen: React.FC = () => {
  const { settings, updateSettings, resetAllData } = usePlayer();

  const ToggleRow: React.FC<{
    label: string;
    description?: string;
    checked: boolean;
    onChange: (val: boolean) => void;
  }> = ({ label, description, checked, onChange }) => (
    <div className="flex items-center justify-between gap-4 px-4 py-3.5">
      <div className="min-w-0">
        <div className="text-[15px] font-medium">{label}</div>
        {description && (
          <div className="text-[12.5px] text-[var(--convx-text-secondary)]">{description}</div>
        )}
      </div>
      <button
        type="button"
        onClick={() => onChange(!checked)}
        className="w-12 h-7 rounded-full p-0.5 transition-colors shrink-0 cursor-pointer"
        style={{
          backgroundColor: checked ? settings.accentColor : 'rgba(142,142,147,0.35)',
        }}
        aria-pressed={checked}
      >
        <div
          className={`w-6 h-6 rounded-full bg-white shadow-sm transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );

  return (
    <div className="px-4 md:px-7 py-5 max-w-3xl mx-auto space-y-6 pb-36">
      {/* Appearance Group */}
      <section className="space-y-2">
        <div className="flex items-center gap-2 px-1 text-[12px] font-semibold uppercase tracking-wider text-[var(--convx-text-tertiary)]">
          <Palette className="w-3.5 h-3.5" />
          Appearance & Liquid Glass
        </div>

        <div className="convx-glass-subtle rounded-[20px] divide-y divide-[var(--convx-border)] overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3.5">
            <div>
              <div className="text-[15px] font-medium">Theme Mode</div>
              <div className="text-[12.5px] text-[var(--convx-text-secondary)]">
                Cupertino dark surface or bright daylight mode
              </div>
            </div>
            <div className="flex items-center gap-1 p-1 rounded-full bg-white/10">
              <button
                onClick={() => updateSettings({ themeMode: 'dark' })}
                className={`px-3 py-1 rounded-full text-[12.5px] font-semibold flex items-center gap-1 cursor-pointer ${
                  settings.themeMode === 'dark' ? 'bg-white text-black' : 'text-[var(--convx-text-secondary)]'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                Dark
              </button>
              <button
                onClick={() => updateSettings({ themeMode: 'light' })}
                className={`px-3 py-1 rounded-full text-[12.5px] font-semibold flex items-center gap-1 cursor-pointer ${
                  settings.themeMode === 'light' ? 'bg-white text-black shadow-sm' : 'text-[var(--convx-text-secondary)]'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                Light
              </button>
            </div>
          </div>

          {settings.themeMode === 'dark' && (
            <ToggleRow
              label="Pure Black OLED"
              description="Use true #000000 background instead of #171717 soft dark"
              checked={settings.pureBlack}
              onChange={(pureBlack) => updateSettings({ pureBlack })}
            />
          )}

          <ToggleRow
            label="Liquid Glass Surfaces"
            description="Frosted translucent blur & specular highlights on navigation"
            checked={settings.liquidGlass}
            onChange={(liquidGlass) => updateSettings({ liquidGlass })}
          />

          <div className="px-4 py-3.5 space-y-2.5">
            <div className="text-[15px] font-medium">Accent Color</div>
            <div className="flex flex-wrap gap-2.5">
              {ACCENT_SWATCHES.map((swatch) => {
                const selected = settings.accentColor.toLowerCase() === swatch.hex.toLowerCase();
                return (
                  <button
                    key={swatch.hex}
                    onClick={() => updateSettings({ accentColor: swatch.hex })}
                    className="w-8 h-8 rounded-full flex items-center justify-center border border-white/25 transition-transform hover:scale-110 cursor-pointer"
                    style={{ backgroundColor: swatch.hex }}
                    title={swatch.name}
                  >
                    {selected && <Check className="w-4 h-4 text-white stroke-[3]" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Playback & Audio Group */}
      <section className="space-y-2">
        <div className="flex items-center gap-2 px-1 text-[12px] font-semibold uppercase tracking-wider text-[var(--convx-text-tertiary)]">
          <Sliders className="w-3.5 h-3.5" />
          Playback & DSP
        </div>

        <div className="convx-glass-subtle rounded-[20px] divide-y divide-[var(--convx-border)] overflow-hidden">
          <ToggleRow
            label="Spatial Audio Width"
            description="Subtle stereo ambient widening via Web Audio delay"
            checked={settings.spatialAudio}
            onChange={(spatialAudio) => updateSettings({ spatialAudio })}
          />

          <div className="flex items-center justify-between gap-4 px-4 py-3.5">
            <div>
              <div className="text-[15px] font-medium">Crossfade Duration</div>
              <div className="text-[12.5px] text-[var(--convx-text-secondary)]">
                Smooth transition between queued songs
              </div>
            </div>
            <div className="flex items-center gap-3 w-36">
              <input
                type="range"
                min={0}
                max={12}
                step={1}
                value={settings.crossfadeSec}
                onChange={(e) => updateSettings({ crossfadeSec: Number(e.target.value) })}
                className="flex-1 cursor-pointer"
                style={{ accentColor: settings.accentColor }}
              />
              <span className="text-[13px] font-semibold tabular-nums w-7 text-right">
                {settings.crossfadeSec}s
              </span>
            </div>
          </div>

          <ToggleRow
            label="Cola automática (Up Next Radio)"
            description="Generar y añadir canciones relacionadas automáticamente al terminar una pista"
            checked={settings.autoRadioQueue}
            onChange={(autoRadioQueue) => updateSettings({ autoRadioQueue })}
          />

          <ToggleRow
            label="Local-Only Mode"
            description="Hide catalog items and show only imported local audio files"
            checked={settings.localOnlyMode}
            onChange={(localOnlyMode) => updateSettings({ localOnlyMode })}
          />
        </div>
      </section>

      {/* Lyrics Group */}
      <section className="space-y-2">
        <div className="flex items-center gap-2 px-1 text-[12px] font-semibold uppercase tracking-wider text-[var(--convx-text-tertiary)]">
          <Type className="w-3.5 h-3.5" />
          Synchronized Lyrics
        </div>

        <div className="convx-glass-subtle rounded-[20px] divide-y divide-[var(--convx-border)] overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3.5">
            <div className="text-[15px] font-medium">Lyrics Font Size</div>
            <div className="flex gap-1 p-1 rounded-full bg-white/10">
              {(['sm', 'md', 'lg'] as const).map((size) => (
                <button
                  key={size}
                  onClick={() => updateSettings({ lyricsFontSize: size })}
                  className={`px-3 py-1 rounded-full text-[12px] font-semibold uppercase cursor-pointer ${
                    settings.lyricsFontSize === size
                      ? 'bg-white text-black'
                      : 'text-[var(--convx-text-secondary)]'
                  }`}
                >
                  {size}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between px-4 py-3.5">
            <div className="text-[15px] font-medium">Text Alignment</div>
            <div className="flex gap-1 p-1 rounded-full bg-white/10">
              {(['left', 'center'] as const).map((align) => (
                <button
                  key={align}
                  onClick={() => updateSettings({ lyricsAlign: align })}
                  className={`px-3 py-1 rounded-full text-[12px] font-semibold capitalize cursor-pointer ${
                    settings.lyricsAlign === align
                      ? 'bg-white text-black'
                      : 'text-[var(--convx-text-secondary)]'
                  }`}
                >
                  {align}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* About & Reset */}
      <section className="space-y-2">
        <div className="flex items-center gap-2 px-1 text-[12px] font-semibold uppercase tracking-wider text-[var(--convx-text-tertiary)]">
          <Sparkles className="w-3.5 h-3.5" />
          About Convx
        </div>

        <div className="convx-glass-subtle rounded-[20px] p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <div className="text-[15px] font-bold">Convx Music v2.0.4</div>
            <div className="text-[12.5px] text-[var(--convx-text-secondary)]">
              InnerTube + Fallback Engine · PWA Segundo Plano · GPL-3.0
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <PWAInstallButton />
            <button
              onClick={resetAllData}
              className="px-4 py-2 rounded-full bg-white/10 hover:bg-red-500/20 hover:text-red-400 text-[13px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Preferences
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
