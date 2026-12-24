import { RotateCcw, Volume2, VolumeX, X } from 'lucide-react';
import type { AudioSettings, QualityPreset, UserPreferences } from '../shared/types';
import { DEFAULT_AUDIO_SETTINGS, computeEffectiveGain } from '../shared/audioMixer';

interface SettingsModalProps {
  prefs: UserPreferences;
  onChange: (next: UserPreferences) => void;
  onResetAudio?: () => void;
  onTestSfx?: () => void;
  onClose: () => void;
}

type AudioVolKey = 'master' | 'video' | 'rain' | 'radio' | 'ambient' | 'sfx' | 'voice';
type AudioMuteKey =
  | 'masterMuted'
  | 'videoMuted'
  | 'rainMuted'
  | 'radioMuted'
  | 'ambientMuted'
  | 'sfxMuted'
  | 'voiceMuted';

interface AudioRowDef {
  volKey: AudioVolKey;
  muteKey: AudioMuteKey;
  label: string;
  hint: string;
  accent?: boolean;
}

const AUDIO_ROWS: AudioRowDef[] = [
  {
    volKey: 'master',
    muteKey: 'masterMuted',
    label: 'Master Volume',
    hint: 'Controls all VANSPACE audio',
    accent: true,
  },
  {
    volKey: 'video',
    muteKey: 'videoMuted',
    label: 'YouTube Volume',
    hint: '3D TV video playback',
  },
  {
    volKey: 'rain',
    muteKey: 'rainMuted',
    label: 'Rain Volume',
    hint: 'Raindrops on glass & roof',
  },
  {
    volKey: 'radio',
    muteKey: 'radioMuted',
    label: 'Radio / Music Volume',
    hint: 'In-van stations & chords',
  },
  {
    volKey: 'ambient',
    muteKey: 'ambientMuted',
    label: 'Ambient Volume',
    hint: 'Wind & warm cabin tone',
  },
  {
    volKey: 'sfx',
    muteKey: 'sfxMuted',
    label: 'Sound Effects Volume',
    hint: 'Buttons, lamp & interactions',
  },
  {
    volKey: 'voice',
    muteKey: 'voiceMuted',
    label: 'Voice Chat Volume',
    hint: 'Incoming room voices',
  },
];

export function SettingsModal({ prefs, onChange, onResetAudio, onTestSfx, onClose }: SettingsModalProps) {
  const updateAudio = (patch: Partial<AudioSettings>) => {
    const nextAudio: AudioSettings = {
      ...prefs.audio,
      ...patch,
    };
    if (typeof patch.masterMuted === 'boolean') {
      nextAudio.muted = patch.masterMuted;
    } else if (typeof patch.muted === 'boolean') {
      nextAudio.masterMuted = patch.muted;
    }
    onChange({
      ...prefs,
      audio: nextAudio,
    });
  };

  const handleResetAudio = () => {
    onChange({
      ...prefs,
      audio: { ...DEFAULT_AUDIO_SETTINGS },
    });
    onResetAudio?.();
  };

  const masterMutedEffective = prefs.audio.masterMuted || prefs.audio.muted || prefs.audio.master <= 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(10, 8, 7, 0.74)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-xl bg-[#1b1613] border border-[#f6f0e8]/14 p-5 sm:p-6 text-[#f6f0e8] animate-panel-in max-h-[90vh] overflow-y-auto van-scroll">
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h2 className="font-display text-2xl font-semibold">Audio & Settings</h2>
            <p className="text-xs text-[#b2a392] mt-1">Volume controls save automatically to this device</p>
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

        <div className="flex flex-col gap-5">
          {/* Audio Settings Panel */}
          <section className="flex flex-col gap-2.5" aria-label="Audio Settings">
            <div className="flex items-center justify-between gap-2 pb-1">
              <span className="text-xs font-semibold text-[#e8a468] tracking-wide uppercase">
                Audio Settings
              </span>
              <button
                type="button"
                data-testid="audio-reset-button"
                onClick={handleResetAudio}
                className="text-[11px] text-[#cbbdad] hover:text-[#f6f0e8] bg-[#261f1b] hover:bg-[#332923] border border-[#f6f0e8]/10 px-2.5 py-1 rounded-md flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" /> Reset Audio Settings
              </button>
            </div>

            <div className="flex flex-col gap-2">
              {AUDIO_ROWS.map((row) => {
                const value = prefs.audio[row.volKey];
                const isRowMuted = prefs.audio[row.muteKey];
                const isMasterRow = row.volKey === 'master';
                const effectivelySilent = isRowMuted || value <= 0 || (!isMasterRow && masterMutedEffective);
                const percent = Math.round(value * 100);
                const effectivePct =
                  row.volKey === 'master'
                    ? Math.round((prefs.audio.masterMuted || prefs.audio.muted ? 0 : value) * 100)
                    : Math.round(computeEffectiveGain(prefs.audio, row.volKey) * 100);

                return (
                  <div
                    key={row.volKey}
                    className={`rounded-lg px-3 py-2.5 border transition-colors ${
                      row.accent
                        ? 'bg-[#241c17] border-[#d98a4e]/35'
                        : 'bg-[#14100e] border-[#f6f0e8]/8'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <button
                          type="button"
                          data-testid={`audio-mute-${row.volKey}`}
                          aria-label={isRowMuted ? `Unmute ${row.label}` : `Mute ${row.label}`}
                          aria-pressed={isRowMuted}
                          onClick={() => {
                            const nextMuted = !isRowMuted;
                            updateAudio({ [row.muteKey]: nextMuted });
                            if (row.volKey === 'sfx' && !nextMuted) {
                              onTestSfx?.();
                            }
                          }}
                          className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 cursor-pointer border transition-colors ${
                            isRowMuted || value <= 0
                              ? 'bg-[#3c221e] border-[#f28b75]/40 text-[#f28b75]'
                              : 'bg-[#231c18] border-[#f6f0e8]/10 text-[#e7ddd0] hover:bg-[#312721]'
                          }`}
                        >
                          {isRowMuted || value <= 0 ? (
                            <VolumeX className="w-3.5 h-3.5" />
                          ) : (
                            <Volume2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[#f6f0e8] truncate">{row.label}</div>
                          <div className="text-[10px] text-[#9c8c7c] truncate">
                            {row.hint}
                            {!isMasterRow && !isRowMuted && !masterMutedEffective && prefs.audio.master < 0.99
                              ? ` · Out ${effectivePct}%`
                              : ''}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {row.volKey === 'sfx' && onTestSfx && (
                          <button
                            type="button"
                            onClick={onTestSfx}
                            className="text-[10px] px-1.5 py-0.5 rounded bg-[#261f1b] hover:bg-[#332923] text-[#cbbdad] hover:text-[#f6f0e8] cursor-pointer"
                          >
                            Test
                          </button>
                        )}
                        <span
                          data-testid={`audio-value-${row.volKey}`}
                          className={`text-[11px] font-mono tabular-nums w-9 text-right ${
                            effectivelySilent ? 'text-[#8b7b6c]' : 'text-[#f2c496]'
                          }`}
                        >
                          {isRowMuted ? 'MUTE' : `${percent}%`}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        data-testid={`audio-slider-${row.volKey}`}
                        min={0}
                        max={1}
                        step={0.01}
                        value={value}
                        aria-label={row.label}
                        onChange={(e) => {
                          const nextVal = Number(e.target.value);
                          const patch: Partial<AudioSettings> = { [row.volKey]: nextVal };
                          if (nextVal > 0 && isRowMuted) {
                            patch[row.muteKey] = false;
                          }
                          updateAudio(patch);
                        }}
                        className={`van-slider ${effectivelySilent ? 'opacity-50' : ''}`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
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
