import {
  CloudRain,
  Moon,
  Sparkles,
  Trees,
  Volume2,
  VolumeX,
  Waves,
  Wind,
  X,
  LogOut,
  Lightbulb,
} from 'lucide-react';
import {
  RELAX_SOUNDSCAPES,
  type RelaxSoundscape,
  type RestModeState,
} from '../shared/restMode';

const SOUNDSCAPE_ICONS: Record<RelaxSoundscape, typeof CloudRain> = {
  rain: CloudRain,
  forest: Trees,
  ocean: Waves,
  night: Moon,
  wind: Wind,
};

interface RestModePanelProps {
  restMode: RestModeState;
  masterMuted: boolean;
  onToggleSleep: () => void;
  onToggleRelax: () => void;
  onToggleAmbientLight: () => void;
  onToggleRelaxSounds: () => void;
  onSelectSoundscape: (track: RelaxSoundscape) => void;
  onChangeVolume: (vol: number) => void;
  onExitMode: () => void;
  onClose: () => void;
}

export function RestModePanel({
  restMode,
  masterMuted,
  onToggleSleep,
  onToggleRelax,
  onToggleAmbientLight,
  onToggleRelaxSounds,
  onSelectSoundscape,
  onChangeVolume,
  onExitMode,
  onClose,
}: RestModePanelProps) {
  const isSleep = restMode.mode === 'sleep';
  const isRelax = restMode.mode === 'relax';
  const isActive = isSleep || isRelax;

  return (
    <div
      data-testid="rest-mode-panel"
      role="dialog"
      aria-label="Sleep and Relax Controls"
      className="fixed bottom-[106px] left-1/2 -translate-x-1/2 z-40 w-[min(372px,93vw)] rounded-xl bg-[#191411]/95 border border-[#f6f0e8]/14 text-[#f6f0e8] p-4 sm:p-5 max-h-[70vh] overflow-y-auto van-scroll animate-panel-in"
    >
      <div className="flex items-center justify-between mb-3.5">
        <div className="flex items-center gap-2">
          {isSleep ? (
            <Moon className="w-4 h-4 text-[#e8a468]" />
          ) : (
            <Sparkles className="w-4 h-4 text-[#e8a468]" />
          )}
          <h2 className="font-display text-base sm:text-lg font-semibold leading-none">
            Sleep &amp; Relax
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sleep and relax panel"
          className="w-8 h-8 rounded-lg flex items-center justify-center text-[#b2a392] hover:text-[#f6f0e8] hover:bg-[#f6f0e8]/8 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex flex-col gap-3.5">
        {/* Primary mode toggles */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            data-testid="rest-sleep-toggle"
            aria-pressed={isSleep}
            onClick={onToggleSleep}
            className={`min-h-[44px] px-3 py-2 rounded-lg border flex items-center justify-between gap-2 text-xs font-medium cursor-pointer transition-colors ${
              isSleep
                ? 'bg-[#d98a4e] border-[#e8a468] text-[#14100e]'
                : 'bg-[#211b17] border-[#f6f0e8]/10 text-[#e7ddd0] hover:bg-[#2c221b]'
            }`}
          >
            <span className="flex items-center gap-1.5">
              <Moon className="w-3.5 h-3.5 shrink-0" />
              Sleep Mode
            </span>
            <span className="font-mono text-[10px] font-semibold opacity-90">
              {isSleep ? 'ON' : 'OFF'}
            </span>
          </button>

          <button
            type="button"
            data-testid="rest-relax-toggle"
            aria-pressed={isRelax}
            onClick={onToggleRelax}
            className={`min-h-[44px] px-3 py-2 rounded-lg border flex items-center justify-between gap-2 text-xs font-medium cursor-pointer transition-colors ${
              isRelax
                ? 'bg-[#d98a4e] border-[#e8a468] text-[#14100e]'
                : 'bg-[#211b17] border-[#f6f0e8]/10 text-[#e7ddd0] hover:bg-[#2c221b]'
            }`}
          >
            <span className="flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              Relax Mode
            </span>
            <span className="font-mono text-[10px] font-semibold opacity-90">
              {isRelax ? 'ON' : 'OFF'}
            </span>
          </button>
        </div>

        {/* Lighting & sound quick toggles */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            data-testid="rest-ambient-light-toggle"
            aria-pressed={restMode.ambientLightOn}
            onClick={onToggleAmbientLight}
            className={`min-h-[38px] px-3 py-1.5 rounded-lg border flex items-center justify-between gap-1.5 text-[11px] font-medium cursor-pointer transition-colors ${
              restMode.ambientLightOn
                ? 'bg-[#2c221b] border-[#d98a4e]/65 text-[#f6f0e8]'
                : 'bg-[#211b17] border-[#f6f0e8]/8 text-[#9c8c7c] hover:text-[#e7ddd0]'
            }`}
          >
            <span className="flex items-center gap-1.5">
              <Lightbulb className="w-3.5 h-3.5 shrink-0" />
              Ambient Light
            </span>
            <span className="font-mono text-[10px]">
              {restMode.ambientLightOn ? 'ON' : 'OFF'}
            </span>
          </button>

          <button
            type="button"
            data-testid="rest-sounds-toggle"
            aria-pressed={restMode.relaxSoundsOn}
            onClick={onToggleRelaxSounds}
            className={`min-h-[38px] px-3 py-1.5 rounded-lg border flex items-center justify-between gap-1.5 text-[11px] font-medium cursor-pointer transition-colors ${
              restMode.relaxSoundsOn
                ? 'bg-[#2c221b] border-[#d98a4e]/65 text-[#f6f0e8]'
                : 'bg-[#211b17] border-[#f6f0e8]/8 text-[#9c8c7c] hover:text-[#e7ddd0]'
            }`}
          >
            <span className="flex items-center gap-1.5">
              {restMode.relaxSoundsOn ? (
                <Volume2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 shrink-0" />
              )}
              Sounds
            </span>
            <span className="font-mono text-[10px]">
              {restMode.relaxSoundsOn ? 'ON' : 'OFF'}
            </span>
          </button>
        </div>

        {/* Single-track soundscape selector */}
        <div className="pt-2.5 border-t border-[#f6f0e8]/10 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[#e8a468]">
              Relaxing Soundscape
            </span>
            {masterMuted && (
              <span className="text-[10px] text-[#f28b75]">Master Muted</span>
            )}
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
            {RELAX_SOUNDSCAPES.map((opt) => {
              const Icon = SOUNDSCAPE_ICONS[opt.id];
              const selected = restMode.relaxSoundscape === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`rest-sound-${opt.id}`}
                  aria-label={opt.label}
                  aria-pressed={selected}
                  title={opt.description}
                  onClick={() => onSelectSoundscape(opt.id)}
                  className={`min-h-[46px] px-1 py-1.5 rounded-lg border flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors ${
                    selected && restMode.relaxSoundsOn
                      ? 'bg-[#2c221b] border-[#d98a4e]/75 text-[#f6f0e8]'
                      : selected
                        ? 'bg-[#251e19] border-[#f6f0e8]/22 text-[#e7ddd0]'
                        : 'bg-[#211b17] border-[#f6f0e8]/8 text-[#a89886] hover:text-[#f6f0e8]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="text-[10px] font-medium leading-tight">
                    {opt.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Volume slider */}
          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              aria-label={restMode.relaxSoundsOn ? 'Mute relaxing sounds' : 'Unmute relaxing sounds'}
              onClick={onToggleRelaxSounds}
              className="text-[#cbbdad] hover:text-[#f6f0e8] cursor-pointer"
            >
              {!restMode.relaxSoundsOn || restMode.relaxVolume <= 0 ? (
                <VolumeX className="w-4 h-4 text-[#f28b75]" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={restMode.relaxVolume}
              data-testid="rest-volume-slider"
              aria-label="Volume Relaxing Sounds"
              onChange={(e) => onChangeVolume(Number(e.target.value))}
              className="van-slider"
            />
            <span className="text-[11px] font-mono tabular-nums text-[#9c8c7c] w-10 text-right">
              {!restMode.relaxSoundsOn ? 'OFF' : `${Math.round(restMode.relaxVolume * 100)}%`}
            </span>
          </div>
        </div>

        {/* Clean mode exit restoring exact previous lighting */}
        {isActive && (
          <button
            type="button"
            data-testid="rest-exit-btn"
            onClick={onExitMode}
            className="mt-1 min-h-[38px] px-3 py-2 rounded-lg bg-[#2a211b] hover:bg-[#382b23] border border-[#f6f0e8]/14 text-[#f3ece2] text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <LogOut className="w-3.5 h-3.5 text-[#e8a468]" />
            Exit Mode
          </button>
        )}
      </div>
    </div>
  );
}
