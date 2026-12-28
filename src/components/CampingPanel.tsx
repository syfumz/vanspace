import {
  Armchair,
  DoorOpen,
  Flame,
  Lamp,
  Lightbulb,
  LogOut,
  Moon,
  Music,
  Navigation,
  Power,
  Sparkles,
  Sun,
  Sunrise,
  Sunset,
  Table2,
  Tent,
  Wind,
  X,
} from 'lucide-react';
import {
  CAMPING_LOCATIONS,
  CAMPING_TIME_OPTIONS,
  getCampingLocation,
  getCampingStatusBadge,
  type CampingLocationId,
  type CampingState,
  type CampingTimePreset,
} from '../shared/camping';

const TIME_ICONS: Record<CampingTimePreset, typeof Sun> = {
  morning: Sunrise,
  afternoon: Sun,
  sunset: Sunset,
  night: Moon,
};

interface CampingPanelProps {
  camping: CampingState;
  sideDoorOpen: boolean;
  rightWindowOpen: boolean;
  ambientLightOn: boolean;
  onSelectLocation: (id: CampingLocationId) => void;
  onSelectTime: (preset: CampingTimePreset) => void;
  onToggleExteriorLights: () => void;
  onToggleEngine: () => void;
  onToggleSideDoor: () => void;
  onToggleRightWindow: () => void;
  onToggleAmbientLight: () => void;
  onToggleChairs: () => void;
  onToggleTable: () => void;
  onToggleLantern: () => void;
  onToggleCampfire: () => void;
  onToggleRelaxOutside: () => void;
  onOpenMusic: () => void;
  onToggleRelaxMode: () => void;
  onToggleSleepMode: () => void;
  onReturnToTravel: () => void;
  onExitCamping: () => void;
  onClose: () => void;
}

export function CampingPanel({
  camping,
  sideDoorOpen,
  rightWindowOpen,
  ambientLightOn,
  onSelectLocation,
  onSelectTime,
  onToggleExteriorLights,
  onToggleEngine,
  onToggleSideDoor,
  onToggleRightWindow,
  onToggleAmbientLight,
  onToggleChairs,
  onToggleTable,
  onToggleLantern,
  onToggleCampfire,
  onToggleRelaxOutside,
  onOpenMusic,
  onToggleRelaxMode,
  onToggleSleepMode,
  onReturnToTravel,
  onExitCamping,
  onClose,
}: CampingPanelProps) {
  const loc = getCampingLocation(camping.locationId);
  const badge = getCampingStatusBadge(camping);
  const isParked = camping.active && camping.phase === 'parked';
  const isParking = camping.active && camping.phase === 'parking';
  const isDeparting = camping.active && camping.phase === 'preparing_depart';

  const currentTimeLabel =
    CAMPING_TIME_OPTIONS.find((t) => t.id === camping.timePreset)?.label ?? 'Night';

  return (
    <div
      data-testid="camping-panel"
      role="dialog"
      aria-label="Park and Camping Controls"
      className="fixed bottom-[106px] left-1/2 -translate-x-1/2 z-40 w-[min(410px,94vw)] rounded-xl bg-[#191411]/95 border border-[#f6f0e8]/14 text-[#f6f0e8] p-4 max-h-[68vh] overflow-y-auto van-scroll animate-panel-in"
    >
      {/* Header: Location Name + Status Badge + Time */}
      <div className="flex items-start justify-between gap-2 mb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Tent className="w-4 h-4 text-[#e8a468] shrink-0" />
            <h2 className="text-sm font-semibold tracking-tight truncate">
              {camping.active ? loc.label : 'Park / Camping'}
            </h2>
          </div>
          <div className="flex items-center gap-2 mt-1 text-[11px] text-[#c7b7a5]">
            <span
              data-testid="camping-status-badge"
              className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold tracking-wide ${
                badge === 'PARKED'
                  ? 'bg-[#d98a4e]/20 text-[#f0b47c] border border-[#d98a4e]/45'
                  : badge === 'PARKING' || badge === 'DEPARTING'
                    ? 'bg-[#312721] text-[#f0d3a8] border border-[#f6f0e8]/16'
                    : 'bg-[#251f1b] text-[#cbbdad] border border-[#f6f0e8]/12'
              }`}
            >
              {badge}
            </span>
            <span aria-hidden="true">·</span>
            <span>{currentTimeLabel}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close camping panel"
          className="p-1.5 -mr-1 -mt-1 text-[#b2a392] hover:text-[#f6f0e8] cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Location selector */}
      <div className="mb-3">
        <div className="text-[11px] font-medium text-[#cbbdad] mb-1.5">
          {isParked ? 'Ganti Lokasi Camping' : 'Pilih Lokasi Parkir'}
        </div>
        <div className="grid grid-cols-1 gap-1.5">
          {CAMPING_LOCATIONS.map((item) => {
            const selected = camping.active && camping.locationId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`camping-loc-${item.id}`}
                aria-pressed={selected}
                disabled={isDeparting}
                onClick={() => onSelectLocation(item.id)}
                className={`text-left px-3 py-2 rounded-lg border transition-colors cursor-pointer disabled:opacity-50 ${
                  selected
                    ? 'bg-[#d98a4e] text-[#14100e] border-[#d98a4e]'
                    : 'bg-[#251f1b] text-[#f6f0e8] border-[#f6f0e8]/10 hover:bg-[#312721]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">{item.label}</span>
                  {selected && (
                    <span className="text-[10px] font-mono uppercase tracking-wide">
                      {isParking ? 'Pulling in' : 'Parked'}
                    </span>
                  )}
                </div>
                <p
                  className={`text-[10px] mt-0.5 leading-snug ${
                    selected ? 'text-[#291e16]' : 'text-[#b2a392]'
                  }`}
                >
                  {item.description}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Day & Night Camping Time */}
      {isParked && (
        <>
          <div className="mb-3 pt-2.5 border-t border-[#f6f0e8]/10">
            <div className="text-[11px] font-medium text-[#cbbdad] mb-1.5">Suasana Waktu</div>
            <div className="grid grid-cols-4 gap-1.5">
              {CAMPING_TIME_OPTIONS.map((t) => {
                const Icon = TIME_ICONS[t.id];
                const active = camping.timePreset === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    data-testid={`camping-time-${t.id}`}
                    aria-pressed={active}
                    onClick={() => onSelectTime(t.id)}
                    className={`min-h-[38px] px-1.5 py-1.5 rounded-lg border flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#d98a4e]/25 text-[#f6f0e8] border-[#d98a4e]/65'
                        : 'bg-[#251f1b] text-[#cbbdad] border-[#f6f0e8]/10 hover:bg-[#312721]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Van Controls */}
          <div className="mb-3 pt-2.5 border-t border-[#f6f0e8]/10">
            <div className="text-[11px] font-medium text-[#cbbdad] mb-1.5">Kendaraan & Lampu</div>
            <div className="grid grid-cols-2 gap-1.5">
              <ToggleChip
                testId="camping-ext-lights-toggle"
                icon={Lightbulb}
                label="Exterior Lights"
                on={camping.exteriorLightsOn}
                onClick={onToggleExteriorLights}
              />
              <ToggleChip
                testId="camping-engine-toggle"
                icon={Power}
                label="Engine"
                on={camping.engineOn}
                onClick={onToggleEngine}
              />
              <ToggleChip
                testId="camping-door-toggle"
                icon={DoorOpen}
                label="Side Door"
                on={sideDoorOpen}
                onClick={onToggleSideDoor}
              />
              <ToggleChip
                testId="camping-window-toggle"
                icon={Wind}
                label="Side Window"
                on={rightWindowOpen}
                onClick={onToggleRightWindow}
              />
              <ToggleChip
                testId="camping-ambient-toggle"
                icon={Sparkles}
                label="Ambient Light"
                on={ambientLightOn}
                onClick={onToggleAmbientLight}
              />
              <ToggleChip
                testId="camping-relax-outside-toggle"
                icon={Tent}
                label="Santai Luar"
                on={camping.relaxingOutside}
                onClick={onToggleRelaxOutside}
              />
            </div>
          </div>

          {/* Outdoor Camping Activities */}
          <div className="mb-3 pt-2.5 border-t border-[#f6f0e8]/10">
            <div className="text-[11px] font-medium text-[#cbbdad] mb-1.5">Aktivitas Camping</div>
            <div className="grid grid-cols-2 gap-1.5">
              <ToggleChip
                testId="camping-chairs-toggle"
                icon={Armchair}
                label="Kursi Lipat"
                on={camping.campingChairsOpen}
                onClick={onToggleChairs}
              />
              <ToggleChip
                testId="camping-table-toggle"
                icon={Table2}
                label="Meja Camping"
                on={camping.campingTableOpen}
                onClick={onToggleTable}
              />
              <ToggleChip
                testId="camping-lantern-toggle"
                icon={Lamp}
                label="Lampu Camping"
                on={camping.campingLanternOn}
                onClick={onToggleLantern}
              />
              <ToggleChip
                testId="camping-fire-toggle"
                icon={Flame}
                label="Api Unggun"
                on={camping.campfireOn}
                onClick={onToggleCampfire}
              />
            </div>
          </div>

          {/* Shortcuts to existing Music / Relax / Sleep systems */}
          <div className="mb-3 pt-2.5 border-t border-[#f6f0e8]/10">
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={onOpenMusic}
                className="min-h-[34px] px-2 rounded-lg bg-[#251f1b] border border-[#f6f0e8]/10 text-[11px] text-[#e7ddd0] hover:bg-[#312721] flex items-center justify-center gap-1 cursor-pointer"
              >
                <Music className="w-3.5 h-3.5" />
                <span>YouTube</span>
              </button>
              <button
                type="button"
                onClick={onToggleRelaxMode}
                className="min-h-[34px] px-2 rounded-lg bg-[#251f1b] border border-[#f6f0e8]/10 text-[11px] text-[#e7ddd0] hover:bg-[#312721] flex items-center justify-center gap-1 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Relax</span>
              </button>
              <button
                type="button"
                onClick={onToggleSleepMode}
                className="min-h-[34px] px-2 rounded-lg bg-[#251f1b] border border-[#f6f0e8]/10 text-[11px] text-[#e7ddd0] hover:bg-[#312721] flex items-center justify-center gap-1 cursor-pointer"
              >
                <Moon className="w-3.5 h-3.5" />
                <span>Sleep</span>
              </button>
            </div>
          </div>
        </>
      )}

      {/* Footer Actions */}
      {camping.active && (
        <div className="pt-2.5 border-t border-[#f6f0e8]/10 flex items-center gap-2">
          <button
            type="button"
            data-testid="camping-return-travel-btn"
            disabled={isDeparting}
            onClick={onReturnToTravel}
            className="flex-1 min-h-[38px] px-3 rounded-lg bg-[#d98a4e] text-[#14100e] hover:bg-[#e8a468] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <Navigation className="w-3.5 h-3.5" />
            <span>{isDeparting ? 'Persiapan Berangkat...' : 'Return to Travel'}</span>
          </button>
          <button
            type="button"
            data-testid="camping-exit-btn"
            onClick={onExitCamping}
            className="min-h-[38px] px-3 rounded-lg bg-[#2a221d] border border-[#f6f0e8]/14 text-[#e7ddd0] hover:bg-[#362c26] text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Exit</span>
          </button>
        </div>
      )}
    </div>
  );
}

function ToggleChip({
  testId,
  icon: Icon,
  label,
  on,
  onClick,
}: {
  testId: string;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  on: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-pressed={on}
      onClick={onClick}
      className={`min-h-[36px] px-2.5 rounded-lg border flex items-center justify-between gap-1.5 text-[11px] font-medium cursor-pointer transition-colors ${
        on
          ? 'bg-[#d98a4e]/22 text-[#f6f0e8] border-[#d98a4e]/60'
          : 'bg-[#251f1b] text-[#cbbdad] border-[#f6f0e8]/10 hover:bg-[#312721]'
      }`}
    >
      <span className="flex items-center gap-1.5 truncate">
        <Icon className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate">{label}</span>
      </span>
      <span className="text-[10px] font-mono opacity-80 shrink-0">{on ? 'ON' : 'OFF'}</span>
    </button>
  );
}
