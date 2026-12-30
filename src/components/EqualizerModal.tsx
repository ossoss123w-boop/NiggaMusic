import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, Save, Trash2, Upload, X } from 'lucide-react';
import { useMusic } from '../state/MusicContext';
import { EQ_FREQUENCIES, parseParametricEqFile } from '../utils/eqPresets';

export const EqualizerModal: React.FC = () => {
  const {
    eqModalOpen,
    setEqModalOpen,
    settings,
    updateSettings,
    allEqProfiles,
    activeEqProfile,
    updateCustomEqBands,
    saveCustomEqProfile,
    importEqProfile,
    deleteCustomEqProfile,
    getSpectrumData,
    showToast,
  } = useMusic();

  const [mode, setMode] = useState<'simple' | 'advanced'>('advanced');
  const [saveName, setSaveName] = useState('');
  const [showSaveForm, setShowSaveForm] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const spectrumCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!eqModalOpen) return;
    const canvas = spectrumCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bins = new Uint8Array(64);
    let rafId = 0;

    const draw = () => {
      getSpectrumData(bins);
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const barCount = 32;
      const gap = 3;
      const barWidth = (w - gap * (barCount - 1)) / barCount;

      for (let i = 0; i < barCount; i++) {
        const val = bins[i] / 255;
        const barHeight = Math.max(3, val * (h - 6));
        ctx.fillStyle = settings.eqEnabled && !settings.bitPerfectEnabled ? '#FA2D48' : 'rgba(140,140,150,0.45)';
        ctx.beginPath();
        ctx.roundRect(i * (barWidth + gap), h - barHeight, barWidth, barHeight, 2);
        ctx.fill();
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [eqModalOpen, getSpectrumData, settings.eqEnabled, settings.bitPerfectEnabled]);

  if (!eqModalOpen) return null;

  const formatFreq = (hz: number) => (hz >= 1000 ? `${hz / 1000}k` : `${hz}`);

  const handleBandChange = (idx: number, gain: number) => {
    const nextBands = EQ_FREQUENCIES.map((freq, i) => {
      const existing = activeEqProfile.bands[i] ?? { frequency: freq, gain: 0, q: 1.41 };
      return i === idx ? { ...existing, gain } : existing;
    });
    updateCustomEqBands(nextBands, activeEqProfile.preamp);
  };

  // Simple 3-band macro adjustments (Bass, Mids, Treble)
  const bassAvg =
    ((activeEqProfile.bands[0]?.gain ?? 0) +
      (activeEqProfile.bands[1]?.gain ?? 0) +
      (activeEqProfile.bands[2]?.gain ?? 0)) /
    3;
  const midAvg =
    ((activeEqProfile.bands[3]?.gain ?? 0) +
      (activeEqProfile.bands[4]?.gain ?? 0) +
      (activeEqProfile.bands[5]?.gain ?? 0) +
      (activeEqProfile.bands[6]?.gain ?? 0)) /
    4;
  const trebleAvg =
    ((activeEqProfile.bands[7]?.gain ?? 0) +
      (activeEqProfile.bands[8]?.gain ?? 0) +
      (activeEqProfile.bands[9]?.gain ?? 0)) /
    3;

  const setMacroGroup = (group: 'bass' | 'mid' | 'treble', val: number) => {
    const indices = group === 'bass' ? [0, 1, 2] : group === 'mid' ? [3, 4, 5, 6] : [7, 8, 9];
    const nextBands = EQ_FREQUENCIES.map((freq, i) => {
      const existing = activeEqProfile.bands[i] ?? { frequency: freq, gain: 0, q: 1.41 };
      return indices.includes(i) ? { ...existing, gain: val } : existing;
    });
    updateCustomEqBands(nextBands, activeEqProfile.preamp);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const profile = parseParametricEqFile(text, file.name);
      importEqProfile(profile);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not import preset');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => setEqModalOpen(false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl rounded-t-3xl sm:rounded-3xl bg-[var(--convx-card)] border border-black/10 dark:border-white/12 p-5 sm:p-6 shadow-2xl max-h-[90vh] overflow-y-auto space-y-5"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold tracking-tight">Convx Equalizer</h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Pro-grade acoustic tuning, Dolby/Dirac curves, and AutoEq .txt import
            </p>
          </div>
          <button
            type="button"
            onClick={() => setEqModalOpen(false)}
            aria-label="Close equalizer"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Enable & Bit-Perfect toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => updateSettings({ eqEnabled: !settings.eqEnabled })}
            className={`p-3 rounded-2xl border text-left transition ${
              settings.eqEnabled && !settings.bitPerfectEnabled
                ? 'border-[var(--convx-accent)] bg-[var(--convx-accent)]/10'
                : 'border-black/[0.08] dark:border-white/[0.1]'
            }`}
          >
            <p className="text-xs text-neutral-500 dark:text-neutral-400">Equalizer</p>
            <p className="text-sm font-semibold mt-0.5">
              {settings.bitPerfectEnabled ? 'Bypassed (Bit Perfect)' : settings.eqEnabled ? 'Enabled' : 'Off'}
            </p>
          </button>

          <button
            type="button"
            disabled={settings.bitPerfectEnabled}
            onClick={() => updateSettings({ spatialAudioEnabled: !settings.spatialAudioEnabled })}
            className={`p-3 rounded-2xl border text-left transition disabled:opacity-50 ${
              settings.spatialAudioEnabled && !settings.bitPerfectEnabled
                ? 'border-[var(--convx-accent)] bg-[var(--convx-accent)]/10'
                : 'border-black/[0.08] dark:border-white/[0.1]'
            }`}
          >
            <p className="text-xs text-neutral-500 dark:text-neutral-400">Spatial Audio</p>
            <p className="text-sm font-semibold mt-0.5">
              {settings.spatialAudioEnabled && !settings.bitPerfectEnabled ? '3D Stereo Stage On' : 'Standard Stereo'}
            </p>
          </button>

          <button
            type="button"
            onClick={() => updateSettings({ bitPerfectEnabled: !settings.bitPerfectEnabled })}
            className={`p-3 rounded-2xl border text-left transition ${
              settings.bitPerfectEnabled
                ? 'border-[var(--convx-accent)] bg-[var(--convx-accent)]/10'
                : 'border-black/[0.08] dark:border-white/[0.1]'
            }`}
          >
            <p className="text-xs text-neutral-500 dark:text-neutral-400">Signal Path</p>
            <p className="text-sm font-semibold mt-0.5">
              {settings.bitPerfectEnabled ? 'Bit Perfect Bypass' : 'DSP Active'}
            </p>
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-2xl bg-black/[0.04] dark:bg-white/[0.05] px-4 py-2.5">
          <div className="min-w-0">
            <p className="text-xs font-semibold">
              {settings.backgroundSafeAudio
                ? 'Background Lock-Proof OS Pipeline Active'
                : 'Web Audio 10-Band DSP Pipeline Active'}
            </p>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              {settings.backgroundSafeAudio
                ? 'Direct OS audio keeps mobile lock-screen transitions instant; switch off to apply live 10-band EQ.'
                : '10-band EQ & Spatial Audio active. Enable for max mobile screen-off stability.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => updateSettings({ backgroundSafeAudio: !settings.backgroundSafeAudio })}
            className="shrink-0 h-8 px-3 rounded-xl bg-black/[0.07] dark:bg-white/[0.12] text-xs font-semibold hover:bg-black/15 dark:hover:bg-white/20 transition"
          >
            {settings.backgroundSafeAudio ? 'Use Live EQ' : 'Lock-Proof Mode'}
          </button>
        </div>

        {/* Live Spectrum Canvas */}
        <div className="rounded-2xl bg-black/[0.04] dark:bg-black/40 border border-black/[0.06] dark:border-white/[0.08] p-3">
          <canvas ref={spectrumCanvasRef} width={560} height={64} className="w-full h-14" />
        </div>

        {/* Mode Switcher + Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-black/[0.05] dark:bg-white/[0.08]">
            <button
              type="button"
              onClick={() => setMode('simple')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                mode === 'simple' ? 'bg-[var(--convx-card)] shadow-sm' : 'text-neutral-500'
              }`}
            >
              Simple
            </button>
            <button
              type="button"
              onClick={() => setMode('advanced')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                mode === 'advanced' ? 'bg-[var(--convx-card)] shadow-sm' : 'text-neutral-500'
              }`}
            >
              Advanced (10-Band)
            </button>
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,text/plain"
              className="hidden"
              onChange={handleImportFile}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="h-9 px-3 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] text-xs font-medium flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" />
              Import .txt
            </button>
            <button
              type="button"
              onClick={() => setShowSaveForm((s) => !s)}
              className="h-9 px-3 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] text-xs font-medium flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              Save
            </button>
            <button
              type="button"
              onClick={() => updateSettings({ activeEqProfileId: 'flat' })}
              className="h-9 px-3 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] text-xs font-medium flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          </div>
        </div>

        {showSaveForm && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!saveName.trim()) return;
              saveCustomEqProfile(saveName, activeEqProfile);
              setSaveName('');
              setShowSaveForm(false);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              placeholder="Custom preset name…"
              className="flex-1 h-9 px-3 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] text-sm"
            />
            <button
              type="submit"
              className="h-9 px-4 rounded-xl bg-[var(--convx-accent)] text-white text-xs font-semibold"
            >
              Save Preset
            </button>
          </form>
        )}

        {/* Sliders */}
        {mode === 'simple' ? (
          <div className="space-y-4 py-2">
            {[
              { label: 'Bass', val: bassAvg, key: 'bass' as const },
              { label: 'Mids', val: midAvg, key: 'mid' as const },
              { label: 'Treble', val: trebleAvg, key: 'treble' as const },
            ].map((row) => (
              <div key={row.key} className="space-y-1">
                <div className="flex justify-between text-xs font-medium">
                  <span>{row.label}</span>
                  <span className="tabular-nums text-neutral-500">
                    {row.val >= 0 ? `+${row.val.toFixed(1)}` : row.val.toFixed(1)} dB
                  </span>
                </div>
                <input
                  type="range"
                  min={-12}
                  max={12}
                  step={0.5}
                  value={row.val}
                  onChange={(e) => setMacroGroup(row.key, parseFloat(e.target.value))}
                  className="w-full accent-[var(--convx-accent)]"
                />
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <span className="text-xs font-medium text-neutral-500">
                Preamp: <strong className="text-neutral-900 dark:text-white tabular-nums">{activeEqProfile.preamp.toFixed(1)} dB</strong>
              </span>
              <input
                type="range"
                min={-12}
                max={6}
                step={0.2}
                value={activeEqProfile.preamp}
                onChange={(e) => updateCustomEqBands(activeEqProfile.bands, parseFloat(e.target.value))}
                aria-label="Preamp gain"
                className="w-48 accent-[var(--convx-accent)]"
              />
            </div>

            <div className="grid grid-cols-5 sm:grid-cols-10 gap-2 pt-2">
              {EQ_FREQUENCIES.map((freq, idx) => {
                const band = activeEqProfile.bands[idx] ?? { frequency: freq, gain: 0, q: 1.41 };
                return (
                  <div key={freq} className="flex flex-col items-center gap-2">
                    <span className="text-[11px] tabular-nums text-neutral-500">
                      {band.gain >= 0 ? `+${band.gain.toFixed(0)}` : band.gain.toFixed(0)}
                    </span>
                    <input
                      type="range"
                      min={-12}
                      max={12}
                      step={0.5}
                      value={band.gain}
                      onChange={(e) => handleBandChange(idx, parseFloat(e.target.value))}
                      aria-label={`${freq} Hz gain`}
                      className="h-24 w-2 accent-[var(--convx-accent)] [writing-mode:vertical-lr] [direction:rtl] cursor-pointer"
                    />
                    <span className="text-[11px] font-medium tabular-nums">{formatFreq(freq)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Presets */}
        <div>
          <p className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 mb-2.5">
            Acoustic Profiles ({allEqProfiles.length})
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto pr-1">
            {allEqProfiles.map((profile) => {
              const active = profile.id === activeEqProfile.id;
              return (
                <div
                  key={profile.id}
                  className={`flex items-center justify-between gap-1.5 px-3 py-2 rounded-xl border text-left transition ${
                    active
                      ? 'border-[var(--convx-accent)] bg-[var(--convx-accent)]/12 text-[var(--convx-accent)]'
                      : 'border-black/[0.07] dark:border-white/[0.08] hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => updateSettings({ activeEqProfileId: profile.id, eqEnabled: true })}
                    className="flex-1 min-w-0 text-left"
                  >
                    <p className="text-xs font-semibold truncate">{profile.name}</p>
                    <p className="text-[10px] opacity-70 truncate">{profile.category}</p>
                  </button>
                  {profile.category === 'Custom' && profile.id !== 'custom-live' && (
                    <button
                      type="button"
                      onClick={() => deleteCustomEqProfile(profile.id)}
                      aria-label={`Delete ${profile.name}`}
                      className="p-1 rounded hover:text-red-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
