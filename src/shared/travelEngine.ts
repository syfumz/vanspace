import type { EnvironmentPreset } from './types';

export type TravelPhase = 'idle' | 'departing' | 'cruising' | 'approaching' | 'arrived';

export interface TravelState {
  phase: TravelPhase;
  origin: EnvironmentPreset;
  destination: EnvironmentPreset;
  /** Biome currently rendered in the 3D scene (swaps smoothly inside horizon mist mid-trip). */
  activeBiome: EnvironmentPreset;
  /** Elapsed time inside the current trip in seconds. */
  elapsedSec: number;
  /** Total active driving duration in seconds (excluding arrived dwell). */
  durationSec: number;
  /** Overall normalized driving progress 0..1. */
  progress: number;
  /** Current physical speed in meters per second. */
  speedMps: number;
  /** Rounded speedometer readout in km/h. */
  speedKmh: number;
  /** Cumulative road scroll offset in meters (monotonic, drives road & roadside props synchronously). */
  scrollDistance: number;
  /** 0..1 gentle mist veil peak around midpoint biome handoff so transitions never pop. */
  horizonMistVeil: number;
  /** Subtle cabin pitch impulse (radians) from acceleration squat / braking dive. */
  pitchImpulse: number;
  /** Subtle vertical suspension vibration offset (meters). */
  suspensionBobY: number;
  /** Subtle lateral body roll vibration (radians). */
  suspensionRollZ: number;
  /** Monotonic trip counter. */
  tripId: number;
}

export const TRAVEL_DURATION_SEC = 10.2;
export const TRAVEL_ARRIVED_HOLD_SEC = 2.4;
export const CRUISE_SPEED_MPS = 16.2; // ~58 km/h cozy camper van highway speed

export const DEPART_END_PROGRESS = 0.22;
export const APPROACH_START_PROGRESS = 0.72;
export const BIOME_SWAP_PROGRESS = 0.5;

export function createInitialTravelState(initialEnv: EnvironmentPreset): TravelState {
  return {
    phase: 'idle',
    origin: initialEnv,
    destination: initialEnv,
    activeBiome: initialEnv,
    elapsedSec: 0,
    durationSec: TRAVEL_DURATION_SEC,
    progress: 0,
    speedMps: 0,
    speedKmh: 0,
    scrollDistance: 0,
    horizonMistVeil: 0,
    pitchImpulse: 0,
    suspensionBobY: 0,
    suspensionRollZ: 0,
    tripId: 0,
  };
}

export function startTravel(current: TravelState, destination: EnvironmentPreset): TravelState {
  // Already parked here and not moving: no-op
  if (current.destination === destination && current.activeBiome === destination && (current.phase === 'idle' || current.phase === 'arrived')) {
    return current;
  }

  // If user re-routes mid-trip, smoothly transition from current speed/position without resetting scrollDistance
  const isAlreadyMoving = current.phase === 'departing' || current.phase === 'cruising' || current.phase === 'approaching';
  return {
    ...current,
    phase: isAlreadyMoving ? 'cruising' : 'departing',
    origin: current.activeBiome,
    destination,
    elapsedSec: isAlreadyMoving ? TRAVEL_DURATION_SEC * DEPART_END_PROGRESS : 0,
    durationSec: TRAVEL_DURATION_SEC,
    progress: isAlreadyMoving ? DEPART_END_PROGRESS : 0,
    tripId: current.tripId + 1,
  };
}

function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/**
 * Computes normalized speed profile (0..1) across departing -> cruising -> approaching.
 */
export function computeSpeedFactor(progress: number): number {
  if (progress <= 0 || progress >= 1) return 0;
  if (progress < DEPART_END_PROGRESS) {
    return smoothstep01(progress / DEPART_END_PROGRESS);
  }
  if (progress <= APPROACH_START_PROGRESS) {
    return 1;
  }
  return 1 - smoothstep01((progress - APPROACH_START_PROGRESS) / (1 - APPROACH_START_PROGRESS));
}

/**
 * Advances the travel state machine by `dt` seconds.
 * All motion values (speed, scrollDistance, pitch, suspension bob) are continuous and strictly zero at rest.
 */
export function stepTravelState(prev: TravelState, dtRaw: number, globalElapsed: number): TravelState {
  const dt = Math.max(0, Math.min(0.1, Number.isFinite(dtRaw) ? dtRaw : 0));
  if (prev.phase === 'idle') {
    return prev;
  }

  const nextElapsed = prev.elapsedSec + dt;

  if (prev.phase === 'arrived') {
    if (nextElapsed >= prev.durationSec + TRAVEL_ARRIVED_HOLD_SEC) {
      return {
        ...prev,
        phase: 'idle',
        elapsedSec: 0,
        progress: 0,
        speedMps: 0,
        speedKmh: 0,
        horizonMistVeil: 0,
        pitchImpulse: 0,
        suspensionBobY: 0,
        suspensionRollZ: 0,
      };
    }
    return {
      ...prev,
      elapsedSec: nextElapsed,
      progress: 1,
      speedMps: 0,
      speedKmh: 0,
      horizonMistVeil: Math.max(0, prev.horizonMistVeil - dt * 1.4),
      pitchImpulse: prev.pitchImpulse * Math.exp(-dt * 5),
      suspensionBobY: 0,
      suspensionRollZ: 0,
    };
  }

  const progress = Math.min(1, nextElapsed / Math.max(0.1, prev.durationSec));
  const speedFactor = computeSpeedFactor(progress);
  const speedMps = CRUISE_SPEED_MPS * speedFactor;
  const nextScroll = prev.scrollDistance + speedMps * dt;

  let phase: TravelPhase = 'cruising';
  if (progress >= 1) {
    phase = 'arrived';
  } else if (progress < DEPART_END_PROGRESS) {
    phase = 'departing';
  } else if (progress >= APPROACH_START_PROGRESS) {
    phase = 'approaching';
  }

  // Soft horizon mist veil peaks cleanly at midpoint (0.50) so biome handoff is seamless
  const mistDist = Math.abs(progress - BIOME_SWAP_PROGRESS) / 0.16;
  const horizonMistVeil = mistDist >= 1 ? 0 : (1 - smoothstep01(mistDist)) * 0.62;

  const activeBiome = progress >= BIOME_SWAP_PROGRESS ? prev.destination : prev.activeBiome;

  // Subtle longitudinal pitch: nose lifts gently while accelerating, dips slightly while braking
  let targetPitch = 0;
  if (phase === 'departing') {
    targetPitch = 0.0085 * Math.sin((progress / DEPART_END_PROGRESS) * Math.PI);
  } else if (phase === 'approaching') {
    const tApp = (progress - APPROACH_START_PROGRESS) / (1 - APPROACH_START_PROGRESS);
    targetPitch = -0.011 * Math.sin(tApp * Math.PI);
  }
  const pitchImpulse = prev.pitchImpulse + (targetPitch - prev.pitchImpulse) * (1 - Math.exp(-dt * 6));

  // Gentle chassis micro-vibration scaled by speed (zero when parked!)
  const bobAmp = speedFactor * 0.0065;
  const suspensionBobY =
    bobAmp * (Math.sin(globalElapsed * 8.4) * 0.55 + Math.sin(globalElapsed * 15.2 + 1.3) * 0.45);
  const suspensionRollZ =
    speedFactor * 0.0028 * (Math.sin(globalElapsed * 3.1) * 0.6 + Math.cos(globalElapsed * 5.7) * 0.4);

  return {
    ...prev,
    phase,
    activeBiome,
    elapsedSec: nextElapsed,
    progress,
    speedMps: phase === 'arrived' ? 0 : speedMps,
    speedKmh: phase === 'arrived' ? 0 : Math.round(speedMps * 3.6),
    scrollDistance: nextScroll,
    horizonMistVeil,
    pitchImpulse: phase === 'arrived' ? 0 : pitchImpulse,
    suspensionBobY: phase === 'arrived' ? 0 : suspensionBobY,
    suspensionRollZ: phase === 'arrived' ? 0 : suspensionRollZ,
  };
}

/**
 * Shared winding highway centerline curve `z = roadCurveOffsetZ(x, env)`.
 * Strictly 0 near/around the van cabin (x <= 14) so the van sits cleanly aligned with the road
 * and curves organically into the distant horizon viewed through the front windshield.
 */
export function roadCurveOffsetZ(worldX: number, env: EnvironmentPreset): number {
  if (worldX <= 14) return 0;
  const d = worldX - 14;
  const ramp = Math.min(1, d / 42);
  const smooth = ramp * ramp * (3 - 2 * ramp);
  if (env === 'city') {
    // Urban boulevard stays nearly straight with a grand gentle sweep near the skyline
    return smooth * Math.sin(d * 0.022) * 3.2;
  }
  if (env === 'lakeside') {
    // Curves gracefully slightly right to open up the sweeping alpine lake on the left/ahead
    return smooth * (3.5 + Math.sin(d * 0.036) * 4.5);
  }
  if (env === 'mountain') {
    return smooth * Math.sin(d * 0.044) * 6.8;
  }
  if (env === 'forest') {
    return smooth * Math.sin(d * 0.048) * 5.4;
  }
  // Countryside meandering lane
  return smooth * Math.sin(d * 0.038 + 0.4) * 5.8;
}

/**
 * Modular wrapping helper keeping scrolling roadside objects inside [minX, maxX).
 */
export function wrapCorridorX(baseX: number, scrollDistance: number, minX: number, maxX: number): number {
  const span = maxX - minX;
  if (span <= 0) return baseX;
  let shifted = (baseX - scrollDistance - minX) % span;
  if (shifted < 0) shifted += span;
  return shifted + minX;
}

export function getTravelStatusLabel(phase: TravelPhase, destLabel: string, speedKmh: number): string {
  switch (phase) {
    case 'departing':
      return `Berangkat menuju ${destLabel} · ${speedKmh} km/j`;
    case 'cruising':
      return `Menuju ${destLabel} · ${speedKmh} km/j`;
    case 'approaching':
      return `Mendekati ${destLabel} · ${speedKmh} km/j`;
    case 'arrived':
      return `Tiba di ${destLabel}`;
    default:
      return '';
  }
}
