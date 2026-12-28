import type { EnvironmentPreset, RainPreset, TimeOfDay } from './types';

export interface EnvironmentOption {
  id: EnvironmentPreset;
  label: string;
  shortLabel: string;
  description: string;
}

export const ENVIRONMENT_OPTIONS: EnvironmentOption[] = [
  {
    id: 'mountain',
    label: 'Mountain Retreat',
    shortLabel: 'Mountain',
    description: 'Green alpine ridges, pine forest, valley mist & gravel overlook',
  },
  {
    id: 'lakeside',
    label: 'Lakeside',
    shortLabel: 'Lakeside',
    description: 'Reflective alpine lake, shoreline pines & distant peaks',
  },
  {
    id: 'countryside',
    label: 'Countryside',
    shortLabel: 'Country',
    description: 'Rolling meadows, country lane, timber cottages & oak groves',
  },
  {
    id: 'forest',
    label: 'Forest Retreat',
    shortLabel: 'Forest',
    description: 'Dense woodland canopy, ferns & soft sunlit mist shafts',
  },
  {
    id: 'city',
    label: 'City Night',
    shortLabel: 'City',
    description: 'Glowing skyline towers, wet asphalt, streetlamps & traffic',
  },
];

export interface RainPresetConfig {
  id: RainPreset;
  label: string;
  rainIntensity: number; // 0..1
  windStrength: number; // 0..1
  cloudCover: number; // 0..1
  fogMultiplier: number;
  lightningEnabled: boolean;
  roadWetness: number; // 0..1
  targetFogGlass: number; // 0..1 suggested condensation
}

export const RAIN_PRESETS: RainPresetConfig[] = [
  {
    id: 'off',
    label: 'Clear',
    rainIntensity: 0,
    windStrength: 0.12,
    cloudCover: 0.18,
    fogMultiplier: 0.68,
    lightningEnabled: false,
    roadWetness: 0.1,
    targetFogGlass: 0.08,
  },
  {
    id: 'light',
    label: 'Light Rain',
    rainIntensity: 0.3,
    windStrength: 0.28,
    cloudCover: 0.52,
    fogMultiplier: 0.92,
    lightningEnabled: false,
    roadWetness: 0.52,
    targetFogGlass: 0.3,
  },
  {
    id: 'medium',
    label: 'Medium Rain',
    rainIntensity: 0.58,
    windStrength: 0.45,
    cloudCover: 0.74,
    fogMultiplier: 1.15,
    lightningEnabled: false,
    roadWetness: 0.78,
    targetFogGlass: 0.48,
  },
  {
    id: 'heavy',
    label: 'Heavy Rain',
    rainIntensity: 0.82,
    windStrength: 0.68,
    cloudCover: 0.9,
    fogMultiplier: 1.4,
    lightningEnabled: false,
    roadWetness: 0.94,
    targetFogGlass: 0.62,
  },
  {
    id: 'storm',
    label: 'Storm',
    rainIntensity: 1.0,
    windStrength: 0.95,
    cloudCover: 1.0,
    fogMultiplier: 1.65,
    lightningEnabled: true,
    roadWetness: 1.0,
    targetFogGlass: 0.74,
  },
];

export function getRainPresetConfig(id: RainPreset): RainPresetConfig {
  return RAIN_PRESETS.find((p) => p.id === id) ?? RAIN_PRESETS[2];
}

export function inferRainPresetFromIntensity(intensity: number, explicit?: RainPreset): RainPreset {
  if (explicit === 'storm' && intensity >= 0.85) return 'storm';
  if (intensity <= 0.03) return 'off';
  if (intensity <= 0.42) return 'light';
  if (intensity <= 0.69) return 'medium';
  if (intensity <= 0.92) return 'heavy';
  return 'storm';
}

export function isValidEnvironmentPreset(value: unknown): value is EnvironmentPreset {
  return value === 'mountain' || value === 'lakeside' || value === 'countryside' || value === 'forest' || value === 'city';
}

export function isValidRainPreset(value: unknown): value is RainPreset {
  return value === 'off' || value === 'light' || value === 'medium' || value === 'heavy' || value === 'storm';
}

export interface SkyPalette {
  zenith: number;
  horizon: number;
  fog: number;
  hemiSky: number;
  hemiGround: number;
  hemiInt: number;
  keyColor: number;
  keyInt: number;
  cloudTint: number;
  baseFogDensity: number;
}

const BASE_TIME_PALETTES: Record<TimeOfDay, SkyPalette> = {
  day: {
    zenith: 0x3b6fa0,
    horizon: 0xb6cde0,
    fog: 0xa6bccf,
    hemiSky: 0xd0e2f0,
    hemiGround: 0x4b5142,
    hemiInt: 0.92,
    keyColor: 0xfff0d4,
    keyInt: 1.35,
    cloudTint: 0xf1f5f9,
    baseFogDensity: 0.011,
  },
  evening: {
    zenith: 0x202744,
    horizon: 0xd17e58,
    fog: 0x5c4755,
    hemiSky: 0x8d6e7b,
    hemiGround: 0x2b2019,
    hemiInt: 0.56,
    keyColor: 0xff9f5c,
    keyInt: 0.95,
    cloudTint: 0xd6967a,
    baseFogDensity: 0.015,
  },
  night: {
    zenith: 0x060b16,
    horizon: 0x16243d,
    fog: 0x0e1627,
    hemiSky: 0x385074,
    hemiGround: 0x17120e,
    hemiInt: 0.34,
    keyColor: 0x99bce6,
    keyInt: 0.4,
    cloudTint: 0x25324a,
    baseFogDensity: 0.018,
  },
};

function lerpHex(a: number, b: number, t: number): number {
  const k = Math.max(0, Math.min(1, t));
  const ar = (a >> 16) & 0xff;
  const ag = (a >> 8) & 0xff;
  const ab = a & 0xff;
  const br = (b >> 16) & 0xff;
  const bg = (b >> 8) & 0xff;
  const bb = b & 0xff;
  const r = Math.round(ar + (br - ar) * k);
  const g = Math.round(ag + (bg - ag) * k);
  const bl = Math.round(ab + (bb - ab) * k);
  return (r << 16) | (g << 8) | bl;
}

/**
 * Computes atmospheric sky, fog, and exterior lighting parameters blending Environment,
 * Time of Day, and Rain/Overcast intensity so storms darken naturally without flattening contrast.
 */
export function computeAtmospherePalette(
  env: EnvironmentPreset,
  timeOfDay: TimeOfDay,
  rainIntensity: number,
): SkyPalette {
  const base = BASE_TIME_PALETTES[timeOfDay];
  const r = Math.max(0, Math.min(1, rainIntensity));

  let zenith = base.zenith;
  let horizon = base.horizon;
  let fog = base.fog;
  let hemiSky = base.hemiSky;
  let hemiGround = base.hemiGround;
  let hemiInt = base.hemiInt;
  let keyColor = base.keyColor;
  let keyInt = base.keyInt;
  let cloudTint = base.cloudTint;
  let baseFogDensity = base.baseFogDensity;

  // Biome-specific mood tweaks
  if (env === 'forest') {
    zenith = lerpHex(zenith, 0x162823, 0.25);
    horizon = lerpHex(horizon, 0x456054, timeOfDay === 'day' ? 0.35 : 0.25);
    fog = lerpHex(fog, 0x2c4239, timeOfDay === 'night' ? 0.35 : 0.45);
    baseFogDensity *= 1.32;
  } else if (env === 'lakeside') {
    horizon = lerpHex(horizon, timeOfDay === 'day' ? 0xc2dceb : timeOfDay === 'evening' ? 0xe0956a : 0x1c314e, 0.32);
    hemiSky = lerpHex(hemiSky, 0x89b3d6, 0.16);
    baseFogDensity *= 0.92;
  } else if (env === 'mountain') {
    horizon = lerpHex(horizon, timeOfDay === 'day' ? 0xbad0dc : timeOfDay === 'evening' ? 0xb57c6c : 0x18253a, 0.28);
    baseFogDensity *= 1.1;
  } else if (env === 'city') {
    horizon = lerpHex(horizon, timeOfDay === 'day' ? 0x8b99ab : timeOfDay === 'evening' ? 0x5c394f : 0x1e2138, 0.45);
    fog = lerpHex(fog, timeOfDay === 'day' ? 0x7b8899 : 0x191b2e, 0.35);
    baseFogDensity *= 1.12;
  }

  // Overcast cooling and darkening as rain approaches storm
  const overcastZenith = timeOfDay === 'day' ? 0x3b4856 : timeOfDay === 'evening' ? 0x1b1c26 : 0x05080f;
  const overcastHorizon = timeOfDay === 'day' ? 0x677582 : timeOfDay === 'evening' ? 0x2e2f3d : 0x0f1623;
  const overcastCloud = timeOfDay === 'day' ? 0x8d99a6 : timeOfDay === 'evening' ? 0x454656 : 0x182130;

  zenith = lerpHex(zenith, overcastZenith, r * 0.78);
  horizon = lerpHex(horizon, overcastHorizon, r * 0.72);
  fog = lerpHex(fog, overcastHorizon, r * 0.75);
  cloudTint = lerpHex(cloudTint, overcastCloud, r * 0.85);
  hemiSky = lerpHex(hemiSky, overcastHorizon, r * 0.45);
  keyColor = lerpHex(keyColor, 0x9cb0c8, r * 0.65);

  hemiInt = hemiInt * (1 - r * 0.34);
  keyInt = keyInt * (1 - r * 0.62);
  baseFogDensity = baseFogDensity * (0.72 + r * 1.15);

  return {
    zenith,
    horizon,
    fog,
    hemiSky,
    hemiGround,
    hemiInt,
    keyColor,
    keyInt,
    cloudTint,
    baseFogDensity,
  };
}

/**
 * Linearly interpolates two atmospheric SkyPalettes for seamless, fog-free-masking
 * sky, horizon, cloud, lighting, and fog transitions between biomes.
 */
export function lerpAtmospherePalette(a: SkyPalette, b: SkyPalette, t: number): SkyPalette {
  const k = Math.max(0, Math.min(1, t));
  return {
    zenith: lerpHex(a.zenith, b.zenith, k),
    horizon: lerpHex(a.horizon, b.horizon, k),
    fog: lerpHex(a.fog, b.fog, k),
    hemiSky: lerpHex(a.hemiSky, b.hemiSky, k),
    hemiGround: lerpHex(a.hemiGround, b.hemiGround, k),
    hemiInt: a.hemiInt + (b.hemiInt - a.hemiInt) * k,
    keyColor: lerpHex(a.keyColor, b.keyColor, k),
    keyInt: a.keyInt + (b.keyInt - a.keyInt) * k,
    cloudTint: lerpHex(a.cloudTint, b.cloudTint, k),
    baseFogDensity: a.baseFogDensity + (b.baseFogDensity - a.baseFogDensity) * k,
  };
}

/**
 * Deterministic 2D hash & smooth value noise for organic procedural terrain and mountains.
 */
export function hash2D(ix: number, iz: number, seed = 1): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

export function smoothNoise2D(x: number, z: number, seed = 1): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz, seed);
  const b = hash2D(ix + 1, iz, seed);
  const c = hash2D(ix, iz + 1, seed);
  const d = hash2D(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm2D(x: number, z: number, octaves = 4, seed = 1): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    value += smoothNoise2D(x * freq, z * freq, seed + i * 19) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return value / norm;
}

/**
 * Organic elevation helper keeping the overlook road near Z = 0..-6 flat while lifting
 * believable rolling mountains and ridges farther away.
 */
export function terrainHeightAt(x: number, z: number, preset: EnvironmentPreset): number {
  const distFromVan = Math.max(0, -z - 4.2);
  if (distFromVan <= 0) return -0.78;
  const ramp = Math.min(1, distFromVan / 18);
  const smoothRamp = ramp * ramp * (3 - 2 * ramp);

  if (preset === 'mountain') {
    const ridge1 = fbm2D(x * 0.055, z * 0.055, 4, 11);
    const ridge2 = fbm2D(x * 0.14 + 7, z * 0.12 - 3, 3, 29);
    const backBoost = Math.max(0, (-z - 18) / 48);
    const h = (ridge1 * 8.5 + ridge2 * 2.2) * smoothRamp + backBoost * backBoost * (16 + ridge1 * 18);
    return -0.78 + h;
  }

  if (preset === 'lakeside') {
    // Lake basin sits low between z = -7 and z = -42, mountains rise beyond z = -42
    if (z > -42) {
      const bank = Math.max(0, (-z - 36) / 6);
      const edgeNoise = fbm2D(x * 0.12, z * 0.12, 3, 7) * 0.9;
      return -1.55 + Math.pow(bank, 2) * 3.0 + edgeNoise * (Math.abs(x) > 22 ? 2.4 : 0.15);
    }
    const back = Math.min(1, (-z - 42) / 38);
    const ridge = fbm2D(x * 0.048, z * 0.045, 4, 41);
    const peak = Math.pow(back, 1.35) * (10 + ridge * 26);
    return -1.1 + peak;
  }

  if (preset === 'countryside') {
    const hill = fbm2D(x * 0.04, z * 0.04, 3, 55);
    const detail = fbm2D(x * 0.15, z * 0.15, 2, 71);
    const back = Math.max(0, (-z - 25) / 55);
    return -0.78 + (hill * 3.4 + detail * 0.65) * smoothRamp + back * 8.5 * hill;
  }

  if (preset === 'forest') {
    const floor = fbm2D(x * 0.08, z * 0.08, 3, 83);
    const back = Math.max(0, (-z - 20) / 48);
    return -0.78 + (floor * 2.8) * smoothRamp + back * 12 * floor;
  }

  // City night: flat urban basin
  return -0.78;
}
