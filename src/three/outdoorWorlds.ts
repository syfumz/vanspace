import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { EnvironmentPreset, QualityPreset, RainPreset, TimeOfDay } from '../shared/types';
import {
  computeAtmospherePalette,
  fbm2D,
  getRainPresetConfig,
  hash2D,
  lerpAtmospherePalette,
} from '../shared/environment';
import { blendRoadCurveZ, roadCurveOffsetZ, wrapCorridorX, type TravelState } from '../shared/travelEngine';
import { computeTunnelMetrics } from '../shared/worldZones';
import type { ProceduralTextureSet } from './textures';
import { buildLivingRoadActors } from './livingRoadActors';
import { buildWorldLandmarks } from './worldLandmarks';

export interface OutdoorWorldController {
  root: THREE.Group;
  applyEnvironment: (env: EnvironmentPreset, timeOfDay: TimeOfDay, rainIntensity: number, rainPreset: RainPreset) => void;
  setQuality: (q: QualityPreset) => void;
  updateFrame: (dt: number, elapsed: number, travel?: TravelState | null) => {
    lightningBoost: number;
    thunderDelayMs: number | null;
    skyPalette: ReturnType<typeof computeAtmospherePalette>;
    effectiveFogDensity: number;
    tunnelFactor: number;
  };
  dispose: () => void;
}

const CORRIDOR_MIN_X = -36;
const CORRIDOR_MAX_X = 124;
const ROAD_HALF_WIDTH = 4.6;
const ROAD_Y = -0.78;
const ROAD_REPEAT_X = 14; // 168m / 12m per texture cycle

// Zero-GC module-scope math helpers
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _e = new THREE.Euler();
const _col = new THREE.Color();
const _sunCol = new THREE.Color();
const _fogCol = new THREE.Color();
const _sunsetTint = new THREE.Color(0xd9733f);
const _tunnelFogTint = new THREE.Color(0x14171c);

function prepForMerge(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    const count = g.attributes.position.count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  return g;
}

function buildOrganicPineCanopyGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tiers = [
    { y: 1.45, r: 1.48, h: 1.55, lobes: 9, seed: 1 },
    { y: 2.25, r: 1.28, h: 1.42, lobes: 8, seed: 2 },
    { y: 3.0, r: 1.06, h: 1.32, lobes: 8, seed: 3 },
    { y: 3.72, r: 0.84, h: 1.2, lobes: 7, seed: 4 },
    { y: 4.38, r: 0.6, h: 1.08, lobes: 6, seed: 5 },
    { y: 4.95, r: 0.34, h: 0.86, lobes: 5, seed: 6 },
  ];
  for (const t of tiers) {
    const g = new THREE.ConeGeometry(t.r, t.h, 16, 2);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);
      const radius = Math.hypot(x, z);
      if (radius > 0.02) {
        const ang = Math.atan2(z, x);
        const scallop = 0.84 + Math.sin(ang * t.lobes + t.seed * 1.9) * 0.11 + Math.cos(ang * (t.lobes + 2) - t.seed) * 0.06;
        const droop = (y < 0 ? -0.14 : 0.02) * (radius / t.r) * (0.75 + Math.sin(ang * t.lobes) * 0.25);
        x *= scallop;
        z *= scallop;
        y += droop;
      }
      pos.setXYZ(i, x, y + t.y, z);
    }
    g.computeVertexNormals();
    parts.push(prepForMerge(g));
    g.dispose();
  }
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  if (!merged) throw new Error('Failed to merge pine canopy geometry');
  return merged;
}

function buildOrganicBroadleafCanopyGeo(): THREE.BufferGeometry {
  const puffs = [
    { x: 0, y: 3.1, z: 0, r: 1.28, seed: 11 },
    { x: -0.78, y: 2.65, z: 0.35, r: 0.92, seed: 23 },
    { x: 0.82, y: 2.75, z: -0.22, r: 0.96, seed: 37 },
    { x: 0.18, y: 3.55, z: 0.45, r: 0.86, seed: 53 },
    { x: -0.28, y: 2.55, z: -0.68, r: 0.88, seed: 67 },
  ];
  const parts: THREE.BufferGeometry[] = [];
  for (const pf of puffs) {
    const g = new THREE.IcosahedronGeometry(pf.r, 1);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const bump = 0.85 + Math.sin(vx * 3.1 + pf.seed) * 0.1 + Math.cos(vy * 2.8 - vz * 2.6 + pf.seed) * 0.1;
      pos.setXYZ(i, vx * bump + pf.x, vy * bump * 0.82 + pf.y, vz * bump + pf.z);
    }
    g.computeVertexNormals();
    parts.push(prepForMerge(g));
    g.dispose();
  }
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  if (!merged) throw new Error('Failed to merge broadleaf canopy geometry');
  return merged;
}

function buildShrubGeo(): THREE.BufferGeometry {
  const puffs = [
    { x: 0, y: 0.34, z: 0, r: 0.48, s: 5 },
    { x: 0.32, y: 0.24, z: 0.15, r: 0.34, s: 12 },
    { x: -0.3, y: 0.26, z: -0.1, r: 0.36, s: 21 },
  ];
  const parts: THREE.BufferGeometry[] = [];
  for (const pf of puffs) {
    const g = new THREE.IcosahedronGeometry(pf.r, 1);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const bump = 0.84 + Math.sin(vx * 5 + pf.s) * 0.14 + Math.cos(vz * 4.5 + pf.s) * 0.12;
      pos.setXYZ(i, vx * bump + pf.x, vy * bump * 0.72 + pf.y, vz * bump + pf.z);
    }
    g.computeVertexNormals();
    parts.push(prepForMerge(g));
    g.dispose();
  }
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  if (!merged) throw new Error('Failed to merge shrub geometry');
  return merged;
}

const ROAD_SURFACE_Y = ROAD_Y + 0.04;

/**
 * Curved continuous highway strip extending from behind the van (-42m) straight ahead (+126m).
 * Curves gently into the horizon using the shared `roadCurveOffsetZ` function.
 */
function buildHighwayGeometry(env: EnvironmentPreset): THREE.BufferGeometry {
  const len = 168;
  const width = ROAD_HALF_WIDTH * 2;
  const geo = new THREE.PlaneGeometry(len, width, 96, 4);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + 42; // spans -42 .. +126
    const localZ = pos.getZ(i);
    const curveZ = roadCurveOffsetZ(x, env);
    // Subtle road crown with edges tucked cleanly below center so zero seams appear against shoulder embankment
    const edgeDrop = Math.abs(localZ) >= ROAD_HALF_WIDTH - 0.05 ? -0.08 : 0;
    pos.setXYZ(i, x, ROAD_SURFACE_Y + edgeDrop, localZ + curveZ);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Organic elevation helper keeping the entire highway bed recessed strictly below ROAD_SURFACE_Y
 * (zero z-fighting on straight OR curved segments!) while lifting rolling terrain on both sides and horizon.
 */
function corridorTerrainHeight(x: number, z: number, preset: EnvironmentPreset): number {
  const rc = roadCurveOffsetZ(x, preset);
  const lateral = Math.abs(z - rc);
  const roadBedHalf = ROAD_HALF_WIDTH + 1.05;
  const shoulderOuter = ROAD_HALF_WIDTH + 4.8;

  // Strictly sink terrain beneath the entire road bed so coarse terrain triangles NEVER poke through pavement
  const distFromRoad = Math.max(0, lateral - roadBedHalf);
  const bedBlend = Math.min(1, Math.max(0, (lateral - (ROAD_HALF_WIDTH + 0.4)) / (shoulderOuter - (ROAD_HALF_WIDTH + 0.4))));
  const bedSmooth = bedBlend * bedBlend * (3 - 2 * bedBlend);
  const roadBaseY = ROAD_Y - 0.42 + bedSmooth * 0.34; // -0.42 under road -> -0.08 at outer shoulder

  if (preset === 'city') {
    return ROAD_Y - 0.22;
  }

  // Distant horizon wall directly ahead (x > 64) lifts alpine ridges right across the windshield!
  const aheadDist = Math.max(0, x - 62);
  const aheadRamp = Math.min(1, aheadDist / 52);

  if (lateral <= roadBedHalf) {
    return ROAD_Y - 0.42;
  }

  if (preset === 'lakeside') {
    // Open wide shimmering lake basin on the left side AND curling gracefully ahead
    const isLeftSide = z < rc - (ROAD_HALF_WIDTH + 1.05);
    if (isLeftSide && x < 98) {
      const bank = Math.min(1, distFromRoad / 7);
      const farShore = Math.max(0, (-z - 38) / 28);
      const farAhead = Math.max(0, (x - 84) / 22);
      const ridge = fbm2D(x * 0.05, z * 0.05, 3, 41);
      return roadBaseY - 0.72 * bank + (farShore * farShore * (10 + ridge * 24)) + farAhead * (8 + ridge * 16);
    }
    const rightRamp = Math.min(1, Math.max(0, lateral - shoulderOuter) / 22);
    const n = fbm2D(x * 0.055, z * 0.055, 3, 19);
    return roadBaseY + rightRamp * rightRamp * (2.5 + n * 10.5) + aheadRamp * aheadRamp * (6 + n * 18) * bedSmooth;
  }

  const liftDist = Math.max(0, lateral - shoulderOuter);
  const ramp = Math.min(1, liftDist / 24);
  const smoothSide = ramp * ramp * (3 - 2 * ramp);

  if (preset === 'mountain') {
    const r1 = fbm2D(x * 0.048, z * 0.048, 4, 11);
    const r2 = fbm2D(x * 0.12 + 7, z * 0.11 - 3, 3, 29);
    const sideLift = smoothSide * (r1 * 12.5 + r2 * 2.5);
    const backLift = Math.pow(Math.max(0, liftDist - 16) / 48, 1.5) * (14 + r1 * 20);
    // Majestic peaks right on the windshield horizon beyond road curve (don't swallow the road!)
    const horizPeak = aheadRamp * aheadRamp * Math.min(1, liftDist / 8 + Math.max(0, (x - 106) / 14)) * (16 + r1 * 24);
    return roadBaseY + sideLift + backLift + horizPeak;
  }

  if (preset === 'forest') {
    const fl = fbm2D(x * 0.07, z * 0.07, 3, 83);
    const sideLift = smoothSide * (fl * 4.5);
    const horiz = aheadRamp * aheadRamp * Math.min(1, liftDist / 10 + Math.max(0, (x - 104) / 16)) * (6 + fl * 12);
    return roadBaseY + sideLift + horiz;
  }

  // Countryside rolling hills
  const hill = fbm2D(x * 0.036, z * 0.036, 3, 55);
  const det = fbm2D(x * 0.14, z * 0.14, 2, 71);
  return roadBaseY + smoothSide * (hill * 4.2 + det * 0.7) + aheadRamp * aheadRamp * (hill * 9.5) * Math.min(1, liftDist / 10);
}

function smooth01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

interface SpatialTransitionFilter {
  mode: 'origin' | 'dest';
  frontX: number;
  band: number;
}

function spatialWeight(wx: number, filter?: SpatialTransitionFilter): number {
  if (!filter) return 1;
  const u = (wx - (filter.frontX - filter.band * 0.5)) / filter.band;
  const s = smooth01(u);
  return filter.mode === 'dest' ? s : 1 - s;
}

const _cGrassMtn = new THREE.Color(0x314930);
const _cGrassCountry = new THREE.Color(0x456633);
const _cGrassForest = new THREE.Color(0x223820);
const _cField = new THREE.Color(0x6d6a36);
const _cMoss = new THREE.Color(0x283a27);
const _cRock = new THREE.Color(0x4a5054);
const _cSnow = new THREE.Color(0xd2dce4);
const _cShore = new THREE.Color(0x4d4537);
const _cCityGround = new THREE.Color(0x232833);

function writeTerrainVertexColor(x: number, z: number, y: number, preset: EnvironmentPreset, out: THREE.Color) {
  if (preset === 'city') {
    out.copy(_cCityGround);
    return;
  }
  const cGrass = preset === 'countryside' ? _cGrassCountry : preset === 'forest' ? _cGrassForest : _cGrassMtn;
  const n = fbm2D(x * 0.09, z * 0.09, 2, 17);
  if (preset === 'lakeside' && y < ROAD_Y - 0.1) {
    out.copy(_cShore).lerp(_cMoss, Math.max(0, Math.min(1, (y - ROAD_Y + 0.85) * 1.4)));
  } else if (y > 16.5 && preset === 'mountain') {
    out.copy(_cRock).lerp(_cSnow, Math.min(1, (y - 16.5) / 6.5));
  } else if (y > 7.0 && (preset === 'mountain' || preset === 'lakeside')) {
    out.copy(cGrass).lerp(_cRock, Math.min(1, (y - 7.0) / 9));
  } else if (preset === 'countryside' && n > 0.54) {
    out.copy(cGrass).lerp(_cField, (n - 0.54) * 1.6);
  } else {
    out.copy(cGrass).lerp(_cMoss, n * 0.6);
  }
}

/**
 * Full 360-degree terrain mesh wrapping LEFT (-Z), RIGHT (+Z), AHEAD (+X), and BEHIND (-X) of the camper van.
 */
function buildUnifiedTerrainMesh(
  preset: EnvironmentPreset,
  tex: ProceduralTextureSet,
  segX: number,
  segZ: number,
): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(176, 152, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + 44; // spans -44 .. +132 (heavily forward!)
    const z = pos.getZ(i);      // spans -76 .. +76 (both sides!)
    const y = corridorTerrainHeight(x, z, preset);
    pos.setXYZ(i, x, y, z);

    writeTerrainVertexColor(x, z, y, preset, tmp);
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: tex.grassMap,
    bumpMap: tex.grassBump,
    bumpScale: 0.08,
    roughness: 0.9,
    metalness: 0.02,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Scrolling InstancedMesh tree record so trees visible ahead out the windshield smoothly approach
 * and glide past BOTH left and right side windows synchronously during travel.
 */
interface ScrollTreeSpot {
  baseX: number;
  offsetZ: number; // lateral distance from road centerline (+right, -left)
  s: number;
  rot: number;
  tint: number;
  lean: number;
}

interface ScrollForestHandle {
  group: THREE.Group;
  trunks: THREE.InstancedMesh;
  canopies: THREE.InstancedMesh;
  spots: ScrollTreeSpot[];
  updateScroll: (
    scrollDistance: number,
    swayZ: number,
    curveZFn: (x: number) => number,
    heightFn: (x: number, z: number) => number,
    filter?: SpatialTransitionFilter,
    excludeSpan?: { minX: number; maxX: number },
  ) => void;
}

function buildScrollForest(
  preset: 'pine' | 'broadleaf',
  spots: ScrollTreeSpot[],
  trunkGeo: THREE.BufferGeometry,
  canopyGeo: THREE.BufferGeometry,
  trunkMat: THREE.MeshStandardMaterial,
  canopyMat: THREE.MeshStandardMaterial,
  env: EnvironmentPreset,
): ScrollForestHandle {
  const group = new THREE.Group();
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, Math.max(1, spots.length));
  const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, Math.max(1, spots.length));
  trunks.frustumCulled = false;
  canopies.frustumCulled = false;

  spots.forEach((sp, i) => {
    if (preset === 'pine') {
      _col.setRGB(0.08 + sp.tint * 0.06, 0.17 + sp.tint * 0.11, 0.11 + sp.tint * 0.05);
    } else {
      _col.setRGB(0.14 + sp.tint * 0.12, 0.27 + sp.tint * 0.15, 0.11 + sp.tint * 0.06);
    }
    canopies.setColorAt(i, _col);
  });
  if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;

  const updateScroll = (
    scrollDistance: number,
    swayZ: number,
    curveZFn: (x: number) => number,
    heightFn: (x: number, z: number) => number,
    filter?: SpatialTransitionFilter,
    excludeSpan?: { minX: number; maxX: number },
  ) => {
    for (let i = 0; i < spots.length; i++) {
      const sp = spots[i];
      const wx = wrapCorridorX(sp.baseX, scrollDistance, CORRIDOR_MIN_X, CORRIDOR_MAX_X);
      const inTunnel = Boolean(excludeSpan && wx >= excludeSpan.minX && wx <= excludeSpan.maxX && Math.abs(sp.offsetZ) < 16.5);
      const w = inTunnel ? 0 : spatialWeight(wx, filter);
      if (w <= 0.015) {
        _p.set(wx, -60, 0);
        _s.set(0, 0, 0);
        _m.compose(_p, _q, _s);
      } else {
        const wz = curveZFn(wx) + sp.offsetZ;
        const wy = heightFn(wx, wz) - 0.14;
        _e.set(sp.lean, sp.rot, sp.lean * 0.7 + swayZ);
        _q.setFromEuler(_e);
        _p.set(wx, wy, wz);
        const effS = sp.s * w;
        _s.set(effS * (preset === 'pine' ? 0.92 : 1.0), effS, effS * (preset === 'pine' ? 0.92 : 1.0));
        _m.compose(_p, _q, _s);
      }
      trunks.setMatrixAt(i, _m);
      canopies.setMatrixAt(i, _m);
    }
    trunks.instanceMatrix.needsUpdate = true;
    canopies.instanceMatrix.needsUpdate = true;
  };

  updateScroll(
    0,
    0,
    (x) => roadCurveOffsetZ(x, env),
    (x, z) => corridorTerrainHeight(x, z, env),
  );
  group.add(trunks, canopies);
  return { group, trunks, canopies, spots, updateScroll };
}

function buildCottage(
  sidingMat: THREE.MeshStandardMaterial,
  roofMat: THREE.MeshStandardMaterial,
  trimMat: THREE.MeshStandardMaterial,
  winMat: THREE.MeshBasicMaterial,
  stoneMat: THREE.MeshStandardMaterial,
): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(5.2, 2.8, 3.8), sidingMat);
  body.position.y = 1.4;
  g.add(body);
  const base = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.45, 4.0), stoneMat);
  base.position.y = 0.22;
  g.add(base);
  const roofShape = new THREE.Shape();
  roofShape.moveTo(-3.0, 0);
  roofShape.lineTo(0, 1.85);
  roofShape.lineTo(3.0, 0);
  roofShape.closePath();
  const roofGeo = new THREE.ExtrudeGeometry(roofShape, {
    depth: 4.5,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  roofGeo.translate(0, 2.75, -2.25);
  const roof = new THREE.Mesh(roofGeo, roofMat);
  g.add(roof);
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.62, 2.1, 0.62), stoneMat);
  chimney.position.set(1.5, 4.15, -0.8);
  g.add(chimney);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.14, 0.76), trimMat);
  cap.position.set(1.5, 5.2, -0.8);
  g.add(cap);
  const porchDeck = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.22, 1.2), trimMat);
  porchDeck.position.set(0, 0.16, 2.35);
  g.add(porchDeck);
  const porchRoof = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.12, 1.3), roofMat);
  porchRoof.position.set(0, 2.25, 2.35);
  porchRoof.rotation.x = 0.18;
  g.add(porchRoof);
  [-1.55, 1.55].forEach((wx) => {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.05, 0.12), trimMat);
    frame.position.set(wx, 1.55, 1.9);
    g.add(frame);
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.86), winMat);
    pane.position.set(wx, 1.55, 1.97);
    g.add(pane);
  });
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.88, 1.85, 0.12), trimMat);
  door.position.set(0, 1.1, 1.91);
  g.add(door);
  return g;
}

export function buildOutdoorWorlds(
  tex: ProceduralTextureSet,
  maxAnisotropy: number,
  isSoftwareGl: boolean,
): OutdoorWorldController {
  const root = new THREE.Group();
  root.name = 'OutdoorWorlds';

  let activeEnv: EnvironmentPreset = 'mountain';
  let activeTime: TimeOfDay = 'night';
  let activeRainIntensity = 0.58;
  let smoothedRainIntensity = 0.58;
  let smoothedWetness = 0.78;
  let activeRainPreset: RainPreset = 'medium';
  let activeQuality: QualityPreset = 'high';
  let windStrength = 0.45;
  let lightningFlash = 0;
  let nextLightningAt = 6.0;
  let lastScrollApplied = -1;
  let lastTransSig = '';
  let lastNormalUpdateT = -1;
  let wasTransitioning = false;

  // --- 1. ATMOSPHERIC SKY DOME ---
  const skyUniforms = {
    uZenith: { value: new THREE.Color(0x091122) },
    uHorizon: { value: new THREE.Color(0x1b2d47) },
    uCloudTint: { value: new THREE.Color(0x28364a) },
    uCloudCover: { value: 0.68 },
    uTime: { value: 0 },
    uWind: { value: 0.4 },
    uSunDir: { value: new THREE.Vector3(0.82, 0.24, -0.45).normalize() },
    uSunColor: { value: new THREE.Color(0xdce8ff) },
    uFlash: { value: 0 },
  };
  const skyGeo = new THREE.SphereGeometry(190, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uCloudTint;
      uniform float uCloudCover;
      uniform float uTime;
      uniform float uWind;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uFlash;
      varying vec3 vWorldDir;

      float hash2(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash2(i);
        float b = hash2(i + vec2(1.0, 0.0));
        float c = hash2(i + vec2(0.0, 1.0));
        float d = hash2(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * vnoise(p);
          p *= 2.03;
          a *= 0.5;
        }
        return v;
      }
      void main() {
        float h = clamp(vWorldDir.y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uZenith, pow(h, 0.58));
        float sunDot = max(dot(normalize(vWorldDir), normalize(uSunDir)), 0.0);
        float disc = smoothstep(0.996, 0.9992, sunDot) * (1.0 - uCloudCover * 0.85);
        float halo = pow(sunDot, 12.0) * 0.35 * (1.0 - uCloudCover * 0.65);
        col += uSunColor * (disc * 1.4 + halo);
        if (vWorldDir.y > 0.02) {
          vec2 uv = vWorldDir.xz / (vWorldDir.y + 0.24) * 1.35;
          vec2 drift = vec2(uTime * (0.012 + uWind * 0.025), uTime * 0.004);
          float c1 = fbm(uv + drift);
          float c2 = fbm(uv * 2.1 - drift * 0.6 + 3.4);
          float cloudVal = smoothstep(0.68 - uCloudCover * 0.44, 0.92 - uCloudCover * 0.12, c1 * 0.72 + c2 * 0.28);
          float horizonFade = smoothstep(0.02, 0.22, vWorldDir.y);
          vec3 cloudCol = mix(uCloudTint * 0.72, uCloudTint * 1.2, c2);
          col = mix(col, cloudCol, cloudVal * horizonFade * (0.42 + uCloudCover * 0.48));
        }
        col += vec3(0.72, 0.84, 1.0) * uFlash * (0.35 + (1.0 - h) * 0.65);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  root.add(skyDome);

  // --- Shared PBR Outdoor Materials ---
  const barkMat = new THREE.MeshStandardMaterial({
    color: 0x6b5848,
    map: tex.barkMap,
    bumpMap: tex.barkBump,
    bumpScale: 0.06,
    roughness: 0.94,
    metalness: 0.0,
  });
  const pineCanopyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0.02 });
  const broadleafCanopyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.02 });
  const shrubMat = new THREE.MeshStandardMaterial({ color: 0x3b5834, roughness: 0.86, metalness: 0.02 });
  const highwayMat = new THREE.MeshStandardMaterial({
    color: 0xbfc8d4,
    map: tex.highwayRoadMap,
    bumpMap: tex.asphaltBump,
    bumpScale: 0.025,
    roughness: 0.42,
    metalness: 0.14,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const guardrailMat = new THREE.MeshStandardMaterial({ color: 0x564637, roughness: 0.85, metalness: 0.04 });
  const reflectorMat = new THREE.MeshBasicMaterial({ color: 0xffd27a });
  const sidingMat = new THREE.MeshStandardMaterial({ color: 0xd8cbb8, map: tex.sidingMap, roughness: 0.82 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x4d342b, roughness: 0.86 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x3d3026, roughness: 0.76 });
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x62666b, roughness: 0.92 });
  const cottageWinMat = new THREE.MeshBasicMaterial({ color: 0xffc878 });

  // Shared geometries
  const pineTrunkGeo = new THREE.CylinderGeometry(0.11, 0.22, 2.2, 7);
  pineTrunkGeo.translate(0, 1.1, 0);
  const pineCanopyGeo = buildOrganicPineCanopyGeo();

  const oakTrunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 2.7, 7);
  oakTrunkGeo.translate(0, 1.35, 0);
  const oakCanopyGeo = buildOrganicBroadleafCanopyGeo();

  const shrubGeo = buildShrubGeo();

  // --- 2. CONTINUOUS FORWARD HIGHWAY (Visible straight out the front windshield & side windows!) ---
  tex.highwayRoadMap.repeat.set(ROAD_REPEAT_X, 1);
  tex.highwayRoadMap.anisotropy = Math.max(1, maxAnisotropy);
  const roadMeshes: Record<EnvironmentPreset, THREE.Mesh> = {
    mountain: new THREE.Mesh(buildHighwayGeometry('mountain'), highwayMat),
    lakeside: new THREE.Mesh(buildHighwayGeometry('lakeside'), highwayMat),
    countryside: new THREE.Mesh(buildHighwayGeometry('countryside'), highwayMat),
    forest: new THREE.Mesh(buildHighwayGeometry('forest'), highwayMat),
    city: new THREE.Mesh(buildHighwayGeometry('city'), highwayMat),
  };
  (Object.keys(roadMeshes) as EnvironmentPreset[]).forEach((k) => {
    roadMeshes[k].receiveShadow = true;
    root.add(roadMeshes[k]);
  });

  // Reusable morphing road mesh shown only during continuous dual-biome transitions
  const blendedRoadGeo = buildHighwayGeometry('mountain');
  const blendedRoadBaseX = new Float32Array(blendedRoadGeo.attributes.position.count);
  const blendedRoadLocalZ = new Float32Array(blendedRoadGeo.attributes.position.count);
  const blendedRoadY = new Float32Array(blendedRoadGeo.attributes.position.count);
  {
    const rp = blendedRoadGeo.attributes.position;
    for (let i = 0; i < rp.count; i++) {
      const rx = rp.getX(i);
      blendedRoadBaseX[i] = rx;
      blendedRoadLocalZ[i] = rp.getZ(i) - roadCurveOffsetZ(rx, 'mountain');
      blendedRoadY[i] = rp.getY(i);
    }
  }
  const blendedRoadMesh = new THREE.Mesh(blendedRoadGeo, highwayMat);
  blendedRoadMesh.receiveShadow = true;
  blendedRoadMesh.visible = false;
  root.add(blendedRoadMesh);

  // Van twin headlight beam wash on highway straight ahead (Evening/Night)
  const headlightWashMat = new THREE.MeshBasicMaterial({
    map: tex.mistTex,
    color: 0xffebc2,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const beamLeft = new THREE.Mesh(new THREE.PlaneGeometry(24, 3.8), headlightWashMat);
  beamLeft.rotation.x = -Math.PI / 2;
  beamLeft.position.set(14.5, ROAD_SURFACE_Y + 0.028, -0.85);
  beamLeft.renderOrder = 1;
  const beamRight = new THREE.Mesh(new THREE.PlaneGeometry(24, 3.8), headlightWashMat);
  beamRight.rotation.x = -Math.PI / 2;
  beamRight.position.set(14.5, ROAD_SURFACE_Y + 0.028, 0.85);
  beamRight.renderOrder = 1;
  root.add(beamLeft, beamRight);

  // Scrolling roadside wooden posts & glowing highway reflectors flanking BOTH sides of road
  const POST_COUNT = 26;
  const postGeo = new THREE.BoxGeometry(0.11, 0.85, 0.11);
  const postReflGeo = new THREE.BoxGeometry(0.06, 0.12, 0.08);
  const postsInst = new THREE.InstancedMesh(postGeo, guardrailMat, POST_COUNT * 2);
  const reflInst = new THREE.InstancedMesh(postReflGeo, reflectorMat, POST_COUNT * 2);
  postsInst.frustumCulled = false;
  reflInst.frustumCulled = false;
  root.add(postsInst, reflInst);

  // Scrolling foreground roadside shrubs (both sides of the highway!)
  const SHRUB_COUNT = 46;
  const shrubSpots = Array.from({ length: SHRUB_COUNT }, (_, i) => {
    const side = i % 2 === 0 ? -1 : 1;
    return {
      baseX: CORRIDOR_MIN_X + (i / SHRUB_COUNT) * (CORRIDOR_MAX_X - CORRIDOR_MIN_X) + (hash2D(i, 1, 9) - 0.5) * 3,
      offsetZ: side * (ROAD_HALF_WIDTH + 1.3 + hash2D(i, 2, 9) * 3.8),
      s: 0.72 + hash2D(i, 3, 9) * 0.85,
      rot: i * 1.1,
    };
  });
  const shrubInst = new THREE.InstancedMesh(shrubGeo, shrubMat, SHRUB_COUNT);
  shrubInst.frustumCulled = false;
  root.add(shrubInst);

  const updateRoadsidePostsAndShrubs = (
    scrollDistance: number,
    curveZFn: (x: number) => number,
    heightFn: (x: number, z: number) => number,
    filter?: SpatialTransitionFilter,
    excludeSpan?: { minX: number; maxX: number },
  ) => {
    const spacing = (CORRIDOR_MAX_X - CORRIDOR_MIN_X) / POST_COUNT;
    let idx = 0;
    for (let i = 0; i < POST_COUNT; i++) {
      const wx = wrapCorridorX(CORRIDOR_MIN_X + i * spacing, scrollDistance, CORRIDOR_MIN_X, CORRIDOR_MAX_X);
      const rc = curveZFn(wx);
      const inTunnel = Boolean(excludeSpan && wx >= excludeSpan.minX && wx <= excludeSpan.maxX);
      const w = inTunnel ? 0 : spatialWeight(wx, filter);
      for (const side of [-1, 1]) {
        if (w <= 0.02) {
          _p.set(wx, -60, 0);
          _s.set(0, 0, 0);
          _q.identity();
          _m.compose(_p, _q, _s);
          postsInst.setMatrixAt(idx, _m);
          reflInst.setMatrixAt(idx, _m);
        } else {
          const wz = rc + side * (ROAD_HALF_WIDTH + 0.35);
          _q.identity();
          _s.set(w, w, w);
          _p.set(wx, ROAD_Y + 0.42 * w, wz);
          _m.compose(_p, _q, _s);
          postsInst.setMatrixAt(idx, _m);
          _p.set(wx, ROAD_Y + 0.72 * w, wz - side * 0.04);
          _m.compose(_p, _q, _s);
          reflInst.setMatrixAt(idx, _m);
        }
        idx++;
      }
    }
    postsInst.instanceMatrix.needsUpdate = true;
    reflInst.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < SHRUB_COUNT; i++) {
      const sp = shrubSpots[i];
      const wx = wrapCorridorX(sp.baseX, scrollDistance, CORRIDOR_MIN_X, CORRIDOR_MAX_X);
      const inTunnel = Boolean(excludeSpan && wx >= excludeSpan.minX && wx <= excludeSpan.maxX && Math.abs(sp.offsetZ) < 15.5);
      const w = inTunnel ? 0 : spatialWeight(wx, filter);
      if (w <= 0.02) {
        _p.set(wx, -60, 0);
        _s.set(0, 0, 0);
        _q.identity();
        _m.compose(_p, _q, _s);
      } else {
        const wz = curveZFn(wx) + sp.offsetZ;
        const wy = heightFn(wx, wz) - 0.04;
        _e.set(0, sp.rot, 0);
        _q.setFromEuler(_e);
        _p.set(wx, wy, wz);
        const effS = sp.s * w;
        _s.set(effS, effS * (0.85 + (i % 3) * 0.12), effS);
        _m.compose(_p, _q, _s);
      }
      shrubInst.setMatrixAt(i, _m);
    }
    shrubInst.instanceMatrix.needsUpdate = true;
  };

  // --- 3. 5 UNIFIED 360° BIOME GROUPS ---
  const segX = isSoftwareGl ? 36 : 56;
  const segZ = isSoftwareGl ? 30 : 44;

  // Reusable unified morphing terrain mesh shown ONLY during active dual-biome transitions (zero z-fighting!)
  const blendedTerrainMesh = buildUnifiedTerrainMesh('mountain', tex, segX, segZ);
  blendedTerrainMesh.visible = false;
  const blendedBaseXZ = new Float32Array(blendedTerrainMesh.geometry.attributes.position.count * 2);
  {
    const tp = blendedTerrainMesh.geometry.attributes.position;
    for (let i = 0; i < tp.count; i++) {
      blendedBaseXZ[i * 2] = tp.getX(i);
      blendedBaseXZ[i * 2 + 1] = tp.getZ(i);
    }
  }
  root.add(blendedTerrainMesh);

  // Helper to generate corridor tree spots lining BOTH left (-Z) and right (+Z) sides
  function makeCorridorTreeSpots(count: number, seed: number, minLat: number, maxLat: number, skipLeftLake = false): ScrollTreeSpot[] {
    const out: ScrollTreeSpot[] = [];
    for (let i = 0; i < count; i++) {
      const baseX = CORRIDOR_MIN_X + hash2D(i, 1, seed) * (CORRIDOR_MAX_X - CORRIDOR_MIN_X);
      let side = i % 2 === 0 ? -1 : 1;
      if (skipLeftLake && side < 0 && hash2D(i, 8, seed) < 0.72) side = 1; // keep left lake shoreline open!
      const lat = minLat + hash2D(i, 2, seed) * (maxLat - minLat);
      out.push({
        baseX,
        offsetZ: side * lat,
        s: 0.78 + hash2D(i, 3, seed) * 1.1,
        rot: hash2D(i, 4, seed) * Math.PI * 2,
        tint: hash2D(i, 5, seed),
        lean: (hash2D(i, 7, seed) - 0.5) * 0.08,
      });
    }
    return out;
  }

  // A. MOUNTAIN RETREAT (winding alpine road, towering distant peaks ahead, flanking pines & valley mist)
  const mountainGroup = new THREE.Group();
  mountainGroup.name = 'EnvMountain';
  const mtnTerrain = buildUnifiedTerrainMesh('mountain', tex, segX, segZ);
  mountainGroup.add(mtnTerrain);
  const mtnForest = buildScrollForest(
    'pine',
    makeCorridorTreeSpots(isSoftwareGl ? 96 : 136, 101, 6.2, 34),
    pineTrunkGeo,
    pineCanopyGeo,
    barkMat,
    pineCanopyMat,
    'mountain',
  );
  mountainGroup.add(mtnForest.group);
  const mistBanks: THREE.Mesh[] = [];
  const mistMat = new THREE.MeshBasicMaterial({
    map: tex.mistTex,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    color: 0xd0deeb,
  });
  for (let i = 0; i < 6; i++) {
    const bank = new THREE.Mesh(new THREE.PlaneGeometry(34, 9), mistMat);
    bank.position.set(42 + (i % 3) * 20, 3.2 + (i % 2) * 2.5, -24 + i * 9.5);
    bank.rotation.y = -Math.PI / 2;
    mountainGroup.add(bank);
    mistBanks.push(bank);
  }
  root.add(mountainGroup);

  // B. LAKESIDE (curved coastal highway hugging reflective alpine lake on left AND ahead!)
  const lakesideGroup = new THREE.Group();
  lakesideGroup.name = 'EnvLakeside';
  const lakeTerrain = buildUnifiedTerrainMesh('lakeside', tex, segX, segZ);
  lakesideGroup.add(lakeTerrain);
  const lakeForest = buildScrollForest(
    'pine',
    makeCorridorTreeSpots(isSoftwareGl ? 76 : 108, 202, 6.6, 30, true),
    pineTrunkGeo,
    pineCanopyGeo,
    barkMat,
    pineCanopyMat,
    'lakeside',
  );
  lakesideGroup.add(lakeForest.group);
  const waterUniforms = {
    uTime: { value: 0 },
    uRain: { value: 0.58 },
    uSkyZenith: { value: new THREE.Color(0x0b1628) },
    uSkyHorizon: { value: new THREE.Color(0x284363) },
    uSunDir: { value: new THREE.Vector3(0.82, 0.24, -0.45).normalize() },
    uSunColor: { value: new THREE.Color(0xdce8ff) },
    uFlash: { value: 0 },
  };
  const lakeGeo = new THREE.PlaneGeometry(148, 56, 32, 20);
  lakeGeo.rotateX(-Math.PI / 2);
  const lakeMat = new THREE.ShaderMaterial({
    uniforms: waterUniforms,
    vertexShader: `
      uniform float uTime;
      varying vec3 vWorldPos;
      void main() {
        vec3 p = position;
        p.y += sin(p.x * 0.42 + uTime * 1.2) * 0.04 + cos(p.z * 0.62 - uTime * 0.9) * 0.035;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uRain;
      uniform vec3 uSkyZenith;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uFlash;
      varying vec3 vWorldPos;
      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float rx = sin(vWorldPos.x * 1.4 + uTime * 2.1) * 0.04;
        float rz = cos(vWorldPos.z * 1.9 - uTime * 1.6) * 0.04;
        float ripple = 0.0;
        if (uRain > 0.05) {
          vec2 cell = fract(vWorldPos.xz * 0.55) - 0.5;
          float phase = fract(uTime * 1.2 + floor(vWorldPos.x * 0.55) * 0.37 + floor(vWorldPos.z * 0.55) * 0.71);
          float d = length(cell);
          ripple = sin((d - phase * 0.45) * 42.0) * smoothstep(0.42, 0.0, d) * (1.0 - phase) * uRain * 0.14;
        }
        vec3 normal = normalize(vec3(rx + ripple, 1.0, rz + ripple));
        float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), 3.2);
        vec3 reflDir = reflect(-viewDir, normal);
        vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, clamp(reflDir.y * 1.6, 0.0, 1.0));
        float spec = pow(max(dot(reflDir, normalize(uSunDir)), 0.0), 64.0) * (1.0 - uRain * 0.55);
        vec3 deepWater = vec3(0.03, 0.07, 0.11);
        vec3 col = mix(deepWater, skyRefl, clamp(0.28 + fresnel * 0.72, 0.0, 1.0));
        col += uSunColor * spec * 1.25 + vec3(0.65, 0.8, 1.0) * uFlash * 0.45;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const lakeMesh = new THREE.Mesh(lakeGeo, lakeMat);
  lakeMesh.position.set(34, ROAD_Y - 0.34, -32);
  lakesideGroup.add(lakeMesh);
  root.add(lakesideGroup);

  // C. COUNTRYSIDE (rolling green/golden meadows, oak trees & scrolling cozy timber cottages!)
  const countryGroup = new THREE.Group();
  countryGroup.name = 'EnvCountryside';
  const countryTerrain = buildUnifiedTerrainMesh('countryside', tex, segX, segZ);
  countryGroup.add(countryTerrain);
  const countryForest = buildScrollForest(
    'broadleaf',
    makeCorridorTreeSpots(isSoftwareGl ? 62 : 88, 303, 8.2, 34),
    oakTrunkGeo,
    oakCanopyGeo,
    barkMat,
    broadleafCanopyMat,
    'countryside',
  );
  countryGroup.add(countryForest.group);
  const countryCottages: Array<{ mesh: THREE.Group; baseX: number; offsetZ: number; rotY: number }> = [
    { mesh: buildCottage(sidingMat, roofMat, trimMat, cottageWinMat, stoneMat), baseX: 26, offsetZ: -15.5, rotY: 0.12 },
    { mesh: buildCottage(sidingMat, roofMat, trimMat, cottageWinMat, stoneMat), baseX: 62, offsetZ: 16.5, rotY: Math.PI - 0.18 },
    { mesh: buildCottage(sidingMat, roofMat, trimMat, cottageWinMat, stoneMat), baseX: 98, offsetZ: -19.0, rotY: 0.25 },
    { mesh: buildCottage(sidingMat, roofMat, trimMat, cottageWinMat, stoneMat), baseX: -12, offsetZ: 17.5, rotY: Math.PI + 0.1 },
  ];
  countryCottages.forEach((c) => countryGroup.add(c.mesh));
  root.add(countryGroup);

  // D. FOREST RETREAT (dense cathedral of pine & oak trees lining BOTH sides of the forest road!)
  const forestGroup = new THREE.Group();
  forestGroup.name = 'EnvForest';
  const forestTerrain = buildUnifiedTerrainMesh('forest', tex, segX, segZ);
  forestGroup.add(forestTerrain);
  const fPines = buildScrollForest(
    'pine',
    makeCorridorTreeSpots(isSoftwareGl ? 92 : 128, 404, 5.8, 28),
    pineTrunkGeo,
    pineCanopyGeo,
    barkMat,
    pineCanopyMat,
    'forest',
  );
  const fOaks = buildScrollForest(
    'broadleaf',
    makeCorridorTreeSpots(isSoftwareGl ? 42 : 64, 419, 6.2, 26),
    oakTrunkGeo,
    oakCanopyGeo,
    barkMat,
    broadleafCanopyMat,
    'forest',
  );
  forestGroup.add(fPines.group, fOaks.group);
  const sunShaftMat = new THREE.MeshBasicMaterial({
    map: tex.mistTex,
    color: 0xffebc2,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const sunShafts: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const shaft = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 16), sunShaftMat);
    shaft.position.set(16 + i * 16, 5.2, (i % 2 === 0 ? -1 : 1) * 5.2);
    shaft.rotation.set(0, Math.PI / 2, 0.28);
    forestGroup.add(shaft);
    sunShafts.push(shaft);
  }
  root.add(forestGroup);

  // E. CITY NIGHT (wet urban boulevard straight ahead into skyline + scrolling streetlamps & animated traffic!)
  const cityGroup = new THREE.Group();
  cityGroup.name = 'EnvCity';
  const cityGround = new THREE.Mesh(
    new THREE.PlaneGeometry(180, 150),
    new THREE.MeshStandardMaterial({
      color: 0x2a2f3a,
      map: tex.asphaltMap,
      bumpMap: tex.asphaltBump,
      bumpScale: 0.02,
      roughnessMap: tex.asphaltRough,
      roughness: 0.42,
      metalness: 0.25,
    }),
  );
  cityGround.rotation.x = -Math.PI / 2;
  cityGround.position.set(44, ROAD_Y - 0.22, 0);
  cityGroup.add(cityGround);

  const towerMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.cityFacadeMap,
    emissive: 0xffffff,
    emissiveMap: tex.cityFacadeEmissive,
    emissiveIntensity: 1.2,
    roughness: 0.42,
    metalness: 0.45,
  });
  const roofCapMat = new THREE.MeshStandardMaterial({ color: 0x1e2430, roughness: 0.72, metalness: 0.35 });
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff4c3d });
  const beacons: THREE.Mesh[] = [];

  const cityTowers: Array<{ group: THREE.Group; baseX: number; offsetZ: number }> = [];
  for (let i = 0; i < 24; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const bw = 4.6 + hash2D(i, 1, 505) * 4.4;
    const bh = 9.0 + hash2D(i, 2, 505) * 22;
    const baseX = CORRIDOR_MIN_X + (i / 24) * (CORRIDOR_MAX_X - CORRIDOR_MIN_X) + (hash2D(i, 3, 505) - 0.5) * 4;
    const offsetZ = side * (11.5 + hash2D(i, 4, 505) * 14);

    const bGroup = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bw * 0.85), towerMat);
    base.position.y = bh / 2 + ROAD_Y;
    bGroup.add(base);
    const crownH = 2.6 + hash2D(i, 5, 505) * 4.5;
    const crown = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.7, crownH, bw * 0.6), towerMat);
    crown.position.y = bh + crownH / 2 + ROAD_Y;
    bGroup.add(crown);
    const parapet = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.74, 0.25, bw * 0.64), roofCapMat);
    parapet.position.y = bh + crownH + ROAD_Y;
    bGroup.add(parapet);
    if (bh > 19) {
      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.14, 3.6, 6), roofCapMat);
      spire.position.y = bh + crownH + 1.8 + ROAD_Y;
      bGroup.add(spire);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), beaconMat);
      beacon.position.y = bh + crownH + 3.7 + ROAD_Y;
      bGroup.add(beacon);
      beacons.push(beacon);
    }
    cityGroup.add(bGroup);
    cityTowers.push({ group: bGroup, baseX, offsetZ });
  }

  // Distant skyline cluster framing the straight-ahead windshield horizon
  const skyTowers: Array<{ mesh: THREE.Mesh; baseX: number; baseY: number; z: number; h: number }> = [];
  for (let i = 0; i < 8; i++) {
    const bw = 6 + (i % 3) * 2.5;
    const bh = 18 + hash2D(i, 9, 610) * 24;
    const bz = -28 + i * 8;
    const baseX = 114 + (i % 2) * 8;
    const baseY = bh / 2 + ROAD_Y;
    const skyTower = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bw * 0.9), towerMat);
    skyTower.position.set(baseX, baseY, bz);
    cityGroup.add(skyTower);
    skyTowers.push({ mesh: skyTower, baseX, baseY, z: bz, h: bh });
  }

  // Scrolling streetlamps lining BOTH sides of the urban highway
  const lampPoleMat = new THREE.MeshStandardMaterial({ color: 0x20242a, roughness: 0.4, metalness: 0.75 });
  const lampHaloMat = new THREE.MeshBasicMaterial({
    map: tex.mistTex,
    color: 0xffb868,
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const roadReflMat = new THREE.MeshBasicMaterial({
    map: tex.mistTex,
    color: 0xffb45c,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const streetLamps: Array<{ group: THREE.Group; baseX: number; side: number }> = [];
  for (let i = 0; i < 10; i++) {
    const baseX = CORRIDOR_MIN_X + (i / 10) * (CORRIDOR_MAX_X - CORRIDOR_MIN_X);
    for (const side of [-1, 1]) {
      const lg = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 4.6, 8), lampPoleMat);
      pole.position.y = ROAD_Y + 2.3;
      lg.add(pole);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 1.35), lampPoleMat);
      arm.position.set(0, ROAD_Y + 4.55, -side * 0.65);
      lg.add(arm);
      const halo = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.2), lampHaloMat);
      halo.position.set(0, ROAD_Y + 4.35, -side * 1.15);
      halo.rotation.y = Math.PI / 2;
      lg.add(halo);
      const streak = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 4.4), roadReflMat);
      streak.rotation.x = -Math.PI / 2;
      streak.position.set(0, ROAD_SURFACE_Y + 0.032, -side * 1.25);
      streak.renderOrder = 1;
      lg.add(streak);
      cityGroup.add(lg);
      streetLamps.push({ group: lg, baseX, side });
    }
  }
  root.add(cityGroup);

  // --- 4. SHARED TRAFFIC CARS (sparse world-space dt-integrated sedans!) ---
  const trafficGroup = new THREE.Group();
  const cars: Array<{
    group: THREE.Group;
    dir: 1 | -1;
    cruiseSpeed: number;
    currentSpeed: number;
    laneOffset: number;
    x: number;
    active: boolean;
    cooldownSec: number;
  }> = [];
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff4d4 });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff3b2f });
  const carGlassMat = new THREE.MeshStandardMaterial({ color: 0x0c1420, roughness: 0.12, metalness: 0.85 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.85, metalness: 0.1 });
  const carColors = [0x1c222d, 0x352222, 0x222c38, 0x1f2d28];
  const carShape = new THREE.Shape();
  carShape.moveTo(-1.12, 0.16);
  carShape.lineTo(1.12, 0.16);
  carShape.lineTo(1.14, 0.42);
  carShape.quadraticCurveTo(1.06, 0.56, 0.72, 0.58);
  carShape.lineTo(0.42, 0.59);
  carShape.quadraticCurveTo(0.18, 0.9, -0.05, 0.92);
  carShape.lineTo(-0.52, 0.9);
  carShape.quadraticCurveTo(-0.78, 0.72, -0.94, 0.58);
  carShape.lineTo(-1.12, 0.5);
  carShape.closePath();
  const carBodyGeo = new THREE.ExtrudeGeometry(carShape, {
    depth: 0.84,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  carBodyGeo.translate(0, 0, -0.42);
  const wheelGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.12, 12);
  wheelGeo.rotateX(Math.PI / 2);

  // Pool of 2 sedans max (combined with max 1 vehicle in livingRoadActors => strictly 0..3 total vehicles!)
  for (let i = 0; i < 2; i++) {
    const cg = new THREE.Group();
    const dir: 1 | -1 = i === 0 ? -1 : 1; // 0 = oncoming lane (-Z), 1 = same-direction lane (+Z)
    const body = new THREE.Mesh(
      carBodyGeo,
      new THREE.MeshStandardMaterial({ color: carColors[i % carColors.length], roughness: 0.24, metalness: 0.72 }),
    );
    cg.add(body);
    const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.19, 0.95), carGlassMat);
    sideGlass.position.set(-0.27, 0.72, 0);
    cg.add(sideGlass);
    [-0.72, 0.68].forEach((wx) => {
      [-0.44, 0.44].forEach((wz) => {
        const w = new THREE.Mesh(wheelGeo, wheelMat);
        w.position.set(wx, 0.18, wz);
        cg.add(w);
      });
    });
    [-0.28, 0.28].forEach((tz) => {
      const front = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.18), headMat);
      front.position.set(1.15, 0.38, tz);
      cg.add(front);
    });
    const rearBar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 0.72), tailMat);
    rearBar.position.set(-1.14, 0.41, 0);
    cg.add(rearBar);
    const beamGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(3.8, 1.4),
      new THREE.MeshBasicMaterial({ map: tex.mistTex, color: 0xffe8ba, transparent: true, opacity: 0.26, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    beamGlow.rotation.x = -Math.PI / 2;
    beamGlow.position.set(2.8, 0.025, 0);
    cg.add(beamGlow);
    cg.visible = false;
    trafficGroup.add(cg);
    cars.push({
      group: cg,
      dir,
      cruiseSpeed: dir > 0 ? 11.4 : 10.6,
      currentSpeed: dir > 0 ? 11.4 : 10.6,
      laneOffset: dir < 0 ? -2.25 : 2.15,
      x: dir < 0 ? 128 : 54,
      active: i === 0,
      cooldownSec: i === 0 ? 0 : 16,
    });
  }
  root.add(trafficGroup);

  // --- 4B. LIVING ROAD ACTORS (cows, goats, ducks, villagers, motorcycles, trucks, road work) & ZONE LANDMARKS (waterfall, bridge, tunnel, SPBU, warung, rice paddies, gantry, speedbumps) ---
  const livingActors = buildLivingRoadActors(tex);
  root.add(livingActors.root);

  const worldLandmarks = buildWorldLandmarks(tex);
  root.add(worldLandmarks.root);

  // --- 5. FULL-WRAP 3D RAIN (Front windshield + left & right side windows, dry cabin!) ---
  const MAX_RAIN = 620;
  const rainPositions = new Float32Array(MAX_RAIN * 6);
  const rainSeeds = new Float32Array(MAX_RAIN * 4);
  for (let i = 0; i < MAX_RAIN; i++) {
    rainSeeds[i * 4] = -5 + Math.random() * 32; // spans behind van through far ahead of windshield
    rainSeeds[i * 4 + 1] = Math.random() * 9.5 - 0.5;
    rainSeeds[i * 4 + 2] = (Math.random() - 0.5) * 26;
    rainSeeds[i * 4 + 3] = 0.75 + Math.random() * 0.55;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  const rainMat = new THREE.LineBasicMaterial({
    color: 0xc2d8ea,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
  });
  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  root.add(rainLines);

  // Distant storm lightning bolt positioned ahead across the windshield sky
  const boltGeo = new THREE.BufferGeometry();
  const boltVerts = new Float32Array(22 * 3);
  boltGeo.setAttribute('position', new THREE.BufferAttribute(boltVerts, 3));
  const boltMat = new THREE.LineBasicMaterial({ color: 0xe6f2ff, transparent: true, opacity: 0, depthWrite: false });
  const boltLine = new THREE.Line(boltGeo, boltMat);
  boltLine.frustumCulled = false;
  root.add(boltLine);

  const rebuildLightningBolt = () => {
    const bx = 56 + Math.random() * 30;
    const bz = -28 + Math.random() * 56;
    const attr = boltGeo.attributes.position as THREE.BufferAttribute;
    let cy = 32;
    let cz = bz;
    for (let i = 0; i < 22; i++) {
      attr.setXYZ(i, bx, cy, cz);
      cz += (Math.random() - 0.5) * 3.0;
      cy -= 1.45 + Math.random() * 0.65;
    }
    attr.needsUpdate = true;
  };

  const _tmpColA = new THREE.Color();
  const _tmpColB = new THREE.Color();

  function updateBlendedGeometry(
    origin: EnvironmentPreset,
    dest: EnvironmentPreset,
    t: number,
    frontX: number,
    forceNormals: boolean,
  ) {
    // 1. Morph highway road curve smoothly between origin and destination
    const rp = blendedRoadGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < rp.count; i++) {
      const rx = blendedRoadBaseX[i];
      const curveZ = blendRoadCurveZ(rx, origin, dest, t);
      rp.setXYZ(i, rx, blendedRoadY[i], blendedRoadLocalZ[i] + curveZ);
    }
    rp.needsUpdate = true;

    // 2. Morph unified terrain heights & vertex colors smoothly along frontX (zero z-fighting!)
    const tp = blendedTerrainMesh.geometry.attributes.position as THREE.BufferAttribute;
    const tc = blendedTerrainMesh.geometry.attributes.color as THREE.BufferAttribute;
    const halfBand = 18;
    const invBand = 1 / (halfBand * 2);

    for (let i = 0; i < tp.count; i++) {
      const x = blendedBaseXZ[i * 2];
      const z = blendedBaseXZ[i * 2 + 1];
      const localW = smooth01((x - (frontX - halfBand)) * invBand);
      const yA = corridorTerrainHeight(x, z, origin);
      const yB = corridorTerrainHeight(x, z, dest);
      let y = yA + (yB - yA) * localW;

      // Guarantee entire morphed road corridor stays strictly recessed below pavement
      const rc = blendRoadCurveZ(x, origin, dest, t);
      if (Math.abs(z - rc) <= ROAD_HALF_WIDTH + 1.08) {
        y = Math.min(y, ROAD_Y - 0.42);
      }

      tp.setY(i, y);

      writeTerrainVertexColor(x, z, yA, origin, _tmpColA);
      writeTerrainVertexColor(x, z, yB, dest, _tmpColB);
      _tmpColA.lerp(_tmpColB, localW);
      tc.setXYZ(i, _tmpColA.r, _tmpColA.g, _tmpColA.b);
    }
    tp.needsUpdate = true;
    tc.needsUpdate = true;

    if (forceNormals || Math.abs(t - lastNormalUpdateT) >= 0.018) {
      lastNormalUpdateT = t;
      blendedTerrainMesh.geometry.computeVertexNormals();
    }
  }

  function updateSingleBiomeProps(
    scrollDist: number,
    env: EnvironmentPreset,
    sway: number,
    curveZFn: (x: number) => number,
    heightFn: (x: number, z: number) => number,
    filter?: SpatialTransitionFilter,
    excludeSpan?: { minX: number; maxX: number },
  ) {
    if (env === 'mountain') {
      mtnForest.updateScroll(scrollDist, sway, curveZFn, heightFn, filter, excludeSpan);
    } else if (env === 'lakeside') {
      lakeForest.updateScroll(scrollDist, sway, curveZFn, heightFn, filter, excludeSpan);
    } else if (env === 'countryside') {
      countryForest.updateScroll(scrollDist, sway, curveZFn, heightFn, filter, excludeSpan);
      countryCottages.forEach((c) => {
        const wx = wrapCorridorX(c.baseX, scrollDist, CORRIDOR_MIN_X, CORRIDOR_MAX_X);
        const w = spatialWeight(wx, filter);
        c.mesh.visible = w > 0.02;
        if (!c.mesh.visible) return;
        const wz = curveZFn(wx) + c.offsetZ;
        const wy = heightFn(wx, wz) - 0.15;
        c.mesh.position.set(wx, wy, wz);
        c.mesh.rotation.y = c.rotY;
        c.mesh.scale.setScalar(w);
      });
    } else if (env === 'forest') {
      fPines.updateScroll(scrollDist, sway * 1.2, curveZFn, heightFn, filter, excludeSpan);
      fOaks.updateScroll(scrollDist, sway * 0.8, curveZFn, heightFn, filter, excludeSpan);
    } else if (env === 'city') {
      cityTowers.forEach((t) => {
        const wx = wrapCorridorX(t.baseX, scrollDist, CORRIDOR_MIN_X, CORRIDOR_MAX_X);
        const w = spatialWeight(wx, filter);
        t.group.visible = w > 0.02;
        if (!t.group.visible) return;
        t.group.position.set(wx, 0, curveZFn(wx) + t.offsetZ);
        t.group.scale.set(1, 0.25 + w * 0.75, 1);
      });
      streetLamps.forEach((sl) => {
        const wx = wrapCorridorX(sl.baseX, scrollDist, CORRIDOR_MIN_X, CORRIDOR_MAX_X);
        const w = spatialWeight(wx, filter);
        sl.group.visible = w > 0.02;
        if (!sl.group.visible) return;
        sl.group.position.set(wx, 0, curveZFn(wx) + sl.side * (ROAD_HALF_WIDTH + 0.55));
        sl.group.scale.setScalar(w);
      });
    }
  }

  function updateBiomePropsScroll(
    scrollDist: number,
    env: EnvironmentPreset,
    elapsed: number,
    excludeSpan?: { minX: number; maxX: number },
  ) {
    const curveZFn = (x: number) => roadCurveOffsetZ(x, env);
    const heightFn = (x: number, z: number) => corridorTerrainHeight(x, z, env);
    updateRoadsidePostsAndShrubs(scrollDist, curveZFn, heightFn, undefined, excludeSpan);
    const sway = Math.sin(elapsed * 0.55) * 0.002 * (0.5 + windStrength);
    updateSingleBiomeProps(scrollDist, env, sway, curveZFn, heightFn, undefined, excludeSpan);
  }

  function resetStaticBiomeState(env: EnvironmentPreset) {
    blendedTerrainMesh.visible = false;
    blendedRoadMesh.visible = false;
    mtnTerrain.visible = true;
    lakeTerrain.visible = true;
    countryTerrain.visible = true;
    forestTerrain.visible = true;
    cityGround.visible = true;

    mountainGroup.visible = env === 'mountain';
    lakesideGroup.visible = env === 'lakeside';
    countryGroup.visible = env === 'countryside';
    forestGroup.visible = env === 'forest';
    cityGroup.visible = env === 'city';
    shrubInst.visible = env !== 'city';
    postsInst.visible = env !== 'city';
    reflInst.visible = env !== 'city';

    (Object.keys(roadMeshes) as EnvironmentPreset[]).forEach((k) => {
      roadMeshes[k].visible = k === env;
    });

    lakeMesh.position.set(34, ROAD_Y - 0.34, -32);
    mistMat.opacity = 0.34;
    countryCottages.forEach((c) => {
      c.mesh.visible = true;
      c.mesh.scale.setScalar(1);
    });
    cityTowers.forEach((t) => {
      t.group.visible = true;
      t.group.scale.setScalar(1);
    });
    streetLamps.forEach((sl) => {
      sl.group.visible = true;
      sl.group.scale.setScalar(1);
    });
    skyTowers.forEach((st) => {
      st.mesh.visible = true;
      st.mesh.position.set(st.baseX, st.baseY, st.z);
    });
    trafficGroup.visible = env === 'city' || env === 'mountain' || env === 'countryside';
  }

  function applyEnvironment(
    env: EnvironmentPreset,
    timeOfDay: TimeOfDay,
    rainIntensity: number,
    rainPreset: RainPreset,
  ) {
    activeEnv = env;
    activeTime = timeOfDay;
    activeRainIntensity = Math.max(0, Math.min(1, rainIntensity));
    activeRainPreset = rainPreset;

    const rCfg = getRainPresetConfig(rainPreset);
    windStrength = rCfg.windStrength * (0.4 + activeRainIntensity * 0.6);

    if (!wasTransitioning) {
      resetStaticBiomeState(env);
      lastTransSig = '';
    }

    const pal = computeAtmospherePalette(env, timeOfDay, activeRainIntensity);
    skyUniforms.uZenith.value.setHex(pal.zenith);
    skyUniforms.uHorizon.value.setHex(pal.horizon);
    skyUniforms.uCloudTint.value.setHex(pal.cloudTint);
    skyUniforms.uCloudCover.value = Math.min(1, Math.max(rCfg.cloudCover, activeRainIntensity));
    skyUniforms.uSunColor.value.setHex(pal.keyColor);
    skyUniforms.uSunDir.value.set(0.84, timeOfDay === 'day' ? 0.42 : timeOfDay === 'evening' ? 0.14 : 0.34, -0.35).normalize();
    skyUniforms.uWind.value = windStrength;

    waterUniforms.uSkyZenith.value.setHex(pal.zenith);
    waterUniforms.uSkyHorizon.value.setHex(pal.horizon);
    waterUniforms.uSunColor.value.setHex(pal.keyColor);
    waterUniforms.uSunDir.value.copy(skyUniforms.uSunDir.value);
    waterUniforms.uRain.value = activeRainIntensity;

    const wet = Math.max(rCfg.roadWetness, activeRainIntensity);
    highwayMat.roughness = 0.68 - wet * 0.46;
    headlightWashMat.opacity = timeOfDay === 'day' ? 0.0 : timeOfDay === 'evening' ? 0.22 : 0.42;

    rainLines.visible = activeRainIntensity > 0.02;
    rainMat.opacity = activeRainIntensity <= 0.02 ? 0 : 0.16 + activeRainIntensity * 0.42;

    towerMat.emissiveIntensity = timeOfDay === 'day' ? 0.28 : timeOfDay === 'evening' ? 0.88 : 1.25;
    lampHaloMat.opacity = timeOfDay === 'day' ? 0.0 : timeOfDay === 'evening' ? 0.42 : 0.62;
    roadReflMat.opacity = timeOfDay === 'day' ? 0.0 : timeOfDay === 'evening' ? 0.22 : 0.28;
    cottageWinMat.color.setHex(timeOfDay === 'day' ? 0x6f8498 : 0xffcb80);

    if (!wasTransitioning) {
      updateBiomePropsScroll(Math.max(0, lastScrollApplied), activeEnv, 0);
    }
  }

  function setQuality(q: QualityPreset) {
    activeQuality = q;
    const drawCount = q === 'low' ? 180 : q === 'medium' ? 360 : MAX_RAIN;
    rainGeo.setDrawRange(0, drawCount * 2);
  }

  function updateFrame(dt: number, elapsed: number, travel?: TravelState | null) {
    skyUniforms.uTime.value = elapsed;
    waterUniforms.uTime.value = elapsed;

    const scrollDist = travel?.scrollDistance ?? 0;
    const speedMps = travel?.speedMps ?? 0;
    const worldS = travel?.worldS ?? 1200;

    // Determine whether we are actively morphing between two distinct biomes
    const isPointToPoint =
      travel != null &&
      !travel.isContinuousCruise &&
      travel.origin !== travel.destination &&
      travel.phase !== 'idle' &&
      travel.phase !== 'arrived';
    const transT = isPointToPoint ? Math.max(0, Math.min(1, travel.transitionProgress)) : 0;
    const frontX = isPointToPoint ? travel.transitionFrontX : 142;
    const isTransitioning = isPointToPoint && transT > 0.002 && transT < 0.998;
    const originEnv = travel?.origin ?? activeEnv;
    const destEnv = travel?.destination ?? activeEnv;
    const renderedPrimaryEnv = isPointToPoint ? (transT >= 0.5 ? destEnv : originEnv) : activeEnv;

    const curveZFn = isTransitioning
      ? (x: number) => blendRoadCurveZ(x, originEnv, destEnv, transT)
      : (x: number) => roadCurveOffsetZ(x, renderedPrimaryEnv);
    const heightFn = isTransitioning
      ? (x: number, z: number) => {
          const localW = smooth01((x - (frontX - 18)) / 36);
          const yA = corridorTerrainHeight(x, z, originEnv);
          const yB = corridorTerrainHeight(x, z, destEnv);
          return yA + (yB - yA) * localW;
        }
      : (x: number, z: number) => corridorTerrainHeight(x, z, renderedPrimaryEnv);

    // 0. Smooth weather damping so transitions between clear/rain/storm glide gradually
    const weatherAlpha = dt > 0 ? 1 - Math.exp(-dt * 2.2) : 1;
    smoothedRainIntensity += (activeRainIntensity - smoothedRainIntensity) * weatherAlpha;
    const rCfgLive = getRainPresetConfig(activeRainPreset);
    const targetWet = Math.max(rCfgLive.roadWetness, activeRainIntensity);
    smoothedWetness += (targetWet - smoothedWetness) * weatherAlpha;
    highwayMat.roughness = 0.72 - smoothedWetness * 0.48;
    waterUniforms.uRain.value = smoothedRainIntensity;
    rainMat.opacity = smoothedRainIntensity <= 0.02 ? 0 : 0.16 + smoothedRainIntensity * 0.42;
    rainLines.visible = smoothedRainIntensity > 0.02;

    // 1. Scroll highway road texture in exact lockstep with roadside props
    tex.highwayRoadMap.offset.x = (scrollDist / (168 / ROAD_REPEAT_X)) % 1;

    const sway = Math.sin(elapsed * 0.55) * 0.002 * (0.5 + windStrength);

    const tunMetrics = computeTunnelMetrics(worldS);
    const tunExcl = tunMetrics.isVisible
      ? { minX: tunMetrics.entranceX - 6, maxX: tunMetrics.exitX + 6 }
      : undefined;

    if (isTransitioning) {
      // Activate dual-biome spatial streaming with unified morphing terrain & highway (ZERO z-fighting!)
      const pairSig = `${originEnv}->${destEnv}`;
      const enteringTrans = !wasTransitioning || lastTransSig !== pairSig;
      wasTransitioning = true;
      lastTransSig = pairSig;

      blendedTerrainMesh.visible = true;
      blendedRoadMesh.visible = true;
      mtnTerrain.visible = false;
      lakeTerrain.visible = false;
      countryTerrain.visible = false;
      forestTerrain.visible = false;
      cityGround.visible = false;
      (Object.keys(roadMeshes) as EnvironmentPreset[]).forEach((k) => {
        roadMeshes[k].visible = false;
      });

      const showMtn = originEnv === 'mountain' || destEnv === 'mountain';
      const showLake = originEnv === 'lakeside' || destEnv === 'lakeside';
      const showCountry = originEnv === 'countryside' || destEnv === 'countryside';
      const showForest = originEnv === 'forest' || destEnv === 'forest';
      const showCity = originEnv === 'city' || destEnv === 'city';
      mountainGroup.visible = showMtn;
      lakesideGroup.visible = showLake;
      countryGroup.visible = showCountry;
      forestGroup.visible = showForest;
      cityGroup.visible = showCity;

      // Update morphing terrain + highway curve
      updateBlendedGeometry(originEnv, destEnv, transT, frontX, enteringTrans);

      // Update origin & destination props simultaneously along the spatial wave `frontX`
      const originFilter: SpatialTransitionFilter = { mode: 'origin', frontX, band: 28 };
      const destFilter: SpatialTransitionFilter = { mode: 'dest', frontX, band: 28 };
      updateSingleBiomeProps(scrollDist, originEnv, sway, curveZFn, heightFn, originFilter, tunExcl);
      updateSingleBiomeProps(scrollDist, destEnv, sway, curveZFn, heightFn, destFilter, tunExcl);

      // Guardrail posts & shrubs smoothly yield to city streetlamps along frontX
      const hasNonCity = originEnv !== 'city' || destEnv !== 'city';
      shrubInst.visible = hasNonCity;
      postsInst.visible = hasNonCity;
      reflInst.visible = hasNonCity;
      if (hasNonCity) {
        const postFilter =
          originEnv === 'city' ? destFilter : destEnv === 'city' ? originFilter : undefined;
        updateRoadsidePostsAndShrubs(scrollDist, curveZFn, heightFn, postFilter, tunExcl);
      }

      // Slide shimmering alpine lake smoothly from far horizon ahead (dest) or behind (origin)
      if (showLake) {
        const lakeW = destEnv === 'lakeside' ? transT : 1 - transT;
        const slideX = destEnv === 'lakeside' ? 150 + (34 - 150) * lakeW : 34 + (-94 - 34) * (1 - lakeW);
        const sinkY = (1 - smooth01(lakeW * 1.4)) * 0.65;
        lakeMesh.position.set(slideX, ROAD_Y - 0.34 - sinkY, -32);
      }

      // Slide & elevate distant glowing city skyline smoothly on the windshield horizon
      if (showCity) {
        const cityW = destEnv === 'city' ? transT : 1 - transT;
        const riseEase = smooth01(cityW * 1.15);
        skyTowers.forEach((st) => {
          st.mesh.visible = cityW > 0.04;
          const xOffset = destEnv === 'city' ? (1 - riseEase) * 62 : -(1 - riseEase) * 48;
          const yOffset = (1 - riseEase) * -st.h * 0.68;
          st.mesh.position.set(st.baseX + xOffset, st.baseY + yOffset, st.z);
        });
        const baseLampOp = activeTime === 'day' ? 0.0 : activeTime === 'evening' ? 0.42 : 0.62;
        const baseReflOp = activeTime === 'day' ? 0.0 : activeTime === 'evening' ? 0.22 : 0.28;
        lampHaloMat.opacity = baseLampOp * smooth01(cityW * 1.3);
        roadReflMat.opacity = baseReflOp * smooth01(cityW * 1.3);
      }

      // Gently fade mountain valley mist banks
      if (showMtn) {
        const mtnW = destEnv === 'mountain' ? transT : 1 - transT;
        mistMat.opacity = 0.34 * mtnW;
      }

      trafficGroup.visible =
        originEnv === 'city' ||
        originEnv === 'mountain' ||
        originEnv === 'countryside' ||
        destEnv === 'city' ||
        destEnv === 'mountain' ||
        destEnv === 'countryside';
      lastScrollApplied = scrollDist;
    } else {
      if (wasTransitioning || renderedPrimaryEnv !== activeEnv) {
        activeEnv = renderedPrimaryEnv;
        resetStaticBiomeState(activeEnv);
        const baseLampOp = activeTime === 'day' ? 0.0 : activeTime === 'evening' ? 0.42 : 0.62;
        const baseReflOp = activeTime === 'day' ? 0.0 : activeTime === 'evening' ? 0.22 : 0.28;
        lampHaloMat.opacity = baseLampOp;
        roadReflMat.opacity = baseReflOp;
        wasTransitioning = false;
        lastTransSig = '';
        updateBiomePropsScroll(scrollDist, activeEnv, elapsed, tunExcl);
        lastScrollApplied = scrollDist;
      } else if (Math.abs(scrollDist - lastScrollApplied) > 0.001 || lastScrollApplied < 0 || tunExcl) {
        lastScrollApplied = scrollDist;
        updateBiomePropsScroll(scrollDist, activeEnv, elapsed, tunExcl);
      }
    }

    // 1B. Update continuous zone landmarks & living road event actors (strictly aligned to blended road curve!)
    const tunnelFactor = travel?.tunnelFactor ?? 0;
    const evState = travel?.roadEvents;
    const curveBlend = isTransitioning ? { origin: originEnv, dest: destEnv, weight: transT } : undefined;
    worldLandmarks.updateFrame(dt, elapsed, worldS, scrollDist, ROAD_SURFACE_Y, activeTime, renderedPrimaryEnv, curveBlend, {
      rainbowFactor: evState?.rainbowFactor ?? 0,
      puddleFactor: evState?.puddleFactor ?? 0,
      coastalFactor: evState?.coastalFactor ?? 0,
      tunnelFactor,
    });
    livingActors.updateFrame(dt, elapsed, travel ?? null, ROAD_SURFACE_Y, activeTime, renderedPrimaryEnv, curveBlend);

    // Automatically illuminate van headlights brightly inside mountain tunnel (even during daytime!)
    const baseBeamOp = activeTime === 'day' ? 0.0 : activeTime === 'evening' ? 0.22 : 0.42;
    headlightWashMat.opacity = Math.max(baseBeamOp, tunnelFactor * 0.56);

    // 2. Slow drifting mountain valley mist (boosted naturally during mountain_fog_bank)
    if (mountainGroup.visible) {
      const fogLift = Math.min(1.6, evState?.fogBoostFactor ?? 1);
      mistMat.opacity = Math.min(0.62, 0.34 * fogLift);
      mistBanks.forEach((b, i) => {
        b.position.z = -24 + i * 9.5 + Math.sin(elapsed * 0.09 + i * 1.3) * 3.5;
      });
    }

    // 3. Soft sunlit shafts piercing canopy in Forest / Plantation biome
    if (forestGroup.visible) {
      const forestW = isTransitioning ? (destEnv === 'forest' ? transT : 1 - transT) : 1;
      const beamBoost = 1 + (evState?.sunbeamFactor ?? 0) * 1.25;
      const shaftAlpha =
        (activeTime === 'day'
          ? Math.max(0, 0.11 * beamBoost * (1 - activeRainIntensity * 0.9))
          : activeTime === 'evening'
            ? Math.max(0, 0.08 * beamBoost * (1 - activeRainIntensity * 0.85))
            : 0) * forestW * (1 - tunnelFactor);
      sunShaftMat.opacity = shaftAlpha;
      sunShafts.forEach((s) => {
        s.visible = shaftAlpha > 0.005;
      });
    }

    // 4. Sparse physically-integrated sedan traffic (0..2 cars here; ZERO elapsed*relSpeed teleportation!)
    const clampedDt = Math.max(0, Math.min(0.1, Number.isFinite(dt) ? dt : 0));
    const trafficEnvCity = renderedPrimaryEnv === 'city' || (isTransitioning && (originEnv === 'city' || destEnv === 'city'));
    const maxCars = trafficEnvCity ? 2 : 1;
    const isBlockedByEvent = Boolean(evState?.active && evState.active.requiresYield && !evState.active.cleared);
    if (trafficGroup.visible) {
      cars.forEach((car, idx) => {
        if (idx >= maxCars) {
          car.active = false;
          car.group.visible = false;
          return;
        }
        if (!car.active) {
          car.group.visible = false;
          car.cooldownSec -= clampedDt;
          if (car.cooldownSec <= 0 && clampedDt > 0) {
            car.active = true;
            car.x = car.dir < 0 ? 128 + idx * 14 : -38; // Always spawn far off windshield/behind!
            car.currentSpeed = car.cruiseSpeed;
          }
          return;
        }

        // Same-direction vehicles gently brake when a crossing herd/red light/rail gate blocks the road
        const targetSpeed = isBlockedByEvent && car.dir > 0 ? 0 : car.cruiseSpeed;
        car.currentSpeed += (targetSpeed - car.currentSpeed) * (1 - Math.exp(-clampedDt * 2.4));
        car.x += (car.dir * car.currentSpeed - speedMps) * clampedDt;

        if (car.x < -48 || car.x > 162) {
          car.active = false;
          car.group.visible = false;
          car.cooldownSec = trafficEnvCity ? 12 + idx * 7 : 22 + idx * 14;
          return;
        }

        const wz = curveZFn(car.x) + car.laneOffset;
        const wzAhead = curveZFn(car.x + 2.0) + car.laneOffset;
        const roadAngle = Math.atan2(wzAhead - wz, 2.0);
        car.group.visible = true;
        car.group.position.set(car.x, ROAD_SURFACE_Y, wz);
        car.group.rotation.y = (car.dir < 0 ? Math.PI : 0) - roadAngle;
      });
      if (cityGroup.visible) {
        const blink = Math.sin(elapsed * 2.6) > 0.55;
        beacons.forEach((b) => {
          b.visible = blink;
        });
      }
    } else {
      cars.forEach((c) => {
        c.group.visible = false;
      });
    }

    // 5. Full-wrap 3D rain streaks dynamically tilted toward windshield while driving (hidden strictly inside rock tunnel!)
    rainLines.visible = smoothedRainIntensity > 0.02 && tunnelFactor < 0.48;
    if (rainLines.visible && activeRainIntensity > 0.02) {
      const pos = rainGeo.attributes.position as THREE.BufferAttribute;
      const count = activeQuality === 'low' ? 180 : activeQuality === 'medium' ? 360 : MAX_RAIN;
      const fallSpeed = 7.5 + activeRainIntensity * 11.5;
      const streakLen = 0.24 + activeRainIntensity * 0.44;
      const speedTilt = speedMps * 0.036;
      const windDx = -speedTilt - windStrength * 0.14;

      for (let i = 0; i < count; i++) {
        const sf = rainSeeds[i * 4 + 3];
        let x = rainSeeds[i * 4] - speedMps * dt * 0.85 * sf;
        let y = rainSeeds[i * 4 + 1] - fallSpeed * dt * sf;
        let z = rainSeeds[i * 4 + 2];
        if (y < -1.0 || x < -6.5) {
          y = 7.8 + Math.random() * 1.8;
          x = -3 + Math.random() * 31;
          z = (Math.random() - 0.5) * 26;
        }
        if (x > -2.4 && x < 2.7 && Math.abs(z) < 1.38 && y < 2.15) {
          z += z >= 0 ? 1.8 : -1.8;
        }
        rainSeeds[i * 4] = x;
        rainSeeds[i * 4 + 1] = y;
        rainSeeds[i * 4 + 2] = z;
        const base = i * 6;
        rainPositions[base] = x;
        rainPositions[base + 1] = y;
        rainPositions[base + 2] = z;
        rainPositions[base + 3] = x + windDx * streakLen * 2.4;
        rainPositions[base + 4] = y - streakLen * sf;
        rainPositions[base + 5] = z;
      }
      pos.needsUpdate = true;
    }

    // 6. Distant storm lightning
    let thunderDelayMs: number | null = null;
    const isStorm = activeRainPreset === 'storm' && activeRainIntensity >= 0.85 && tunnelFactor < 0.5;
    if (isStorm && elapsed >= nextLightningAt) {
      rebuildLightningBolt();
      lightningFlash = 0.92;
      nextLightningAt = elapsed + 9 + Math.random() * 9;
      thunderDelayMs = Math.round(900 + Math.random() * 1900);
    }
    if (lightningFlash > 0.005) {
      lightningFlash = Math.max(0, lightningFlash * Math.exp(-dt * 4.8));
    } else {
      lightningFlash = 0;
    }
    const distantFlash =
      tunnelFactor < 0.48 ? Math.max(0, Math.min(1, evState?.distantFlashFactor ?? 0)) * 0.45 : 0;
    const effectiveFlash = Math.max(lightningFlash, distantFlash);
    boltMat.opacity = lightningFlash;
    boltLine.visible = lightningFlash > 0.04;
    skyUniforms.uFlash.value = effectiveFlash;
    waterUniforms.uFlash.value = effectiveFlash;

    const skyPalette = isTransitioning
      ? lerpAtmospherePalette(
          computeAtmospherePalette(originEnv, activeTime, smoothedRainIntensity),
          computeAtmospherePalette(destEnv, activeTime, smoothedRainIntensity),
          transT,
        )
      : computeAtmospherePalette(renderedPrimaryEnv, activeTime, smoothedRainIntensity);

    // Subtle sunset warm amber glow enhancement during `sunset_glow` evening phenomenon
    const sunsetBoost = Math.min(1, evState?.sunsetFactor ?? 0);
    _sunCol.setHex(skyPalette.horizon);
    if (activeTime === 'evening' && sunsetBoost > 0.05) {
      _sunCol.lerp(_sunsetTint, sunsetBoost * 0.35);
    }
    _fogCol.setHex(skyPalette.fog);
    if (tunnelFactor > 0.01) {
      _fogCol.lerp(_tunnelFogTint, tunnelFactor * 0.9);
    }

    const cloudDarken = Math.max(0, Math.min(1, evState?.cloudDarkenFactor ?? 0));
    skyUniforms.uZenith.value.setHex(skyPalette.zenith);
    skyUniforms.uHorizon.value.copy(_sunCol);
    skyUniforms.uCloudTint.value.setHex(skyPalette.cloudTint).multiplyScalar(1 - cloudDarken * 0.42);
    skyUniforms.uSunColor.value.setHex(skyPalette.keyColor);
    waterUniforms.uSkyZenith.value.setHex(skyPalette.zenith);
    waterUniforms.uSkyHorizon.value.copy(_sunCol);
    waterUniforms.uSunColor.value.setHex(skyPalette.keyColor);

    const fogBoost = evState?.fogBoostFactor ?? 1;
    const effectiveFogDensity = skyPalette.baseFogDensity * 0.62 * fogBoost + tunnelFactor * 0.008;

    return {
      lightningBoost: lightningFlash,
      thunderDelayMs,
      skyPalette: {
        ...skyPalette,
        fog: _fogCol.getHex(),
      },
      effectiveFogDensity,
      tunnelFactor,
    };
  }

  function dispose() {
    livingActors.dispose();
    worldLandmarks.dispose();
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh || (obj as THREE.Line).isLine) {
        (obj as THREE.Mesh).geometry?.dispose();
        const mat = (obj as THREE.Mesh).material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat?.dispose();
      }
    });
  }

  applyEnvironment('mountain', 'night', 0.58, 'medium');

  return {
    root,
    applyEnvironment,
    setQuality,
    updateFrame,
    dispose,
  };
}
