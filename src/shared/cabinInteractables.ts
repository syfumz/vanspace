import type { InteractiveTarget, LampState, RadioState, TableState, TVState } from './types';

export interface CabinInteractState {
  sideDoorOpen: boolean;
  leftWindowOpen: boolean;
  rightWindowOpen: boolean;
  cabWindowOpen: boolean;
  acOn: boolean;
  tvPowerOn: boolean;
  fridgeOpen: boolean;
  consoleDoorsOpen: boolean;
  overheadDoorsOpen: [boolean, boolean, boolean];
  sofaDrawersOpen: [boolean, boolean, boolean];
  gloveboxOpen: boolean;
  cupPlaced: boolean;
}

export const DEFAULT_CABIN_STATE: CabinInteractState = {
  sideDoorOpen: false,
  leftWindowOpen: false,
  rightWindowOpen: false,
  cabWindowOpen: false,
  acOn: false,
  tvPowerOn: true,
  fridgeOpen: false,
  consoleDoorsOpen: false,
  overheadDoorsOpen: [false, false, false],
  sofaDrawersOpen: [false, false, false],
  gloveboxOpen: false,
  cupPlaced: false,
};

/**
 * Physical motion clearances (radians / meters) verified against camper van interior geometry:
 * - Side door pivots at (0.66, 0, 1.24) and swings OUTWARD (+Z) via negative Y rotation so it clears seats/table/console.
 * - Overhead cabinet doors hinge at their top edge and flip UPWARD (+Y) and outward (+Z).
 * - Sofa base drawers slide forward (+Z); center drawer stops at 0.16m to clear the table pedestal base (radius 0.24m).
 * - Mini-fridge door hinges on its right edge (X = +0.72, Z = 0.82) and opens outward (-Z) into the aisle.
 * - Roll-down side windows descend into the lower door/wall pocket (never below floor Y = 0).
 */
export const CABIN_LIMITS = {
  sideDoorOpenRad: -1.18,
  leftWindowSlideX: -1.16,
  rightWindowDropY: -0.74,
  cabWindowDropY: -0.74,
  overheadOpenRad: -1.28,
  sofaDrawerSideSlideZ: 0.25,
  sofaDrawerCenterSlideZ: 0.13,
  gloveboxOpenRad: 0.92,
  consoleDoorOpenRad: 1.15,
  fridgeOpenRad: -1.42,
  fridgeInteriorLightIntensity: 1.65,
} as const;

export interface CabinActionDescriptor {
  id: string;
  label: string;
  primary?: boolean;
}

export interface RoomContextSnapshot {
  lamp: Pick<LampState, 'isOn'>;
  radio: Pick<RadioState, 'isPlaying'>;
  table: Pick<TableState, 'lanternOn' | 'mugSteam'>;
  tv: Pick<TVState, 'mode' | 'videoId' | 'isPlaying'>;
  isSeated: boolean;
}

export interface InteractablePromptInfo {
  target: InteractiveTarget;
  title: string;
  status: string;
  actions: CabinActionDescriptor[];
}

export type CabinSfxEvent =
  | 'doorOpen'
  | 'doorClose'
  | 'windowOpen'
  | 'windowClose'
  | 'drawerOpen'
  | 'drawerClose'
  | 'fridgeOpen'
  | 'fridgeClose'
  | 'acOn'
  | 'acOff'
  | 'switch'
  | 'cup'
  | 'mug'
  | 'sit'
  | 'wipe'
  | 'soft';

export function cloneCabinState(s: CabinInteractState): CabinInteractState {
  return {
    ...s,
    overheadDoorsOpen: [s.overheadDoorsOpen[0], s.overheadDoorsOpen[1], s.overheadDoorsOpen[2]],
    sofaDrawersOpen: [s.sofaDrawersOpen[0], s.sofaDrawersOpen[1], s.sofaDrawersOpen[2]],
  };
}

export function normalizeCabinState(raw: unknown): CabinInteractState {
  const src = raw && typeof raw === 'object' ? (raw as Partial<CabinInteractState>) : {};
  const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
  const tuple3 = (v: unknown, fallback: [boolean, boolean, boolean]): [boolean, boolean, boolean] => {
    if (!Array.isArray(v) || v.length < 3) return [...fallback] as [boolean, boolean, boolean];
    return [bool(v[0], fallback[0]), bool(v[1], fallback[1]), bool(v[2], fallback[2])];
  };
  return {
    sideDoorOpen: bool(src.sideDoorOpen, DEFAULT_CABIN_STATE.sideDoorOpen),
    leftWindowOpen: bool(src.leftWindowOpen, DEFAULT_CABIN_STATE.leftWindowOpen),
    rightWindowOpen: bool(src.rightWindowOpen, DEFAULT_CABIN_STATE.rightWindowOpen),
    cabWindowOpen: bool(src.cabWindowOpen, DEFAULT_CABIN_STATE.cabWindowOpen),
    acOn: bool(src.acOn, DEFAULT_CABIN_STATE.acOn),
    tvPowerOn: bool(src.tvPowerOn, DEFAULT_CABIN_STATE.tvPowerOn),
    fridgeOpen: bool(src.fridgeOpen, DEFAULT_CABIN_STATE.fridgeOpen),
    consoleDoorsOpen: bool(src.consoleDoorsOpen, DEFAULT_CABIN_STATE.consoleDoorsOpen),
    overheadDoorsOpen: tuple3(src.overheadDoorsOpen, DEFAULT_CABIN_STATE.overheadDoorsOpen),
    sofaDrawersOpen: tuple3(src.sofaDrawersOpen, DEFAULT_CABIN_STATE.sofaDrawersOpen),
    gloveboxOpen: bool(src.gloveboxOpen, DEFAULT_CABIN_STATE.gloveboxOpen),
    cupPlaced: bool(src.cupPlaced, DEFAULT_CABIN_STATE.cupPlaced),
  };
}

export function toggleCabinTarget(
  prev: CabinInteractState,
  target: InteractiveTarget,
): { next: CabinInteractState; changed: boolean; sfx: CabinSfxEvent | null } {
  const next = cloneCabinState(prev);

  switch (target) {
    case 'sideDoor':
      next.sideDoorOpen = !prev.sideDoorOpen;
      return { next, changed: true, sfx: next.sideDoorOpen ? 'doorOpen' : 'doorClose' };
    case 'leftWindow':
      next.leftWindowOpen = !prev.leftWindowOpen;
      return { next, changed: true, sfx: next.leftWindowOpen ? 'windowOpen' : 'windowClose' };
    case 'rightWindow':
      next.rightWindowOpen = !prev.rightWindowOpen;
      return { next, changed: true, sfx: next.rightWindowOpen ? 'windowOpen' : 'windowClose' };
    case 'cabWindow':
      next.cabWindowOpen = !prev.cabWindowOpen;
      return { next, changed: true, sfx: next.cabWindowOpen ? 'windowOpen' : 'windowClose' };
    case 'ac':
      next.acOn = !prev.acOn;
      return { next, changed: true, sfx: next.acOn ? 'acOn' : 'acOff' };
    case 'tv':
      next.tvPowerOn = !prev.tvPowerOn;
      return { next, changed: true, sfx: 'switch' };
    case 'fridge':
      next.fridgeOpen = !prev.fridgeOpen;
      return { next, changed: true, sfx: next.fridgeOpen ? 'fridgeOpen' : 'fridgeClose' };
    case 'consoleDoor':
      next.consoleDoorsOpen = !prev.consoleDoorsOpen;
      return { next, changed: true, sfx: next.consoleDoorsOpen ? 'doorOpen' : 'doorClose' };
    case 'overheadCab0':
      next.overheadDoorsOpen[0] = !prev.overheadDoorsOpen[0];
      return { next, changed: true, sfx: next.overheadDoorsOpen[0] ? 'drawerOpen' : 'drawerClose' };
    case 'overheadCab1':
      next.overheadDoorsOpen[1] = !prev.overheadDoorsOpen[1];
      return { next, changed: true, sfx: next.overheadDoorsOpen[1] ? 'drawerOpen' : 'drawerClose' };
    case 'overheadCab2':
      next.overheadDoorsOpen[2] = !prev.overheadDoorsOpen[2];
      return { next, changed: true, sfx: next.overheadDoorsOpen[2] ? 'drawerOpen' : 'drawerClose' };
    case 'sofaDrawer0':
      next.sofaDrawersOpen[0] = !prev.sofaDrawersOpen[0];
      return { next, changed: true, sfx: next.sofaDrawersOpen[0] ? 'drawerOpen' : 'drawerClose' };
    case 'sofaDrawer1':
      next.sofaDrawersOpen[1] = !prev.sofaDrawersOpen[1];
      return { next, changed: true, sfx: next.sofaDrawersOpen[1] ? 'drawerOpen' : 'drawerClose' };
    case 'sofaDrawer2':
      next.sofaDrawersOpen[2] = !prev.sofaDrawersOpen[2];
      return { next, changed: true, sfx: next.sofaDrawersOpen[2] ? 'drawerOpen' : 'drawerClose' };
    case 'glovebox':
      next.gloveboxOpen = !prev.gloveboxOpen;
      return { next, changed: true, sfx: next.gloveboxOpen ? 'drawerOpen' : 'drawerClose' };
    case 'cupHolder':
      next.cupPlaced = !prev.cupPlaced;
      return { next, changed: true, sfx: 'cup' };
    default:
      return { next: prev, changed: false, sfx: null };
  }
}

export function getInteractablePrompt(
  target: InteractiveTarget,
  cabin: CabinInteractState,
  room: RoomContextSnapshot,
): InteractablePromptInfo {
  switch (target) {
    case 'sideDoor':
      return {
        target,
        title: 'Pintu Samping',
        status: cabin.sideDoorOpen ? 'Terbuka' : 'Tertutup',
        actions: [{ id: 'toggle', label: cabin.sideDoorOpen ? 'Tutup' : 'Buka', primary: true }],
      };
    case 'leftWindow':
      return {
        target,
        title: 'Jendela Geser Kiri',
        status: cabin.leftWindowOpen ? 'Terbuka' : 'Tertutup',
        actions: [{ id: 'toggle', label: cabin.leftWindowOpen ? 'Tutup' : 'Buka', primary: true }],
      };
    case 'window':
      return {
        target,
        title: 'Jendela Kiri',
        status: cabin.leftWindowOpen ? 'Terbuka · Geser untuk lap' : 'Tertutup · Geser untuk lap',
        actions: [
          { id: 'slideWindow', label: cabin.leftWindowOpen ? 'Tutup Jendela' : 'Buka Jendela', primary: true },
          { id: 'wipe', label: 'Lap Kabut' },
        ],
      };
    case 'rightWindow':
      return {
        target,
        title: 'Jendela Kanan',
        status: cabin.rightWindowOpen ? 'Terbuka' : 'Tertutup',
        actions: [{ id: 'toggle', label: cabin.rightWindowOpen ? 'Tutup' : 'Buka', primary: true }],
      };
    case 'cabWindow':
      return {
        target,
        title: 'Jendela Kabin Kiri',
        status: cabin.cabWindowOpen ? 'Terbuka' : 'Tertutup',
        actions: [{ id: 'toggle', label: cabin.cabWindowOpen ? 'Tutup' : 'Buka', primary: true }],
      };
    case 'lamp':
      return {
        target,
        title: 'Lampu Interior',
        status: room.lamp.isOn ? 'Menyala' : 'Mati',
        actions: [
          { id: 'toggle', label: room.lamp.isOn ? 'Matikan' : 'Nyalakan', primary: true },
          { id: 'openAtmosphere', label: 'Atur' },
        ],
      };
    case 'tv':
      return {
        target,
        title: 'TV',
        status: cabin.tvPowerOn
          ? room.tv.mode === 'youtube' && room.tv.videoId
            ? 'Menyala · YouTube'
            : 'Menyala · Siaga'
          : 'Mati',
        actions: [
          { id: 'toggle', label: cabin.tvPowerOn ? 'Matikan' : 'Nyalakan', primary: true },
          { id: 'openMedia', label: 'Media' },
        ],
      };
    case 'ac':
      return {
        target,
        title: 'AC Kabin',
        status: cabin.acOn ? 'Menyala · Sejuk' : 'Mati',
        actions: [{ id: 'toggle', label: cabin.acOn ? 'Matikan' : 'Nyalakan', primary: true }],
      };
    case 'fridge':
      return {
        target,
        title: 'Kulkas',
        status: cabin.fridgeOpen ? 'Terbuka · Lampu Hidup' : 'Tertutup',
        actions: [{ id: 'toggle', label: cabin.fridgeOpen ? 'Tutup' : 'Buka', primary: true }],
      };
    case 'consoleDoor':
      return {
        target,
        title: 'Lemari Konsol',
        status: cabin.consoleDoorsOpen ? 'Terbuka' : 'Tertutup',
        actions: [{ id: 'toggle', label: cabin.consoleDoorsOpen ? 'Tutup' : 'Buka', primary: true }],
      };
    case 'overheadCab0':
    case 'overheadCab1':
    case 'overheadCab2': {
      const idx = target === 'overheadCab0' ? 0 : target === 'overheadCab1' ? 1 : 2;
      const open = cabin.overheadDoorsOpen[idx];
      return {
        target,
        title: `Kabinet Atas ${idx + 1}`,
        status: open ? 'Terbuka' : 'Tertutup',
        actions: [{ id: 'toggle', label: open ? 'Tutup' : 'Buka', primary: true }],
      };
    }
    case 'sofaDrawer0':
    case 'sofaDrawer1':
    case 'sofaDrawer2': {
      const idx = target === 'sofaDrawer0' ? 0 : target === 'sofaDrawer1' ? 1 : 2;
      const open = cabin.sofaDrawersOpen[idx];
      return {
        target,
        title: `Laci Sofa ${idx + 1}`,
        status: open ? 'Terbuka' : 'Tertutup',
        actions: [{ id: 'toggle', label: open ? 'Tutup' : 'Buka', primary: true }],
      };
    }
    case 'glovebox':
      return {
        target,
        title: 'Laci Dashboard',
        status: cabin.gloveboxOpen ? 'Terbuka' : 'Tertutup',
        actions: [{ id: 'toggle', label: cabin.gloveboxOpen ? 'Tutup' : 'Buka', primary: true }],
      };
    case 'cupHolder':
      return {
        target,
        title: 'Cup Holder',
        status: cabin.cupPlaced ? 'Cangkir Terpasang' : 'Kosong',
        actions: [{ id: 'toggle', label: cabin.cupPlaced ? 'Angkat Cangkir' : 'Taruh Cangkir', primary: true }],
      };
    case 'controlPanel':
      return {
        target,
        title: 'Panel Kontrol',
        status: `Lampu ${room.lamp.isOn ? 'On' : 'Off'} · AC ${cabin.acOn ? 'On' : 'Off'}`,
        actions: [
          { id: 'toggleLamp', label: room.lamp.isOn ? 'Lampu Off' : 'Lampu On', primary: true },
          { id: 'toggleAc', label: cabin.acOn ? 'AC Off' : 'AC On' },
          { id: 'openAtmosphere', label: 'Suasana' },
        ],
      };
    case 'radio':
      return {
        target,
        title: 'Radio',
        status: room.radio.isPlaying ? 'Memutar' : 'Berhenti',
        actions: [
          { id: 'toggle', label: room.radio.isPlaying ? 'Hentikan' : 'Putar', primary: true },
          { id: 'openAtmosphere', label: 'Stasiun' },
        ],
      };
    case 'table':
      return {
        target,
        title: 'Meja & Lentera',
        status: room.table.lanternOn ? 'Lentera Menyala' : 'Lentera Mati',
        actions: [{ id: 'toggle', label: room.table.lanternOn ? 'Matikan' : 'Nyalakan', primary: true }],
      };
    case 'sofa':
      return {
        target,
        title: 'Sofa',
        status: room.isSeated ? 'Sedang Duduk' : 'Kosong',
        actions: [{ id: 'toggle', label: room.isSeated ? 'Berdiri' : 'Duduk', primary: true }],
      };
    case 'passengerSeat':
      return {
        target,
        title: 'Kursi Penumpang',
        status: 'Siap',
        actions: [{ id: 'toggle', label: 'Duduk', primary: true }],
      };
    case 'driverSeat':
      return {
        target,
        title: 'Kursi Pengemudi',
        status: 'Siap',
        actions: [{ id: 'toggle', label: 'Duduk', primary: true }],
      };
  }
}

export function getShortInteractLabel(target: InteractiveTarget): string {
  switch (target) {
    case 'sideDoor': return 'Pintu Samping';
    case 'leftWindow': return 'Jendela Geser Kiri';
    case 'window': return 'Jendela Kiri';
    case 'rightWindow': return 'Jendela Kanan';
    case 'cabWindow': return 'Jendela Kabin';
    case 'lamp': return 'Lampu Interior';
    case 'tv': return 'TV';
    case 'ac': return 'AC Kabin';
    case 'fridge': return 'Kulkas';
    case 'consoleDoor': return 'Lemari Konsol';
    case 'overheadCab0': return 'Kabinet Atas 1';
    case 'overheadCab1': return 'Kabinet Atas 2';
    case 'overheadCab2': return 'Kabinet Atas 3';
    case 'sofaDrawer0': return 'Laci Sofa 1';
    case 'sofaDrawer1': return 'Laci Sofa 2';
    case 'sofaDrawer2': return 'Laci Sofa 3';
    case 'glovebox': return 'Laci Dashboard';
    case 'cupHolder': return 'Cup Holder';
    case 'controlPanel': return 'Panel Kontrol';
    case 'radio': return 'Radio';
    case 'table': return 'Meja & Lentera';
    case 'sofa': return 'Sofa';
    case 'passengerSeat': return 'Kursi Penumpang';
    case 'driverSeat': return 'Kursi Pengemudi';
  }
}
