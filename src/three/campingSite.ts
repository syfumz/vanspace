import * as THREE from 'three';
import type { CampingLocationId, CampingState } from '../shared/camping';

const GROUND_Y = -0.77; // +0.01m cleanly flush over ROAD_Y (-0.78) to avoid z-fighting

export interface CampingSiteController {
  root: THREE.Group;
  updateState: (state: CampingState) => void;
  updateFrame: (dt: number, elapsed: number, isSoftwareGl: boolean) => void;
  dispose: () => void;
}

interface EmberParticle {
  mesh: THREE.Mesh;
  phase: number;
  speed: number;
  radius: number;
  drift: number;
}

function buildFoldingChairRig(canvasColor: number, metalMat: THREE.Material, woodMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const canvasMat = new THREE.MeshStandardMaterial({
    color: canvasColor,
    roughness: 0.92,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });

  // Crossed X-frame aluminum legs (left & right sides)
  [-0.24, 0.24].forEach((sx) => {
    const legA = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.62, 8), metalMat);
    legA.position.set(sx, 0.22, 0);
    legA.rotation.x = 0.62;
    g.add(legA);

    const legB = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.62, 8), metalMat);
    legB.position.set(sx, 0.22, 0);
    legB.rotation.x = -0.62;
    g.add(legB);

    // Rubber foot caps seated strictly at y = 0
    [-0.18, 0.18].forEach((fz) => {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.021, 0.022, 8), new THREE.MeshStandardMaterial({ color: 0x1b1918, roughness: 0.85 }));
      cap.position.set(sx, 0.011, fz);
      g.add(cap);
    });

    // Vertical rear backrest rail
    const backRail = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.56, 8), metalMat);
    backRail.position.set(sx, 0.66, -0.2);
    backRail.rotation.x = -0.18;
    g.add(backRail);

    // Warm timber armrest slats
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.022, 0.36), woodMat);
    arm.position.set(sx, 0.58, -0.02);
    g.add(arm);
  });

  // Front & rear horizontal spreader bars
  const barF = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.49, 8), metalMat);
  barF.rotation.z = Math.PI / 2;
  barF.position.set(0, 0.42, 0.17);
  g.add(barF);
  const barR = barF.clone();
  barR.position.set(0, 0.42, -0.17);
  g.add(barR);

  // Canvas seat sling & angled backrest
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.026, 0.38), canvasMat);
  seat.position.set(0, 0.425, 0);
  seat.castShadow = true;
  seat.receiveShadow = true;
  g.add(seat);

  const back = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 0.026), canvasMat);
  back.position.set(0, 0.72, -0.22);
  back.rotation.x = -0.18;
  back.castShadow = true;
  g.add(back);

  return g;
}

function buildCampingTableRig(metalMat: THREE.Material, woodMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const tableH = 0.56;

  // 4 tapered aluminum folding legs anchored at y = 0
  [
    [-0.36, -0.22],
    [0.36, -0.22],
    [-0.36, 0.22],
    [0.36, 0.22],
  ].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.012, tableH, 8), metalMat);
    leg.position.set(lx, tableH / 2, lz);
    leg.rotation.z = lx > 0 ? 0.06 : -0.06;
    g.add(leg);
  });

  // Lower cross brace
  const brace = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.018, 0.018), metalMat);
  brace.position.set(0, 0.22, 0);
  g.add(brace);

  // Slatted walnut roll-top surface
  for (let i = -2; i <= 2; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.026, 0.095), woodMat);
    slat.position.set(0, tableH, i * 0.106);
    slat.castShadow = true;
    slat.receiveShadow = true;
    g.add(slat);
  }

  // Enamel camp mug + stainless thermos flask seated flush at tableH + 0.013
  const topY = tableH + 0.013;
  const thermosBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.042, 0.044, 0.22, 12),
    new THREE.MeshStandardMaterial({ color: 0x3b5850, roughness: 0.34, metalness: 0.6 }),
  );
  thermosBody.position.set(-0.24, topY + 0.11, -0.08);
  g.add(thermosBody);
  const thermosCap = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.042, 0.055, 12), metalMat);
  thermosCap.position.set(-0.24, topY + 0.245, -0.08);
  g.add(thermosCap);

  const mug = new THREE.Mesh(
    new THREE.CylinderGeometry(0.036, 0.032, 0.072, 12),
    new THREE.MeshStandardMaterial({ color: 0xe6dcd0, roughness: 0.28, metalness: 0.12 }),
  );
  mug.position.set(-0.1, topY + 0.036, 0.09);
  g.add(mug);

  return g;
}

function buildCampLanternRig(): { group: THREE.Group; globeMat: THREE.MeshStandardMaterial; light: THREE.PointLight } {
  const g = new THREE.Group();
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x201d1b, roughness: 0.48, metalness: 0.72 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.076, 0.055, 12), frameMat);
  base.position.y = 0.027;
  g.add(base);

  const globeMat = new THREE.MeshStandardMaterial({
    color: 0xffdf9e,
    emissive: 0xffae4a,
    emissiveIntensity: 0,
    roughness: 0.22,
    metalness: 0.04,
    transparent: true,
    opacity: 0.9,
  });
  const globe = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.048, 0.125, 12), globeMat);
  globe.position.y = 0.115;
  g.add(globe);

  // Protective vertical metal cage wires
  [0, Math.PI * 0.66, Math.PI * 1.33].forEach((ang) => {
    const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.135, 6), frameMat);
    wire.position.set(Math.cos(ang) * 0.06, 0.115, Math.sin(ang) * 0.06);
    g.add(wire);
  });

  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.078, 0.052, 12), frameMat);
  cap.position.y = 0.205;
  g.add(cap);

  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.005, 6, 14, Math.PI), frameMat);
  handle.position.y = 0.225;
  g.add(handle);

  const light = new THREE.PointLight(0xffb45c, 0, 7.5, 1.8);
  light.position.set(0, 0.16, 0);
  g.add(light);

  return { group: g, globeMat, light };
}

function buildCampfireRig(): {
  group: THREE.Group;
  flames: THREE.Mesh[];
  light: THREE.PointLight;
  embers: EmberParticle[];
  glowDiscMat: THREE.MeshBasicMaterial;
} {
  const g = new THREE.Group();

  // Scorched ash bed seated flush on ground
  const ashDisc = new THREE.Mesh(
    new THREE.CircleGeometry(0.56, 16),
    new THREE.MeshStandardMaterial({
      color: 0x1d1a18,
      roughness: 0.96,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    }),
  );
  ashDisc.rotation.x = -Math.PI / 2;
  ashDisc.position.y = 0.01;
  g.add(ashDisc);

  // Subtle glowing ember bed disc beneath crossed logs
  const glowDiscMat = new THREE.MeshBasicMaterial({
    color: 0xff5a18,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const glowDisc = new THREE.Mesh(new THREE.CircleGeometry(0.32, 14), glowDiscMat);
  glowDisc.rotation.x = -Math.PI / 2;
  glowDisc.position.y = 0.025;
  g.add(glowDisc);

  // 8 irregular river stones forming realistic fire ring
  const stoneColors = [0x5d5a55, 0x6b6760, 0x4e4c49, 0x767068];
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2 + (i % 2) * 0.1;
    const dist = 0.52 + (i % 3) * 0.035;
    const sMat = new THREE.MeshStandardMaterial({
      color: stoneColors[i % stoneColors.length],
      roughness: 0.92,
      metalness: 0.02,
    });
    const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.115 + (i % 2) * 0.025, 0), sMat);
    stone.scale.set(1.15, 0.62, 0.95);
    stone.position.set(Math.cos(ang) * dist, 0.055, Math.sin(ang) * dist);
    stone.rotation.set(i * 0.4, ang, i * 0.25);
    g.add(stone);
  }

  // 4 split firewood logs arranged as classic teepee / campfire stack
  const barkMat = new THREE.MeshStandardMaterial({ color: 0x4a3425, roughness: 0.96 });
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2 + 0.35;
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.058, 0.66, 8), barkMat);
    log.position.set(Math.cos(ang) * 0.18, 0.14, Math.sin(ang) * 0.18);
    log.rotation.order = 'YXZ';
    log.rotation.y = -ang + Math.PI / 2;
    log.rotation.x = 0.92;
    g.add(log);
  }

  // Layered additive flame cones (outer red-orange, middle amber, inner bright core)
  const flames: THREE.Mesh[] = [];
  const flameSpecs = [
    { r: 0.2, h: 0.58, color: 0xff4c12, op: 0.86, y: 0.26 },
    { r: 0.135, h: 0.46, color: 0xff9b28, op: 0.9, y: 0.23 },
    { r: 0.078, h: 0.3, color: 0xffe49c, op: 0.95, y: 0.18 },
  ];
  flameSpecs.forEach((fs) => {
    const mat = new THREE.MeshBasicMaterial({
      color: fs.color,
      transparent: true,
      opacity: fs.op,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const cone = new THREE.Mesh(new THREE.ConeGeometry(fs.r, fs.h, 8), mat);
    cone.position.y = fs.y;
    g.add(cone);
    flames.push(cone);
  });

  // Rising glowing spark embers (pre-allocated zero-GC pool)
  const embers: EmberParticle[] = [];
  const emberGeo = new THREE.SphereGeometry(0.014, 5, 5);
  for (let i = 0; i < 14; i++) {
    const emMat = new THREE.MeshBasicMaterial({
      color: i % 2 === 0 ? 0xffae42 : 0xff6222,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(emberGeo, emMat);
    mesh.visible = false;
    g.add(mesh);
    embers.push({
      mesh,
      phase: i / 14,
      speed: 0.48 + (i % 5) * 0.09,
      radius: 0.08 + (i % 4) * 0.065,
      drift: i * 1.45,
    });
  }

  const light = new THREE.PointLight(0xff7d34, 0, 14, 1.5);
  light.position.set(0, 0.56, 0);
  g.add(light);

  return { group: g, flames, light, embers, glowDiscMat };
}

function buildRestAreaShelter(): THREE.Group {
  const g = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b4b32, roughness: 0.88 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x3b4852, roughness: 0.72, metalness: 0.25 });
  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0x3c3e42,
    roughness: 0.9,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });

  const slab = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.08, 3.0), concreteMat);
  slab.position.y = 0.04;
  g.add(slab);

  [-1.55, 1.55].forEach((px) => {
    [-1.15, 1.15].forEach((pz) => {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 2.55, 8), woodMat);
      post.position.set(px, 1.32, pz);
      g.add(post);
    });
  });

  const roof = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.18, 3.3), roofMat);
  roof.position.set(0, 2.66, 0);
  roof.rotation.x = 0.08;
  g.add(roof);

  // Warm overhead shelter bulb + bollard parking lamp
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffd788 }));
  bulb.position.set(0, 2.5, 0);
  g.add(bulb);
  const sLight = new THREE.PointLight(0xffcb78, 1.15, 10, 1.6);
  sLight.position.set(0, 2.35, 0);
  g.add(sLight);

  // Simple timber picnic bench inside gazebo
  const benchTop = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.055, 0.72), woodMat);
  benchTop.position.set(0, 0.78, 0);
  g.add(benchTop);
  [-0.65, 0.65].forEach((bx) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.74, 0.6), woodMat);
    leg.position.set(bx, 0.4, 0);
    g.add(leg);
  });

  return g;
}

export function buildCampingSite(): CampingSiteController {
  const root = new THREE.Group();
  root.name = 'CampingSite';
  root.visible = false;

  const metalMat = new THREE.MeshStandardMaterial({ color: 0x9aa2aa, roughness: 0.34, metalness: 0.78 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x825a39, roughness: 0.78, metalness: 0.04 });

  // Natural gravel clearing pad curving from beside the right side door into the scenic turnout ahead
  const padMat = new THREE.MeshStandardMaterial({
    color: 0x514c44,
    roughness: 0.96,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const padGeo = new THREE.CircleGeometry(5.4, 28);
  const padMesh = new THREE.Mesh(padGeo, padMat);
  padMesh.rotation.x = -Math.PI / 2;
  padMesh.scale.set(1.25, 0.85, 1);
  padMesh.position.set(12.2, GROUND_Y, -2.15);
  padMesh.receiveShadow = true;
  root.add(padMesh);

  // Small perimeter decorative stones grounding the campsite clearing edge
  const edgeStoneMat = new THREE.MeshStandardMaterial({ color: 0x67635b, roughness: 0.94 });
  for (let i = 0; i < 12; i++) {
    const ang = -Math.PI * 0.25 + (i / 11) * Math.PI * 1.4;
    const rx = 5.9 * Math.cos(ang);
    const rz = 3.9 * Math.sin(ang);
    const st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.16 + (i % 3) * 0.05, 0), edgeStoneMat);
    st.scale.set(1.25, 0.48, 0.95);
    st.position.set(12.2 + rx, GROUND_Y + 0.04, -2.15 + rz);
    st.rotation.y = i * 1.1;
    root.add(st);
  }

  // Two folding camping chairs angled gracefully toward the campfire & table (clearly visible through windshield)
  const chairA = buildFoldingChairRig(0x4c6858, metalMat, woodMat);
  chairA.position.set(10.8, GROUND_Y, -2.95);
  chairA.rotation.y = -0.35;
  root.add(chairA);

  const chairB = buildFoldingChairRig(0xa45e3c, metalMat, woodMat);
  chairB.position.set(12.95, GROUND_Y, -2.6);
  chairB.rotation.y = -1.15;
  root.add(chairB);

  // Small folding camping table between chairs + glowing camp lantern perched flush on top
  const tableRig = buildCampingTableRig(metalMat, woodMat);
  tableRig.position.set(11.95, GROUND_Y, -3.05);
  tableRig.rotation.y = 0.28;
  root.add(tableRig);

  const lantern = buildCampLanternRig();
  lantern.group.position.set(0.16, 0.573, -0.04); // perched flush on slatted tabletop
  tableRig.add(lantern.group);

  // Stone-ring campfire framed cleanly above the windshield wiper line (left-center clearing)
  const campfire = buildCampfireRig();
  campfire.group.position.set(11.75, GROUND_Y, -1.65);
  campfire.group.scale.setScalar(1.32);
  campfire.light.distance = 16;
  root.add(campfire.group);

  // Scenic Rest Area extra gazebo shelter (shown only when parked at rest_area)
  const shelter = buildRestAreaShelter();
  shelter.position.set(15.6, GROUND_Y, -3.55);
  shelter.rotation.y = 0.35;
  shelter.visible = false;
  root.add(shelter);

  // Painted parking bay line stripes for Scenic Rest Area
  const stripeMat = new THREE.MeshBasicMaterial({
    color: 0xd9c28a,
    transparent: true,
    opacity: 0.72,
    polygonOffset: true,
    polygonOffsetFactor: -3,
  });
  const restStripes = new THREE.Group();
  [-1.95, 1.95].forEach((sz) => {
    const s = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 0.14), stripeMat);
    s.rotation.x = -Math.PI / 2;
    s.position.set(0.1, GROUND_Y + 0.015, sz);
    restStripes.add(s);
  });
  restStripes.visible = false;
  root.add(restStripes);

  // Soft camping night starfield dome (appears subtly during Night camping preset)
  const starCount = 120;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const phi = (Math.sin(i * 78.233) * 43758.5453) % 1;
    const az = Math.abs(theta) * Math.PI * 2;
    const el = 0.22 + Math.abs(phi) * 0.95;
    const dist = 105;
    starPos[i * 3] = Math.cos(az) * Math.cos(el) * dist;
    starPos[i * 3 + 1] = Math.sin(el) * dist;
    starPos[i * 3 + 2] = Math.sin(az) * Math.cos(el) * dist;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({
    color: 0xf4f0e8,
    size: 0.85,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: false,
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.visible = false;
  root.add(stars);

  let active = false;
  let locationId: CampingLocationId = 'mountain';
  let chairsOpen = false;
  let tableOpen = false;
  let lanternOn = false;
  let campfireOn = false;
  let showStars = false;

  let smoothChairs = 0;
  let smoothTable = 0;
  let smoothFire = 0;
  let smoothLantern = 0;
  let smoothStars = 0;

  function updateState(state: CampingState) {
    active = state.active && (state.phase === 'parked' || state.phase === 'preparing_depart');
    locationId = state.locationId;
    chairsOpen = state.active && state.campingChairsOpen;
    tableOpen = state.active && state.campingTableOpen;
    lanternOn = state.active && state.campingLanternOn && state.campingTableOpen;
    campfireOn = state.active && state.campfireOn;
    showStars = state.active && state.timePreset === 'night';

    // Pad tint adapts naturally to biome ground
    if (locationId === 'rest_area') padMat.color.setHex(0x3f4146);
    else if (locationId === 'lakeside') padMat.color.setHex(0x5c574b);
    else if (locationId === 'forest') padMat.color.setHex(0x3e3a30);
    else if (locationId === 'countryside') padMat.color.setHex(0x4b4a3d);
    else padMat.color.setHex(0x514c44);

    shelter.visible = active && locationId === 'rest_area';
    restStripes.visible = active && locationId === 'rest_area';
  }

  function updateFrame(dtRaw: number, elapsed: number, isSoftwareGl: boolean) {
    const dt = Math.max(0, Math.min(0.1, Number.isFinite(dtRaw) ? dtRaw : 0));
    const damp = isSoftwareGl ? 1 : 1 - Math.exp(-5.5 * dt);

    smoothChairs += ((chairsOpen ? 1 : 0) - smoothChairs) * damp;
    smoothTable += ((tableOpen ? 1 : 0) - smoothTable) * damp;
    smoothFire += ((campfireOn ? 1 : 0) - smoothFire) * damp;
    smoothLantern += ((lanternOn ? 1 : 0) - smoothLantern) * damp;
    smoothStars += ((showStars ? 1 : 0) - smoothStars) * (isSoftwareGl ? 1 : 1 - Math.exp(-2.2 * dt));

    const visibleAny = active || smoothChairs > 0.02 || smoothTable > 0.02 || smoothFire > 0.02;
    root.visible = visibleAny;
    if (!visibleAny) return;

    // Grounded unfold scaling (scale.y keeps bottom pivot strictly locked on GROUND_Y)
    chairA.visible = smoothChairs > 0.03;
    chairB.visible = smoothChairs > 0.03;
    if (chairA.visible) {
      const s = Math.max(0.05, smoothChairs);
      chairA.scale.set(1, s, 0.35 + s * 0.65);
      chairB.scale.set(1, s, 0.35 + s * 0.65);
    }

    tableRig.visible = smoothTable > 0.03;
    if (tableRig.visible) {
      const s = Math.max(0.05, smoothTable);
      tableRig.scale.set(1, s, 0.4 + s * 0.6);
    }

    // Camping lantern warm tabletop glow
    lantern.globeMat.emissiveIntensity = smoothLantern * (1.8 + Math.sin(elapsed * 2.4) * 0.08);
    lantern.light.intensity = smoothLantern * (1.55 + Math.sin(elapsed * 3.1) * 0.08);

    // Campfire flickering multi-cone flame + rising glowing embers
    const fireVisible = smoothFire > 0.02;
    campfire.glowDiscMat.opacity = smoothFire * (0.58 + Math.sin(elapsed * 7.8) * 0.14);
    campfire.flames.forEach((cone, idx) => {
      cone.visible = fireVisible;
      if (fireVisible) {
        const flick = 0.86 + Math.sin(elapsed * (9.5 + idx * 3.1) + idx) * 0.18 + Math.cos(elapsed * 16.4) * 0.08;
        cone.scale.set(
          smoothFire * (0.94 + Math.sin(elapsed * 11 + idx * 2) * 0.08),
          smoothFire * flick,
          smoothFire * (0.94 + Math.cos(elapsed * 10 + idx) * 0.08),
        );
        cone.rotation.z = Math.sin(elapsed * 6.5 + idx * 1.7) * 0.07;
      }
    });
    campfire.light.intensity =
      smoothFire * (3.2 + Math.sin(elapsed * 8.4) * 0.45 + Math.cos(elapsed * 14.2) * 0.28);

    campfire.embers.forEach((em) => {
      em.mesh.visible = fireVisible;
      if (fireVisible) {
        const p = (elapsed * em.speed + em.phase) % 1;
        const swirl = em.drift + p * 3.5;
        em.mesh.position.set(
          Math.cos(swirl) * em.radius * (0.4 + p * 1.3),
          0.25 + p * 1.55,
          Math.sin(swirl) * em.radius * (0.4 + p * 1.3),
        );
        (em.mesh.material as THREE.MeshBasicMaterial).opacity =
          Math.sin(p * Math.PI) * 0.85 * smoothFire;
      }
    });

    // Night starfield
    stars.visible = smoothStars > 0.04;
    starMat.opacity = smoothStars * 0.88;
  }

  function dispose() {
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh || (obj as THREE.Points).isPoints) {
        (obj as THREE.Mesh).geometry?.dispose();
        const mat = (obj as THREE.Mesh).material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat?.dispose();
      }
    });
  }

  return { root, updateState, updateFrame, dispose };
}
