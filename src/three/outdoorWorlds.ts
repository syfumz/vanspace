import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { EnvironmentPreset, QualityPreset, RainPreset, TimeOfDay } from '../shared/types';
import {
  computeAtmospherePalette,
  fbm2D,
  getRainPresetConfig,
  hash2D,
  terrainHeightAt,
} from '../shared/environment';
import type { ProceduralTextureSet } from './textures';

export interface OutdoorWorldController {
  root: THREE.Group;
  applyEnvironment: (env: EnvironmentPreset, timeOfDay: TimeOfDay, rainIntensity: number, rainPreset: RainPreset) => void;
  setQuality: (q: QualityPreset) => void;
  updateFrame: (dt: number, elapsed: number) => {
    lightningBoost: number;
    thunderDelayMs: number | null;
    skyPalette: ReturnType<typeof computeAtmospherePalette>;
  };
  dispose: () => void;
}

/**
 * Normalizes a geometry before merging so attributes/indices match cleanly.
 */
function prepForMerge(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    const count = g.attributes.position.count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  return g;
}

/**
 * Builds an organic scalloped conifer canopy (4 drooping irregular tiers merged into 1 draw call).
 * Avoids simplistic bare cone silhouettes.
 */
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
    const g = new THREE.ConeGeometry(t.r, t.h, 18, 3);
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

/**
 * Builds an organic deciduous foliage cluster (overlapping displaced icosahedra — lush rounded oak/maple crown).
 */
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

/**
 * Builds an organic shrub cluster for foreground roadside greenery.
 */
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

/**
 * Generates an organic vertex-colored terrain BufferGeometry for a given biome.
 */
function buildTerrainMesh(
  preset: EnvironmentPreset,
  tex: ProceduralTextureSet,
  segmentsX: number,
  segmentsZ: number,
): THREE.Mesh {
  const w = 164;
  const d = 112;
  const geo = new THREE.PlaneGeometry(w, d, segmentsX, segmentsZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cGrass = new THREE.Color(preset === 'countryside' ? 0x456235 : preset === 'forest' ? 0x263a24 : 0x344a32);
  const cMoss = new THREE.Color(0x2d3f2b);
  const cRock = new THREE.Color(0x4a5054);
  const cSnow = new THREE.Color(0xcfd9e2);
  const cShore = new THREE.Color(0x4a4236);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i) - 52; // cover Z from +4 down to -108
    const y = terrainHeightAt(x, z, preset);
    pos.setXYZ(i, x, y, z);

    const n = fbm2D(x * 0.11, z * 0.11, 2, 17);
    if (preset === 'lakeside' && y < -0.55) {
      tmp.copy(cShore).lerp(cMoss, Math.max(0, Math.min(1, (y + 1.4) * 0.8)));
    } else if (y > 17.5 && preset === 'mountain') {
      tmp.copy(cRock).lerp(cSnow, Math.min(1, (y - 17.5) / 6.5));
    } else if (y > 7.5 && (preset === 'mountain' || preset === 'lakeside')) {
      tmp.copy(cGrass).lerp(cRock, Math.min(1, (y - 7.5) / 9));
    } else {
      tmp.copy(cGrass).lerp(cMoss, n * 0.65);
    }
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
    roughness: 0.88,
    metalness: 0.02,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Populates an InstancedMesh pair (trunk + canopy) using deterministic terrain placement.
 */
function buildInstancedForest(
  preset: 'pine' | 'broadleaf',
  spots: Array<{ x: number; y: number; z: number; s: number; rot: number; tint: number }>,
  trunkGeo: THREE.BufferGeometry,
  canopyGeo: THREE.BufferGeometry,
  trunkMat: THREE.MeshStandardMaterial,
  canopyMat: THREE.MeshStandardMaterial,
): THREE.Group {
  const group = new THREE.Group();
  if (spots.length === 0) return group;

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, spots.length);
  const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, spots.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const col = new THREE.Color();

  spots.forEach((sp, i) => {
    const lean = (hash2D(i, 7, 3) - 0.5) * 0.09;
    e.set(lean, sp.rot, lean * 0.7);
    q.setFromEuler(e);
    p.set(sp.x, sp.y - 0.12, sp.z);
    s.set(sp.s * (preset === 'pine' ? 0.92 : 1.0), sp.s, sp.s * (preset === 'pine' ? 0.92 : 1.0));
    m.compose(p, q, s);
    trunks.setMatrixAt(i, m);
    canopies.setMatrixAt(i, m);

    if (preset === 'pine') {
      col.setRGB(0.08 + sp.tint * 0.06, 0.17 + sp.tint * 0.11, 0.11 + sp.tint * 0.05);
    } else {
      col.setRGB(0.14 + sp.tint * 0.11, 0.25 + sp.tint * 0.15, 0.11 + sp.tint * 0.06);
    }
    canopies.setColorAt(i, col);
  });

  trunks.instanceMatrix.needsUpdate = true;
  canopies.instanceMatrix.needsUpdate = true;
  if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
  trunks.computeBoundingSphere();
  canopies.computeBoundingSphere();
  group.add(trunks, canopies);
  return group;
}

/**
 * Builds a composite rural cottage with clapboard siding, pitched gabled roof, chimney, porch & lit windows.
 */
function buildCottage(
  sidingMat: THREE.MeshStandardMaterial,
  roofMat: THREE.MeshStandardMaterial,
  trimMat: THREE.MeshStandardMaterial,
  winMat: THREE.MeshBasicMaterial,
  stoneMat: THREE.MeshStandardMaterial,
): THREE.Group {
  const g = new THREE.Group();

  // Main clapboard walls
  const body = new THREE.Mesh(new THREE.BoxGeometry(5.2, 2.8, 3.8), sidingMat);
  body.position.y = 1.4;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Stone foundation plinth
  const base = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.45, 4.0), stoneMat);
  base.position.y = 0.22;
  g.add(base);

  // Overhanging pitched roof (Extrude triangular gable!)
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
  roof.castShadow = true;
  g.add(roof);

  // Stone chimney rising through roof
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.62, 2.1, 0.62), stoneMat);
  chimney.position.set(1.5, 4.15, -0.8);
  g.add(chimney);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.14, 0.76), trimMat);
  cap.position.set(1.5, 5.2, -0.8);
  g.add(cap);

  // Front wooden porch & roof overhang
  const porchDeck = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.22, 1.2), trimMat);
  porchDeck.position.set(0, 0.16, 2.35);
  g.add(porchDeck);
  const porchRoof = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.12, 1.3), roofMat);
  porchRoof.position.set(0, 2.25, 2.35);
  porchRoof.rotation.x = 0.18;
  g.add(porchRoof);
  [-1.1, 1.1].forEach((px) => {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.11, 2.0, 0.11), trimMat);
    post.position.set(px, 1.22, 2.85);
    g.add(post);
  });

  // Glowing cottage windows with mullions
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
  let activeRainPreset: RainPreset = 'medium';
  let activeQuality: QualityPreset = 'high';
  let windStrength = 0.45;
  let lightningFlash = 0;
  let nextLightningAt = 6.0;
  let lightningPos = new THREE.Vector3(-14, 16, -54);

  // --- 1. ATMOSPHERIC SKY DOME (smooth Rayleigh gradient + layered drifting clouds + sun/moon + flash) ---
  const skyUniforms = {
    uZenith: { value: new THREE.Color(0x091122) },
    uHorizon: { value: new THREE.Color(0x1b2d47) },
    uCloudTint: { value: new THREE.Color(0x28364a) },
    uCloudCover: { value: 0.68 },
    uTime: { value: 0 },
    uWind: { value: 0.4 },
    uSunDir: { value: new THREE.Vector3(-0.35, 0.28, -0.9).normalize() },
    uSunColor: { value: new THREE.Color(0xdce8ff) },
    uFlash: { value: 0 },
  };
  const skyGeo = new THREE.SphereGeometry(122, 32, 20);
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

        // Subtle atmospheric horizon glow
        float sunDot = max(dot(normalize(vWorldDir), normalize(uSunDir)), 0.0);
        float disc = smoothstep(0.996, 0.9992, sunDot) * (1.0 - uCloudCover * 0.85);
        float halo = pow(sunDot, 12.0) * 0.35 * (1.0 - uCloudCover * 0.65);
        col += uSunColor * (disc * 1.4 + halo);

        // Drifting layered clouds projected on upper sky hemisphere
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

        // Distant storm lightning glow inside clouds
        col += vec3(0.72, 0.84, 1.0) * uFlash * (0.35 + (1.0 - h) * 0.65);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  root.add(skyDome);

  // --- Shared Outdoor Materials ---
  const barkMat = new THREE.MeshStandardMaterial({
    color: 0x6b5848,
    map: tex.barkMap,
    bumpMap: tex.barkBump,
    bumpScale: 0.06,
    roughness: 0.94,
    metalness: 0.0,
  });
  const pineCanopyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.82,
    metalness: 0.02,
  });
  const broadleafCanopyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0.02,
  });
  const shrubMat = new THREE.MeshStandardMaterial({
    color: 0x3b5834,
    roughness: 0.86,
    metalness: 0.02,
  });
  const wetRoadMat = new THREE.MeshStandardMaterial({
    color: 0x9aa4b0,
    map: tex.asphaltMap,
    bumpMap: tex.asphaltBump,
    bumpScale: 0.03,
    roughnessMap: tex.asphaltRough,
    roughness: 0.36,
    metalness: 0.16,
  });
  const gravelRoadMat = new THREE.MeshStandardMaterial({
    color: 0xbcb3a6,
    map: tex.gravelMap,
    bumpMap: tex.asphaltBump,
    bumpScale: 0.04,
    roughness: 0.62,
    metalness: 0.06,
  });
  const railMat = new THREE.MeshStandardMaterial({ color: 0x4b3b2e, roughness: 0.88 });
  const sidingMat = new THREE.MeshStandardMaterial({ color: 0xd8cbb8, map: tex.sidingMap, roughness: 0.82 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x4d342b, roughness: 0.86 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x3d3026, roughness: 0.76 });
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x62666b, roughness: 0.92 });
  const cottageWinMat = new THREE.MeshBasicMaterial({ color: 0xffc878 });

  // Shared organic geometries (single allocation reused across all biomes)
  const pineTrunkGeo = new THREE.CylinderGeometry(0.11, 0.22, 2.2, 7);
  pineTrunkGeo.translate(0, 1.1, 0);
  const pineCanopyGeo = buildOrganicPineCanopyGeo();

  const oakTrunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 2.7, 7);
  oakTrunkGeo.translate(0, 1.35, 0);
  const oakCanopyGeo = buildOrganicBroadleafCanopyGeo();

  const shrubGeo = buildShrubGeo();

  // --- Shared Overlook Road & Guardrail ---
  const overlookRoad = new THREE.Mesh(new THREE.PlaneGeometry(160, 10), gravelRoadMat);
  overlookRoad.rotation.x = -Math.PI / 2;
  overlookRoad.position.set(0, -0.76, -2.5);
  overlookRoad.receiveShadow = true;
  root.add(overlookRoad);

  // Reflective rainwater puddles lying flush just above the overlook road
  const puddleMat = new THREE.MeshStandardMaterial({
    color: 0x162230,
    roughness: 0.05,
    metalness: 0.65,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });
  const puddles: THREE.Mesh[] = [];
  [
    { x: -3.2, z: -2.9, rx: 1.8, rz: 0.85 },
    { x: 1.1, z: -3.1, rx: 1.4, rz: 0.72 },
    { x: -0.9, z: -2.4, rx: 1.0, rz: 0.52 },
    { x: 4.0, z: -2.7, rx: 1.5, rz: 0.68 },
  ].forEach((pd) => {
    const pm = new THREE.Mesh(new THREE.CircleGeometry(1, 20), puddleMat);
    pm.rotation.x = -Math.PI / 2;
    pm.scale.set(pd.rx, pd.rz, 1);
    pm.position.set(pd.x, -0.742, pd.z);
    root.add(pm);
    puddles.push(pm);
  });

  // Wooden overlook split-rail guardrail (hidden in City mode)
  const railGroup = new THREE.Group();
  for (let i = -7; i <= 7; i++) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.88, 0.13), railMat);
    post.position.set(i * 2.1, -0.35, -4.1);
    railGroup.add(post);
  }
  const topRail = new THREE.Mesh(new THREE.BoxGeometry(30, 0.09, 0.14), railMat);
  topRail.position.set(0, 0.04, -4.1);
  railGroup.add(topRail);
  const midRail = new THREE.Mesh(new THREE.BoxGeometry(30, 0.06, 0.1), railMat);
  midRail.position.set(0, -0.26, -4.1);
  railGroup.add(midRail);
  root.add(railGroup);

  // Foreground roadside shrubs (visible in natural biomes)
  const shrubSpots: Array<{ x: number; y: number; z: number; s: number }> = [];
  for (let i = 0; i < 42; i++) {
    const x = (hash2D(i, 1, 9) - 0.5) * 44;
    const z = -4.6 - hash2D(i, 2, 9) * 3.8;
    shrubSpots.push({ x, y: -0.78, z, s: 0.72 + hash2D(i, 3, 9) * 0.8 });
  }
  const shrubInst = new THREE.InstancedMesh(shrubGeo, shrubMat, shrubSpots.length);
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _s = new THREE.Vector3();
  const _p = new THREE.Vector3();
  const _e = new THREE.Euler();
  shrubSpots.forEach((sp, i) => {
    _e.set(0, i * 1.1, 0);
    _q.setFromEuler(_e);
    _p.set(sp.x, sp.y, sp.z);
    _s.set(sp.s, sp.s * (0.85 + (i % 3) * 0.12), sp.s);
    _m.compose(_p, _q, _s);
    shrubInst.setMatrixAt(i, _m);
  });
  shrubInst.computeBoundingSphere();
  root.add(shrubInst);

  // --- 2. BIOME GROUPS (5 distinct, full-depth 3D worlds) ---
  const segX = isSoftwareGl ? 48 : 72;
  const segZ = isSoftwareGl ? 36 : 54;

  // A. MOUNTAIN RETREAT
  const mountainGroup = new THREE.Group();
  mountainGroup.name = 'EnvMountain';
  mountainGroup.add(buildTerrainMesh('mountain', tex, segX, segZ));
  const mtnPines: Array<{ x: number; y: number; z: number; s: number; rot: number; tint: number }> = [];
  for (let i = 0; i < 165; i++) {
    const x = (hash2D(i, 1, 101) - 0.5) * 82;
    const z = -9.5 - hash2D(i, 2, 101) * 44;
    // Frame the panoramic window cleanly so distant alpine ridges & valley mist breathe
    if (z > -18 && Math.abs(x + 1) < 8.5) continue;
    const y = terrainHeightAt(x, z, 'mountain');
    if (y > 10.5) continue; // alpine treeline
    mtnPines.push({
      x,
      y,
      z,
      s: 0.72 + hash2D(i, 3, 101) * 1.15,
      rot: hash2D(i, 4, 101) * Math.PI * 2,
      tint: hash2D(i, 5, 101),
    });
  }
  const mtnForest = buildInstancedForest('pine', mtnPines, pineTrunkGeo, pineCanopyGeo, barkMat, pineCanopyMat);
  mountainGroup.add(mtnForest);
  // Drifting valley mist banks nestled between mountain ridges
  const mistBanks: THREE.Mesh[] = [];
  const mistMat = new THREE.MeshBasicMaterial({
    map: tex.mistTex,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    color: 0xd0deeb,
  });
  for (let i = 0; i < 7; i++) {
    const bank = new THREE.Mesh(new THREE.PlaneGeometry(36, 9), mistMat);
    bank.position.set(-34 + i * 11, 2.2 + (i % 3) * 2.1, -24 - (i % 3) * 10);
    mountainGroup.add(bank);
    mistBanks.push(bank);
  }
  root.add(mountainGroup);

  // B. LAKESIDE
  const lakesideGroup = new THREE.Group();
  lakesideGroup.name = 'EnvLakeside';
  lakesideGroup.add(buildTerrainMesh('lakeside', tex, segX, segZ));
  const lakePines: Array<{ x: number; y: number; z: number; s: number; rot: number; tint: number }> = [];
  for (let i = 0; i < 120; i++) {
    const x = (hash2D(i, 1, 202) - 0.5) * 86;
    const z = hash2D(i, 2, 202) > 0.35
      ? -41 - hash2D(i, 3, 202) * 22 // far shoreline
      : -5.5 - hash2D(i, 3, 202) * 12; // near bank flanks
    if (z > -20 && Math.abs(x) < 12) continue; // keep center lake sightline wide open
    const y = terrainHeightAt(x, z, 'lakeside');
    if (y < -0.95) continue;
    lakePines.push({
      x,
      y,
      z,
      s: 0.8 + hash2D(i, 4, 202) * 1.1,
      rot: hash2D(i, 5, 202) * Math.PI * 2,
      tint: hash2D(i, 6, 202),
    });
  }
  lakesideGroup.add(buildInstancedForest('pine', lakePines, pineTrunkGeo, pineCanopyGeo, barkMat, pineCanopyMat));

  // Custom animated reflective lake water shader (Fresnel sky reflection + waves + rain ripples)
  const waterUniforms = {
    uTime: { value: 0 },
    uRain: { value: 0.58 },
    uSkyZenith: { value: new THREE.Color(0x0b1628) },
    uSkyHorizon: { value: new THREE.Color(0x284363) },
    uSunDir: { value: new THREE.Vector3(-0.35, 0.28, -0.9).normalize() },
    uSunColor: { value: new THREE.Color(0xdce8ff) },
    uFlash: { value: 0 },
  };
  const lakeGeo = new THREE.PlaneGeometry(140, 48, 36, 24);
  lakeGeo.rotateX(-Math.PI / 2);
  const lakeMat = new THREE.ShaderMaterial({
    uniforms: waterUniforms,
    vertexShader: `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        float w = sin(p.x * 0.45 + uTime * 1.2) * 0.04 + cos(p.z * 0.65 - uTime * 0.9) * 0.035;
        p.y += w;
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
      varying vec2 vUv;

      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float rx = sin(vWorldPos.x * 1.4 + uTime * 2.1) * 0.04 + cos(vWorldPos.z * 2.2 - uTime * 1.8) * 0.035;
        float rz = cos(vWorldPos.x * 1.9 - uTime * 1.6) * 0.04;
        // Concentric raindrop ripples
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
        col += uSunColor * spec * 1.25;
        col += vec3(0.65, 0.8, 1.0) * uFlash * 0.45;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const lakeMesh = new THREE.Mesh(lakeGeo, lakeMat);
  lakeMesh.position.set(0, -1.02, -24);
  lakesideGroup.add(lakeMesh);
  root.add(lakesideGroup);

  // C. COUNTRYSIDE
  const countryGroup = new THREE.Group();
  countryGroup.name = 'EnvCountryside';
  countryGroup.add(buildTerrainMesh('countryside', tex, segX, segZ));
  const countryOaks: Array<{ x: number; y: number; z: number; s: number; rot: number; tint: number }> = [];
  for (let i = 0; i < 82; i++) {
    const x = (hash2D(i, 1, 303) - 0.5) * 76;
    const z = -9 - hash2D(i, 2, 303) * 48;
    // Keep sightline corridor to cottages clear
    if ((Math.abs(x + 9) < 7 && Math.abs(z + 21) < 6) || (Math.abs(x - 10) < 7 && Math.abs(z + 26) < 6)) continue;
    countryOaks.push({
      x,
      y: terrainHeightAt(x, z, 'countryside'),
      z,
      s: 0.78 + hash2D(i, 3, 303) * 0.78,
      rot: hash2D(i, 4, 303) * Math.PI * 2,
      tint: hash2D(i, 5, 303),
    });
  }
  countryGroup.add(buildInstancedForest('broadleaf', countryOaks, oakTrunkGeo, oakCanopyGeo, barkMat, broadleafCanopyMat));

  // Detailed rural cottages nestled in rolling meadow
  const c1 = buildCottage(sidingMat, roofMat, trimMat, cottageWinMat, stoneMat);
  c1.position.set(-9, terrainHeightAt(-9, -21, 'countryside') - 0.15, -21);
  c1.rotation.y = 0.28;
  countryGroup.add(c1);

  const c2 = buildCottage(sidingMat, roofMat, trimMat, cottageWinMat, stoneMat);
  c2.position.set(10.5, terrainHeightAt(10.5, -28, 'countryside') - 0.15, -28);
  c2.rotation.y = -0.35;
  c2.scale.setScalar(0.85);
  countryGroup.add(c2);
  root.add(countryGroup);

  // D. FOREST RETREAT
  const forestGroup = new THREE.Group();
  forestGroup.name = 'EnvForest';
  forestGroup.add(buildTerrainMesh('forest', tex, segX, segZ));
  const deepPines: Array<{ x: number; y: number; z: number; s: number; rot: number; tint: number }> = [];
  const deepOaks: Array<{ x: number; y: number; z: number; s: number; rot: number; tint: number }> = [];
  for (let i = 0; i < 165; i++) {
    const x = (hash2D(i, 1, 404) - 0.5) * 68;
    const z = -5.8 - hash2D(i, 2, 404) * 38;
    const y = terrainHeightAt(x, z, 'forest');
    const rec = {
      x,
      y,
      z,
      s: 0.92 + hash2D(i, 3, 404) * 1.15,
      rot: hash2D(i, 4, 404) * Math.PI * 2,
      tint: hash2D(i, 5, 404),
    };
    if (i % 3 === 0) deepOaks.push(rec);
    else deepPines.push(rec);
  }
  const fPines = buildInstancedForest('pine', deepPines, pineTrunkGeo, pineCanopyGeo, barkMat, pineCanopyMat);
  const fOaks = buildInstancedForest('broadleaf', deepOaks, oakTrunkGeo, oakCanopyGeo, barkMat, broadleafCanopyMat);
  forestGroup.add(fPines, fOaks);

  // Soft sunlit canopy shafts filtering through the woodland (visible Day/Evening when clear/light rain)
  const sunShaftMat = new THREE.MeshBasicMaterial({
    color: 0xffebc2,
    transparent: true,
    opacity: 0.08,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const sunShafts: THREE.Mesh[] = [];
  for (let i = 0; i < 5; i++) {
    const shaft = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 16), sunShaftMat);
    shaft.position.set(-14 + i * 7, 5.2, -16 - (i % 2) * 5);
    shaft.rotation.z = 0.28;
    forestGroup.add(shaft);
    sunShafts.push(shaft);
  }
  root.add(forestGroup);

  // E. CITY NIGHT
  const cityGroup = new THREE.Group();
  cityGroup.name = 'EnvCity';
  const cityGround = new THREE.Mesh(new THREE.PlaneGeometry(160, 120), wetRoadMat);
  cityGround.rotation.x = -Math.PI / 2;
  cityGround.position.set(0, -0.78, -42);
  cityGround.receiveShadow = true;
  cityGroup.add(cityGround);

  // Highway dashed lane markings
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xbcb096, transparent: true, opacity: 0.65 });
  for (let x = -36; x <= 36; x += 4.2) {
    const dash = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.14), dashMat);
    dash.rotation.x = -Math.PI / 2;
    dash.position.set(x, -0.768, -10.5);
    cityGroup.add(dash);
  }

  // Detailed multi-tier skyscrapers with procedural lit window grids & beacons
  const towerMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.cityFacadeMap,
    emissive: 0xffffff,
    emissiveMap: tex.cityFacadeEmissive,
    emissiveIntensity: 1.15,
    roughness: 0.42,
    metalness: 0.45,
  });
  const roofCapMat = new THREE.MeshStandardMaterial({ color: 0x1e2430, roughness: 0.72, metalness: 0.35 });
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff4c3d });
  const beacons: THREE.Mesh[] = [];

  for (let i = 0; i < 24; i++) {
    const bw = 3.2 + hash2D(i, 1, 505) * 3.8;
    const bh = 8.0 + hash2D(i, 2, 505) * 20;
    const bx = -44 + i * 3.9 + (hash2D(i, 3, 505) - 0.5) * 1.4;
    const bz = -24 - hash2D(i, 4, 505) * 24;

    const bGroup = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bw * 0.8), towerMat);
    base.position.y = bh / 2 - 0.78;
    bGroup.add(base);

    // Architectural setback crown tier
    const crownH = 2.4 + hash2D(i, 5, 505) * 4.2;
    const crown = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.7, crownH, bw * 0.58), towerMat);
    crown.position.y = bh + crownH / 2 - 0.78;
    bGroup.add(crown);

    // Parapet lip + rooftop mechanical box
    const parapet = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.74, 0.25, bw * 0.62), roofCapMat);
    parapet.position.y = bh + crownH - 0.78;
    bGroup.add(parapet);

    if (bh > 18) {
      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.14, 3.8, 6), roofCapMat);
      spire.position.y = bh + crownH + 1.1;
      bGroup.add(spire);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), beaconMat);
      beacon.position.y = bh + crownH + 3.05;
      bGroup.add(beacon);
      beacons.push(beacon);
    }

    bGroup.position.set(bx, 0, bz);
    cityGroup.add(bGroup);
  }

  // City streetlamps with warm glowing halos + wet-asphalt reflection streaks
  const lampPoleMat = new THREE.MeshStandardMaterial({ color: 0x20242a, roughness: 0.4, metalness: 0.75 });
  const lampHaloMat = new THREE.MeshBasicMaterial({
    map: tex.mistTex,
    color: 0xffb868,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const roadReflMat = new THREE.MeshBasicMaterial({
    map: tex.mistTex,
    color: 0xffb45c,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  [-14, -5.5, 3.5, 12.5].forEach((lx) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 4.4, 8), lampPoleMat);
    pole.position.set(lx, 1.4, -7.2);
    cityGroup.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 1.1), lampPoleMat);
    arm.position.set(lx, 3.55, -7.7);
    cityGroup.add(arm);
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 2.3), lampHaloMat);
    halo.position.set(lx, 3.35, -8.1);
    cityGroup.add(halo);
    const puddleStreak = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 5.2), roadReflMat);
    puddleStreak.rotation.x = -Math.PI / 2;
    puddleStreak.position.set(lx, -0.758, -7.8);
    cityGroup.add(puddleStreak);
  });

  // Animated traffic vehicles with sculpted sedan silhouettes, tinted glass, wheels & glowing beam strips
  const cars: Array<{ group: THREE.Group; dir: number; speed: number; laneZ: number; offset: number }> = [];
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff4d4 });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff3b2f });
  const carGlassMat = new THREE.MeshStandardMaterial({ color: 0x0c1420, roughness: 0.12, metalness: 0.85 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.85, metalness: 0.1 });
  const carColors = [0x1c222d, 0x2c2020, 0x222933, 0x1d2624];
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

  for (let i = 0; i < 4; i++) {
    const cg = new THREE.Group();
    const dir = i % 2 === 0 ? 1 : -1;
    const bodyMat = new THREE.MeshStandardMaterial({ color: carColors[i % carColors.length], roughness: 0.24, metalness: 0.72 });
    const body = new THREE.Mesh(carBodyGeo, bodyMat);
    cg.add(body);

    // Dark side cabin glass strip snugly recessed inside roof profile
    const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.19, 0.95), carGlassMat);
    sideGlass.position.set(-0.27, 0.72, 0);
    cg.add(sideGlass);

    // 4 wheels seated on wet asphalt
    [-0.72, 0.68].forEach((wx) => {
      [-0.44, 0.44].forEach((wz) => {
        const w = new THREE.Mesh(wheelGeo, wheelMat);
        w.position.set(wx, 0.18, wz);
        cg.add(w);
      });
    });

    // Sleek headlight lenses & taillight bar
    [-0.28, 0.28].forEach((tz) => {
      const front = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.18), headMat);
      front.position.set(1.15, 0.38, tz);
      cg.add(front);
    });
    const rearBar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 0.72), tailMat);
    rearBar.position.set(-1.14, 0.41, 0);
    cg.add(rearBar);

    // Subtle ground headlight reflection wash ahead of car
    const beamGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 1.3),
      new THREE.MeshBasicMaterial({ map: tex.mistTex, color: 0xffe8ba, transparent: true, opacity: 0.26, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    beamGlow.rotation.x = -Math.PI / 2;
    beamGlow.position.set(2.5, 0.025, 0);
    cg.add(beamGlow);

    // Rotate westbound cars smoothly so headlights face direction of travel
    if (dir < 0) {
      cg.rotation.y = Math.PI;
    }

    const laneZ = dir > 0 ? -9.2 : -12.1;
    cg.position.set(-28 + i * 16, -0.78, laneZ);
    cityGroup.add(cg);
    cars.push({ group: cg, dir, speed: 6.5 + i * 1.4, laneZ, offset: i * 18 });
  }
  root.add(cityGroup);

  // --- 3. MULTI-LAYER 3D RAIN, FAR RAIN CURTAIN & SPLASH RIPPLES ---
  const MAX_RAIN = 620;
  const rainPositions = new Float32Array(MAX_RAIN * 6);
  const rainSeeds = new Float32Array(MAX_RAIN * 4); // x, y, z, speedFactor
  for (let i = 0; i < MAX_RAIN; i++) {
    rainSeeds[i * 4] = (Math.random() - 0.5) * 24;
    rainSeeds[i * 4 + 1] = Math.random() * 9.5 - 0.5;
    rainSeeds[i * 4 + 2] = -1.6 - Math.random() * 14.5;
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

  // Far misty rain curtain sheets giving volumetric atmospheric depth
  const curtainMat = new THREE.MeshBasicMaterial({
    map: tex.mistTex,
    transparent: true,
    opacity: 0.16,
    color: 0xb9ccd9,
    depthWrite: false,
  });
  const rainCurtains: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const cm = new THREE.Mesh(new THREE.PlaneGeometry(42, 16), curtainMat);
    cm.position.set(-10 + i * 10, 4.2, -13 - i * 8);
    root.add(cm);
    rainCurtains.push(cm);
  }

  // Splash ripples on wet overlook ground
  const RIPPLE_COUNT = 22;
  const rippleGeo = new THREE.RingGeometry(0.06, 0.11, 14);
  rippleGeo.rotateX(-Math.PI / 2);
  const rippleMeshes: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; phase: number; speed: number }> = [];
  for (let i = 0; i < RIPPLE_COUNT; i++) {
    const rm = new THREE.MeshBasicMaterial({
      color: 0xd0e2f0,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const m = new THREE.Mesh(rippleGeo, rm);
    m.position.set((Math.random() - 0.5) * 14, -0.73, -1.8 - Math.random() * 2.4);
    root.add(m);
    rippleMeshes.push({ mesh: m, mat: rm, phase: Math.random(), speed: 0.9 + Math.random() * 0.7 });
  }

  // --- 4. DISTANT STORM LIGHTNING BOLT ---
  const boltGeo = new THREE.BufferGeometry();
  const boltVerts = new Float32Array(22 * 3);
  boltGeo.setAttribute('position', new THREE.BufferAttribute(boltVerts, 3));
  const boltMat = new THREE.LineBasicMaterial({
    color: 0xe6f2ff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const boltLine = new THREE.Line(boltGeo, boltMat);
  boltLine.frustumCulled = false;
  root.add(boltLine);

  const rebuildLightningBolt = () => {
    const bx = -22 + Math.random() * 44;
    const bz = -48 - Math.random() * 20;
    lightningPos.set(bx, 18, bz);
    const attr = boltGeo.attributes.position as THREE.BufferAttribute;
    let cx = bx;
    let cy = 28;
    for (let i = 0; i < 22; i++) {
      attr.setXYZ(i, cx, cy, bz);
      cx += (Math.random() - 0.5) * 2.6;
      cy -= 1.35 + Math.random() * 0.65;
    }
    attr.needsUpdate = true;
  };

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

    mountainGroup.visible = env === 'mountain';
    lakesideGroup.visible = env === 'lakeside';
    countryGroup.visible = env === 'countryside';
    forestGroup.visible = env === 'forest';
    cityGroup.visible = env === 'city';
    railGroup.visible = env !== 'city';
    shrubInst.visible = env !== 'city';
    overlookRoad.material = env === 'city' ? wetRoadMat : gravelRoadMat;

    const pal = computeAtmospherePalette(env, timeOfDay, activeRainIntensity);
    skyUniforms.uZenith.value.setHex(pal.zenith);
    skyUniforms.uHorizon.value.setHex(pal.horizon);
    skyUniforms.uCloudTint.value.setHex(pal.cloudTint);
    skyUniforms.uCloudCover.value = Math.min(1, Math.max(rCfg.cloudCover, activeRainIntensity));
    skyUniforms.uSunColor.value.setHex(pal.keyColor);
    skyUniforms.uSunDir.value.set(
      timeOfDay === 'evening' ? -0.68 : -0.35,
      timeOfDay === 'day' ? 0.42 : timeOfDay === 'evening' ? 0.14 : 0.34,
      -0.88,
    ).normalize();
    skyUniforms.uWind.value = windStrength;

    waterUniforms.uSkyZenith.value.setHex(pal.zenith);
    waterUniforms.uSkyHorizon.value.setHex(pal.horizon);
    waterUniforms.uSunColor.value.setHex(pal.keyColor);
    waterUniforms.uSunDir.value.copy(skyUniforms.uSunDir.value);
    waterUniforms.uRain.value = activeRainIntensity;

    // Wet ground & puddle reflection scaling
    const wet = Math.max(rCfg.roadWetness, activeRainIntensity);
    wetRoadMat.roughness = 0.72 - wet * 0.56;
    gravelRoadMat.roughness = 0.85 - wet * 0.42;
    puddleMat.opacity = activeRainIntensity <= 0.02 ? 0.16 : 0.35 + wet * 0.42;
    for (const pm of puddles) {
      pm.visible = env !== 'lakeside' || pm.position.z > -3.3;
    }

    // Rain visibility
    rainLines.visible = activeRainIntensity > 0.02;
    rainMat.opacity = activeRainIntensity <= 0.02 ? 0 : 0.14 + activeRainIntensity * 0.42;
    curtainMat.opacity = activeRainIntensity <= 0.05 ? 0 : activeRainIntensity * 0.16;

    // City night lights stronger at evening/night
    towerMat.emissiveIntensity = timeOfDay === 'day' ? 0.25 : timeOfDay === 'evening' ? 0.88 : 1.25;
    lampHaloMat.opacity = timeOfDay === 'day' ? 0.0 : timeOfDay === 'evening' ? 0.42 : 0.62;
    cottageWinMat.color.setHex(timeOfDay === 'day' ? 0x6f8498 : 0xffcb80);
  }

  function setQuality(q: QualityPreset) {
    activeQuality = q;
    const drawCount = q === 'low' ? 180 : q === 'medium' ? 360 : MAX_RAIN;
    rainGeo.setDrawRange(0, drawCount * 2);
  }

  function updateFrame(dt: number, elapsed: number) {
    skyUniforms.uTime.value = elapsed;
    waterUniforms.uTime.value = elapsed;

    // Gentle wind sway on forest canopies (subtle organic motion)
    if (mountainGroup.visible) {
      mtnForest.rotation.z = Math.sin(elapsed * 0.55) * 0.002 * (0.5 + windStrength);
    }
    if (forestGroup.visible) {
      fPines.rotation.z = Math.sin(elapsed * 0.62) * 0.0025 * (0.5 + windStrength);
      fOaks.rotation.x = Math.cos(elapsed * 0.48) * 0.002 * (0.5 + windStrength);
      const shaftAlpha =
        activeTime === 'day'
          ? Math.max(0, 0.11 * (1 - activeRainIntensity * 0.9))
          : activeTime === 'evening'
            ? Math.max(0, 0.08 * (1 - activeRainIntensity * 0.85))
            : 0;
      sunShaftMat.opacity = shaftAlpha;
      sunShafts.forEach((s, i) => {
        s.visible = shaftAlpha > 0.005;
        s.position.x = -14 + i * 7 + Math.sin(elapsed * 0.18 + i) * 0.35;
      });
    }

    // Slow drifting mountain valley mist
    if (mountainGroup.visible) {
      mistBanks.forEach((b, i) => {
        b.position.x = -34 + i * 11 + Math.sin(elapsed * 0.09 + i * 1.3) * 3.5;
      });
    }

    // City vehicles & subtle aviation beacons
    if (cityGroup.visible) {
      cars.forEach((car) => {
        const travel = ((elapsed * car.speed + car.offset) % 88) - 44;
        car.group.position.x = car.dir > 0 ? travel : -travel;
      });
      const blink = Math.sin(elapsed * 2.6) > 0.55;
      beacons.forEach((b) => {
        b.visible = blink;
      });
    }

    // Multi-layer 3D diagonal rain streaks
    if (activeRainIntensity > 0.02) {
      const pos = rainGeo.attributes.position as THREE.BufferAttribute;
      const count = activeQuality === 'low' ? 180 : activeQuality === 'medium' ? 360 : MAX_RAIN;
      const fallSpeed = 7.5 + activeRainIntensity * 11.5;
      const streakLen = 0.24 + activeRainIntensity * 0.44;
      const windDx = windStrength * 0.22;

      for (let i = 0; i < count; i++) {
        const sf = rainSeeds[i * 4 + 3];
        let x = rainSeeds[i * 4] + windDx * fallSpeed * dt * sf;
        let y = rainSeeds[i * 4 + 1] - fallSpeed * dt * sf;
        if (y < -1.0 || x > 14) {
          y = 7.8 + Math.random() * 1.8;
          x = (Math.random() - 0.5) * 24 - windDx * 4;
        }
        rainSeeds[i * 4] = x;
        rainSeeds[i * 4 + 1] = y;
        const z = rainSeeds[i * 4 + 2];
        const base = i * 6;
        rainPositions[base] = x;
        rainPositions[base + 1] = y;
        rainPositions[base + 2] = z;
        rainPositions[base + 3] = x + windDx * streakLen * 2.1;
        rainPositions[base + 4] = y - streakLen * sf;
        rainPositions[base + 5] = z;
      }
      pos.needsUpdate = true;

      // Drifting distant rain curtains
      rainCurtains.forEach((cm, i) => {
        cm.visible = true;
        cm.position.x = ((elapsed * (0.8 + windStrength * 1.6) + i * 16) % 48) - 24;
      });

      // Expanding wet splash ripples on overlook ground
      const showRipples = activeQuality !== 'low' ? RIPPLE_COUNT : 8;
      for (let i = 0; i < RIPPLE_COUNT; i++) {
        const rp = rippleMeshes[i];
        if (i >= showRipples || activeRainIntensity <= 0.12) {
          rp.mesh.visible = false;
          continue;
        }
        rp.mesh.visible = true;
        rp.phase = (rp.phase + dt * rp.speed * (0.65 + activeRainIntensity * 0.9)) % 1;
        const sc = 0.5 + rp.phase * 2.6;
        rp.mesh.scale.set(sc, 1, sc);
        rp.mat.opacity = Math.sin(rp.phase * Math.PI) * activeRainIntensity * 0.36;
      }
    } else {
      rainCurtains.forEach((cm) => {
        cm.visible = false;
      });
      rippleMeshes.forEach((rp) => {
        rp.mesh.visible = false;
      });
    }

    // Distant storm lightning (smooth, infrequent, natural thunder delay)
    let thunderDelayMs: number | null = null;
    const isStorm = activeRainPreset === 'storm' && activeRainIntensity >= 0.85;
    if (isStorm && elapsed >= nextLightningAt) {
      rebuildLightningBolt();
      lightningFlash = 0.92;
      nextLightningAt = elapsed + 9 + Math.random() * 9; // 9–18s between flashes
      thunderDelayMs = Math.round(900 + Math.random() * 1900); // natural distance delay
    }
    if (lightningFlash > 0.005) {
      lightningFlash = Math.max(0, lightningFlash * Math.exp(-dt * 4.8));
    } else {
      lightningFlash = 0;
    }
    boltMat.opacity = lightningFlash;
    boltLine.visible = lightningFlash > 0.04;
    skyUniforms.uFlash.value = lightningFlash;
    waterUniforms.uFlash.value = lightningFlash;

    return {
      lightningBoost: lightningFlash,
      thunderDelayMs,
      skyPalette: computeAtmospherePalette(activeEnv, activeTime, activeRainIntensity),
    };
  }

  function dispose() {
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
  void maxAnisotropy;

  return {
    root,
    applyEnvironment,
    setQuality,
    updateFrame,
    dispose,
  };
}
