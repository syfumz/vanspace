import type { EnvironmentPreset, LampState, TableState } from './types';

export type RestModeKind = 'off' | 'sleep' | 'relax';

export type RelaxSoundscape = 'rain' | 'forest' | 'ocean' | 'night' | 'wind';

export interface RelaxSoundscapeOption {
  id: RelaxSoundscape;
  label: string;
  shortLabel: string;
  description: string;
}

export const RELAX_SOUNDSCAPES: RelaxSoundscapeOption[] = [
  { id: 'rain', label: 'Rain Sounds', shortLabel: 'Rain', description: 'Soft steady rain patter on camper roof' },
  { id: 'forest', label: 'Forest Sounds', shortLabel: 'Forest', description: 'Gentle canopy breeze & distant woodland ambience' },
  { id: 'ocean', label: 'Ocean Waves', shortLabel: 'Ocean', description: 'Slow rolling shoreline waves' },
  { id: 'night', label: 'Night Ambience', shortLabel: 'Night', description: 'Quiet late-night crickets & soft warm hum' },
  { id: 'wind', label: 'Wind Sounds', shortLabel: 'Wind', description: 'Calm sweeping mountain & meadow wind' },
];

export interface RestSnapshot {
  lamp: LampState;
  table: TableState;
  curtainOpen: number;
  tvPowerOn: boolean;
}

export interface RestModeState {
  mode: RestModeKind;
  ambientLightOn: boolean;
  relaxSoundsOn: boolean;
  relaxSoundscape: RelaxSoundscape;
  relaxVolume: number; // 0..1
  savedSnapshot: RestSnapshot | null;
}

export interface RestLightingTargets {
  active: boolean;
  pendantMul: number; // Multiplier applied to pendant lamp intensity
  sconceMul: number; // Multiplier applied to wall reading sconce intensity
  ambientLedInt: number; // 0..1 strength of warm cove LED strips
  warmShift: number; // 0..1 shift toward soft amber glow
  exteriorDim: number; // 0..1 gentle softening of exterior key light (never mutates user timeOfDay)
  forceFairyOn: boolean;
  sleepVeilOpacity: number; // 0..0.32 subtle edge vignette overlay in Sleep Mode
}

export function createInitialRestModeState(): RestModeState {
  return {
    mode: 'off',
    ambientLightOn: true,
    relaxSoundsOn: false,
    relaxSoundscape: 'rain',
    relaxVolume: 0.48,
    savedSnapshot: null,
  };
}

export function getDefaultSoundscapeForEnvironment(
  env: EnvironmentPreset,
  rainIntensity: number,
): RelaxSoundscape {
  if (rainIntensity >= 0.2) return 'rain';
  switch (env) {
    case 'forest':
      return 'forest';
    case 'lakeside':
      return 'ocean';
    case 'mountain':
      return 'wind';
    case 'countryside':
    case 'city':
    default:
      return 'night';
  }
}

export function clampRelaxVolume(v: unknown, fallback = 0.48): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(0, Math.min(1, Math.round(v * 100) / 100));
}

export function enterSleepMode(
  prev: RestModeState,
  snapshot: RestSnapshot,
  env: EnvironmentPreset,
  rainIntensity: number,
): RestModeState {
  const savedSnapshot = prev.mode === 'off' ? snapshot : prev.savedSnapshot ?? snapshot;
  const autoTrack = getDefaultSoundscapeForEnvironment(env, rainIntensity);
  return {
    ...prev,
    mode: 'sleep',
    ambientLightOn: true,
    relaxSoundsOn: prev.mode === 'sleep' ? prev.relaxSoundsOn : true,
    relaxSoundscape: prev.mode === 'off' ? autoTrack : prev.relaxSoundscape,
    savedSnapshot,
  };
}

export function enterRelaxMode(
  prev: RestModeState,
  snapshot: RestSnapshot,
  env: EnvironmentPreset,
  rainIntensity: number,
): RestModeState {
  const savedSnapshot = prev.mode === 'off' ? snapshot : prev.savedSnapshot ?? snapshot;
  const autoTrack = getDefaultSoundscapeForEnvironment(env, rainIntensity);
  return {
    ...prev,
    mode: 'relax',
    ambientLightOn: true,
    relaxSoundsOn: prev.mode === 'relax' ? prev.relaxSoundsOn : true,
    relaxSoundscape: prev.mode === 'off' ? autoTrack : prev.relaxSoundscape,
    savedSnapshot,
  };
}

export function exitRestMode(prev: RestModeState): {
  nextState: RestModeState;
  restoreSnapshot: RestSnapshot | null;
} {
  return {
    nextState: {
      ...prev,
      mode: 'off',
      relaxSoundsOn: false,
      savedSnapshot: null,
    },
    restoreSnapshot: prev.savedSnapshot,
  };
}

export function computeRestLightingTargets(state: RestModeState): RestLightingTargets {
  if (state.mode === 'sleep') {
    return {
      active: true,
      pendantMul: 0.12,
      sconceMul: 0.42,
      ambientLedInt: state.ambientLightOn ? 0.52 : 0,
      warmShift: 0.92,
      exteriorDim: 0.42,
      forceFairyOn: state.ambientLightOn,
      sleepVeilOpacity: 0.28,
    };
  }
  if (state.mode === 'relax') {
    return {
      active: true,
      pendantMul: 0.62,
      sconceMul: 0.86,
      ambientLedInt: state.ambientLightOn ? 0.95 : 0,
      warmShift: 0.58,
      exteriorDim: 0.78,
      forceFairyOn: state.ambientLightOn,
      sleepVeilOpacity: 0,
    };
  }
  return {
    active: false,
    pendantMul: 1,
    sconceMul: 1,
    ambientLedInt: 0,
    warmShift: 0,
    exteriorDim: 1,
    forceFairyOn: false,
    sleepVeilOpacity: 0,
  };
}
