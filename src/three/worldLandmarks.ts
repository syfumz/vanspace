import * as THREE from 'three';
import { blendRoadCurveZ } from '../shared/travelEngine';
import type { EnvironmentPreset } from '../shared/types';
import {
  MOUNTAIN_TUNNEL_LENGTH_M,
  computeNearestBridgeX,
  computeTunnelMetrics,
  sampleWorldZone,
  type WorldZoneId,
} from '../shared/worldZones';
import type { ProceduralTextureSet } from './textures';

export interface RoadCurveBlend {
  origin: EnvironmentPreset;
  dest: EnvironmentPreset;
  weight: number;
}

export interface WorldLandmarksController {
  root: THREE.Group;
  updateFrame: (
    dt: number,
    elapsed: number,
    worldS: number,
    scrollDistance: number,
    roadSurfaceY: number,
    timeOfDay: 'day' | 'evening' | 'night',
    activeEnv: EnvironmentPreset,
    curveBlend?: RoadCurveBlend,
    envFX?: {
      rainbowFactor?: number;
      puddleFactor?: number;
      coastalFactor?: number;
      tunnelFactor?: number;
    },
  ) => void;
  dispose: () => void;
}

const TUNNEL_SEG_COUNT = 16;
const TUNNEL_SEG_LEN = MOUNTAIN_TUNNEL_LENGTH_M / TUNNEL_SEG_COUNT; // 7.0m each -> 112m continuous tube

/**
 * Builds a realistic arched curved palm/banana tree for Tropical Plantation & Village roadsides.
 */
function buildPalmTree(trunkMat: THREE.MeshStandardMaterial, frondMat: THREE.MeshStandardMaterial): THREE.Group {
  const g = new THREE.Group();
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.28, 2.2, 0.1),
    new THREE.Vector3(0.58, 4.4, 0.05),
    new THREE.Vector3(0.76, 6.2, -0.1),
  ]);
  const trunk = new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.19, 7, false), trunkMat);
  g.add(trunk);

  const crown = new THREE.Group();
  crown.position.set(0.76, 6.2, -0.1);
  for (let i = 0; i < 9; i++) {
    const ang = (i / 9) * Math.PI * 2;
    const pivot = new THREE.Group();
    pivot.rotation.y = ang;
    const inner = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.08, 0.44), frondMat);
    inner.position.set(0.82, 0.16, 0);
    inner.rotation.z = 0.24;
    const outer = new THREE.Mesh(new THREE.ConeGeometry(0.32, 2.25, 4), frondMat);
    outer.scale.set(0.32, 1.0, 1.15);
    outer.position.set(2.38, -0.44, 0);
    outer.rotation.z = -Math.PI / 2 - 0.52;
    pivot.add(inner, outer);
    crown.add(pivot);
  }
  g.add(crown);
  return g;
}

/**
 * Builds the cascading animated Mountain Waterfall beside the curving alpine pass.
 */
function buildMountainWaterfall(tex: ProceduralTextureSet): {
  group: THREE.Group;
  mistPlanes: THREE.Mesh[];
} {
  const g = new THREE.Group();
  const cliffMat = new THREE.MeshStandardMaterial({
    map: tex.rockCliffMap,
    bumpMap: tex.rockCliffBump,
    bumpScale: 0.28,
    color: 0x5c6266,
    roughness: 0.9,
    metalness: 0.04,
  });
  const wetRockMat = new THREE.MeshStandardMaterial({
    map: tex.rockCliffMap,
    color: 0x3b4145,
    roughness: 0.42,
    metalness: 0.14,
  });
  const mossMat = new THREE.MeshStandardMaterial({ color: 0x3d5438, roughness: 0.88 });

  const backCrags: Array<[number, number, number, number, number, number]> = [
    [0, 6.2, -4.8, 7.6, 8.2, 4.4],
    [-4.8, 4.8, -3.4, 5.2, 6.4, 3.8],
    [4.6, 4.2, -3.5, 5.4, 5.8, 3.8],
    [-8.2, 2.4, -2.0, 4.2, 3.6, 3.2],
    [7.8, 2.1, -1.9, 4.4, 3.2, 3.2],
    [0, 11.2, -5.8, 5.8, 4.4, 3.6],
  ];
  backCrags.forEach(([x, y, z, sx, sy, sz], i) => {
    const geo = new THREE.DodecahedronGeometry(1, 0);
    const rock = new THREE.Mesh(geo, i === 0 ? wetRockMat : cliffMat);
    rock.position.set(x, y, z);
    rock.scale.set(sx, sy, sz);
    rock.rotation.set(i * 0.4, i * 0.9, i * 0.2);
    g.add(rock);
  });

  [[-3.6, 9.2, -2.4], [3.5, 6.6, -1.8], [-2.8, 3.2, -1.2], [3.4, 1.4, 0.2]].forEach(([x, y, z], i) => {
    const ledge = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 0), mossMat);
    ledge.position.set(x, y, z);
    ledge.scale.set(2.4 + (i % 2) * 0.8, 0.75, 1.8);
    g.add(ledge);
  });

  const fallMat = new THREE.MeshBasicMaterial({
    map: tex.waterFlowMap,
    color: 0xd9f0ff,
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
  });
  const fallMain = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 12.2), fallMat);
  fallMain.position.set(0, 5.9, -0.55);
  fallMain.rotation.x = -0.14;
  g.add(fallMain);
  const fallVeil = new THREE.Mesh(
    new THREE.PlaneGeometry(4.9, 12.2),
    new THREE.MeshBasicMaterial({
      map: tex.waterFlowMap,
      color: 0xf2faff,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  fallVeil.position.set(0.2, 5.8, -0.15);
  fallVeil.rotation.x = -0.14;
  g.add(fallVeil);

  const pool = new THREE.Mesh(
    new THREE.CircleGeometry(5.6, 22),
    new THREE.MeshStandardMaterial({ color: 0x3b6c88, roughness: 0.12, metalness: 0.62 }),
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(0, 0.08, 1.6);
  g.add(pool);

  const mistMat = new THREE.MeshBasicMaterial({
    map: tex.mistTex,
    color: 0xe6f2fa,
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mistPlanes: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const mp = new THREE.Mesh(new THREE.PlaneGeometry(8.5, 4.2), mistMat);
    mp.position.set(-2.0 + i * 1.4, 1.4 + (i % 2) * 0.9, 1.4 + (i % 2) * 0.7);
    g.add(mp);
    mistPlanes.push(mp);
  }
  return { group: g, mistPlanes };
}

/**
 * Generates a thick hollow concrete tunnel arch cross-section extruded along X so
 * the camper van genuinely drives inside a solid 3D arch tunnel with walls, ribs, lights, and portals.
 */
function buildTunnelArchGeo(length: number, innerW = 5.4, wallH = 1.55, outerThick = 0.72): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const rOut = innerW + outerThick;
  // Outer horseshoe arch (counter-clockwise)
  shape.moveTo(-rOut, -0.45);
  shape.lineTo(-rOut, wallH);
  shape.absarc(0, wallH, rOut, Math.PI, 0, true);
  shape.lineTo(rOut, -0.45);
  // Inner opening going back (clockwise)
  shape.lineTo(innerW, -0.45);
  shape.lineTo(innerW, wallH);
  shape.absarc(0, wallH, innerW, 0, Math.PI, false);
  shape.lineTo(-innerW, -0.45);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: false,
    curveSegments: 18,
  });
  // Rotate so extrusion depth runs along +X and arch spans Z
  geo.rotateY(Math.PI / 2);
  // Center longitudinally around X=0
  geo.translate(-length / 2, 0, 0);
  return geo;
}

function buildOrganicCliffGeo(seed: number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n =
      Math.sin(x * 3.1 + seed) * Math.cos(y * 2.7 - seed * 0.6) * 0.14 +
      Math.cos(z * 3.9 + seed * 1.3) * 0.08;
    const f = 1 + n;
    pos.setXYZ(i, x * f, y * f, z * f);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a rocky mountain headwall surrounding either the entrance or exit portal mouth.
 */
function buildPortalHeadwall(cliffMat: THREE.MeshStandardMaterial, concreteMat: THREE.MeshStandardMaterial, isEntrance: boolean): THREE.Group {
  const g = new THREE.Group();
  const sign = isEntrance ? -1 : 1;

  // Sculpted concrete retaining facade with arch opening
  const facadeShape = new THREE.Shape();
  facadeShape.moveTo(-11.5, -0.5);
  facadeShape.lineTo(-11.5, 9.2);
  facadeShape.lineTo(11.5, 9.2);
  facadeShape.lineTo(11.5, -0.5);
  facadeShape.lineTo(5.45, -0.5);
  facadeShape.lineTo(5.45, 1.55);
  facadeShape.absarc(0, 1.55, 5.45, 0, Math.PI, false);
  facadeShape.lineTo(-5.45, -0.5);
  facadeShape.closePath();

  const facadeGeo = new THREE.ExtrudeGeometry(facadeShape, { depth: 1.4, bevelEnabled: false, curveSegments: 18 });
  facadeGeo.rotateY(Math.PI / 2);
  facadeGeo.translate(-0.7, 0, 0);
  const facade = new THREE.Mesh(facadeGeo, concreteMat);
  g.add(facade);

  // Yellow & black chevron warning band framing lintel clearance
  const warnStripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.42, 9.2),
    new THREE.MeshBasicMaterial({ color: 0xe6ad36 }),
  );
  warnStripe.position.set(sign * 0.78, 7.15, 0);
  g.add(warnStripe);

  // Speed limit / clearance board
  const signPost = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 0.85, 0.85),
    new THREE.MeshBasicMaterial({ color: 0xf0eadc }),
  );
  signPost.position.set(sign * 0.82, 4.1, -6.4);
  g.add(signPost);

  // Massive mountain slope crags seated cleanly behind & above the concrete facade so arch mouth & warning stripe stay unobstructed
  const hillTop = new THREE.Mesh(buildOrganicCliffGeo(1.1), cliffMat);
  hillTop.scale.set(9.2, 8.2, 21.0);
  hillTop.position.set(-sign * 9.8, 16.4, 0);
  g.add(hillTop);

  [-17.2, 17.2].forEach((sz, idx) => {
    const cheek = new THREE.Mesh(buildOrganicCliffGeo(2.8 + idx * 1.7), cliffMat);
    cheek.scale.set(8.6, 10.5 + idx * 1.1, 8.4);
    cheek.position.set(-sign * 8.4, 6.2, sz);
    g.add(cheek);
  });

  // Wing walls angling smoothly out from the tunnel entrance
  [-5.9, 5.9].forEach((wz) => {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(6.8, 2.8, 0.65), concreteMat);
    wing.position.set(sign * 3.4, 1.15, wz + (wz > 0 ? 1.1 : -1.1));
    wing.rotation.y = (wz > 0 ? -0.32 : 0.32) * sign;
    g.add(wing);
  });

  return g;
}

interface TunnelRig {
  root: THREE.Group;
  segments: THREE.Group[];
  portalIn: THREE.Group;
  portalOut: THREE.Group;
  lightA: THREE.PointLight;
  lightB: THREE.PointLight;
}

function buildSegmentedMountainTunnel(tex: ProceduralTextureSet): TunnelRig {
  const root = new THREE.Group();
  root.name = 'MountainTunnel';

  const cliffMat = new THREE.MeshStandardMaterial({
    map: tex.rockCliffMap,
    bumpMap: tex.rockCliffBump,
    bumpScale: 0.25,
    color: 0x4f5558,
    roughness: 0.92,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0x52565c,
    roughness: 0.86,
    metalness: 0.06,
  });
  const tunnelLinerMat = new THREE.MeshStandardMaterial({
    color: 0x3b4046,
    roughness: 0.78,
    metalness: 0.08,
  });
  const ribMat = new THREE.MeshStandardMaterial({
    color: 0x26292e,
    roughness: 0.88,
  });
  const walkwayMat = new THREE.MeshStandardMaterial({
    color: 0x62676e,
    roughness: 0.82,
  });
  const lampTubeMat = new THREE.MeshBasicMaterial({ color: 0xffd188 });
  const lampPoolMat = new THREE.MeshBasicMaterial({
    map: tex.mistTex,
    color: 0xffbf6b,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const markerMat = new THREE.MeshBasicMaterial({ color: 0xffb347 });

  const shellGeo = buildTunnelArchGeo(TUNNEL_SEG_LEN + 0.14, 5.4, 1.55, 0.72);
  const ribGeo = buildTunnelArchGeo(0.38, 5.26, 1.55, 0.16);
  const curbGeo = new THREE.BoxGeometry(TUNNEL_SEG_LEN + 0.1, 0.34, 0.58);
  const lampGeo = new THREE.BoxGeometry(1.45, 0.12, 0.34);
  const poolGeo = new THREE.PlaneGeometry(5.6, 8.2);
  poolGeo.rotateX(-Math.PI / 2);
  const markerGeo = new THREE.BoxGeometry(0.18, 0.1, 0.08);
  const floorGeo = new THREE.PlaneGeometry(TUNNEL_SEG_LEN + 0.12, 11.2);
  floorGeo.rotateX(-Math.PI / 2);
  const darkFloorMat = new THREE.MeshStandardMaterial({
    color: 0x24272c,
    map: tex.asphaltMap,
    roughness: 0.48,
    metalness: 0.18,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });

  const segments: THREE.Group[] = [];
  for (let i = 0; i < TUNNEL_SEG_COUNT; i++) {
    const seg = new THREE.Group();
    const shell = new THREE.Mesh(shellGeo, tunnelLinerMat);
    seg.add(shell);

    // Structural steel/concrete reinforcement rib giving real rhythmic tunnel parallax
    const rib = new THREE.Mesh(ribGeo, ribMat);
    rib.position.x = -TUNNEL_SEG_LEN * 0.46;
    seg.add(rib);

    // Darker recessed tunnel road surface inside tube (prevents wet glare streaks looking bright)
    const floor = new THREE.Mesh(floorGeo, darkFloorMat);
    floor.position.y = 0.015;
    seg.add(floor);

    // Raised concrete maintenance curbs & glowing wall delineators
    [-4.92, 4.92].forEach((cz) => {
      const curb = new THREE.Mesh(curbGeo, walkwayMat);
      curb.position.set(0, 0.16, cz);
      seg.add(curb);

      const mk = new THREE.Mesh(markerGeo, markerMat);
      mk.position.set(0, 1.05, cz - Math.sign(cz) * 0.42);
      seg.add(mk);
    });

    // Overhead warm sodium ceiling lamps
    const lamp = new THREE.Mesh(lampGeo, lampTubeMat);
    lamp.position.set(0, 6.72, 0);
    seg.add(lamp);

    // Soft amber reflection pool on tunnel asphalt
    const pool = new THREE.Mesh(poolGeo, lampPoolMat);
    pool.position.set(0, 0.025, 0);
    seg.add(pool);

    // Exterior rock cover shell over middle segments so mountain mass looks solid from outside & windows
    if (i > 0 && i < TUNNEL_SEG_COUNT - 1 && i % 3 === 0) {
      const mound = new THREE.Mesh(buildOrganicCliffGeo(4.2 + i * 0.9), cliffMat);
      mound.scale.set(15.5, 8.2, 15.0);
      mound.position.set(0, 12.4, 0);
      seg.add(mound);
    }

    root.add(seg);
    segments.push(seg);
  }

  const portalIn = buildPortalHeadwall(cliffMat, concreteMat, true);
  const portalOut = buildPortalHeadwall(cliffMat, concreteMat, false);
  root.add(portalIn, portalOut);

  // Two real moving sodium interior PointLights so dashboard/seats catch warm passing flashes inside!
  const lightA = new THREE.PointLight(0xffbe68, 0, 18, 1.6);
  const lightB = new THREE.PointLight(0xffbe68, 0, 18, 1.6);
  root.add(lightA, lightB);

  return { root, segments, portalIn, portalOut, lightA, lightB };
}

/**
 * Builds an arched river gorge bridge with steel railings & piers descending over flowing river water.
 */
function buildRiverBridge(tex: ProceduralTextureSet): THREE.Group {
  const g = new THREE.Group();
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x6f7378, roughness: 0.84, metalness: 0.1 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x3b4856, roughness: 0.45, metalness: 0.65 });
  const riverMat = new THREE.MeshBasicMaterial({
    map: tex.waterFlowMap,
    color: 0x7cb0c8,
    transparent: true,
    opacity: 0.9,
  });

  [-4.6, 4.6].forEach((rz) => {
    const railTop = new THREE.Mesh(new THREE.BoxGeometry(56, 0.14, 0.16), steelMat);
    railTop.position.set(28, 1.15, rz);
    g.add(railTop);
    const railMid = new THREE.Mesh(new THREE.BoxGeometry(56, 0.08, 0.12), steelMat);
    railMid.position.set(28, 0.65, rz);
    g.add(railMid);
    const curb = new THREE.Mesh(new THREE.BoxGeometry(56, 0.28, 0.36), concreteMat);
    curb.position.set(28, 0.12, rz);
    g.add(curb);
    for (let i = 0; i <= 14; i++) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.25, 0.16), steelMat);
      post.position.set(i * 4, 0.6, rz);
      g.add(post);
    }
    const pier = new THREE.Mesh(new THREE.BoxGeometry(1.6, 7.5, 1.6), concreteMat);
    pier.position.set(28, -3.8, rz * 0.9);
    g.add(pier);
  });

  const river = new THREE.Mesh(new THREE.PlaneGeometry(24, 96), riverMat);
  river.rotation.x = -Math.PI / 2;
  river.position.set(28, -4.6, 0);
  g.add(river);
  return g;
}

/**
 * Builds a Suburban Gas Station (SPBU) with red-white canopy, steel pillars & fuel pumps.
 */
function buildGasStation(tex: ProceduralTextureSet): THREE.Group {
  const g = new THREE.Group();
  const redMat = new THREE.MeshStandardMaterial({ color: 0xb6322b, roughness: 0.42, metalness: 0.25 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xeae6de, map: tex.stuccoMap, roughness: 0.72 });
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xfff0d4 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x2a2e35, roughness: 0.75 });

  const canopy = new THREE.Mesh(new THREE.BoxGeometry(11, 0.85, 7.5), whiteMat);
  canopy.position.set(0, 4.6, 0);
  g.add(canopy);
  const band = new THREE.Mesh(new THREE.BoxGeometry(11.1, 0.36, 7.6), redMat);
  band.position.set(0, 4.82, 0);
  g.add(band);
  const ceilingLight = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 6.2), glowMat);
  ceilingLight.rotation.x = Math.PI / 2;
  ceilingLight.position.set(0, 4.16, 0);
  g.add(ceilingLight);
  [-3.8, 3.8].forEach((px) => {
    [-2.4, 2.4].forEach((pz) => {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 4.2, 8), whiteMat);
      col.position.set(px, 2.1, pz);
      g.add(col);
    });
  });
  [-2.2, 2.2].forEach((px) => {
    const island = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.18, 2.8), darkMat);
    island.position.set(px, 0.09, 0);
    g.add(island);
    const pump = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.55, 0.45), redMat);
    pump.position.set(px, 0.9, 0);
    g.add(pump);
  });
  const shop = new THREE.Mesh(new THREE.BoxGeometry(9.5, 3.4, 4.2), whiteMat);
  shop.position.set(0, 1.7, -6.2);
  g.add(shop);
  return g;
}

/**
 * Builds an Indonesian roadside Warung stall with warm hanging bulb, awning & wooden bench.
 */
function buildWarungStall(tex: ProceduralTextureSet): THREE.Group {
  const g = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x6f4d30, roughness: 0.88 });
  const wallMat = new THREE.MeshStandardMaterial({ map: tex.stuccoMap, color: 0xdccdb8, roughness: 0.84 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x3b6078, roughness: 0.65, metalness: 0.2 });
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffd27a });

  const body = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.4, 2.8), wallMat);
  body.position.set(0, 1.2, 0);
  g.add(body);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.16, 4.2), roofMat);
  roof.position.set(0, 2.55, 0.6);
  roof.rotation.x = 0.22;
  g.add(roof);
  const counter = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.12, 0.65), woodMat);
  counter.position.set(0, 0.95, 1.55);
  g.add(counter);
  const bench = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 0.45), woodMat);
  bench.position.set(0, 0.46, 2.25);
  g.add(bench);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), bulbMat);
  bulb.position.set(0, 2.15, 1.85);
  g.add(bulb);
  return g;
}

/**
 * Builds an urban overhead traffic light gantry with live cycling red/amber/green lights.
 */
function buildTrafficGantry(): { group: THREE.Group; red: THREE.MeshBasicMaterial; amber: THREE.MeshBasicMaterial; green: THREE.MeshBasicMaterial } {
  const g = new THREE.Group();
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x2a2f36, roughness: 0.45, metalness: 0.72 });
  const red = new THREE.MeshBasicMaterial({ color: 0xff3b2f });
  const amber = new THREE.MeshBasicMaterial({ color: 0x443118 });
  const green = new THREE.MeshBasicMaterial({ color: 0x1e4028 });

  [-5.8, 5.8].forEach((sz) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 5.8, 8), steelMat);
    pole.position.set(0, 2.9, sz);
    g.add(pole);
  });
  const crossbar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 11.8), steelMat);
  crossbar.position.set(0, 5.6, 0);
  g.add(crossbar);

  [-2.2, 2.2].forEach((lz) => {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.38, 1.38, 0.46), steelMat);
    box.position.set(0, 5.05, lz);
    g.add(box);
    const r = new THREE.Mesh(new THREE.CircleGeometry(0.16, 12), red);
    r.position.set(-0.2, 5.44, lz);
    r.rotation.y = -Math.PI / 2;
    const a = new THREE.Mesh(new THREE.CircleGeometry(0.16, 12), amber);
    a.position.set(-0.2, 5.05, lz);
    a.rotation.y = -Math.PI / 2;
    const gr = new THREE.Mesh(new THREE.CircleGeometry(0.16, 12), green);
    gr.position.set(-0.2, 4.66, lz);
    gr.rotation.y = -Math.PI / 2;
    g.add(r, a, gr);
  });

  return { group: g, red, amber, green };
}

/**
 * Builds a realistic yellow/black raised speedbump strip grounded flush on ROAD_SURFACE_Y.
 */
function buildSpeedbumpMesh(): THREE.Group {
  const g = new THREE.Group();
  const blackMat = new THREE.MeshStandardMaterial({ color: 0x222428, roughness: 0.78 });
  const yellowMat = new THREE.MeshStandardMaterial({ color: 0xe6b52c, roughness: 0.62 });
  for (let i = 0; i < 8; i++) {
    const seg = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.09, 1.05), i % 2 === 0 ? yellowMat : blackMat);
    seg.position.set(0, 0.025, -3.675 + i * 1.05);
    g.add(seg);
  }
  return g;
}

/**
 * Builds a soft atmospheric rainbow arch shader shown faintly across the sky after rain clears.
 */
function buildRainbowArc(): { mesh: THREE.Mesh; mat: THREE.ShaderMaterial } {
  const geo = new THREE.RingGeometry(46, 54, 48, 1, 0, Math.PI);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uOpacity: { value: 0 },
    },
    vertexShader: `
      varying vec2 vPos;
      void main() {
        vPos = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      varying vec2 vPos;
      void main() {
        float r = length(vPos);
        float t = clamp((r - 46.0) / 8.0, 0.0, 1.0);
        float edge = smoothstep(0.0, 0.16, t) * smoothstep(1.0, 0.84, t);
        float alt = smoothstep(0.0, 14.0, vPos.y);
        vec3 col = mix(vec3(0.45, 0.42, 0.95), vec3(0.25, 0.82, 0.92), smoothstep(0.0, 0.3, t));
        col = mix(col, vec3(0.32, 0.88, 0.48), smoothstep(0.28, 0.52, t));
        col = mix(col, vec3(0.96, 0.88, 0.32), smoothstep(0.5, 0.72, t));
        col = mix(col, vec3(0.95, 0.42, 0.36), smoothstep(0.7, 1.0, t));
        gl_FragColor = vec4(col, edge * alt * uOpacity * 0.32);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(112, -1.5, -4);
  mesh.rotation.y = -Math.PI / 2;
  mesh.visible = false;
  return { mesh, mat };
}

export function buildWorldLandmarks(tex: ProceduralTextureSet): WorldLandmarksController {
  const root = new THREE.Group();
  root.name = 'WorldLandmarks';

  tex.waterFlowMap.wrapS = THREE.RepeatWrapping;
  tex.waterFlowMap.wrapT = THREE.RepeatWrapping;

  const waterfall = buildMountainWaterfall(tex);
  waterfall.group.visible = false;
  root.add(waterfall.group);

  const tunnel = buildSegmentedMountainTunnel(tex);
  tunnel.root.visible = false;
  root.add(tunnel.root);

  const bridge = buildRiverBridge(tex);
  bridge.visible = false;
  root.add(bridge);

  const gasStation = buildGasStation(tex);
  gasStation.visible = false;
  root.add(gasStation);

  const warung = buildWarungStall(tex);
  warung.visible = false;
  root.add(warung);

  const gantry = buildTrafficGantry();
  gantry.group.visible = false;
  root.add(gantry.group);

  const speedbump = buildSpeedbumpMesh();
  speedbump.visible = false;
  root.add(speedbump);

  const rainbow = buildRainbowArc();
  root.add(rainbow.mesh);

  // Shimmering wet road puddles after rain
  const puddleMat = new THREE.MeshStandardMaterial({
    color: 0x3b4d60,
    roughness: 0.08,
    metalness: 0.85,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
  });
  const puddles: Array<{ mesh: THREE.Mesh; baseX: number; offsetZ: number }> = [];
  for (let i = 0; i < 6; i++) {
    const pGeo = new THREE.CircleGeometry(1.1 + (i % 3) * 0.45, 16);
    pGeo.rotateX(-Math.PI / 2);
    const pm = new THREE.Mesh(pGeo, puddleMat);
    pm.scale.set(2.1, 1, 0.85);
    pm.visible = false;
    root.add(pm);
    puddles.push({
      mesh: pm,
      baseX: -18 + i * 26,
      offsetZ: i % 2 === 0 ? -1.85 : 1.75,
    });
  }

  // Distant coastal sea strip visible during `coastal_outlook` phenomenon
  const coastalMat = new THREE.MeshStandardMaterial({
    color: 0x2f7ea1,
    roughness: 0.14,
    metalness: 0.72,
    transparent: true,
    opacity: 0,
  });
  const coastalStrip = new THREE.Mesh(new THREE.PlaneGeometry(180, 48), coastalMat);
  coastalStrip.rotation.x = -Math.PI / 2;
  coastalStrip.position.set(66, -1.8, -56);
  coastalStrip.visible = false;
  root.add(coastalStrip);

  // Rice paddy terraced fields curved alongside village roads
  const paddyGroup = new THREE.Group();
  const paddyMat = new THREE.MeshStandardMaterial({
    map: tex.paddyMap,
    roughness: 0.34,
    metalness: 0.16,
  });
  const bundMat = new THREE.MeshStandardMaterial({ color: 0x4b5c34, roughness: 0.92 });
  const paddyPlots: Array<{ mesh: THREE.Group; baseX: number; side: number }> = [];
  for (let i = 0; i < 6; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const seg = new THREE.Group();
    const plot = new THREE.Mesh(new THREE.PlaneGeometry(24, 15), paddyMat);
    plot.rotation.x = -Math.PI / 2;
    plot.position.set(0, 0.02, side * 7.6);
    seg.add(plot);
    const bund = new THREE.Mesh(new THREE.BoxGeometry(24, 0.24, 0.48), bundMat);
    bund.position.set(0, 0.08, side * 0.24);
    seg.add(bund);
    paddyGroup.add(seg);
    paddyPlots.push({ mesh: seg, baseX: -12 + i * 24, side });
  }
  paddyGroup.visible = false;
  root.add(paddyGroup);

  // Tropical palm rows for Plantation & Village
  const palmGroup = new THREE.Group();
  const palmTrunkMat = new THREE.MeshStandardMaterial({ map: tex.barkMap, color: 0x6e5c4a, roughness: 0.92 });
  const palmFrondMat = new THREE.MeshStandardMaterial({ color: 0x2e5b2c, roughness: 0.72, side: THREE.DoubleSide });
  const palmSpots: Array<{ mesh: THREE.Group; baseX: number; offsetZ: number; s: number }> = [];
  for (let i = 0; i < 16; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const p = buildPalmTree(palmTrunkMat, palmFrondMat);
    const s = 0.86 + (i % 4) * 0.1;
    p.scale.setScalar(s);
    p.rotation.y = i * 1.15;
    palmGroup.add(p);
    palmSpots.push({
      mesh: p,
      baseX: -28 + i * 10.5,
      offsetZ: side * (7.2 + (i % 3) * 3.8),
      s,
    });
  }
  palmGroup.visible = false;
  root.add(palmGroup);

  // Segmented concrete sidewalks curved along Big City boulevard chunks
  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: tex.sidewalkMap,
    color: 0x8f9499,
    roughness: 0.84,
    metalness: 0.05,
  });
  const sidewalkGroup = new THREE.Group();
  const sidewalkSegs: Array<{ mesh: THREE.Mesh; baseX: number; side: number }> = [];
  [-1, 1].forEach((side) => {
    for (let i = 0; i < 10; i++) {
      const sw = new THREE.Mesh(new THREE.BoxGeometry(17.2, 0.22, 4.4), sidewalkMat);
      sidewalkGroup.add(sw);
      sidewalkSegs.push({ mesh: sw, baseX: -14 + i * 16.4, side });
    }
  });
  sidewalkGroup.visible = false;
  root.add(sidewalkGroup);

  function updateFrame(
    _dt: number,
    elapsed: number,
    worldS: number,
    scrollDistance: number,
    roadSurfaceY: number,
    _timeOfDay: 'day' | 'evening' | 'night',
    activeEnv: EnvironmentPreset,
    curveBlend?: RoadCurveBlend,
    envFX?: {
      rainbowFactor?: number;
      puddleFactor?: number;
      coastalFactor?: number;
      tunnelFactor?: number;
    },
  ) {
    const curveZ = (x: number) =>
      curveBlend
        ? blendRoadCurveZ(x, curveBlend.origin, curveBlend.dest, curveBlend.weight)
        : blendRoadCurveZ(x, activeEnv, activeEnv, 0);

    tex.waterFlowMap.offset.y = (elapsed * 0.85) % 1;

    const cur = sampleWorldZone(worldS);
    const zone: WorldZoneId = cur.zone;

    // 1. Traffic light gantry live cycle in City
    gantry.group.visible = zone === 'city';
    if (gantry.group.visible) {
      const gx = (((110 - scrollDistance) % 140) + 140) % 140 - 10;
      const gz = curveZ(gx);
      const gzNext = curveZ(gx + 2);
      gantry.group.position.set(gx, roadSurfaceY, gz);
      gantry.group.rotation.y = -Math.atan2(gzNext - gz, 2);
      const phase = elapsed % 12;
      gantry.green.color.setHex(phase < 6 ? 0x4cff84 : 0x163820);
      gantry.amber.color.setHex(phase >= 6 && phase < 8 ? 0xffc43d : 0x3a2c14);
      gantry.red.color.setHex(phase >= 8 ? 0xff463a : 0x3e1412);
    }

    sidewalkGroup.visible = zone === 'city';
    if (sidewalkGroup.visible) {
      for (const sw of sidewalkSegs) {
        const sx = sw.baseX;
        const sz = curveZ(sx);
        const szNext = curveZ(sx + 4);
        sw.mesh.position.set(sx, roadSurfaceY + 0.04, sz + sw.side * 6.9);
        sw.mesh.rotation.y = -Math.atan2(szNext - sz, 4);
      }
    }

    // 2. Suburban SPBU Gas Station scrolling smoothly along right roadside facing the lane
    gasStation.visible = zone === 'suburban';
    if (gasStation.visible) {
      const sx = (((68 - scrollDistance) % 168) + 168) % 168 - 22;
      const sz = curveZ(sx);
      const szNext = curveZ(sx + 3);
      gasStation.position.set(sx, roadSurfaceY, sz - 11.4);
      gasStation.rotation.y = -Math.atan2(szNext - sz, 3);
    }

    const involvesLake =
      activeEnv === 'lakeside' ||
      (curveBlend != null && (curveBlend.origin === 'lakeside' || curveBlend.dest === 'lakeside'));

    // 3. Village Warung & curved Rice Paddies (Sawah)
    warung.visible = zone === 'village' && !involvesLake;
    paddyGroup.visible = zone === 'village' && !involvesLake;
    if (zone === 'village' && !involvesLake) {
      const wx = (((52 - scrollDistance) % 168) + 168) % 168 - 22;
      const wz = curveZ(wx);
      const wzNext = curveZ(wx + 3);
      warung.position.set(wx, roadSurfaceY - 0.16, wz + 8.2);
      warung.rotation.y = Math.PI - Math.atan2(wzNext - wz, 3);

      for (const pp of paddyPlots) {
        const px = (((pp.baseX - scrollDistance) % 144) + 144) % 144 - 16;
        const pz = curveZ(px);
        const pzNext = curveZ(px + 4);
        pp.mesh.position.set(px, roadSurfaceY + 0.02, pz + pp.side * 6.2);
        pp.mesh.rotation.y = -Math.atan2(pzNext - pz, 4);
      }
    }

    // 4. Tropical Plantation & Village Palm Rows
    palmGroup.visible = (zone === 'plantation' || zone === 'village') && !involvesLake;
    if (palmGroup.visible) {
      for (const ps of palmSpots) {
        const px = (((ps.baseX - scrollDistance) % 168) + 168) % 168 - 28;
        ps.mesh.position.set(px, roadSurfaceY - 0.1, curveZ(px) + ps.offsetZ);
      }
    }

    // 5. Mountain Waterfall
    const showMtn = zone === 'mountain';
    waterfall.group.visible = showMtn;
    if (showMtn) {
      const wfX = 62 - ((scrollDistance * 0.4) % 86) + 18;
      waterfall.group.position.set(wfX, roadSurfaceY - 0.4, curveZ(wfX) - 18.0);
      waterfall.group.rotation.y = 0.28;
      waterfall.mistPlanes.forEach((mp, idx) => {
        mp.position.y = 1.2 + ((elapsed * 0.9 + idx * 0.7) % 2.1);
      });
    }

    // 6. Real world-space River Bridge (moves continuously with worldS — never pops!)
    const brInfo = computeNearestBridgeX(worldS);
    bridge.visible = brInfo.isVisible;
    if (bridge.visible) {
      const bx = brInfo.entranceX;
      const bz = curveZ(bx + 14);
      const bzNext = curveZ(bx + 20);
      bridge.position.set(bx, roadSurfaceY, bz);
      bridge.rotation.y = -Math.atan2(bzNext - bz, 6);
    }

    // 7. Full 112m Drive-Through Mountain Tunnel (strictly driven by continuous worldS!)
    const tun = computeTunnelMetrics(worldS);
    tunnel.root.visible = tun.isVisible;
    if (tun.isVisible) {
      for (let i = 0; i < TUNNEL_SEG_COUNT; i++) {
        const seg = tunnel.segments[i];
        const segX = tun.entranceX + (i + 0.5) * TUNNEL_SEG_LEN;
        const segVisible = segX > -60 && segX < 180;
        seg.visible = segVisible;
        if (!segVisible) continue;
        const zA = curveZ(segX - TUNNEL_SEG_LEN * 0.45);
        const zB = curveZ(segX + TUNNEL_SEG_LEN * 0.45);
        const zMid = (zA + zB) * 0.5;
        seg.position.set(segX, roadSurfaceY, zMid);
        seg.rotation.y = -Math.atan2(zB - zA, TUNNEL_SEG_LEN * 0.9);
      }

      // Entrance & exit portals seated flush on exact road curvature
      const zIn = curveZ(tun.entranceX);
      const zInN = curveZ(tun.entranceX + 3);
      tunnel.portalIn.visible = tun.entranceX > -35 && tun.entranceX < 185;
      tunnel.portalIn.position.set(tun.entranceX, roadSurfaceY, zIn);
      tunnel.portalIn.rotation.y = -Math.atan2(zInN - zIn, 3);

      const zOut = curveZ(tun.exitX);
      const zOutN = curveZ(tun.exitX + 3);
      tunnel.portalOut.visible = tun.exitX > -35 && tun.exitX < 185;
      tunnel.portalOut.position.set(tun.exitX, roadSurfaceY, zOut);
      tunnel.portalOut.rotation.y = -Math.atan2(zOutN - zOut, 3);

      // Warm passing sodium PointLights illuminating cabin dash/interior as van drives through!
      const tf = envFX?.tunnelFactor ?? tun.insideFactor;
      const pulsePhase = ((scrollDistance % TUNNEL_SEG_LEN) / TUNNEL_SEG_LEN) * TUNNEL_SEG_LEN;
      tunnel.lightA.position.set(6.5 - pulsePhase, roadSurfaceY + 5.2, curveZ(6.5 - pulsePhase));
      tunnel.lightB.position.set(-0.5 - pulsePhase + TUNNEL_SEG_LEN, roadSurfaceY + 5.2, curveZ(-0.5 - pulsePhase + TUNNEL_SEG_LEN));
      tunnel.lightA.intensity = tf * 3.8;
      tunnel.lightB.intensity = tf * 2.8;
    } else {
      tunnel.lightA.intensity = 0;
      tunnel.lightB.intensity = 0;
    }

    // 8. Raised yellow/black Speedbump strips when crossing suburban/village bump zones
    speedbump.visible = cur.isSpeedbumpZone;
    if (speedbump.visible) {
      const bx = (((24 - (scrollDistance % 32)) + 32) % 32) - 4;
      const bz = curveZ(bx);
      const bzNext = curveZ(bx + 2);
      speedbump.position.set(bx, roadSurfaceY, bz);
      speedbump.rotation.y = -Math.atan2(bzNext - bz, 2);
    }

    // 9. Atmospheric Rainbow Arc after rain eases
    const rb = envFX?.rainbowFactor ?? 0;
    rainbow.mesh.visible = rb > 0.02 && !(tun.insideFactor > 0.35);
    rainbow.mat.uniforms.uOpacity.value = rb;

    // 10. Glossy wet road puddles after rain
    const pd = envFX?.puddleFactor ?? 0;
    const showPuddles = pd > 0.04 && !tun.isInside;
    puddleMat.opacity = pd * 0.42;
    puddles.forEach((p) => {
      p.mesh.visible = showPuddles;
      if (!showPuddles) return;
      const px = (((p.baseX - scrollDistance) % 156) + 156) % 156 - 20;
      p.mesh.position.set(px, roadSurfaceY + 0.024, curveZ(px) + p.offsetZ);
    });

    // 11. Distant coastal horizon vista during `coastal_outlook`
    const cf = envFX?.coastalFactor ?? 0;
    coastalStrip.visible = cf > 0.02 && !tun.isInside;
    coastalMat.opacity = cf * 0.85;
  }

  function dispose() {
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        (obj as THREE.Mesh).geometry?.dispose();
        const mat = (obj as THREE.Mesh).material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat?.dispose();
      }
    });
  }

  return { root, updateFrame, dispose };
}
