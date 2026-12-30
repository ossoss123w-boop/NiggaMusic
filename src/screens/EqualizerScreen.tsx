import React, { useState } from 'react';
import { Plus, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { EQ_FREQ_LABELS } from '../data/catalog';

export const EqualizerScreen: React.FC = () => {
  const {
    eqProfiles,
    activeEqId,
    activeEq,
    selectEqProfile,
    updateCustomEqBand,
    updateCustomPreamp,
    saveEqProfile,
    deleteEqProfile,
    settings,
    updateSettings,
  } = usePlayer();

  const [newName, setNewName] = useState('');
  const [showSave, setShowSave] = useState(false);

  // Build smooth SVG frequency response curve
  const width = 600;
  const height = 140;
  const midY = height / 2;
  const points = activeEq.bands.map((db, idx) => {
    const x = (idx / (activeEq.bands.length - 1)) * (width - 40) + 20;
    const y = midY - (db / 12) * (midY - 16);
    return { x, y };
  });

  const pathD = points
    .map((pt, i) => {
      if (i === 0) return `M ${pt.x} ${pt.y}`;
      const prev = points[i - 1];
      const cx = (prev.x + pt.x) / 2;
      return `C ${cx} ${prev.y}, ${cx} ${pt.y}, ${pt.x} ${pt.y}`;
    })
    .join(' ');

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    saveEqProfile(newName);
    setNewName('');
    setShowSave(false);
  };

  return (
    <div className="px-4 md:px-7 py-5 max-w-4xl mx-auto space-y-6 pb-36">
      {/* Header Card with Frequency Response Curve */}
      <div className="convx-glass-subtle convx-squircle-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[12px] font-semibold uppercase tracking-wider text-[var(--convx-text-tertiary)]">
              Axion Parametric DSP
            </div>
            <h2 className="text-[20px] font-bold mt-0.5">{activeEq.name}</h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => updateSettings({ spatialAudio: !settings.spatialAudio })}
              className={`px-3.5 py-1.5 rounded-full text-[13px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                settings.spatialAudio
                  ? 'text-white'
                  : 'bg-white/10 text-[var(--convx-text-secondary)] hover:text-[var(--convx-text)]'
              }`}
              style={settings.spatialAudio ? { backgroundColor: settings.accentColor } : undefined}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Spatial Width {settings.spatialAudio ? 'On' : 'Off'}
            </button>
            <button
              onClick={() => selectEqProfile('flat')}
              className="p-2 rounded-full bg-white/10 hover:bg-white/15 text-[var(--convx-text-secondary)] cursor-pointer"
              title="Reset to Flat"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Frequency Curve Visualization */}
        <div className="relative rounded-2xl bg-black/25 border border-white/10 p-3 overflow-hidden">
          <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-32">
            <line x1="0" y1={midY} x2={width} y2={midY} stroke="rgba(255,255,255,0.12)" strokeDasharray="4 4" />
            <path
              d={`${pathD} L ${points[points.length - 1].x} ${height} L ${points[0].x} ${height} Z`}
              fill={settings.accentColor}
              fillOpacity="0.16"
            />
            <path d={pathD} fill="none" stroke={settings.accentColor} strokeWidth="3" strokeLinecap="round" />
            {points.map((pt, i) => (
              <circle
                key={i}
                cx={pt.x}
                cy={pt.y}
                r="4.5"
                fill="#ffffff"
                stroke={settings.accentColor}
                strokeWidth="2.5"
              />
            ))}
          </svg>
        </div>

        {/* 10-Band Vertical Sliders */}
        <div className="grid grid-cols-5 sm:grid-cols-10 gap-3 pt-2">
          {activeEq.bands.map((gain, idx) => (
            <div key={EQ_FREQ_LABELS[idx]} className="flex flex-col items-center gap-2">
              <span className="text-[11px] font-semibold tabular-nums text-[var(--convx-text-secondary)]">
                {gain > 0 ? `+${gain.toFixed(1)}` : gain.toFixed(1)}
              </span>
              <div className="h-32 flex items-center justify-center">
                <input
                  type="range"
                  min={-12}
                  max={12}
                  step={0.5}
                  value={gain}
                  onChange={(e) => updateCustomEqBand(idx, Number(e.target.value))}
                  className="w-28 -rotate-90 cursor-pointer"
                  style={{ accentColor: settings.accentColor }}
                  aria-label={`${EQ_FREQ_LABELS[idx]} Hz`}
                />
              </div>
              <span className="text-[11px] font-bold text-[var(--convx-text-tertiary)]">
                {EQ_FREQ_LABELS[idx]}
              </span>
            </div>
          ))}
        </div>

        {/* Preamp */}
        <div className="flex items-center gap-4 pt-3 border-t border-[var(--convx-border)]">
          <span className="text-[13px] font-semibold w-24">Preamp</span>
          <input
            type="range"
            min={-12}
            max={12}
            step={0.5}
            value={activeEq.preamp}
            onChange={(e) => updateCustomPreamp(Number(e.target.value))}
            className="flex-1 cursor-pointer"
            style={{ accentColor: settings.accentColor }}
          />
          <span className="text-[13px] font-semibold tabular-nums w-16 text-right">
            {activeEq.preamp > 0 ? `+${activeEq.preamp}` : activeEq.preamp} dB
          </span>
        </div>
      </div>

      {/* Saved EQ Profiles */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-[18px] font-bold">EQ Profiles</h3>
          <button
            onClick={() => setShowSave((s) => !s)}
            className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/15 text-[13px] font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Save Current
          </button>
        </div>

        {showSave && (
          <form onSubmit={handleSave} className="flex gap-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Profile name..."
              autoFocus
              className="flex-1 px-4 py-2 rounded-full bg-white/10 border border-[var(--convx-border)] text-[14px] outline-none"
            />
            <button
              type="submit"
              className="px-5 py-2 rounded-full text-[13px] font-semibold text-white cursor-pointer"
              style={{ backgroundColor: settings.accentColor }}
            >
              Save
            </button>
          </form>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {eqProfiles.map((profile) => {
            const active = profile.id === activeEqId;
            return (
              <div
                key={profile.id}
                className={`flex items-center justify-between p-3.5 rounded-2xl transition-all ${
                  active
                    ? 'bg-white/15 border border-white/25'
                    : 'convx-glass-subtle hover:bg-white/10'
                }`}
              >
                <button
                  onClick={() => selectEqProfile(profile.id)}
                  className="flex-1 text-left cursor-pointer"
                >
                  <div
                    className="text-[14.5px] font-semibold"
                    style={active ? { color: settings.accentColor } : undefined}
                  >
                    {profile.name}
                  </div>
                  <div className="text-[12px] text-[var(--convx-text-secondary)]">
                    Preamp {profile.preamp > 0 ? `+${profile.preamp}` : profile.preamp} dB
                  </div>
                </button>
                {profile.isCustom && (
                  <button
                    onClick={() => deleteEqProfile(profile.id)}
                    className="p-2 rounded-full hover:bg-white/10 text-[var(--convx-text-tertiary)] hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
