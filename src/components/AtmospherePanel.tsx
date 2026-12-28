import { Building2, CloudRain, Lamp, Moon, Mountain, Pause, Play, Radio, Sun, Sunrise, Trees, Volume2, VolumeX, Waves, Wheat, X } from 'lucide-react';
import type {
  AudioSettings,
  EnvironmentPreset,
  LampState,
  RadioState,
  RainPreset,
  TableState,
  TimeOfDay,
  WindowState,
} from '../shared/types';
import { ENVIRONMENT_OPTIONS, RAIN_PRESETS } from '../shared/environment';
import { getTravelStatusLabel, type TravelPhase } from '../shared/travelEngine';
import { WORLD_ZONES, type WorldZoneId } from '../shared/worldZones';
import type { RoadEventType } from '../shared/roadEvents';
import { RADIO_STATIONS } from '../shared/validation';

const ENV_ICONS: Record<EnvironmentPreset, typeof Mountain> = {
  mountain: Mountain,
  lakeside: Waves,
  countryside: Wheat,
  forest: Trees,
  city: Building2,
};

interface AtmospherePanelProps {
  environmentPreset: EnvironmentPreset;
  travelPhase?: TravelPhase;
  travelDestination?: EnvironmentPreset;
  activeZone?: WorldZoneId;
  continuousCruise?: boolean;
  rainPreset: RainPreset;
  timeOfDay: TimeOfDay;
  lamp: LampState;
  radio: RadioState;
  windowState: WindowState;
  table: TableState;
  audioSettings: AudioSettings;
  canControlRadio: boolean;
  canControlAtmosphere: boolean;
  onClose: () => void;
  onChangeAudio: (patch: Partial<AudioSettings>) => void;
  onChangeEnvironment: (env: EnvironmentPreset) => void;
  onToggleContinuousCruise?: () => void;
  onJumpToZone?: (zone: WorldZoneId) => void;
  onTriggerRoadEvent?: (ev: RoadEventType) => void;
  onChangeRainPreset: (preset: RainPreset) => void;
  onUpdateTime: (t: TimeOfDay) => void;
  onUpdateLamp: (patch: Partial<LampState>) => void;
  onUpdateRadio: (patch: Partial<RadioState>) => void;
  onUpdateWindow: (patch: Partial<WindowState>) => void;
  onUpdateTable: (patch: Partial<TableState>) => void;
}

export function AtmospherePanel({
  environmentPreset,
  travelPhase = 'idle',
  travelDestination,
  activeZone,
  continuousCruise = false,
  rainPreset,
  timeOfDay,
  lamp,
  radio,
  windowState,
  table,
  audioSettings,
  canControlRadio,
  canControlAtmosphere,
  onClose,
  onChangeAudio,
  onChangeEnvironment,
  onToggleContinuousCruise,
  onJumpToZone,
  onTriggerRoadEvent,
  onChangeRainPreset,
  onUpdateTime,
  onUpdateLamp,
  onUpdateRadio,
  onUpdateWindow,
  onUpdateTable,
}: AtmospherePanelProps) {
  return (
    <div
      className="fixed bottom-20 left-1/2 -translate-x-1/2 z-40 w-[min(460px,94vw)] rounded-xl bg-[#191411] border border-[#f6f0e8]/14 text-[#f6f0e8] p-5 max-h-[72vh] overflow-y-auto van-scroll animate-panel-in"
      role="dialog"
      aria-label="Radio and Atmosphere Controls"
    >
      <div className="flex items-center justify-between mb-4">
        <h2 className="font-display text-lg font-semibold">Atmosphere & Radio</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close atmosphere panel"
          className="w-8 h-8 rounded-lg flex items-center justify-center text-[#b2a392] hover:text-[#f6f0e8] hover:bg-[#f6f0e8]/8 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex flex-col gap-5">
        {/* Radio section */}
        <section className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#e8a468] flex items-center gap-1.5">
              <Radio className="w-3.5 h-3.5" /> Cozy Radio
            </span>
            <button
              type="button"
              disabled={!canControlRadio}
              onClick={() => onUpdateRadio({ isPlaying: !radio.isPlaying })}
              className="min-h-[32px] px-3 rounded-md bg-[#d98a4e] hover:bg-[#e89a5e] disabled:opacity-45 text-[#14100e] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              {radio.isPlaying ? <><Pause className="w-3 h-3" /> Pause</> : <><Play className="w-3 h-3" /> Play</>}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {RADIO_STATIONS.map((st, idx) => (
              <button
                key={st.id}
                type="button"
                disabled={!canControlRadio}
                onClick={() => onUpdateRadio({ stationIndex: idx, isPlaying: true })}
                className={`p-2.5 rounded-lg text-left border cursor-pointer transition-colors disabled:opacity-45 ${
                  radio.stationIndex === idx
                    ? 'bg-[#2c221b] border-[#d98a4e]/60 text-[#f6f0e8]'
                    : 'bg-[#211b17] border-[#f6f0e8]/8 text-[#b2a392] hover:text-[#f6f0e8]'
                }`}
              >
                <div className="text-xs font-medium truncate">{st.name}</div>
                <div className="text-[10px] text-[#9c8c7c] font-mono">{st.frequency} · {st.genre}</div>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              aria-label={audioSettings.radioMuted ? 'Unmute radio' : 'Mute radio'}
              onClick={() => onChangeAudio({ radioMuted: !audioSettings.radioMuted })}
              className="text-[#cbbdad] hover:text-[#f6f0e8] cursor-pointer"
            >
              {audioSettings.radioMuted || audioSettings.radio <= 0 ? (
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
              value={audioSettings.radio}
              aria-label="Radio volume"
              onChange={(e) => {
                const nextVal = Number(e.target.value);
                const patch: Partial<AudioSettings> = { radio: nextVal };
                if (nextVal > 0 && audioSettings.radioMuted) patch.radioMuted = false;
                onChangeAudio(patch);
              }}
              className="van-slider"
            />
            <span className="text-[11px] font-mono tabular-nums text-[#9c8c7c] w-10 text-right">
              {audioSettings.radioMuted ? 'MUTE' : `${Math.round(audioSettings.radio * 100)}%`}
            </span>
          </div>
        </section>

        {/* Environment (Outdoor Scenery / Road-Trip Destinations) */}
        <section className="pt-3 border-t border-[#f6f0e8]/10 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#e8a468] flex items-center gap-1.5 shrink-0">
              <Mountain className="w-3.5 h-3.5" /> Destination
            </span>
            <span className="text-[10px] text-[#cbbdad] truncate">
              {travelPhase !== 'idle' && travelDestination
                ? getTravelStatusLabel(
                    travelPhase,
                    ENVIRONMENT_OPTIONS.find((e) => e.id === travelDestination)?.shortLabel ?? travelDestination,
                    0,
                  ).replace(/\s·\s0\skm\/j$/, '')
                : ENVIRONMENT_OPTIONS.find((e) => e.id === environmentPreset)?.label}
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {ENVIRONMENT_OPTIONS.map((env) => {
              const Icon = ENV_ICONS[env.id];
              const isDest = travelPhase !== 'idle' ? travelDestination === env.id : environmentPreset === env.id;
              return (
                <button
                  key={env.id}
                  type="button"
                  data-testid={`env-btn-${env.id}`}
                  onClick={() => onChangeEnvironment(env.id)}
                  title={env.description}
                  className={`min-h-[50px] px-1 py-1.5 rounded-lg border flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors ${
                    isDest
                      ? 'bg-[#2c221b] border-[#d98a4e]/75 text-[#f6f0e8]'
                      : 'bg-[#211b17] border-[#f6f0e8]/8 text-[#a89886] hover:text-[#f6f0e8]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="text-[10px] font-medium leading-tight text-center">{env.shortLabel}</span>
                </button>
              );
            })}
          </div>
          {onToggleContinuousCruise && (
            <div className="pt-2.5 flex flex-col gap-2 border-t border-[#f6f0e8]/8">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[#cbbdad]">Perjalanan Berkelanjutan (6 Zona)</span>
                <button
                  type="button"
                  data-testid="continuous-cruise-btn"
                  onClick={onToggleContinuousCruise}
                  className={`min-h-[28px] px-2.5 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                    continuousCruise
                      ? 'bg-[#b85a44] hover:bg-[#c96a54] text-[#f6f0e8]'
                      : 'bg-[#d98a4e] hover:bg-[#e89a5e] text-[#14100e]'
                  }`}
                >
                  {continuousCruise ? 'Berhenti' : 'Mulai Jelajah'}
                </button>
              </div>
              {onJumpToZone && (
                <div className="grid grid-cols-3 gap-1">
                  {WORLD_ZONES.map((z) => {
                    const isHere = activeZone === z.id;
                    return (
                      <button
                        key={z.id}
                        type="button"
                        data-testid={`zone-btn-${z.id}`}
                        onClick={() => onJumpToZone(z.id)}
                        className={`min-h-[28px] px-1.5 rounded-md border text-[10px] font-medium cursor-pointer transition-colors ${
                          isHere
                            ? 'bg-[#2c221b] border-[#d98a4e]/75 text-[#f6f0e8]'
                            : 'bg-[#211b17] border-[#f6f0e8]/8 text-[#a89886] hover:text-[#f6f0e8]'
                        }`}
                      >
                        {z.shortLabel}
                      </button>
                    );
                  })}
                </div>
              )}
              {onTriggerRoadEvent && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="event-btn-cows"
                    onClick={() => onTriggerRoadEvent('cow_crossing')}
                    className="flex-1 min-h-[26px] rounded-md bg-[#211b17] border border-[#f6f0e8]/10 text-[10px] text-[#cbbdad] hover:text-[#f6f0e8] cursor-pointer"
                  >
                    Uji Sapi Menyeberang
                  </button>
                  <button
                    type="button"
                    data-testid="event-btn-roadwork"
                    onClick={() => onTriggerRoadEvent('road_work')}
                    className="flex-1 min-h-[26px] rounded-md bg-[#211b17] border border-[#f6f0e8]/10 text-[10px] text-[#cbbdad] hover:text-[#f6f0e8] cursor-pointer"
                  >
                    Uji Perbaikan Jalan
                  </button>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Time of day */}
        <section className="pt-3 border-t border-[#f6f0e8]/10 flex flex-col gap-2">
          <span className="text-xs font-medium text-[#cbbdad]">Time of Day</span>
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-[#120f0d]">
            {([
              { id: 'day', label: 'Day', icon: Sun },
              { id: 'evening', label: 'Evening', icon: Sunrise },
              { id: 'night', label: 'Night', icon: Moon },
            ] as const).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                disabled={!canControlAtmosphere}
                onClick={() => onUpdateTime(id)}
                className={`min-h-[36px] rounded-md text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 ${
                  timeOfDay === id ? 'bg-[#312721] text-[#f6f0e8]' : 'text-[#9c8c7c] hover:text-[#f6f0e8]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {label}
              </button>
            ))}
          </div>
        </section>

        {/* Lighting */}
        <section className="pt-3 border-t border-[#f6f0e8]/10 flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#cbbdad] flex items-center gap-1.5">
              <Lamp className="w-3.5 h-3.5 text-[#e8a468]" /> Pendant Lamp
            </span>
            <button
              type="button"
              disabled={!canControlAtmosphere}
              onClick={() => onUpdateLamp({ isOn: !lamp.isOn })}
              className="px-3 py-1 rounded-md bg-[#231c18] hover:bg-[#312721] text-xs cursor-pointer disabled:opacity-45"
            >
              {lamp.isOn ? 'Turn Off' : 'Turn On'}
            </button>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-[#9c8c7c] w-16">Intensity</span>
            <input
              type="range"
              min={0.15}
              max={1.5}
              step={0.05}
              value={lamp.intensity}
              disabled={!canControlAtmosphere}
              onChange={(e) => onUpdateLamp({ intensity: Number(e.target.value), isOn: true })}
              className="van-slider"
            />
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-[#9c8c7c] w-16">Warmth</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={lamp.warmth}
              disabled={!canControlAtmosphere}
              onChange={(e) => onUpdateLamp({ warmth: Number(e.target.value) })}
              className="van-slider"
            />
          </div>
        </section>

        {/* Window & Rain */}
        <section className="pt-3 border-t border-[#f6f0e8]/10 flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#cbbdad] flex items-center gap-1.5">
              <CloudRain className="w-3.5 h-3.5 text-[#9ebbd4]" /> Rain & Window
            </span>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={!canControlAtmosphere}
                onClick={() => onUpdateWindow({
                  fogLevel: 0.12,
                  clearedPatches: [
                    { x: 0.3, y: 0.5, r: 0.25 },
                    { x: 0.5, y: 0.5, r: 0.28 },
                    { x: 0.7, y: 0.5, r: 0.25 },
                  ],
                })}
                className="text-[11px] text-[#cbbdad] hover:text-[#f6f0e8] cursor-pointer disabled:opacity-45"
              >
                Wipe Glass
              </button>
              <button
                type="button"
                disabled={!canControlAtmosphere}
                onClick={() => onUpdateWindow({ clearedPatches: [], fogLevel: 0.65 })}
                className="text-[11px] text-[#e8a468] hover:underline cursor-pointer disabled:opacity-45"
              >
                Refog Glass
              </button>
            </div>
          </div>
          <div className="grid grid-cols-5 gap-1 p-1 rounded-lg bg-[#120f0d]">
            {RAIN_PRESETS.map((preset) => {
              const active = rainPreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`rain-preset-${preset.id}`}
                  disabled={!canControlAtmosphere}
                  onClick={() => onChangeRainPreset(preset.id)}
                  className={`min-h-[30px] px-1 rounded-md text-[10px] font-medium cursor-pointer transition-colors disabled:opacity-45 ${
                    active ? 'bg-[#312721] text-[#f6f0e8] border border-[#d98a4e]/45' : 'text-[#9c8c7c] hover:text-[#f6f0e8]'
                  }`}
                >
                  {preset.label.replace(' Rain', '')}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-[#9c8c7c] w-16">Rain</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={windowState.rainIntensity}
              disabled={!canControlAtmosphere}
              onChange={(e) => onUpdateWindow({ rainIntensity: Number(e.target.value) })}
              className="van-slider"
            />
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-[#9c8c7c] w-16">Mist</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={windowState.fogLevel}
              disabled={!canControlAtmosphere}
              onChange={(e) => onUpdateWindow({ fogLevel: Number(e.target.value) })}
              className="van-slider"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-3">
              <span className="text-xs text-[#9c8c7c] w-16">Curtains</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={windowState.curtainOpen}
                disabled={!canControlAtmosphere}
                onChange={(e) => onUpdateWindow({ curtainOpen: Number(e.target.value) })}
                className="van-slider"
              />
            </div>
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                disabled={!canControlAtmosphere}
                onClick={() => onUpdateWindow({ curtainOpen: 0 })}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer border disabled:opacity-45 transition-colors ${
                  windowState.curtainOpen <= 0.08
                    ? 'bg-[#2c221b] border-[#d98a4e]/60 text-[#f6f0e8]'
                    : 'bg-[#211b17] border-[#f6f0e8]/10 text-[#b2a392] hover:text-[#f6f0e8]'
                }`}
              >
                Close
              </button>
              <button
                type="button"
                disabled={!canControlAtmosphere}
                onClick={() => onUpdateWindow({ curtainOpen: 1 })}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer border disabled:opacity-45 transition-colors ${
                  windowState.curtainOpen >= 0.92
                    ? 'bg-[#2c221b] border-[#d98a4e]/60 text-[#f6f0e8]'
                    : 'bg-[#211b17] border-[#f6f0e8]/10 text-[#b2a392] hover:text-[#f6f0e8]'
                }`}
              >
                Open
              </button>
            </div>
          </div>
        </section>

        {/* Table decor */}
        <section className="pt-3 border-t border-[#f6f0e8]/10 flex items-center gap-2">
          <button
            type="button"
            onClick={() => onUpdateTable({ lanternOn: !table.lanternOn })}
            className={`flex-1 min-h-[36px] rounded-lg text-xs font-medium cursor-pointer border ${
              table.lanternOn ? 'bg-[#2c221b] border-[#d98a4e]/50 text-[#f6f0e8]' : 'bg-[#211b17] border-[#f6f0e8]/8 text-[#9c8c7c]'
            }`}
          >
            Lantern {table.lanternOn ? 'On' : 'Off'}
          </button>
          <button
            type="button"
            onClick={() => onUpdateTable({ mugSteam: !table.mugSteam })}
            className={`flex-1 min-h-[36px] rounded-lg text-xs font-medium cursor-pointer border ${
              table.mugSteam ? 'bg-[#2c221b] border-[#d98a4e]/50 text-[#f6f0e8]' : 'bg-[#211b17] border-[#f6f0e8]/8 text-[#9c8c7c]'
            }`}
          >
            Coffee Steam {table.mugSteam ? 'On' : 'Off'}
          </button>
        </section>
      </div>
    </div>
  );
}
