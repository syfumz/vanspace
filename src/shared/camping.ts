import type { EnvironmentPreset, TimeOfDay } from './types';

export type CampingLocationId = 'mountain' | 'lakeside' | 'forest' | 'countryside' | 'rest_area';

export type CampingPhase = 'driving' | 'parking' | 'parked' | 'preparing_depart';

export type CampingTimePreset = 'morning' | 'afternoon' | 'sunset' | 'night';

export type CampingAudioTrack = 'mountain_wind' | 'lake_water' | 'forest_birds' | 'country_nature';

export interface CampingLocationDef {
  id: CampingLocationId;
  label: string;
  shortLabel: string;
  description: string;
  environmentPreset: EnvironmentPreset;
  audioTrack: CampingAudioTrack;
  defaultTimePreset: CampingTimePreset;
  hasShelter: boolean;
}

export const CAMPING_LOCATIONS: CampingLocationDef[] = [
  {
    id: 'mountain',
    label: 'Mountain Campsite',
    shortLabel: 'Mountain',
    description: 'Pegunungan berkabut tipis, pinus alami & pemandangan senja',
    environmentPreset: 'mountain',
    audioTrack: 'mountain_wind',
    defaultTimePreset: 'sunset',
    hasShelter: false,
  },
  {
    id: 'lakeside',
    label: 'Lakeside Campsite',
    shortLabel: 'Lakeside',
    description: 'Tepi danau tenang dengan riak air reflektif & pepohonan',
    environmentPreset: 'lakeside',
    audioTrack: 'lake_water',
    defaultTimePreset: 'afternoon',
    hasShelter: false,
  },
  {
    id: 'forest',
    label: 'Forest Campsite',
    shortLabel: 'Forest',
    description: 'Pepohonan tinggi, sinar matahari menembus kanopi & udara sejuk',
    environmentPreset: 'forest',
    audioTrack: 'forest_birds',
    defaultTimePreset: 'morning',
    hasShelter: false,
  },
  {
    id: 'countryside',
    label: 'Countryside Campsite',
    shortLabel: 'Countryside',
    description: 'Hamparan padang rumput luas, pepohonan & suasana pedesaan',
    environmentPreset: 'countryside',
    audioTrack: 'country_nature',
    defaultTimePreset: 'sunset',
    hasShelter: false,
  },
  {
    id: 'rest_area',
    label: 'Scenic Rest Area',
    shortLabel: 'Rest Area',
    description: 'Area parkir tertata dengan gazebo istirahat & lampu taman',
    environmentPreset: 'mountain',
    audioTrack: 'mountain_wind',
    defaultTimePreset: 'night',
    hasShelter: true,
  },
];

export interface CampingTimeOption {
  id: CampingTimePreset;
  label: string;
  roomTimeOfDay: TimeOfDay;
}

export const CAMPING_TIME_OPTIONS: CampingTimeOption[] = [
  { id: 'morning', label: 'Morning', roomTimeOfDay: 'day' },
  { id: 'afternoon', label: 'Afternoon', roomTimeOfDay: 'day' },
  { id: 'sunset', label: 'Sunset', roomTimeOfDay: 'evening' },
  { id: 'night', label: 'Night', roomTimeOfDay: 'night' },
];

export interface CampingState {
  active: boolean;
  phase: CampingPhase;
  locationId: CampingLocationId;
  timePreset: CampingTimePreset;
  exteriorLightsOn: boolean;
  engineOn: boolean;
  campingChairsOpen: boolean;
  campingTableOpen: boolean;
  campingLanternOn: boolean;
  campfireOn: boolean;
  relaxingOutside: boolean;
  savedTimeOfDay: TimeOfDay | null;
}

export function getCampingLocation(id: CampingLocationId): CampingLocationDef {
  return CAMPING_LOCATIONS.find((l) => l.id === id) ?? CAMPING_LOCATIONS[0];
}

export function campingTimeToRoomTime(preset: CampingTimePreset): TimeOfDay {
  return CAMPING_TIME_OPTIONS.find((t) => t.id === preset)?.roomTimeOfDay ?? 'night';
}

export function roomTimeToCampingTime(timeOfDay: TimeOfDay): CampingTimePreset {
  if (timeOfDay === 'day') return 'afternoon';
  if (timeOfDay === 'evening') return 'sunset';
  return 'night';
}

export function createInitialCampingState(): CampingState {
  return {
    active: false,
    phase: 'driving',
    locationId: 'mountain',
    timePreset: 'night',
    exteriorLightsOn: false,
    engineOn: true,
    campingChairsOpen: false,
    campingTableOpen: false,
    campingLanternOn: false,
    campfireOn: false,
    relaxingOutside: false,
    savedTimeOfDay: null,
  };
}

export function beginParking(
  prev: CampingState,
  locationId: CampingLocationId,
  currentTimeOfDay: TimeOfDay,
): CampingState {
  const loc = getCampingLocation(locationId);
  const nextTime = prev.active ? prev.timePreset : loc.defaultTimePreset;
  return {
    ...prev,
    active: true,
    phase: 'parking',
    locationId,
    timePreset: nextTime,
    engineOn: true,
    savedTimeOfDay: prev.savedTimeOfDay ?? currentTimeOfDay,
  };
}

export function finishParking(prev: CampingState): CampingState {
  const autoLights = prev.timePreset === 'sunset' || prev.timePreset === 'night';
  return {
    ...prev,
    active: true,
    phase: 'parked',
    engineOn: false,
    exteriorLightsOn: prev.exteriorLightsOn || autoLights,
    campingChairsOpen: true,
    campingTableOpen: true,
    campingLanternOn: autoLights,
  };
}

export function beginReturnToTravel(prev: CampingState): CampingState {
  return {
    ...prev,
    phase: 'preparing_depart',
    campingChairsOpen: false,
    campingTableOpen: false,
    campingLanternOn: false,
    campfireOn: false,
    relaxingOutside: false,
    engineOn: true,
  };
}

export function finishReturnToTravel(prev: CampingState): CampingState {
  return {
    ...prev,
    active: false,
    phase: 'driving',
    exteriorLightsOn: false,
    engineOn: true,
    campingChairsOpen: false,
    campingTableOpen: false,
    campingLanternOn: false,
    campfireOn: false,
    relaxingOutside: false,
    savedTimeOfDay: null,
  };
}

export function exitCampingMode(prev: CampingState): CampingState {
  return {
    ...prev,
    active: false,
    phase: 'driving',
    exteriorLightsOn: false,
    engineOn: true,
    campingChairsOpen: false,
    campingTableOpen: false,
    campingLanternOn: false,
    campfireOn: false,
    relaxingOutside: false,
    savedTimeOfDay: null,
  };
}

export function getCampingStatusBadge(state: CampingState): 'DRIVING' | 'PARKING' | 'PARKED' | 'DEPARTING' {
  if (!state.active || state.phase === 'driving') return 'DRIVING';
  if (state.phase === 'parking') return 'PARKING';
  if (state.phase === 'preparing_depart') return 'DEPARTING';
  return 'PARKED';
}

export function getCampingActivityLabel(state: CampingState): string {
  if (!state.active || state.phase === 'driving') return 'Dalam Perjalanan';
  const loc = getCampingLocation(state.locationId);
  if (state.phase === 'parking') return `Memarkir di ${loc.label}...`;
  if (state.phase === 'preparing_depart') return 'Persiapan keberangkatan...';
  if (state.relaxingOutside) return `Bersantai di area ${loc.shortLabel}`;
  if (state.campfireOn) return `Api unggun menyala · ${loc.shortLabel}`;
  return `Terparkir di ${loc.label}`;
}

export interface CampingTimeLightingBias {
  skyTintHex: number;
  skyTintStrength: number;
  horizonTintHex: number;
  horizonTintStrength: number;
  keyColorHex: number;
  keyMul: number;
  hemiMul: number;
  fogMul: number;
  showStars: boolean;
}

export function getCampingTimeLightingBias(preset: CampingTimePreset): CampingTimeLightingBias {
  switch (preset) {
    case 'morning':
      return {
        skyTintHex: 0x9ec0d8,
        skyTintStrength: 0.35,
        horizonTintHex: 0xf4cfb0,
        horizonTintStrength: 0.42,
        keyColorHex: 0xffe0be,
        keyMul: 0.88,
        hemiMul: 0.96,
        fogMul: 1.28,
        showStars: false,
      };
    case 'afternoon':
      return {
        skyTintHex: 0x6ea6d4,
        skyTintStrength: 0.25,
        horizonTintHex: 0xd8e5ef,
        horizonTintStrength: 0.2,
        keyColorHex: 0xfff4df,
        keyMul: 1.08,
        hemiMul: 1.05,
        fogMul: 0.82,
        showStars: false,
      };
    case 'sunset':
      return {
        skyTintHex: 0x4b3556,
        skyTintStrength: 0.38,
        horizonTintHex: 0xf08c4e,
        horizonTintStrength: 0.56,
        keyColorHex: 0xffa463,
        keyMul: 0.92,
        hemiMul: 0.82,
        fogMul: 1.05,
        showStars: false,
      };
    case 'night':
    default:
      return {
        skyTintHex: 0x0b1326,
        skyTintStrength: 0.42,
        horizonTintHex: 0x1e2c48,
        horizonTintStrength: 0.28,
        keyColorHex: 0x8db2e0,
        keyMul: 0.65,
        hemiMul: 0.72,
        fogMul: 0.95,
        showStars: true,
      };
  }
}
