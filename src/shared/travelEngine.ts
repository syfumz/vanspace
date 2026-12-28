import type { EnvironmentPreset, TimeOfDay } from './types';
import {
  computeTunnelMetrics,
  environmentToZone,
  getZoneDefinition,
  sampleRoadSlopePitch,
  sampleWorldZone,
  shortestLoopDeltaS,
  wrapWorldS,
  zoneCenterWorldS,
  type WorldZoneId,
} from './worldZones';
import {
  createInitialRoadEventState,
  spawnRoadEvent,
  stepRoadEvents,
  type RoadEventContext,
  type RoadEventSimulationState,
  type RoadEventType,
} from './roadEvents';

export type TravelPhase = 'idle' | 'departing' | 'cruising' | 'approaching' | 'arrived';

export interface TravelContext {
  timeOfDay?: TimeOfDay;
  rainIntensity?: number;
  recentRain?: boolean;
}

export interface TravelState {
  phase: TravelPhase;
  origin: EnvironmentPreset;
  destination: EnvironmentPreset;
  /** Biome currently rendered in the 3D scene (swaps seamlessly alongside continuous worldS). */
  activeBiome: EnvironmentPreset;
  /** Continuous physical route coordinate in meters (0..2400 loop). */
  worldS: number;
  /** Starting worldS of current destination trip. */
  tripStartWorldS: number;
  /** Target worldS distance to cover for current destination trip. */
  tripSpanS: number;
  /** True during endless road trip mode across all 6 zones. */
  isContinuousCruise: boolean;
  /** Active zone sampled strictly from continuous `worldS`. */
  activeZone: WorldZoneId;
  /** Approaching next zone during gradual transition border. */
  nextZone: WorldZoneId;
  /** 0..1 gradual transition factor into `nextZone`. */
  zoneBlend: number;
  /** 0..1 smooth physical tunnel immersion factor (drives lighting darkening & echo audio). */
  tunnelFactor: number;
  /** Subtle cabin pitch angle (radians) following road hills. */
  roadSlopePitch: number;
  /** Live controlled dynamic road event state (cow crossings, road work, speedbumps, trucks). */
  roadEvents: RoadEventSimulationState;
  /** Human-friendly Indonesian label for active landmark / event (empty when clear). */
  eventLabel: string;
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
  /** Cumulative road scroll offset in meters (monotonic, drives road & chunk streaming synchronously). */
  scrollDistance: number;
  /** 0..1 continuous biome blend (0 = pure origin, 1 = pure destination) across Tahap 2 & 3. */
  transitionProgress: number;
  /** World-space X position of the moving spatial transition wave (+138 horizon -> 0 van -> -46 rear). */
  transitionFrontX: number;
  /** 0..1 legacy mist veil field — kept strictly 0 during point-to-point travel so no fog wall hides swaps. */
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

// 4-stage seamless journey (~42s active driving):
// Tahap 1: Persiapan berangkat (0..3s) -> 100% pure origin scenery, smooth start
// Tahap 2: Perjalanan utama (3..32s) -> continuous scrolling & spatial biome morphing
// Tahap 3: Mendekati tujuan (32..38s) -> destination dominates & smooth deceleration begins
// Tahap 4: Tiba di tujuan (38..42s) -> gentle brake to full stop (0 km/h)
export const TRAVEL_DEPART_SEC = 3.0;
export const TRAVEL_CRUISE_SEC = 29.0;
export const TRAVEL_APPROACH_SEC = 6.0;
export const TRAVEL_ARRIVE_DECEL_SEC = 4.0;
export const TRAVEL_DURATION_SEC =
  TRAVEL_DEPART_SEC + TRAVEL_CRUISE_SEC + TRAVEL_APPROACH_SEC + TRAVEL_ARRIVE_DECEL_SEC; // 42.0s
export const TRAVEL_ARRIVED_HOLD_SEC = 3.0;
export const CRUISE_SPEED_MPS = 16.2; // ~58 km/h cozy camper van highway speed

export const DEPART_END_PROGRESS = TRAVEL_DEPART_SEC / TRAVEL_DURATION_SEC; // ~0.0714
export const APPROACH_START_PROGRESS = (TRAVEL_DEPART_SEC + TRAVEL_CRUISE_SEC) / TRAVEL_DURATION_SEC; // ~0.7619
export const TRANSITION_START_PROGRESS = 0.14; // ~5.9s in: pure origin clearly visible before horizon shifts
export const TRANSITION_END_PROGRESS = 0.86; // ~36.1s in: destination fully settled well before final stop
export const BIOME_SWAP_PROGRESS = 0.5;

export const TRANSITION_FRONT_START_X = 142;
export const TRANSITION_FRONT_END_X = -48;

export function createInitialTravelState(initialEnv: EnvironmentPreset): TravelState {
  const initialZone = environmentToZone(initialEnv);
  const startS = zoneCenterWorldS(initialZone);
  const sample = sampleWorldZone(startS);
  return {
    phase: 'idle',
    origin: initialEnv,
    destination: initialEnv,
    activeBiome: initialEnv,
    worldS: startS,
    tripStartWorldS: startS,
    tripSpanS: 0,
    isContinuousCruise: false,
    activeZone: sample.zone,
    nextZone: sample.nextZone,
    zoneBlend: sample.blendToNext,
    tunnelFactor: 0,
    roadSlopePitch: 0,
    roadEvents: createInitialRoadEventState(),
    eventLabel: '',
    elapsedSec: 0,
    durationSec: TRAVEL_DURATION_SEC,
    progress: 0,
    speedMps: 0,
    speedKmh: 0,
    scrollDistance: 0,
    transitionProgress: 0,
    transitionFrontX: TRANSITION_FRONT_START_X,
    horizonMistVeil: 0,
    pitchImpulse: 0,
    suspensionBobY: 0,
    suspensionRollZ: 0,
    tripId: 0,
  };
}

export function startTravel(current: TravelState, destination: EnvironmentPreset): TravelState {
  // Already parked here and not moving: no-op
  if (
    !current.isContinuousCruise &&
    current.destination === destination &&
    current.activeBiome === destination &&
    (current.phase === 'idle' || current.phase === 'arrived')
  ) {
    return current;
  }

  const destZone = environmentToZone(destination);
  const destWorldS = zoneCenterWorldS(destZone);
  let deltaS = shortestLoopDeltaS(current.worldS, destWorldS);
  // Always travel smoothly forward along the scenic highway!
  if (deltaS < 120) deltaS += 2400;
  // Keep single click travel snappy and gratifying while streaming through real continuous zones
  const spanS = Math.min(480, Math.max(220, deltaS));

  const isAlreadyMoving =
    current.phase === 'departing' || current.phase === 'cruising' || current.phase === 'approaching';
  // On mid-trip destination change, anchor origin to whichever biome currently dominates
  // so there is zero backward jump or teleportation, and keep scrolling monotonically.
  const effectiveOrigin = isAlreadyMoving
    ? current.transitionProgress >= 0.5
      ? current.destination
      : current.origin
    : current.activeBiome;
  return {
    ...current,
    phase: isAlreadyMoving ? 'cruising' : 'departing',
    origin: effectiveOrigin,
    destination,
    activeBiome: effectiveOrigin,
    isContinuousCruise: false,
    tripStartWorldS: current.worldS,
    tripSpanS: spanS,
    elapsedSec: isAlreadyMoving ? TRAVEL_DURATION_SEC * DEPART_END_PROGRESS : 0,
    durationSec: TRAVEL_DURATION_SEC,
    progress: isAlreadyMoving ? DEPART_END_PROGRESS : 0,
    transitionProgress: 0,
    transitionFrontX: TRANSITION_FRONT_START_X,
    horizonMistVeil: 0,
    tripId: current.tripId + 1,
  };
}

/**
 * Toggles continuous scenic road-trip cruising across all 6 interconnected zones
 * (City -> Suburban -> Hills -> Mountain & Waterfall -> Village -> Plantation -> loop).
 */
export function setContinuousCruise(current: TravelState, enabled: boolean): TravelState {
  if (enabled) {
    if (current.isContinuousCruise) return current;
    return {
      ...current,
      isContinuousCruise: true,
      phase: current.phase === 'idle' || current.phase === 'arrived' ? 'departing' : 'cruising',
      elapsedSec: 0,
      progress: 0.5,
      tripId: current.tripId + 1,
    };
  }
  if (!current.isContinuousCruise) return current;
  return {
    ...current,
    isContinuousCruise: false,
    phase: 'arrived',
    elapsedSec: current.durationSec,
    progress: 1,
    speedMps: 0,
    speedKmh: 0,
  };
}

/**
 * Smoothly decelerates a moving van into a parked campsite stop (never teleports or resets scrollDistance).
 * When destination differs from the active biome, lets the scene transition smoothly during approach.
 */
export function brakeToPark(current: TravelState, destination: EnvironmentPreset): TravelState {
  const alreadyStopped =
    !current.isContinuousCruise &&
    current.speedMps <= 0.15 &&
    (current.phase === 'idle' || current.phase === 'arrived');
  if (alreadyStopped) {
    if (current.activeBiome === destination) return current;
    return {
      ...current,
      origin: destination,
      destination,
      activeBiome: destination,
      worldS: zoneCenterWorldS(environmentToZone(destination)),
      activeZone: environmentToZone(destination),
      speedMps: 0,
      speedKmh: 0,
      transitionProgress: 0,
      horizonMistVeil: 0,
    };
  }
  const destZone = environmentToZone(destination);
  const startS = current.worldS;
  let deltaS = shortestLoopDeltaS(startS, zoneCenterWorldS(destZone));
  if (deltaS < 80) deltaS += 2400;
  // Pull-in takes ~4.5s gentle brake inside the same biome, or ~9s smooth glide if switching biome
  const sameBiome = current.activeBiome === destination && current.origin === destination;
  const targetDuration = sameBiome ? 8 : 10;
  const startProgress = sameBiome ? 0.72 : 0.52;
  return {
    ...current,
    isContinuousCruise: false,
    phase: 'approaching',
    origin: current.activeBiome,
    destination,
    tripStartWorldS: startS,
    tripSpanS: Math.min(220, deltaS),
    durationSec: targetDuration,
    elapsedSec: targetDuration * startProgress,
    progress: startProgress,
    transitionProgress: sameBiome ? 1 : 0.25,
    horizonMistVeil: 0,
    tripId: current.tripId + 1,
  };
}

/**
 * Manually triggers a live road event ahead (helpful for testing/demoing cow crossings, road work, etc.).
 */
export function triggerRoadEvent(current: TravelState, type: RoadEventType): TravelState {
  return {
    ...current,
    roadEvents: spawnRoadEvent(current.roadEvents, type, 42),
  };
}

/**
 * Jumps seamlessly to the start of a specific continuous world zone (used by zone jump / quick preview).
 */
export function jumpToZone(current: TravelState, zoneId: WorldZoneId): TravelState {
  const s = zoneCenterWorldS(zoneId);
  const sample = sampleWorldZone(s);
  const def = getZoneDefinition(zoneId);
  return {
    ...current,
    worldS: s,
    activeZone: sample.zone,
    nextZone: sample.nextZone,
    zoneBlend: sample.blendToNext,
    activeBiome: def.atmospherePreset,
    destination: def.atmospherePreset,
    origin: def.atmospherePreset,
    transitionProgress: 0,
    transitionFrontX: TRANSITION_FRONT_START_X,
    tunnelFactor: computeTunnelMetrics(s).insideFactor,
    roadEvents: createInitialRoadEventState(),
    eventLabel: '',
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

export function computeTransitionProgress(progress: number): number {
  if (progress <= TRANSITION_START_PROGRESS) return 0;
  if (progress >= TRANSITION_END_PROGRESS) return 1;
  return smoothstep01(
    (progress - TRANSITION_START_PROGRESS) / (TRANSITION_END_PROGRESS - TRANSITION_START_PROGRESS),
  );
}

export function computeTransitionFrontX(transitionProgress: number): number {
  const k = Math.max(0, Math.min(1, transitionProgress));
  return TRANSITION_FRONT_START_X + (TRANSITION_FRONT_END_X - TRANSITION_FRONT_START_X) * k;
}

function landmarkLabelForSample(s: ReturnType<typeof sampleWorldZone>): string {
  if (s.isTunnel) return 'Terowongan Pegunungan';
  if (s.isWaterfallSpot) return 'Air Terjun Pegunungan';
  if (s.isBridge) return 'Jembatan Sungai';
  if (s.isIntersection) return 'Persimpangan Kota';
  return '';
}

/**
 * Advances the travel state machine, continuous worldS coordinate, zone transitions,
 * road surface vibration, and living road event braking physics by `dt` seconds.
 * All motion values remain strictly zero when parked.
 */
export function stepTravelState(
  prev: TravelState,
  dtRaw: number,
  globalElapsed: number,
  travelContext: TravelContext = {},
): TravelState {
  const dt = Math.max(0, Math.min(0.1, Number.isFinite(dtRaw) ? dtRaw : 0));
  if (prev.phase === 'idle' && !prev.isContinuousCruise) {
    return prev;
  }

  // Handle continuous endless scenic cruise across all 6 zones
  if (prev.isContinuousCruise) {
    const sample = sampleWorldZone(prev.worldS);
    const tunnelNow = computeTunnelMetrics(prev.worldS);
    const evCtx: RoadEventContext = {
      timeOfDay: travelContext.timeOfDay,
      rainIntensity: travelContext.rainIntensity,
      recentRain: travelContext.recentRain,
      isTunnel: tunnelNow.isInside || tunnelNow.insideFactor > 0.25,
      isBridge: sample.isBridge,
      roadSlopePitch: prev.roadSlopePitch,
    };
    const nextEvents = stepRoadEvents(
      prev.roadEvents,
      dt,
      prev.speedMps,
      sample.zone,
      true,
      sample.isSpeedbumpZone,
      sample.isRoughSurface,
      globalElapsed,
      evCtx,
    );
    const tunnelSpeedCap = tunnelNow.isInside ? 0.84 : 1.0;
    const desiredSpeed = CRUISE_SPEED_MPS * sample.speedLimitFactor * nextEvents.targetSpeedFactor * tunnelSpeedCap;
    const speedMps = prev.speedMps + (desiredSpeed - prev.speedMps) * (1 - Math.exp(-dt * 4.2));
    const clampedSpeed = speedMps < 0.08 && desiredSpeed <= 0.05 ? 0 : speedMps;
    const nextScroll = prev.scrollDistance + clampedSpeed * dt;
    const nextWorldS = wrapWorldS(prev.worldS + clampedSpeed * dt);
    const nextSample = sampleWorldZone(nextWorldS);
    const nextTunnel = computeTunnelMetrics(nextWorldS);
    const nextZoneDef = getZoneDefinition(nextSample.zone);

    const speedRatio = Math.min(1, clampedSpeed / CRUISE_SPEED_MPS);
    const bobAmp = speedRatio * 0.0065;
    const suspensionBobY =
      bobAmp * (Math.sin(globalElapsed * 8.4) * 0.55 + Math.sin(globalElapsed * 15.2 + 1.3) * 0.45) +
      nextEvents.bumpImpulseY;
    const suspensionRollZ =
      speedRatio * 0.0028 * (Math.sin(globalElapsed * 3.1) * 0.6 + Math.cos(globalElapsed * 5.7) * 0.4);
    const roadSlopePitch = prev.roadSlopePitch + (sampleRoadSlopePitch(nextWorldS) - prev.roadSlopePitch) * (1 - Math.exp(-dt * 3));
    const brakingPitch = (clampedSpeed - prev.speedMps) * 0.015;
    const pitchImpulse = Math.max(-0.02, Math.min(0.02, prev.pitchImpulse + (brakingPitch - prev.pitchImpulse) * (1 - Math.exp(-dt * 5))));

    return {
      ...prev,
      phase: 'cruising',
      worldS: nextWorldS,
      activeZone: nextSample.zone,
      nextZone: nextSample.nextZone,
      zoneBlend: nextSample.blendToNext,
      tunnelFactor: nextTunnel.insideFactor,
      activeBiome: nextZoneDef.atmospherePreset,
      roadSlopePitch,
      roadEvents: nextEvents,
      eventLabel: nextTunnel.isInside ? 'Terowongan Pegunungan' : (nextEvents.eventLabel || landmarkLabelForSample(nextSample)),
      elapsedSec: prev.elapsedSec + dt,
      progress: 0.5,
      speedMps: clampedSpeed,
      speedKmh: Math.round(clampedSpeed * 3.6),
      scrollDistance: nextScroll,
      horizonMistVeil: 0,
      pitchImpulse,
      suspensionBobY,
      suspensionRollZ,
    };
  }

  const nextElapsed = prev.elapsedSec + dt;

  if (prev.phase === 'arrived') {
    if (nextElapsed >= prev.durationSec + TRAVEL_ARRIVED_HOLD_SEC) {
      return {
        ...prev,
        phase: 'idle',
        origin: prev.destination,
        activeBiome: prev.destination,
        elapsedSec: 0,
        progress: 0,
        transitionProgress: 0,
        transitionFrontX: TRANSITION_FRONT_START_X,
        speedMps: 0,
        speedKmh: 0,
        horizonMistVeil: 0,
        pitchImpulse: 0,
        roadSlopePitch: 0,
        suspensionBobY: 0,
        suspensionRollZ: 0,
        eventLabel: '',
      };
    }
    return {
      ...prev,
      elapsedSec: nextElapsed,
      progress: 1,
      transitionProgress: 1,
      transitionFrontX: TRANSITION_FRONT_END_X,
      origin: prev.destination,
      activeBiome: prev.destination,
      speedMps: 0,
      speedKmh: 0,
      horizonMistVeil: 0,
      pitchImpulse: prev.pitchImpulse * Math.exp(-dt * 5),
      roadSlopePitch: prev.roadSlopePitch * Math.exp(-dt * 4),
      suspensionBobY: 0,
      suspensionRollZ: 0,
      eventLabel: '',
    };
  }

  const preSample = sampleWorldZone(prev.worldS);
  const preTunnel = computeTunnelMetrics(prev.worldS);
  const evCtx: RoadEventContext = {
    timeOfDay: travelContext.timeOfDay,
    rainIntensity: travelContext.rainIntensity,
    recentRain: travelContext.recentRain,
    isTunnel: preTunnel.isInside || preTunnel.insideFactor > 0.25,
    isBridge: preSample.isBridge,
    roadSlopePitch: prev.roadSlopePitch,
  };
  const nextEvents = stepRoadEvents(
    prev.roadEvents,
    dt,
    prev.speedMps,
    preSample.zone,
    true,
    preSample.isSpeedbumpZone,
    preSample.isRoughSurface,
    globalElapsed,
    evCtx,
  );

  // If a cow, pedestrian, red light, or train is actively blocking the road, pause trip elapsed clock gently while stopped
  const yieldScale = nextEvents.active.requiresYield && !nextEvents.active.cleared ? Math.max(0.15, nextEvents.targetSpeedFactor) : 1;
  const effectiveElapsed = prev.elapsedSec + dt * yieldScale;
  const progress = Math.min(1, effectiveElapsed / Math.max(0.1, prev.durationSec));
  const baseSpeedFactor = computeSpeedFactor(progress);
  const tunnelSpeedCap = preTunnel.isInside ? 0.86 : 1.0;
  const combinedFactor = baseSpeedFactor * nextEvents.targetSpeedFactor * tunnelSpeedCap;
  const speedMps = CRUISE_SPEED_MPS * combinedFactor;
  const nextScroll = prev.scrollDistance + speedMps * dt;
  const nextWorldS = wrapWorldS(prev.worldS + speedMps * dt);

  let phase: TravelPhase = 'cruising';
  if (progress >= 1) {
    phase = 'arrived';
  } else if (progress < DEPART_END_PROGRESS) {
    phase = 'departing';
  } else if (progress >= APPROACH_START_PROGRESS) {
    phase = 'approaching';
  }

  // Continuous spatial transition front (NO fog wall hiding scene swaps!)
  const transitionProgress = phase === 'arrived' ? 1 : computeTransitionProgress(progress);
  const transitionFrontX = computeTransitionFrontX(transitionProgress);
  const horizonMistVeil = 0;

  const activeBiome = transitionProgress >= BIOME_SWAP_PROGRESS ? prev.destination : prev.origin;
  const finalWorldS = phase === 'arrived' ? zoneCenterWorldS(environmentToZone(prev.destination)) : nextWorldS;
  const finalSample = sampleWorldZone(finalWorldS);
  const finalTunnel = computeTunnelMetrics(finalWorldS);

  // Subtle longitudinal pitch: nose lifts gently while accelerating, dips slightly while braking
  let targetPitch = 0;
  if (phase === 'departing') {
    targetPitch = 0.0085 * Math.sin((progress / DEPART_END_PROGRESS) * Math.PI);
  } else if (phase === 'approaching') {
    const tApp = (progress - APPROACH_START_PROGRESS) / (1 - APPROACH_START_PROGRESS);
    targetPitch = -0.011 * Math.sin(tApp * Math.PI);
  } else if (nextEvents.targetSpeedFactor < 0.75) {
    targetPitch = -0.009 * (1 - nextEvents.targetSpeedFactor);
  }
  const pitchImpulse = prev.pitchImpulse + (targetPitch - prev.pitchImpulse) * (1 - Math.exp(-dt * 6));
  const roadSlopePitch = prev.roadSlopePitch + (sampleRoadSlopePitch(finalWorldS) - prev.roadSlopePitch) * (1 - Math.exp(-dt * 3));

  // Gentle chassis micro-vibration + speedbump/rough-road suspension response (zero when parked!)
  const bobAmp = combinedFactor * 0.0065;
  const suspensionBobY =
    bobAmp * (Math.sin(globalElapsed * 8.4) * 0.55 + Math.sin(globalElapsed * 15.2 + 1.3) * 0.45) +
    nextEvents.bumpImpulseY;
  const suspensionRollZ =
    combinedFactor * 0.0028 * (Math.sin(globalElapsed * 3.1) * 0.6 + Math.cos(globalElapsed * 5.7) * 0.4);

  return {
    ...prev,
    phase,
    activeBiome,
    worldS: finalWorldS,
    activeZone: finalSample.zone,
    nextZone: finalSample.nextZone,
    zoneBlend: finalSample.blendToNext,
    tunnelFactor: phase === 'arrived' ? 0 : finalTunnel.insideFactor,
    roadSlopePitch: phase === 'arrived' ? 0 : roadSlopePitch,
    roadEvents: nextEvents,
    eventLabel: phase === 'arrived' ? '' : (finalTunnel.isInside ? 'Terowongan Pegunungan' : (nextEvents.eventLabel || landmarkLabelForSample(finalSample))),
    elapsedSec: phase === 'arrived' ? prev.durationSec : effectiveElapsed,
    progress,
    transitionProgress,
    transitionFrontX,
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
 * Smoothly blends road curvature between origin and destination presets so the highway
 * never snaps sideways during a continuous location transition.
 */
export function blendRoadCurveZ(
  worldX: number,
  origin: EnvironmentPreset,
  dest: EnvironmentPreset,
  blend: number,
): number {
  const k = Math.max(0, Math.min(1, blend));
  if (origin === dest || k <= 0.0001) return roadCurveOffsetZ(worldX, origin);
  if (k >= 0.9999) return roadCurveOffsetZ(worldX, dest);
  return roadCurveOffsetZ(worldX, origin) * (1 - k) + roadCurveOffsetZ(worldX, dest) * k;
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
      return `Bersiap berangkat menuju ${destLabel} · ${speedKmh} km/j`;
    case 'cruising':
      return `Dalam perjalanan menuju ${destLabel} · ${speedKmh} km/j`;
    case 'approaching':
      return `Mendekati tujuan (${destLabel}) · ${speedKmh} km/j`;
    case 'arrived':
      return `Tiba di ${destLabel}`;
    default:
      return '';
  }
}
