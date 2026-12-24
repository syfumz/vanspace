import { CloudRain, Lamp, Moon, Pause, Play, Radio, Sun, Sunrise, X } from 'lucide-react';
import type { LampState, RadioState, TableState, TimeOfDay, WindowState } from '../shared/types';
import { RADIO_STATIONS } from '../shared/validation';

interface AtmospherePanelProps {
  timeOfDay: TimeOfDay;
  lamp: LampState;
  radio: RadioState;
  windowState: WindowState;
  table: TableState;
  canControlRadio: boolean;
  canControlAtmosphere: boolean;
  onClose: () => void;
  onUpdateTime: (t: TimeOfDay) => void;
  onUpdateLamp: (patch: Partial<LampState>) => void;
  onUpdateRadio: (patch: Partial<RadioState>) => void;
  onUpdateWindow: (patch: Partial<WindowState>) => void;
  onUpdateTable: (patch: Partial<TableState>) => void;
}

export function AtmospherePanel({
  timeOfDay,
  lamp,
  radio,
  windowState,
  table,
  canControlRadio,
  canControlAtmosphere,
  onClose,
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
          <div className="flex items-center gap-3">
            <span className="text-xs text-[#9c8c7c] w-16">Volume</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={radio.volume}
              onChange={(e) => onUpdateRadio({ volume: Number(e.target.value) })}
              className="van-slider"
            />
          </div>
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
            <button
              type="button"
              disabled={!canControlAtmosphere}
              onClick={() => onUpdateWindow({ clearedPatches: [], fogLevel: 0.65 })}
              className="text-[11px] text-[#e8a468] hover:underline cursor-pointer"
            >
              Refog Glass
            </button>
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
