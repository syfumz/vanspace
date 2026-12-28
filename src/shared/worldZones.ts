import type { EnvironmentPreset } from './types';

export type WorldZoneId = 'city' | 'suburban' | 'hill' | 'mountain' | 'village' | 'plantation';

export interface WorldZoneDefinition {
  id: WorldZoneId;
  label: string;
  shortLabel: string;
  /** Starting distance (meters) along the continuous route loop. */
  startS: number;
  /** Length (meters) of this zone before the next zone begins. */
  length: number;
  /** Typical cruise speed factor inside this zone (1.0 = highway cruise). */
  speedLimitFactor: number;
  /** Mapped EnvironmentPreset used for lighting/sky mood tinting. */
  atmospherePreset: EnvironmentPreset;
  /** Base road half-width in meters (narrower in village/plantation). */
  roadHalfWidth: number;
}

/**
 * Continuous 2,400m loop connecting 6 distinct physical zones seamlessly:
 * Big City -> Suburban -> Hill Road -> Mountain (Bridge, Tunnel, Waterfall) -> Village -> Plantation -> back to City.
 */
export const WORLD_LOOP_LENGTH = 2400;
export const ZONE_BLEND_DISTANCE = 95; // Gradual transition zone between adjacent biomes

export const WORLD_ZONES: WorldZoneDefinition[] = [
  {
    id: 'city',
    label: 'Kota Besar',
    shortLabel: 'City',
    startS: 0,
    length: 400,
    speedLimitFactor: 0.95,
    atmospherePreset: 'city',
    roadHalfWidth: 5.4,
  },
  {
    id: 'suburban',
    label: 'Pinggiran Kota',
    shortLabel: 'Suburban',
    startS: 400,
    length: 400,
    speedLimitFactor: 0.9,
    atmospherePreset: 'countryside',
    roadHalfWidth: 4.8,
  },
  {
    id: 'hill',
    label: 'Jalan Perbukitan',
    shortLabel: 'Hills',
    startS: 800,
    length: 400,
    speedLimitFactor: 0.85,
    atmospherePreset: 'lakeside',
    roadHalfWidth: 4.6,
  },
  {
    id: 'mountain',
    label: 'Pegunungan & Air Terjun',
    shortLabel: 'Mountain',
    startS: 1200,
    length: 400,
    speedLimitFactor: 0.78,
    atmospherePreset: 'mountain',
    roadHalfWidth: 4.5,
  },
  {
    id: 'village',
    label: 'Desa & Sawah',
    shortLabel: 'Village',
    startS: 1600,
    length: 400,
    speedLimitFactor: 0.68,
    atmospherePreset: 'countryside',
    roadHalfWidth: 4.2,
  },
  {
    id: 'plantation',
    label: 'Perkebunan Tropis',
    shortLabel: 'Plantation',
    startS: 2000,
    length: 400,
    speedLimitFactor: 0.76,
    atmospherePreset: 'forest',
    roadHalfWidth: 4.3,
  },
];

export const ZONE_ORDER: WorldZoneId[] = WORLD_ZONES.map((z) => z.id);

export function getZoneDefinition(id: WorldZoneId): WorldZoneDefinition {
  return WORLD_ZONES.find((z) => z.id === id) ?? WORLD_ZONES[3];
}

/**
 * Maps legacy 5 EnvironmentPreset destinations cleanly onto continuous world route coordinates.
 */
export function environmentToZone(env: EnvironmentPreset): WorldZoneId {
  switch (env) {
    case 'city':
      return 'city';
    case 'lakeside':
      return 'hill';
    case 'mountain':
      return 'mountain';
    case 'countryside':
      return 'village';
    case 'forest':
      return 'plantation';
    default:
      return 'mountain';
  }
}

export function zoneCenterWorldS(zoneId: WorldZoneId): number {
  const def = getZoneDefinition(zoneId);
  return def.startS + def.length * 0.42;
}

export function wrapWorldS(worldS: number): number {
  if (!Number.isFinite(worldS)) return 0;
  let s = worldS % WORLD_LOOP_LENGTH;
  if (s < 0) s += WORLD_LOOP_LENGTH;
  return s;
}

/**
 * Shortest signed distance around the continuous route loop from `fromS` to `toS`.
 */
export function shortestLoopDeltaS(fromS: number, toS: number): number {
  const a = wrapWorldS(fromS);
  const b = wrapWorldS(toS);
  let diff = b - a;
  if (diff > WORLD_LOOP_LENGTH * 0.5) diff -= WORLD_LOOP_LENGTH;
  if (diff < -WORLD_LOOP_LENGTH * 0.5) diff += WORLD_LOOP_LENGTH;
  return diff;
}

export interface WorldZoneSample {
  worldS: number;
  zone: WorldZoneId;
  nextZone: WorldZoneId;
  /** 0 = deep inside `zone`, 0..1 = smooth ramp approaching `nextZone`. */
  blendToNext: number;
  /** Local distance inside current zone (0..400). */
  localS: number;
  /** Smooth road half-width interpolated continuously across zone boundaries. */
  roadHalfWidth: number;
  /** Target road cruise speed limit factor interpolated continuously across boundaries. */
  speedLimitFactor: number;
  /** Special physical landmarks derived strictly from continuous world coordinate. */
  isBridge: boolean;
  isTunnel: boolean;
  isWaterfallSpot: boolean;
  isSpeedbumpZone: boolean;
  isRoughSurface: boolean;
  isIntersection: boolean;
}

function smooth01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

export const MOUNTAIN_TUNNEL_START_S = 1448;
export const MOUNTAIN_TUNNEL_LENGTH_M = 112;
export const MOUNTAIN_TUNNEL_END_S = MOUNTAIN_TUNNEL_START_S + MOUNTAIN_TUNNEL_LENGTH_M;

export const MOUNTAIN_BRIDGE_START_S = 1296;
export const MOUNTAIN_BRIDGE_LENGTH_M = 64;
export const HILL_BRIDGE_START_S = 1024;
export const HILL_BRIDGE_LENGTH_M = 48;

export interface TunnelMetrics {
  /** Signed distance from van to tunnel entrance portal (positive = ahead, negative = already entered). */
  entranceX: number;
  /** Signed distance from van to tunnel exit portal (positive = still ahead/inside, negative = already exited). */
  exitX: number;
  /** True while tunnel portal or interior should be visible in world space. */
  isVisible: boolean;
  /** True strictly while the camper van is physically inside the tunnel tube. */
  isInside: boolean;
  /** Smooth 0..1 darkening/acoustics factor ramping inside entrances and fading toward the exit. */
  insideFactor: number;
  /** Normalized longitudinal position inside the tunnel (0 at entrance, 1 at exit). */
  progressInside: number;
}

/**
 * Pure world-space tunnel geometry metrics derived from continuous `worldS`.
 * Guarantees the tunnel portal is visible far ahead, genuinely envelops the van while driving through,
 * and recedes smoothly behind the van after exiting with zero snapping or disappearing.
 */
export function computeTunnelMetrics(worldS: number): TunnelMetrics {
  const entranceX = shortestLoopDeltaS(worldS, MOUNTAIN_TUNNEL_START_S);
  const exitX = entranceX + MOUNTAIN_TUNNEL_LENGTH_M;
  const isVisible = entranceX < 185 && exitX > -85;
  const isInside = entranceX <= 0 && exitX >= 0;

  let insideFactor = 0;
  let progressInside = 0;
  if (entranceX <= 2 && exitX >= -2) {
    const enterRamp = smooth01((2 - entranceX) / 14);
    const exitRamp = smooth01((exitX + 2) / 16);
    insideFactor = Math.min(enterRamp, exitRamp);
    progressInside = Math.max(0, Math.min(1, -entranceX / MOUNTAIN_TUNNEL_LENGTH_M));
  }

  return {
    entranceX,
    exitX,
    isVisible,
    isInside,
    insideFactor,
    progressInside,
  };
}

/**
 * Computes signed entrance X position for the nearest bridge along the continuous loop.
 */
export function computeNearestBridgeX(worldS: number): { entranceX: number; length: number; isVisible: boolean } {
  const mtnX = shortestLoopDeltaS(worldS, MOUNTAIN_BRIDGE_START_S);
  const hillX = shortestLoopDeltaS(worldS, HILL_BRIDGE_START_S);
  if (Math.abs(mtnX) <= Math.abs(hillX)) {
    return {
      entranceX: mtnX,
      length: MOUNTAIN_BRIDGE_LENGTH_M,
      isVisible: mtnX < 165 && mtnX + MOUNTAIN_BRIDGE_LENGTH_M > -65,
    };
  }
  return {
    entranceX: hillX,
    length: HILL_BRIDGE_LENGTH_M,
    isVisible: hillX < 165 && hillX + HILL_BRIDGE_LENGTH_M > -65,
  };
}

/**
 * Samples the continuous world zone properties at any longitudinal coordinate `worldS`.
 * All road widths, speeds, and landmarks are deterministic pure functions of `worldS`,
 * guaranteeing seamless alignment between chunks with zero teleportation or popping.
 */
export function sampleWorldZone(worldS: number): WorldZoneSample {
  const s = wrapWorldS(worldS);
  const idx = Math.min(WORLD_ZONES.length - 1, Math.floor(s / 400));
  const cur = WORLD_ZONES[idx];
  const next = WORLD_ZONES[(idx + 1) % WORLD_ZONES.length];
  const localS = s - cur.startS;

  const blendStart = cur.length - ZONE_BLEND_DISTANCE;
  const blendToNext = localS > blendStart ? smooth01((localS - blendStart) / ZONE_BLEND_DISTANCE) : 0;

  const roadHalfWidth = cur.roadHalfWidth + (next.roadHalfWidth - cur.roadHalfWidth) * blendToNext;
  const speedLimitFactor = cur.speedLimitFactor + (next.speedLimitFactor - cur.speedLimitFactor) * blendToNext;

  // Deterministic physical landmarks inside specific route windows
  const isIntersection = cur.id === 'city' && ((localS > 96 && localS < 128) || (localS > 246 && localS < 278));
  const isBridge =
    (s >= MOUNTAIN_BRIDGE_START_S && s < MOUNTAIN_BRIDGE_START_S + MOUNTAIN_BRIDGE_LENGTH_M) ||
    (s >= HILL_BRIDGE_START_S && s < HILL_BRIDGE_START_S + HILL_BRIDGE_LENGTH_M);
  const isTunnel = s >= MOUNTAIN_TUNNEL_START_S && s < MOUNTAIN_TUNNEL_END_S;
  const isWaterfallSpot = cur.id === 'mountain' && localS >= 164 && localS < 236;
  const isSpeedbumpZone =
    (cur.id === 'suburban' && ((localS > 120 && localS < 136) || (localS > 270 && localS < 286))) ||
    (cur.id === 'village' && ((localS > 88 && localS < 104) || (localS > 236 && localS < 252)));
  const isRoughSurface =
    (cur.id === 'village' && localS >= 140 && localS < 210) ||
    (cur.id === 'plantation' && localS >= 64 && localS < 192);

  return {
    worldS: s,
    zone: cur.id,
    nextZone: next.id,
    blendToNext,
    localS,
    roadHalfWidth,
    speedLimitFactor,
    isBridge,
    isTunnel,
    isWaterfallSpot,
    isSpeedbumpZone,
    isRoughSurface,
    isIntersection,
  };
}

/**
 * Continuous winding road centerline curve `z = continuousRoadOffsetZ(worldS)`.
 * Used identically for chunk placement, road geometry, terrain skirts, vehicles, and props!
 */
export function continuousRoadOffsetZ(worldS: number): number {
  const s = wrapWorldS(worldS);
  const sample = sampleWorldZone(s);
  const ampByZone = (z: WorldZoneId): number => {
    switch (z) {
      case 'city':
        return 1.2;
      case 'suburban':
        return 2.6;
      case 'hill':
        return 6.8;
      case 'mountain':
        return 7.6;
      case 'village':
        return 3.8;
      case 'plantation':
        return 4.2;
    }
  };
  const amp = ampByZone(sample.zone) * (1 - sample.blendToNext) + ampByZone(sample.nextZone) * sample.blendToNext;
  return (Math.sin(s * 0.022) * 0.65 + Math.sin(s * 0.051 + 1.1) * 0.35) * amp;
}

/**
 * Relative road lateral offset from the van's current position `vanWorldS` at local offset `localX`
 * (`localX = 0` at van cabin center, strictly zero slope directly around the van cabin so the van
 * always sits centered cleanly inside its lane looking forward into the curving horizon).
 */
export function relativeRoadCurveZ(localX: number, vanWorldS: number): number {
  const z0 = continuousRoadOffsetZ(vanWorldS);
  const dz0 = (continuousRoadOffsetZ(vanWorldS + 2) - continuousRoadOffsetZ(vanWorldS - 2)) * 0.25;
  const raw = continuousRoadOffsetZ(vanWorldS + localX) - (z0 + dz0 * localX);
  // Damp tiny curve deviation strictly within the cabin footprint so the van tracks straight on its lane
  const dist = Math.abs(localX);
  if (dist <= 6) return 0;
  const ramp = smooth01((dist - 6) / 28);
  return Math.max(-14, Math.min(14, raw * ramp));
}

/**
 * Subtle longitudinal road elevation profile (hill climbs & mountain passes).
 * Expressed strictly relative to the van's current wheel elevation so the van interior never clips road!
 */
export function continuousRoadElevationY(worldS: number): number {
  const s = wrapWorldS(worldS);
  const sample = sampleWorldZone(s);
  const hillAmp = (z: WorldZoneId): number => {
    switch (z) {
      case 'city':
        return 0.0;
      case 'suburban':
        return 0.35;
      case 'hill':
        return 1.65;
      case 'mountain':
        return 2.4;
      case 'village':
        return 0.55;
      case 'plantation':
        return 0.65;
    }
  };
  const amp = hillAmp(sample.zone) * (1 - sample.blendToNext) + hillAmp(sample.nextZone) * sample.blendToNext;
  return (Math.sin(s * 0.015) * 0.6 + Math.cos(s * 0.036 + 0.7) * 0.4) * amp;
}

export function relativeRoadElevationY(localX: number, vanWorldS: number): number {
  if (Math.abs(localX) <= 10) return 0;
  const y0 = continuousRoadElevationY(vanWorldS);
  const dy0 = (continuousRoadElevationY(vanWorldS + 2) - continuousRoadElevationY(vanWorldS - 2)) * 0.25;
  const raw = continuousRoadElevationY(vanWorldS + localX) - (y0 + dy0 * localX);
  const ramp = smooth01((Math.abs(localX) - 10) / 36);
  return Math.max(-4.5, Math.min(6.0, raw * ramp));
}

/**
 * Terrain elevation slope (radians) at `worldS` for gentle dashboard pitch feedback on hills.
 */
export function sampleRoadSlopePitch(worldS: number): number {
  const dy = continuousRoadElevationY(worldS + 4) - continuousRoadElevationY(worldS - 4);
  return Math.max(-0.045, Math.min(0.045, Math.atan2(dy, 8) * 0.55));
}
