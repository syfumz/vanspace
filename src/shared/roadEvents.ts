import type { TimeOfDay } from './types';
import type { WorldZoneId } from './worldZones';

export type RoadEventType =
  | 'none'
  | 'cow_crossing'
  | 'goat_crossing'
  | 'duck_flock'
  | 'person_crossing'
  | 'road_work'
  | 'stopped_vehicle'
  | 'produce_truck'
  | 'slow_truck_climb'
  | 'traffic_light_red'
  | 'rail_crossing'
  | 'light_congestion'
  | 'pothole_patch'
  | 'rest_area'
  | 'tourist_convoy'
  | 'mountain_fog_bank'
  | 'rainbow_after_rain'
  | 'sunbeams_trees'
  | 'road_puddles'
  | 'roadside_vendor'
  | 'farmer_activity'
  | 'children_playing'
  | 'parked_motorcycles'
  | 'market_activity'
  | 'distant_train'
  | 'sunset_glow'
  | 'coastal_outlook'
  | 'morning_fog_village'
  | 'dark_clouds_before_rain'
  | 'distant_lightning'
  | 'side_road_exit'
  | 'roadside_repair';

export type RoadEventCategory = 'major' | 'minor' | 'atmosphere';

export interface RoadEventContext {
  timeOfDay?: TimeOfDay;
  rainIntensity?: number;
  recentRain?: boolean;
  isTunnel?: boolean;
  isBridge?: boolean;
  roadSlopePitch?: number;
}

export interface ActiveRoadEvent {
  type: RoadEventType;
  category: RoadEventCategory;
  /** World X distance ahead of the van (meters, positive = in front of windshield). */
  distAhead: number;
  /** Lateral crossing progress for animals/pedestrians (-roadHalfW .. +roadHalfW). */
  lateralZ: number;
  /** Direction of crossing: +1 (left->right) or -1 (right->left). */
  crossDir: number;
  /** Elapsed time since this event became active. */
  ageSec: number;
  /** Total event lifetime before despawning cleanly. */
  durationSec: number;
  /** Number of creatures/items in this event (e.g. 3 cows, 5 ducks, 1 road crew). */
  count: number;
  /** True while the van should actively slow/brake/stop for safety. */
  requiresYield: boolean;
  /** True once the crossing/blocking phase has safely cleared. */
  cleared: boolean;
}

export interface RoadEventSimulationState {
  active: ActiveRoadEvent;
  /** Remaining cooldown seconds before next major road event can be considered. */
  cooldownSec: number;
  /** Separate calmer cooldown for atmospheric / roadside ambient phenomena. */
  minorCooldownSec: number;
  /** Currently active secondary scenic/weather phenomenon (never stacks two major events). */
  atmosphereEvent: RoadEventType;
  atmosphereAgeSec: number;
  atmosphereDurationSec: number;
  /** Track recently triggered events so the same event doesn't repeat back-to-back. */
  recentEvents: RoadEventType[];
  /** Deterministic pseudo-random counter for reproducible scheduling. */
  seedCounter: number;
  /** Smoothly damped target speed multiplier (0 = full stop, 1 = normal cruise). */
  targetSpeedFactor: number;
  /** Current speedbump/pothole impulse offset applied cleanly to van suspension. */
  bumpImpulseY: number;
  /** Smoothly modulated extra fog density multiplier (1 = base, >1 = thick mist bank). */
  fogBoostFactor: number;
  /** 0..1 rainbow sky visibility after rain eases. */
  rainbowFactor: number;
  /** 0..1 sunbeam canopy glow factor. */
  sunbeamFactor: number;
  /** 0..1 sunset golden glow reinforcement during evening drives. */
  sunsetFactor: number;
  /** 0..1 wet puddle reflection boost after rain. */
  puddleFactor: number;
  /** 0..1 distant coastal bay vista visibility. */
  coastalFactor: number;
  /** 0..1 sky cloud darkening before rain arrives. */
  cloudDarkenFactor: number;
  /** 0..1 subtle distant horizon lightning pulse. */
  distantFlashFactor: number;
  /** Short Indonesian status text describing the live road event (empty when calm). */
  eventLabel: string;
}

export const SAFE_STOP_DISTANCE_M = 8.2;
export const SLOW_DETECT_DISTANCE_M = 34.0;
export const EVENT_CLEAR_HALF_WIDTH_M = 5.4;

/** Peaceful, realistic cadence (seconds) between major road disruptions. */
export const INITIAL_EVENT_GRACE_SEC = 44;
export const MAJOR_COOLDOWN_MIN_SEC = 95;
export const MAJOR_COOLDOWN_SPAN_SEC = 65; // 95..160s (~1.6..2.7 min between major events)
export const MINOR_COOLDOWN_MIN_SEC = 42;
export const MINOR_COOLDOWN_SPAN_SEC = 48; // 42..90s between subtle scenic/roadside life

export function createInitialRoadEventState(): RoadEventSimulationState {
  return {
    active: {
      type: 'none',
      category: 'minor',
      distAhead: 999,
      lateralZ: 0,
      crossDir: 1,
      ageSec: 0,
      durationSec: 0,
      count: 0,
      requiresYield: false,
      cleared: true,
    },
    cooldownSec: INITIAL_EVENT_GRACE_SEC,
    minorCooldownSec: 26,
    atmosphereEvent: 'none',
    atmosphereAgeSec: 0,
    atmosphereDurationSec: 0,
    recentEvents: [],
    seedCounter: 1,
    targetSpeedFactor: 1,
    bumpImpulseY: 0,
    fogBoostFactor: 1,
    rainbowFactor: 0,
    sunbeamFactor: 0,
    sunsetFactor: 0,
    puddleFactor: 0,
    coastalFactor: 0,
    cloudDarkenFactor: 0,
    distantFlashFactor: 0,
    eventLabel: '',
  };
}

function deterministicRand(seed: number): number {
  const n = Math.sin(seed * 91.3458 + 17.13) * 43758.5453;
  return n - Math.floor(n);
}

export function getEventCategory(type: RoadEventType): RoadEventCategory {
  switch (type) {
    case 'cow_crossing':
    case 'goat_crossing':
    case 'duck_flock':
    case 'person_crossing':
    case 'road_work':
    case 'traffic_light_red':
    case 'rail_crossing':
    case 'light_congestion':
      return 'major';
    case 'mountain_fog_bank':
    case 'rainbow_after_rain':
    case 'sunbeams_trees':
    case 'road_puddles':
    case 'sunset_glow':
    case 'coastal_outlook':
    case 'distant_train':
    case 'morning_fog_village':
    case 'dark_clouds_before_rain':
    case 'distant_lightning':
      return 'atmosphere';
    default:
      return 'minor';
  }
}

export function getRoadEventLabel(type: RoadEventType, cleared: boolean): string {
  if (type === 'none' || cleared) return '';
  switch (type) {
    case 'cow_crossing':
      return 'Sapi menyeberang · Van berhenti';
    case 'goat_crossing':
      return 'Kambing melintas · Melambat';
    case 'duck_flock':
      return 'Bebek menyeberang · Berhati-hati';
    case 'person_crossing':
      return 'Pejalan kaki menyeberang · Berhenti';
    case 'road_work':
      return 'Perbaikan jalan · Petugas mengatur lalu lintas';
    case 'stopped_vehicle':
      return 'Kendaraan berhenti di bahu jalan';
    case 'produce_truck':
      return 'Truk hasil kebun di depan';
    case 'slow_truck_climb':
      return 'Truk besar melambat di tanjakan';
    case 'traffic_light_red':
      return 'Lampu lalu lintas merah · Berhenti sebentar';
    case 'rail_crossing':
      return 'Perlintasan kereta · Palang turun';
    case 'light_congestion':
      return 'Arus lalu lintas agak padat';
    case 'pothole_patch':
      return 'Jalan tidak rata / berlubang · Melambat';
    case 'rest_area':
      return 'Rest area di tepi jalan';
    case 'tourist_convoy':
      return 'Rombongan wisata melintas tenang';
    case 'mountain_fog_bank':
      return 'Kabut tipis menyelimuti jalur';
    case 'rainbow_after_rain':
      return 'Pelangi muncul setelah hujan';
    case 'sunbeams_trees':
      return 'Sinar matahari menembus pepohonan';
    case 'road_puddles':
      return 'Genangan air tipis setelah hujan';
    case 'roadside_vendor':
      return 'Pedagang kecil di pinggir jalan';
    case 'farmer_activity':
      return 'Petani beraktivitas di sawah';
    case 'children_playing':
      return 'Suasana permukiman · Melambat';
    case 'parked_motorcycles':
      return 'Motor terparkir di depan warung';
    case 'market_activity':
      return 'Aktivitas warga di sekitar pasar';
    case 'distant_train':
      return 'Kereta api terlihat di kejauhan';
    case 'sunset_glow':
      return 'Cahaya senja hangat di ufuk';
    case 'coastal_outlook':
      return 'Garis pantai terlihat dari kejauhan';
    case 'morning_fog_village':
      return 'Kabut pagi menyelimuti pedesaan';
    case 'dark_clouds_before_rain':
      return 'Awan gelap menggantung sebelum hujan';
    case 'distant_lightning':
      return 'Kilat terlihat di kejauhan';
    case 'side_road_exit':
      return 'Kendaraan keluar dari jalan samping · Melambat';
    case 'roadside_repair':
      return 'Mobil sedang diperbaiki di bahu jalan';
    default:
      return '';
  }
}

/**
 * Selects a contextually authentic road event based on zone, time of day, weather, and recent history.
 * Never repeats back-to-back events and allows quiet stretches naturally.
 */
export function pickEventForZone(
  zone: WorldZoneId,
  seed: number,
  context: RoadEventContext = {},
  recentEvents: RoadEventType[] = [],
): RoadEventType {
  const timeOfDay = context.timeOfDay ?? 'day';
  const rain = context.rainIntensity ?? 0;
  const recentRain = context.recentRain ?? false;
  const candidates: Array<{ type: RoadEventType; weight: number }> = [];

  if (zone === 'village') {
    candidates.push(
      { type: 'cow_crossing', weight: 1.4 },
      { type: 'goat_crossing', weight: 1.1 },
      { type: 'duck_flock', weight: 0.9 },
      { type: 'person_crossing', weight: 0.9 },
      { type: 'roadside_vendor', weight: 1.4 },
      { type: 'farmer_activity', weight: rain < 0.7 ? 1.5 : 0.4 },
      { type: 'parked_motorcycles', weight: 1.3 },
      { type: 'market_activity', weight: 1.0 },
      { type: 'children_playing', weight: timeOfDay !== 'night' && rain < 0.45 ? 1.0 : 0.2 },
      { type: 'side_road_exit', weight: 1.1 },
      { type: 'roadside_repair', weight: 0.95 },
      { type: 'pothole_patch', weight: 1.0 },
      { type: 'rail_crossing', weight: 0.65 },
      { type: 'distant_train', weight: 0.8 },
    );
  } else if (zone === 'plantation') {
    // Forest Retreat: quiet canopy road — no farm livestock, no red traffic light, no village market
    candidates.push(
      { type: 'produce_truck', weight: 1.35 },
      { type: 'pothole_patch', weight: 1.1 },
      { type: 'rest_area', weight: 1.05 },
      { type: 'stopped_vehicle', weight: 0.75 },
      { type: 'roadside_repair', weight: 0.9 },
      { type: 'sunbeams_trees', weight: timeOfDay !== 'night' && rain < 0.35 ? 1.45 : 0.0 },
    );
  } else if (zone === 'suburban') {
    candidates.push(
      { type: 'person_crossing', weight: 1.0 },
      { type: 'road_work', weight: 1.0 },
      { type: 'stopped_vehicle', weight: 1.0 },
      { type: 'roadside_repair', weight: 0.9 },
      { type: 'side_road_exit', weight: 1.05 },
      { type: 'rail_crossing', weight: 0.85 },
      { type: 'roadside_vendor', weight: 1.2 },
      { type: 'parked_motorcycles', weight: 1.1 },
      { type: 'rest_area', weight: 1.0 },
      { type: 'light_congestion', weight: 0.8 },
      { type: 'market_activity', weight: 1.0 },
      { type: 'children_playing', weight: timeOfDay !== 'night' && rain < 0.4 ? 0.8 : 0.1 },
    );
  } else if (zone === 'city') {
    // City Night: urban traffic & street stalls — no cows/goats/ducks/farmers/morning village fog
    candidates.push(
      { type: 'traffic_light_red', weight: 1.6 },
      { type: 'light_congestion', weight: 1.2 },
      { type: 'road_work', weight: 0.9 },
      { type: 'stopped_vehicle', weight: 1.0 },
      { type: 'roadside_repair', weight: 0.85 },
      { type: 'side_road_exit', weight: 1.0 },
      { type: 'person_crossing', weight: 1.0 },
      { type: 'parked_motorcycles', weight: 1.1 },
      { type: 'market_activity', weight: 1.3 },
      { type: 'roadside_vendor', weight: 1.1 },
    );
  } else if (zone === 'hill') {
    // Lakeside: serene winding shore road — no cows/goats/ducks, no red traffic light, no market
    candidates.push(
      { type: 'slow_truck_climb', weight: 1.25 },
      { type: 'tourist_convoy', weight: 1.25 },
      { type: 'rest_area', weight: 1.2 },
      { type: 'stopped_vehicle', weight: 0.7 },
      { type: 'road_work', weight: 0.65 },
      { type: 'distant_train', weight: 0.9 },
      { type: 'coastal_outlook', weight: 0.95 },
      { type: 'mountain_fog_bank', weight: 1.1 },
    );
  } else {
    // Mountain Retreat: alpine highway — no cows/goats/ducks, no red traffic light, no market
    candidates.push(
      { type: 'slow_truck_climb', weight: 1.45 },
      { type: 'tourist_convoy', weight: 1.1 },
      { type: 'road_work', weight: 0.95 },
      { type: 'stopped_vehicle', weight: 0.75 },
      { type: 'rest_area', weight: 1.05 },
      { type: 'pothole_patch', weight: 0.75 },
      { type: 'mountain_fog_bank', weight: 1.55 },
    );
  }

  // Contextual weather & time atmospheric additions
  if (timeOfDay !== 'night' && ((recentRain && rain < 0.25) || (rain > 0.05 && rain < 0.28))) {
    candidates.push({ type: 'rainbow_after_rain', weight: 1.4 });
  }
  if (rain > 0.35 || recentRain) {
    candidates.push({ type: 'road_puddles', weight: 1.3 });
  }
  if (timeOfDay === 'evening') {
    candidates.push({ type: 'sunset_glow', weight: 1.15 });
  }

  // Remove zero-weight and recently seen events so journeys never feel repetitive
  const recentSet = new Set(recentEvents.slice(-3));
  let pool = candidates.filter((c) => c.weight > 0 && !recentSet.has(c.type));
  if (pool.length === 0) {
    pool = candidates.filter((c) => c.weight > 0);
  }
  if (pool.length === 0) return 'none';

  const totalW = pool.reduce((sum, c) => sum + c.weight, 0);
  let pick = deterministicRand(seed) * totalW;
  for (const c of pool) {
    pick -= c.weight;
    if (pick <= 0) return c.type;
  }
  return pool[pool.length - 1].type;
}

export function pickAtmosphereForZone(
  zone: WorldZoneId,
  seed: number,
  context: RoadEventContext = {},
  recentEvents: RoadEventType[] = [],
): RoadEventType {
  const timeOfDay = context.timeOfDay ?? 'day';
  const rain = context.rainIntensity ?? 0;
  const recentRain = context.recentRain ?? false;
  const pool: RoadEventType[] = [];

  if (zone === 'mountain' || zone === 'hill' || zone === 'plantation') {
    pool.push('mountain_fog_bank');
  }
  if (zone === 'village' && timeOfDay !== 'night') {
    pool.push('morning_fog_village');
  }
  if ((zone === 'plantation' || zone === 'village' || zone === 'hill') && timeOfDay !== 'night' && rain < 0.35) {
    pool.push('sunbeams_trees');
  }
  if (rain < 0.72) {
    pool.push('dark_clouds_before_rain');
  }
  if ((zone === 'mountain' || zone === 'hill' || zone === 'plantation') && (rain > 0.08 || timeOfDay !== 'day')) {
    pool.push('distant_lightning');
  }
  if (rain < 0.25 && (recentRain || rain > 0.04) && timeOfDay !== 'night') {
    pool.push('rainbow_after_rain');
  }
  if (rain > 0.3 || recentRain) {
    pool.push('road_puddles');
  }
  if (timeOfDay === 'evening') {
    pool.push('sunset_glow');
  }
  if (zone === 'hill') {
    pool.push('coastal_outlook');
  }
  if (zone === 'village' || zone === 'hill') {
    pool.push('distant_train');
  }

  const recentSet = new Set(recentEvents.slice(-2));
  const filtered = pool.filter((t) => !recentSet.has(t));
  const finalPool = filtered.length > 0 ? filtered : pool;
  if (finalPool.length === 0) return 'none';
  const idx = Math.floor(deterministicRand(seed) * finalPool.length) % finalPool.length;
  return finalPool[idx];
}

export function spawnRoadEvent(
  prev: RoadEventSimulationState,
  type: RoadEventType,
  spawnDistAhead = 68,
): RoadEventSimulationState {
  if (type === 'none') return prev;
  const category = getEventCategory(type);
  const seed = prev.seedCounter + 1;

  // Atmosphere-only scenic phenomena never replace active road actors
  if (category === 'atmosphere') {
    const dur =
      type === 'rainbow_after_rain'
        ? 34
        : type === 'mountain_fog_bank' || type === 'morning_fog_village'
          ? 28
          : type === 'dark_clouds_before_rain' || type === 'distant_lightning'
            ? 30
            : type === 'sunset_glow'
              ? 32
              : 26;
    return {
      ...prev,
      seedCounter: seed,
      atmosphereEvent: type,
      atmosphereAgeSec: 0,
      atmosphereDurationSec: dur,
      recentEvents: [...prev.recentEvents.slice(-4), type],
      minorCooldownSec: MINOR_COOLDOWN_MIN_SEC + deterministicRand(seed * 7.3) * MINOR_COOLDOWN_SPAN_SEC,
      eventLabel: prev.active.type === 'none' ? getRoadEventLabel(type, false) : prev.eventLabel,
    };
  }

  const crossDir = deterministicRand(seed * 3.1) > 0.5 ? 1 : -1;
  const isCrossing =
    type === 'cow_crossing' ||
    type === 'goat_crossing' ||
    type === 'duck_flock' ||
    type === 'person_crossing';

  const count =
    type === 'cow_crossing'
      ? 3
      : type === 'goat_crossing'
        ? 3
        : type === 'duck_flock'
          ? 5
          : type === 'tourist_convoy'
            ? 2
            : 1;

  const lateralZ = isCrossing
    ? -crossDir * 6.2
    : type === 'road_work'
      ? 2.1
      : type === 'stopped_vehicle' || type === 'roadside_repair'
        ? 3.25
        : type === 'side_road_exit'
          ? 5.2
          : type === 'rest_area'
          ? -9.2
          : type === 'roadside_vendor' || type === 'parked_motorcycles' || type === 'market_activity'
            ? 6.9
            : type === 'farmer_activity'
              ? -10.5
              : type === 'children_playing'
                ? 9.6
                : type === 'rail_crossing'
                  ? 0
                  : 1.95;

  const durationSec =
    type === 'rail_crossing'
      ? 26
      : type === 'traffic_light_red'
        ? 18
        : isCrossing
          ? 28
          : type === 'light_congestion'
            ? 26
            : 24;

  const requiresYield =
    isCrossing || type === 'traffic_light_red' || type === 'rail_crossing';

  return {
    ...prev,
    seedCounter: seed,
    cooldownSec: 0,
    recentEvents: [...prev.recentEvents.slice(-4), type],
    active: {
      type,
      category,
      distAhead: spawnDistAhead,
      lateralZ,
      crossDir,
      ageSec: 0,
      durationSec,
      count,
      requiresYield,
      cleared: false,
    },
    eventLabel: getRoadEventLabel(type, false),
  };
}

/**
 * Advances the contextual Travel Event Manager with calm realistic pacing,
 * safe braking/stopping physics, and smooth natural atmospheric phenomena.
 */
export function stepRoadEvents(
  prev: RoadEventSimulationState,
  dtRaw: number,
  vanSpeedMps: number,
  zone: WorldZoneId,
  isDriving: boolean,
  isSpeedbumpZone: boolean,
  isRoughSurface: boolean,
  globalElapsed: number,
  context: RoadEventContext = {},
): RoadEventSimulationState {
  const dt = Math.max(0, Math.min(0.1, Number.isFinite(dtRaw) ? dtRaw : 0));

  // Road surface physical feel: speedbump rise/drop + pothole/rough-road suspension impulse
  let bumpImpulseY = 0;
  const activePothole = prev.active.type === 'pothole_patch' && prev.active.distAhead < 14 && prev.active.distAhead > -6;
  if (isDriving && vanSpeedMps > 0.8) {
    if (isSpeedbumpZone) {
      const phase = (globalElapsed * Math.max(1.2, vanSpeedMps * 0.25)) % (Math.PI * 2);
      bumpImpulseY = Math.max(0, Math.sin(phase)) * 0.045;
    } else if (activePothole) {
      bumpImpulseY =
        Math.sin(globalElapsed * 14.5) * Math.min(1, vanSpeedMps / 10) * 0.022;
    } else if (isRoughSurface) {
      bumpImpulseY =
        (Math.sin(globalElapsed * 19.5) * 0.55 + Math.cos(globalElapsed * 27.3) * 0.45) *
        Math.min(1, vanSpeedMps / 12) *
        0.014;
    }
  }

  // Advance independent atmospheric phenomena smoothly (never pop abruptly)
  let atmosphereEvent = prev.atmosphereEvent;
  let atmosphereAgeSec = prev.atmosphereAgeSec;
  let atmosphereDurationSec = prev.atmosphereDurationSec;
  let minorCooldownSec = prev.minorCooldownSec;
  let seedCounter = prev.seedCounter;
  let recentEvents = prev.recentEvents;

  if (atmosphereEvent !== 'none') {
    atmosphereAgeSec += dt;
    if (atmosphereAgeSec >= atmosphereDurationSec) {
      atmosphereEvent = 'none';
      atmosphereAgeSec = 0;
      atmosphereDurationSec = 0;
      minorCooldownSec = MINOR_COOLDOWN_MIN_SEC + deterministicRand(seedCounter * 8.9) * MINOR_COOLDOWN_SPAN_SEC;
    }
  } else if (isDriving && !context.isTunnel) {
    minorCooldownSec -= dt;
    if (minorCooldownSec <= 0) {
      seedCounter += 1;
      // Probability roll: sometimes the drive stays completely plain & tranquil
      if (deterministicRand(seedCounter * 2.71) < 0.72) {
        const picked = pickAtmosphereForZone(zone, seedCounter * 4.3, context, recentEvents);
        if (picked !== 'none') {
          atmosphereEvent = picked;
          atmosphereAgeSec = 0;
          atmosphereDurationSec =
            picked === 'rainbow_after_rain' ? 36 : picked === 'mountain_fog_bank' ? 28 : 26;
          recentEvents = [...recentEvents.slice(-4), picked];
        } else {
          minorCooldownSec = 35;
        }
      } else {
        minorCooldownSec = 30 + deterministicRand(seedCounter * 3.9) * 32;
      }
    }
  }

  // Smooth 0..1 envelope for the active atmospheric phenomenon
  let atmoEnv = 0;
  if (atmosphereEvent !== 'none' && atmosphereDurationSec > 0) {
    const fadeIn = Math.min(1, atmosphereAgeSec / 5.5);
    const fadeOut = Math.min(1, (atmosphereDurationSec - atmosphereAgeSec) / 6.5);
    atmoEnv = Math.max(0, Math.min(fadeIn, fadeOut));
  }

  const dampAtmo = 1 - Math.exp(-dt * 1.4);
  const rain = context.rainIntensity ?? 0;
  const targetFogBoost =
    atmosphereEvent === 'mountain_fog_bank'
      ? 1 + atmoEnv * 1.15
      : atmosphereEvent === 'morning_fog_village'
        ? 1 + atmoEnv * 0.95
        : 1.0;
  const targetRainbow = atmosphereEvent === 'rainbow_after_rain' ? atmoEnv : 0;
  const targetSunbeam = atmosphereEvent === 'sunbeams_trees' ? atmoEnv : 0;
  const targetSunset =
    atmosphereEvent === 'sunset_glow' || context.timeOfDay === 'evening'
      ? Math.max(atmosphereEvent === 'sunset_glow' ? atmoEnv : 0, context.timeOfDay === 'evening' ? 0.55 : 0)
      : 0;
  const targetPuddles =
    atmosphereEvent === 'road_puddles' || rain > 0.35 || context.recentRain
      ? Math.max(atmosphereEvent === 'road_puddles' ? atmoEnv : 0, Math.min(1, rain * 0.9))
      : 0;
  const targetCoastal = atmosphereEvent === 'coastal_outlook' ? atmoEnv : 0;
  const targetCloudDarken = atmosphereEvent === 'dark_clouds_before_rain' ? atmoEnv * 0.78 : 0;
  const pulsePhase = atmosphereAgeSec % 6.2;
  const distantPulse =
    pulsePhase > 0.08 && pulsePhase < 0.24
      ? Math.sin(((pulsePhase - 0.08) / 0.16) * Math.PI)
      : 0;
  const targetDistantFlash =
    atmosphereEvent === 'distant_lightning' && !context.isTunnel ? atmoEnv * distantPulse : 0;

  const fogBoostFactor = prev.fogBoostFactor + (targetFogBoost - prev.fogBoostFactor) * dampAtmo;
  const rainbowFactor = prev.rainbowFactor + (targetRainbow - prev.rainbowFactor) * dampAtmo;
  const sunbeamFactor = prev.sunbeamFactor + (targetSunbeam - prev.sunbeamFactor) * dampAtmo;
  const sunsetFactor = prev.sunsetFactor + (targetSunset - prev.sunsetFactor) * dampAtmo;
  const puddleFactor = prev.puddleFactor + (targetPuddles - prev.puddleFactor) * dampAtmo;
  const coastalFactor = prev.coastalFactor + (targetCoastal - prev.coastalFactor) * dampAtmo;
  const cloudDarkenFactor =
    prev.cloudDarkenFactor + (targetCloudDarken - prev.cloudDarkenFactor) * dampAtmo;
  const dampFlash = 1 - Math.exp(-dt * 8.5);
  const distantFlashFactor =
    prev.distantFlashFactor + (targetDistantFlash - prev.distantFlashFactor) * dampFlash;

  // When parked, pause new road event spawns & gently settle bump impulse
  if (!isDriving) {
    return {
      ...prev,
      seedCounter,
      recentEvents,
      atmosphereEvent,
      atmosphereAgeSec,
      atmosphereDurationSec,
      minorCooldownSec,
      bumpImpulseY: bumpImpulseY * 0.5,
      targetSpeedFactor: 1,
      fogBoostFactor,
      rainbowFactor,
      sunbeamFactor,
      sunsetFactor,
      puddleFactor,
      coastalFactor,
      cloudDarkenFactor,
      distantFlashFactor,
    };
  }

  let next: RoadEventSimulationState = {
    ...prev,
    seedCounter,
    recentEvents,
    atmosphereEvent,
    atmosphereAgeSec,
    atmosphereDurationSec,
    minorCooldownSec,
    fogBoostFactor,
    rainbowFactor,
    sunbeamFactor,
    sunsetFactor,
    puddleFactor,
    coastalFactor,
    cloudDarkenFactor,
    distantFlashFactor,
  };

  // Spawn next controlled road event when idle and calm cooldown expires (skip inside tunnel/bridge)
  if (next.active.type === 'none') {
    const nextCd = context.isTunnel || context.isBridge ? next.cooldownSec : next.cooldownSec - dt;
    if (nextCd <= 0 && !context.isTunnel && !context.isBridge) {
      const rollSeed = next.seedCounter + 11;
      // Probability roll (~68%) so some stretches remain peaceful & uneventful
      if (deterministicRand(rollSeed * 1.93) < 0.68) {
        const eventType = pickEventForZone(zone, rollSeed + 7, context, next.recentEvents);
        if (eventType !== 'none') {
          return {
            ...spawnRoadEvent(next, eventType, 74),
            bumpImpulseY,
          };
        }
      }
      // Quiet interval before rolling again
      next = {
        ...next,
        seedCounter: rollSeed,
        cooldownSec: 45 + deterministicRand(rollSeed * 4.1) * 40,
      };
    } else {
      next = { ...next, cooldownSec: nextCd };
    }

    const baseTarget = isSpeedbumpZone ? 0.44 : isRoughSurface ? 0.72 : 1.0;
    const speedBlend = next.targetSpeedFactor + (baseTarget - next.targetSpeedFactor) * (1 - Math.exp(-dt * 4.0));
    const atmoLabel = atmosphereEvent !== 'none' && atmoEnv > 0.2 ? getRoadEventLabel(atmosphereEvent, false) : '';
    return {
      ...next,
      targetSpeedFactor: speedBlend,
      bumpImpulseY,
      eventLabel: isSpeedbumpZone ? 'Polisi tidur · Melambat' : isRoughSurface ? 'Jalan desa bergelombang' : atmoLabel,
    };
  }

  const ev = { ...next.active };
  ev.ageSec += dt;

  // Relative longitudinal movement: planted actors stay fixed in world space; rolling convoys/trucks cruise naturally
  const objForwardSpeed =
    ev.type === 'produce_truck'
      ? 6.4
      : ev.type === 'slow_truck_climb'
        ? 5.2
        : ev.type === 'tourist_convoy'
          ? 8.8
          : ev.type === 'light_congestion'
            ? 4.6
            : 0;
  ev.distAhead -= (vanSpeedMps - objForwardSpeed) * dt;

  const isCrossing =
    ev.type === 'cow_crossing' ||
    ev.type === 'goat_crossing' ||
    ev.type === 'duck_flock' ||
    ev.type === 'person_crossing';

  let desiredSpeedFactor = 1.0;

  if (isCrossing) {
    const crossSpeed =
      ev.type === 'cow_crossing'
        ? 1.55
        : ev.type === 'goat_crossing'
          ? 2.15
          : ev.type === 'duck_flock'
            ? 1.4
            : 1.85;

    if (ev.distAhead <= 38) {
      ev.lateralZ += ev.crossDir * crossSpeed * dt;
    }

    const tailOffset = (ev.count - 1) * (ev.type === 'duck_flock' ? 0.7 : 1.55);
    const tailZ = ev.lateralZ - ev.crossDir * tailOffset;
    const completelyCleared = ev.crossDir > 0 ? tailZ > EVENT_CLEAR_HALF_WIDTH_M : tailZ < -EVENT_CLEAR_HALF_WIDTH_M;
    ev.cleared = completelyCleared;

    if (!completelyCleared && ev.distAhead > 0) {
      if (ev.distAhead <= SAFE_STOP_DISTANCE_M) {
        desiredSpeedFactor = 0.0;
      } else if (ev.distAhead <= SLOW_DETECT_DISTANCE_M) {
        const t = (ev.distAhead - SAFE_STOP_DISTANCE_M) / (SLOW_DETECT_DISTANCE_M - SAFE_STOP_DISTANCE_M);
        desiredSpeedFactor = Math.max(0.08, Math.min(1, t * t));
      }
    }
  } else if (ev.type === 'traffic_light_red') {
    const greenNow = ev.ageSec >= 10.5;
    ev.cleared = greenNow || ev.distAhead < -4;
    if (!greenNow && ev.distAhead > 0) {
      if (ev.distAhead <= 10.5) desiredSpeedFactor = 0.0;
      else if (ev.distAhead <= 36) {
        const t = (ev.distAhead - 10.5) / 25.5;
        desiredSpeedFactor = Math.max(0.08, Math.min(1, t * t));
      }
    }
  } else if (ev.type === 'rail_crossing') {
    const trainCleared = ev.ageSec >= 16.5;
    ev.cleared = trainCleared || ev.distAhead < -6;
    if (!trainCleared && ev.distAhead > 0) {
      if (ev.distAhead <= 12.5) desiredSpeedFactor = 0.0;
      else if (ev.distAhead <= 42) {
        const t = (ev.distAhead - 12.5) / 29.5;
        desiredSpeedFactor = Math.max(0.08, Math.min(1, t * t));
      }
    }
  } else if (ev.type === 'road_work') {
    if (ev.distAhead < 30 && ev.distAhead > -6) desiredSpeedFactor = 0.44;
    else if (ev.distAhead <= -6) ev.cleared = true;
  } else if (ev.type === 'stopped_vehicle' || ev.type === 'roadside_repair') {
    if (ev.distAhead < 26 && ev.distAhead > -6) desiredSpeedFactor = 0.72;
    else if (ev.distAhead <= -6) ev.cleared = true;
  } else if (ev.type === 'side_road_exit') {
    if (ev.distAhead <= 38 && ev.lateralZ > 1.95) {
      ev.lateralZ = Math.max(1.95, ev.lateralZ - 0.85 * dt);
    }
    if (ev.distAhead < 30 && ev.distAhead > 2) desiredSpeedFactor = 0.58;
    else if (ev.distAhead <= -6) ev.cleared = true;
  } else if (ev.type === 'produce_truck' || ev.type === 'slow_truck_climb') {
    if (ev.distAhead < 24 && ev.distAhead > 4) desiredSpeedFactor = 0.42;
  } else if (ev.type === 'light_congestion') {
    if (ev.distAhead < 28 && ev.distAhead > 2) desiredSpeedFactor = 0.36;
  } else if (ev.type === 'pothole_patch') {
    if (ev.distAhead < 20 && ev.distAhead > -4) desiredSpeedFactor = 0.56;
    else if (ev.distAhead <= -4) ev.cleared = true;
  } else if (ev.type === 'children_playing') {
    if (ev.distAhead < 24 && ev.distAhead > -6) desiredSpeedFactor = 0.62;
    else if (ev.distAhead <= -6) ev.cleared = true;
  } else if (ev.type === 'rest_area' || ev.type === 'roadside_vendor' || ev.type === 'parked_motorcycles' || ev.type === 'farmer_activity' || ev.type === 'market_activity') {
    if (ev.distAhead <= -10) ev.cleared = true;
  }

  // Respect speedbumps & rough surfaces simultaneously
  if (isSpeedbumpZone) desiredSpeedFactor = Math.min(desiredSpeedFactor, 0.44);
  else if (isRoughSurface) desiredSpeedFactor = Math.min(desiredSpeedFactor, 0.72);

  // Smooth exponential damping for calm braking & acceleration
  const dampRate = desiredSpeedFactor < next.targetSpeedFactor ? 4.8 : 2.3;
  const targetSpeedFactor =
    next.targetSpeedFactor + (desiredSpeedFactor - next.targetSpeedFactor) * (1 - Math.exp(-dt * dampRate));

  const isDone = ev.distAhead < -18 || ev.ageSec >= ev.durationSec;
  if (isDone) {
    const isMajor = ev.category === 'major';
    const cd = isMajor
      ? MAJOR_COOLDOWN_MIN_SEC + deterministicRand(next.seedCounter * 5.7) * MAJOR_COOLDOWN_SPAN_SEC
      : 52 + deterministicRand(next.seedCounter * 6.3) * 48;
    return {
      ...next,
      active: {
        type: 'none',
        category: 'minor',
        distAhead: 999,
        lateralZ: 0,
        crossDir: 1,
        ageSec: 0,
        durationSec: 0,
        count: 0,
        requiresYield: false,
        cleared: true,
      },
      cooldownSec: cd,
      targetSpeedFactor,
      bumpImpulseY,
      eventLabel: '',
    };
  }

  return {
    ...next,
    active: ev,
    targetSpeedFactor,
    bumpImpulseY,
    eventLabel:
      getRoadEventLabel(ev.type, ev.cleared) ||
      (isSpeedbumpZone ? 'Polisi tidur · Melambat' : isRoughSurface ? 'Jalan desa bergelombang' : ''),
  };
}
