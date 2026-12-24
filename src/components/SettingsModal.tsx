import { Volume2, VolumeX, X } from 'lucide-react';
import type { QualityPreset, UserPreferences } from '../shared/types';

interface SettingsModalProps {
  prefs: UserPreferences;
  onChange: (next: UserPreferences) => void;
  onClose: () => void;
}

export function SettingsModal({ prefs, onChange, onClose }: SettingsModalProps) {
  const updateAudio = (key: keyof UserPreferences['audio'], val: number | boolean) => {
    onChange({
      ...prefs,
      audio: { ...prefs.audio, [key]: val },
    });
  };

  const audioRows: Array<{ key: 'environment' | 'music' | 'radio' | 'video' | 'voice' | 'sfx'; label: string }> = [
    { key: 'environment', label: 'Environment (Rain & Wind)' },
    { key: 'music', label: 'Background Music' },
    { key: 'radio', label: 'Radio Station' },
    { key: 'video', label: 'YouTube / Video' },
    { key: 'voice', label: 'Voice Chat' },
    { key: 'sfx', label: 'Interaction Sounds' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(10, 8, 7, 0.72)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-xl bg-[#1b1613] border border-[#f6f0e8]/14 p-6 text-[#f6f0e8] animate-panel-in max-h-[90vh] overflow-y-auto van-scroll">
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h2 className="font-display text-2xl font-semibold">Settings</h2>
            <p className="text-xs text-[#b2a392] mt-1">Audio mixer, graphics quality, and controls</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-[#b2a392] hover:text-[#f6f0e8] hover:bg-[#f6f0e8]/8 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-col gap-6">
          {/* Audio Mixer */}
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#e8a468]">Audio Mixer</span>
              <button
                type="button"
                onClick={() => updateAudio('muted', !prefs.audio.muted)}
                className="text-xs text-[#cbbdad] hover:text-[#f6f0e8] flex items-center gap-1.5 cursor-pointer"
              >
                {prefs.audio.muted ? <VolumeX className="w-3.5 h-3.5 text-[#f28b75]" /> : <Volume2 className="w-3.5 h-3.5" />}
                {prefs.audio.muted ? 'Muted' : 'Mute all'}
              </button>
            </div>
            {audioRows.map((row) => (
              <div key={row.key} className="flex items-center gap-3">
                <span className="text-xs text-[#cbbdad] w-40 shrink-0">{row.label}</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={prefs.audio[row.key]}
                  aria-label={row.label}
                  onChange={(e) => updateAudio(row.key, Number(e.target.value))}
                  className="van-slider"
                />
                <span className="text-[11px] font-mono tabular-nums text-[#9c8c7c] w-9 text-right">
                  {Math.round(prefs.audio[row.key] * 100)}%
                </span>
              </div>
            ))}
          </section>

          {/* Graphics Quality */}
          <section className="pt-4 border-t border-[#f6f0e8]/10 flex flex-col gap-2.5">
            <span className="text-xs font-medium text-[#e8a468]">Graphics Quality</span>
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-[#120f0d]">
              {(['low', 'medium', 'high'] as QualityPreset[]).map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => onChange({ ...prefs, quality: q })}
                  className={`min-h-[38px] rounded-md text-xs font-medium capitalize cursor-pointer ${
                    prefs.quality === q ? 'bg-[#d98a4e] text-[#14100e]' : 'text-[#9c8c7c] hover:text-[#f6f0e8]'
                  }`}
                >
                  {q}
                </button>
              ))}
            </div>
          </section>

          {/* Camera & Display */}
          <section className="pt-4 border-t border-[#f6f0e8]/10 flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <span className="text-xs text-[#cbbdad] w-40 shrink-0">Camera Sensitivity</span>
              <input
                type="range"
                min={0.3}
                max={2}
                step={0.1}
                value={prefs.cameraSensitivity}
                aria-label="Camera Sensitivity"
                onChange={(e) => onChange({ ...prefs, cameraSensitivity: Number(e.target.value) })}
                className="van-slider"
              />
              <span className="text-[11px] font-mono tabular-nums text-[#9c8c7c] w-9 text-right">
                {prefs.cameraSensitivity.toFixed(1)}
              </span>
            </div>

            <label className="flex items-center justify-between text-xs text-[#cbbdad] cursor-pointer">
              <span>Show player nameplates</span>
              <input
                type="checkbox"
                checked={prefs.showPlayerLabels}
                onChange={(e) => onChange({ ...prefs, showPlayerLabels: e.target.checked })}
                className="w-4 h-4 accent-[#d98a4e]"
              />
            </label>
          </section>
        </div>
      </div>
    </div>
  );
}
