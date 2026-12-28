import * as THREE from 'three';
import { blendRoadCurveZ, type TravelState } from '../shared/travelEngine';
import type { EnvironmentPreset } from '../shared/types';
import type { WorldZoneId } from '../shared/worldZones';
import type { ProceduralTextureSet } from './textures';

export interface LivingRoadActorsController {
  root: THREE.Group;
  updateFrame: (
    dt: number,
    elapsed: number,
    travel: TravelState | null,
    roadSurfaceY: number,
    timeOfDay: 'day' | 'evening' | 'night',
    activeEnv: EnvironmentPreset,
    curveBlend?: { origin: EnvironmentPreset; dest: EnvironmentPreset; weight: number },
  ) => void;
  dispose: () => void;
}

interface AnimatedLeg {
  pivot: THREE.Object3D;
  phaseOffset: number;
  amp: number;
}

interface CreatureRig {
  group: THREE.Group;
  legs: AnimatedLeg[];
  tail?: THREE.Object3D;
  head?: THREE.Object3D;
  batonArm?: THREE.Object3D;
}

function buildCowRig(coatColor: number, spotColor: number): CreatureRig {
  const g = new THREE.Group();
  const coatMat = new THREE.MeshStandardMaterial({ color: coatColor, roughness: 0.86 });
  const spotMat = new THREE.MeshStandardMaterial({ color: spotColor, roughness: 0.88 });
  const snoutMat = new THREE.MeshStandardMaterial({ color: 0xc99c8e, roughness: 0.72 });
  const hornMat = new THREE.MeshStandardMaterial({ color: 0xe6dcc8, roughness: 0.55 });
  const hoofMat = new THREE.MeshStandardMaterial({ color: 0x241f1b, roughness: 0.9 });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.72, 0.68), coatMat);
  torso.position.set(0, 0.98, 0);
  g.add(torso);
  const patch1 = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.74, 0.71), spotMat);
  patch1.position.set(-0.22, 1.0, 0);
  g.add(patch1);
  const patch2 = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.36, 0.72), spotMat);
  patch2.position.set(0.45, 1.12, 0);
  g.add(patch2);
  const udder = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), snoutMat);
  udder.position.set(-0.42, 0.6, 0);
  g.add(udder);

  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.52, 0.42), coatMat);
  neck.position.set(0.88, 1.14, 0);
  neck.rotation.z = -0.35;
  g.add(neck);

  const headPivot = new THREE.Group();
  headPivot.position.set(1.06, 1.24, 0);
  const skull = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.38, 0.36), coatMat);
  skull.position.set(0.18, 0.0, 0);
  headPivot.add(skull);
  const snout = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.32), snoutMat);
  snout.position.set(0.46, -0.06, 0);
  headPivot.add(snout);
  [-0.21, 0.21].forEach((ez) => {
    const ear = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.16), spotMat);
    ear.position.set(0.06, 0.1, ez);
    headPivot.add(ear);
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.2, 6), hornMat);
    horn.position.set(0.06, 0.24, ez * 0.68);
    horn.rotation.x = ez > 0 ? 0.4 : -0.4;
    headPivot.add(horn);
  });
  g.add(headPivot);

  const tailPivot = new THREE.Group();
  tailPivot.position.set(-0.84, 1.18, 0);
  const tailStick = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.018, 0.64, 6), spotMat);
  tailStick.position.set(-0.08, -0.3, 0);
  tailStick.rotation.z = -0.2;
  tailPivot.add(tailStick);
  g.add(tailPivot);

  const legs: AnimatedLeg[] = [];
  const legGeo = new THREE.CylinderGeometry(0.075, 0.06, 0.66, 7);
  const hoofGeo = new THREE.CylinderGeometry(0.068, 0.078, 0.1, 7);
  [
    { x: 0.56, z: 0.22, ph: 0 },
    { x: 0.56, z: -0.22, ph: Math.PI },
    { x: -0.56, z: 0.22, ph: Math.PI },
    { x: -0.56, z: -0.22, ph: 0 },
  ].forEach((spec) => {
    const pivot = new THREE.Group();
    pivot.position.set(spec.x, 0.72, spec.z);
    const leg = new THREE.Mesh(legGeo, coatMat);
    leg.position.y = -0.33;
    pivot.add(leg);
    const hoof = new THREE.Mesh(hoofGeo, hoofMat);
    hoof.position.y = -0.66;
    pivot.add(hoof);
    g.add(pivot);
    legs.push({ pivot, phaseOffset: spec.ph, amp: 0.28 });
  });

  return { group: g, legs, tail: tailPivot, head: headPivot };
}

function buildGoatRig(coatColor: number): CreatureRig {
  const g = new THREE.Group();
  const coatMat = new THREE.MeshStandardMaterial({ color: coatColor, roughness: 0.88 });
  const hornMat = new THREE.MeshStandardMaterial({ color: 0x5c4f42, roughness: 0.7 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.42, 0.36), coatMat);
  body.position.set(0, 0.56, 0);
  g.add(body);
  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.32, 0.22), coatMat);
  neck.position.set(0.46, 0.74, 0);
  neck.rotation.z = -0.45;
  g.add(neck);
  const headPivot = new THREE.Group();
  headPivot.position.set(0.56, 0.86, 0);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.2), coatMat);
  head.position.set(0.12, 0, 0);
  headPivot.add(head);
  [-0.06, 0.06].forEach((hz) => {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.16, 6), hornMat);
    horn.position.set(0.02, 0.16, hz);
    horn.rotation.z = 0.45;
    headPivot.add(horn);
  });
  g.add(headPivot);

  const legs: AnimatedLeg[] = [];
  const legGeo = new THREE.CylinderGeometry(0.04, 0.032, 0.44, 6);
  [
    { x: 0.32, z: 0.11, ph: 0 },
    { x: 0.32, z: -0.11, ph: Math.PI },
    { x: -0.32, z: 0.11, ph: Math.PI },
    { x: -0.32, z: -0.11, ph: 0 },
  ].forEach((spec) => {
    const pivot = new THREE.Group();
    pivot.position.set(spec.x, 0.44, spec.z);
    const leg = new THREE.Mesh(legGeo, coatMat);
    leg.position.y = -0.22;
    pivot.add(leg);
    g.add(pivot);
    legs.push({ pivot, phaseOffset: spec.ph, amp: 0.34 });
  });
  return { group: g, legs, head: headPivot };
}

function buildBirdRig(isDuck: boolean): CreatureRig {
  const g = new THREE.Group();
  const bodyColor = isDuck ? 0xeae4d6 : 0xb87448;
  const bodyMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.8 });
  const beakMat = new THREE.MeshStandardMaterial({ color: 0xe6912c, roughness: 0.5 });

  const body = new THREE.Mesh(new THREE.SphereGeometry(isDuck ? 0.18 : 0.15, 10, 8), bodyMat);
  body.scale.set(1.35, 0.88, 0.92);
  body.position.set(0, 0.24, 0);
  g.add(body);

  const headPivot = new THREE.Group();
  headPivot.position.set(0.18, 0.36, 0);
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.095, 8, 8),
    isDuck ? new THREE.MeshStandardMaterial({ color: 0x3b6a48, roughness: 0.72 }) : bodyMat,
  );
  headPivot.add(head);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.12, 6), beakMat);
  beak.rotation.z = -Math.PI / 2;
  beak.position.set(0.11, -0.01, 0);
  headPivot.add(beak);
  g.add(headPivot);

  const legs: AnimatedLeg[] = [];
  [-0.06, 0.06].forEach((lz, idx) => {
    const pivot = new THREE.Group();
    pivot.position.set(0, 0.14, lz);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.14, 5), beakMat);
    leg.position.y = -0.07;
    pivot.add(leg);
    g.add(pivot);
    legs.push({ pivot, phaseOffset: idx * Math.PI, amp: 0.42 });
  });
  return { group: g, legs, head: headPivot };
}

function buildVillagerRig(shirtColor: number, isFarmer: boolean, isHiVis = false, scale = 1): CreatureRig {
  const g = new THREE.Group();
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xc99672, roughness: 0.74 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: isHiVis ? 0xd9e028 : shirtColor, roughness: 0.8 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x2c3442, roughness: 0.86 });
  const hatMat = new THREE.MeshStandardMaterial({ color: isHiVis ? 0xf27d16 : 0xcab072, roughness: 0.78 });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.56, 0.24), shirtMat);
  torso.position.y = 1.06;
  g.add(torso);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 10), skinMat);
  head.position.y = 1.5;
  g.add(head);

  if (isFarmer) {
    const caping = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.2, 12), hatMat);
    caping.position.y = 1.66;
    g.add(caping);
  } else if (isHiVis) {
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58), hatMat);
    helmet.position.y = 1.54;
    g.add(helmet);
  }

  const legs: AnimatedLeg[] = [];
  [-0.1, 0.1].forEach((lz, i) => {
    const pivot = new THREE.Group();
    pivot.position.set(0, 0.78, lz);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.065, 0.78, 7), pantsMat);
    leg.position.y = -0.39;
    pivot.add(leg);
    g.add(pivot);
    legs.push({ pivot, phaseOffset: i * Math.PI, amp: 0.38 });
  });

  let batonArm: THREE.Object3D | undefined;
  [-0.24, 0.24].forEach((az, i) => {
    const pivot = new THREE.Group();
    pivot.position.set(0, 1.28, az);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.046, 0.54, 7), shirtMat);
    arm.position.y = -0.27;
    pivot.add(arm);
    if (isHiVis && i === 1) {
      const baton = new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.025, 0.36, 6),
        new THREE.MeshBasicMaterial({ color: 0xff5a1f }),
      );
      baton.position.y = -0.62;
      pivot.add(baton);
      batonArm = pivot;
    }
    g.add(pivot);
    legs.push({ pivot, phaseOffset: i * Math.PI + Math.PI, amp: 0.28 });
  });

  g.scale.setScalar(scale);
  return { group: g, legs, batonArm };
}

function buildMotorcycleRig(): THREE.Group {
  const g = new THREE.Group();
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1c1f26, roughness: 0.78, metalness: 0.25 });
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x9b2c2c, roughness: 0.28, metalness: 0.65 });
  const wheelGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.1, 14);
  wheelGeo.rotateX(Math.PI / 2);
  [-0.64, 0.62].forEach((wx) => {
    const w = new THREE.Mesh(wheelGeo, darkMat);
    w.position.set(wx, 0.28, 0);
    g.add(w);
  });
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.28, 0.26), bodyMat);
  chassis.position.set(0, 0.48, 0);
  g.add(chassis);
  const headlight = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.14), new THREE.MeshBasicMaterial({ color: 0xfff3d0 }));
  headlight.position.set(0.62, 0.78, 0);
  g.add(headlight);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.12), new THREE.MeshBasicMaterial({ color: 0xff3b2f }));
  tail.position.set(-0.62, 0.64, 0);
  g.add(tail);
  const rider = buildVillagerRig(0x2e4c66, false);
  rider.group.scale.setScalar(0.86);
  rider.group.position.set(-0.08, 0.08, 0);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 10), new THREE.MeshStandardMaterial({ color: 0x20242c, roughness: 0.2, metalness: 0.5 }));
  helmet.position.set(-0.04, 1.38, 0);
  g.add(rider.group, helmet);
  return g;
}

function buildProducePickupRig(): THREE.Group {
  const g = new THREE.Group();
  const cabMat = new THREE.MeshStandardMaterial({ color: 0x2c4b3f, roughness: 0.34, metalness: 0.55 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b4b2f, roughness: 0.88 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x151618, roughness: 0.9 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x111a26, roughness: 0.14, metalness: 0.82 });

  const cab = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.15, 1.65), cabMat);
  cab.position.set(1.05, 0.96, 0);
  g.add(cab);
  const hood = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.68, 1.62), cabMat);
  hood.position.set(2.05, 0.72, 0);
  g.add(hood);
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.52, 1.48), glassMat);
  windshield.position.set(1.88, 1.18, 0);
  g.add(windshield);

  const bed = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.65, 1.72), woodMat);
  bed.position.set(-1.12, 0.82, 0);
  g.add(bed);
  const crateColors = [0xd48e3c, 0x5c843c, 0xb85838, 0xcab058];
  for (let i = 0; i < 6; i++) {
    const cr = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.52, 0.66),
      new THREE.MeshStandardMaterial({ color: crateColors[i % crateColors.length], roughness: 0.84 }),
    );
    cr.position.set(-1.85 + (i % 3) * 0.72, 1.32, i < 3 ? -0.36 : 0.36);
    g.add(cr);
  }
  const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.22, 14);
  wheelGeo.rotateX(Math.PI / 2);
  [-1.4, 1.65].forEach((wx) => {
    [-0.82, 0.82].forEach((wz) => {
      const w = new THREE.Mesh(wheelGeo, tireMat);
      w.position.set(wx, 0.36, wz);
      g.add(w);
    });
  });
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff0c8 });
  [-0.58, 0.58].forEach((hz) => {
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.26), headMat);
    h.position.set(2.53, 0.72, hz);
    g.add(h);
  });
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 1.35), new THREE.MeshBasicMaterial({ color: 0xff3b2f }));
  tailBar.position.set(-2.43, 0.62, 0);
  g.add(tailBar);
  return g;
}

function buildBoxTruckRig(): THREE.Group {
  const g = new THREE.Group();
  const cabMat = new THREE.MeshStandardMaterial({ color: 0xd9d4cb, roughness: 0.38, metalness: 0.35 });
  const boxMat = new THREE.MeshStandardMaterial({ color: 0xbac0c7, roughness: 0.52, metalness: 0.35 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x151618, roughness: 0.9 });
  const cab = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.95, 1.98), cabMat);
  cab.position.set(2.1, 1.38, 0);
  g.add(cab);
  const cargo = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.55, 2.18), boxMat);
  cargo.position.set(-1.15, 1.72, 0);
  g.add(cargo);
  const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.26, 14);
  wheelGeo.rotateX(Math.PI / 2);
  [-2.2, 1.85].forEach((wx) => {
    [-0.98, 0.98].forEach((wz) => {
      const w = new THREE.Mesh(wheelGeo, tireMat);
      w.position.set(wx, 0.42, wz);
      g.add(w);
    });
  });
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff0c8 });
  [-0.7, 0.7].forEach((hz) => {
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 0.3), headMat);
    h.position.set(2.98, 0.88, hz);
    g.add(h);
  });
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 1.7), new THREE.MeshBasicMaterial({ color: 0xff3b2f }));
  tailBar.position.set(-3.46, 0.72, 0);
  g.add(tailBar);
  return g;
}

function buildBusRig(): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x3b6588, roughness: 0.32, metalness: 0.42 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xe6e4df, roughness: 0.55 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x101824, roughness: 0.12, metalness: 0.82 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.9 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(7.2, 2.25, 2.25), bodyMat);
  body.position.set(0, 1.52, 0);
  g.add(body);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(7.05, 0.24, 2.18), roofMat);
  roof.position.set(0, 2.74, 0);
  g.add(roof);
  const winBand = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.88, 2.29), glassMat);
  winBand.position.set(0.08, 1.98, 0);
  g.add(winBand);

  const wheelGeo = new THREE.CylinderGeometry(0.44, 0.44, 0.26, 14);
  wheelGeo.rotateX(Math.PI / 2);
  [-2.35, 2.25].forEach((wx) => {
    [-1.02, 1.02].forEach((wz) => {
      const w = new THREE.Mesh(wheelGeo, tireMat);
      w.position.set(wx, 0.44, wz);
      g.add(w);
    });
  });
  [-0.74, 0.74].forEach((hz) => {
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 0.34), new THREE.MeshBasicMaterial({ color: 0xfff3d0 }));
    h.position.set(3.62, 0.88, hz);
    g.add(h);
  });
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 1.8), new THREE.MeshBasicMaterial({ color: 0xff3b2f }));
  tail.position.set(-3.62, 0.88, 0);
  g.add(tail);
  return g;
}

function buildCamperSuvRig(colorHex: number): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.32, metalness: 0.48 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x111a26, roughness: 0.14, metalness: 0.82 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.9 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.82, 1.72), bodyMat);
  base.position.set(0, 0.72, 0);
  g.add(base);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.72, 1.62), bodyMat);
  cabin.position.set(-0.28, 1.44, 0);
  g.add(cabin);
  const rack = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.14, 1.2), new THREE.MeshStandardMaterial({ color: 0x262a30, roughness: 0.6 }));
  rack.position.set(-0.35, 1.86, 0);
  g.add(rack);
  const win = new THREE.Mesh(new THREE.BoxGeometry(2.42, 0.48, 1.66), glassMat);
  win.position.set(-0.28, 1.46, 0);
  g.add(win);
  const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.22, 12);
  wheelGeo.rotateX(Math.PI / 2);
  [-1.25, 1.25].forEach((wx) => {
    [-0.84, 0.84].forEach((wz) => {
      const w = new THREE.Mesh(wheelGeo, tireMat);
      w.position.set(wx, 0.32, wz);
      g.add(w);
    });
  });
  [-0.55, 0.55].forEach((hz) => {
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.28), new THREE.MeshBasicMaterial({ color: 0xfff0c8 }));
    h.position.set(1.92, 0.72, hz);
    g.add(h);
  });
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 1.38), new THREE.MeshBasicMaterial({ color: 0xff3b2f }));
  tail.position.set(-1.92, 0.74, 0);
  g.add(tail);
  return g;
}

function buildRoadWorkCluster(): { group: THREE.Group; blinkMeshes: THREE.Mesh[]; worker: CreatureRig } {
  const g = new THREE.Group();
  const orangeMat = new THREE.MeshStandardMaterial({ color: 0xef6c20, roughness: 0.45 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf1f0ec, roughness: 0.55 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.78 });
  const blinkMat = new THREE.MeshBasicMaterial({ color: 0xffa824 });
  const blinkMeshes: THREE.Mesh[] = [];

  [-3.8, -1.6, 0.6, 2.8].forEach((cx) => {
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.05, 0.36), darkMat);
    base.position.set(cx, 0.025, -0.5);
    g.add(base);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.52, 10), orangeMat);
    cone.position.set(cx, 0.28, -0.5);
    g.add(cone);
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.1, 0.1, 10), whiteMat);
    stripe.position.set(cx, 0.3, -0.5);
    g.add(stripe);
  });

  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.28, 2.1), orangeMat);
  bar.position.set(0, 0.78, 0.65);
  g.add(bar);
  const barStripe = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 0.48), whiteMat);
  barStripe.position.set(0, 0.78, 0.65);
  g.add(barStripe);
  [-0.85, 0.85].forEach((pz) => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.9, 6), darkMat);
    leg.position.set(0, 0.45, 0.65 + pz);
    g.add(leg);
  });
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), blinkMat);
  beacon.position.set(0, 1.04, 0.65);
  g.add(beacon);
  blinkMeshes.push(beacon);

  // Warning diamond sign standing upstream
  const signPost = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.85, 6), darkMat);
  signPost.position.set(-5.2, 0.92, 1.2);
  const signBoard = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.65, 0.65), new THREE.MeshBasicMaterial({ color: 0xffb324 }));
  signBoard.position.set(-5.2, 1.85, 1.2);
  signBoard.rotation.x = Math.PI / 4;
  g.add(signPost, signBoard);

  const worker = buildVillagerRig(0xd9e028, false, true);
  worker.group.position.set(1.2, 0, 1.15);
  g.add(worker.group);

  return { group: g, blinkMeshes, worker };
}

function buildRailCrossingRig(): {
  group: THREE.Group;
  gateL: THREE.Group;
  gateR: THREE.Group;
  lampA: THREE.Mesh;
  lampB: THREE.Mesh;
  train: THREE.Group;
} {
  const g = new THREE.Group();
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x3b4046, roughness: 0.55, metalness: 0.65 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xc92c28, roughness: 0.48 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf2f0eb, roughness: 0.55 });

  // Steel tracks crossing road perpendicular along Z
  [-0.72, 0.72].forEach((rx) => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 28), steelMat);
    rail.position.set(rx, 0.03, 0);
    g.add(rail);
  });

  const makeGatePost = (side: number) => {
    const post = new THREE.Group();
    post.position.set(-2.2, 0, side * 5.2);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 3.2, 8), whiteMat);
    pole.position.y = 1.6;
    post.add(pole);
    const cross = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.9, 0.9), redMat);
    cross.position.y = 2.85;
    cross.rotation.x = Math.PI / 4;
    post.add(cross);
    const armPivot = new THREE.Group();
    armPivot.position.set(0, 1.05, 0);
    for (let i = 0; i < 6; i++) {
      const seg = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.11, 0.85), i % 2 === 0 ? redMat : whiteMat);
      seg.position.set(0, 0, -side * (0.5 + i * 0.85));
      armPivot.add(seg);
    }
    post.add(armPivot);
    g.add(post);
    return armPivot;
  };
  const gateL = makeGatePost(-1);
  const gateR = makeGatePost(1);

  const lampA = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff2b20 }));
  lampA.position.set(-2.35, 2.35, 5.2);
  const lampB = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff2b20 }));
  lampB.position.set(-2.35, 2.35, -5.2);
  g.add(lampA, lampB);

  // Passing multi-car passenger train
  const train = new THREE.Group();
  const carColors = [0x3d4f68, 0xc8ccd2, 0xc8ccd2];
  const winMat = new THREE.MeshBasicMaterial({ color: 0xffe49e });
  for (let i = 0; i < 3; i++) {
    const car = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(2.35, 2.5, 9.2),
      new THREE.MeshStandardMaterial({ color: carColors[i], roughness: 0.42, metalness: 0.45 }),
    );
    body.position.y = 1.65;
    car.add(body);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(2.39, 0.52, 7.6), winMat);
    strip.position.y = 2.02;
    car.add(strip);
    car.position.z = i * 9.9;
    train.add(car);
  }
  g.add(train);

  return { group: g, gateL, gateR, lampA, lampB, train };
}

function buildRestAreaRig(): THREE.Group {
  const g = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x6f4d32, roughness: 0.85 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x4b5b66, roughness: 0.72 });
  const apronMat = new THREE.MeshStandardMaterial({ color: 0x3b3e44, roughness: 0.85 });
  const apron = new THREE.Mesh(new THREE.BoxGeometry(16, 0.08, 7.5), apronMat);
  apron.position.y = 0.02;
  g.add(apron);
  // Shelter gazebo
  [-2.2, 2.2].forEach((px) => {
    [-1.4, 1.4].forEach((pz) => {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 2.7, 6), woodMat);
      col.position.set(px - 2.4, 1.35, pz - 1.2);
      g.add(col);
    });
  });
  const roof = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.25, 3.8), roofMat);
  roof.position.set(-2.4, 2.75, -1.2);
  g.add(roof);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffd27a }));
  lamp.position.set(-2.4, 2.52, -1.2);
  g.add(lamp);
  const parked = buildCamperSuvRig(0x4f685c);
  parked.position.set(3.2, 0, -0.6);
  g.add(parked);
  return g;
}

function buildVendorCartRig(): THREE.Group {
  const g = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x7a5434, roughness: 0.86 });
  const tarpMat = new THREE.MeshStandardMaterial({ color: 0x2c6684, roughness: 0.7 });
  const cart = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.15, 0.95), woodMat);
  cart.position.y = 0.75;
  g.add(cart);
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.1, 1.7), tarpMat);
  canopy.position.set(0, 2.15, 0);
  canopy.rotation.x = 0.18;
  g.add(canopy);
  [-0.95, 0.95].forEach((px) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.3, 6), woodMat);
    pole.position.set(px, 1.5, 0);
    g.add(pole);
  });
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffd67c }));
  bulb.position.set(0, 1.98, 0.42);
  g.add(bulb);
  const vendor = buildVillagerRig(0xc68a44, false);
  vendor.group.position.set(-1.35, 0, 0.25);
  g.add(vendor.group);
  return g;
}

function buildPotholePatchRig(): THREE.Group {
  const g = new THREE.Group();
  const holeMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -4 });
  const edgeMat = new THREE.MeshStandardMaterial({ color: 0x3b3e44, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -3 });
  [[0, 1.8, 1.6], [2.4, 2.4, 1.1], [-1.8, 2.1, 0.95]].forEach(([px, pz, r]) => {
    const outer = new THREE.Mesh(new THREE.CircleGeometry(r * 0.72, 12), edgeMat);
    outer.rotation.x = -Math.PI / 2;
    outer.position.set(px, 0.02, pz);
    const inner = new THREE.Mesh(new THREE.CircleGeometry(r * 0.5, 10), holeMat);
    inner.rotation.x = -Math.PI / 2;
    inner.position.set(px, 0.024, pz);
    g.add(outer, inner);
  });
  return g;
}

function buildTrafficStopLightRig(): { group: THREE.Group; red: THREE.MeshBasicMaterial; green: THREE.MeshBasicMaterial } {
  const g = new THREE.Group();
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x262a30, roughness: 0.5, metalness: 0.7 });
  const red = new THREE.MeshBasicMaterial({ color: 0xff3b2f });
  const green = new THREE.MeshBasicMaterial({ color: 0x163820 });
  [-5.6, 5.6].forEach((sz) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 5.6, 8), steelMat);
    pole.position.set(0, 2.8, sz);
    g.add(pole);
  });
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 11.4), steelMat);
  bar.position.set(0, 5.4, 0);
  g.add(bar);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.36, 1.1, 0.42), steelMat);
  head.position.set(0, 4.95, 2.1);
  g.add(head);
  const r = new THREE.Mesh(new THREE.CircleGeometry(0.16, 12), red);
  r.position.set(-0.2, 5.2, 2.1);
  r.rotation.y = -Math.PI / 2;
  const gr = new THREE.Mesh(new THREE.CircleGeometry(0.16, 12), green);
  gr.position.set(-0.2, 4.7, 2.1);
  gr.rotation.y = -Math.PI / 2;
  g.add(r, gr);
  return { group: g, red, green };
}

function animateRig(rig: CreatureRig, elapsed: number, speedMul: number, isWalking: boolean) {
  for (const leg of rig.legs) {
    leg.pivot.rotation.z = isWalking ? Math.sin(elapsed * 6.5 * speedMul + leg.phaseOffset) * leg.amp : 0;
  }
  if (rig.tail) {
    rig.tail.rotation.x = Math.sin(elapsed * 3.8) * 0.16;
  }
  if (rig.head) {
    rig.head.rotation.z = isWalking ? Math.sin(elapsed * 3.2) * 0.06 : Math.sin(elapsed * 1.4) * 0.08 - 0.14;
  }
  if (rig.batonArm) {
    rig.batonArm.rotation.x = -0.8 + Math.sin(elapsed * 4.5) * 0.55;
  }
}

interface AmbientTrafficUnit {
  group: THREE.Group;
  kind: 'moto' | 'pickup' | 'truck' | 'bus';
  dir: 1 | -1;
  x: number;
  active: boolean;
  cruiseSpeedMps: number;
  currentSpeedMps: number;
  laneOffset: number;
  cooldownSec: number;
  zones: WorldZoneId[];
}

export function buildLivingRoadActors(_tex: ProceduralTextureSet): LivingRoadActorsController {
  const root = new THREE.Group();
  root.name = 'LivingRoadActors';

  // --- A. Dynamic Event Actor Groups ---
  const cowHerdGroup = new THREE.Group();
  const cows: CreatureRig[] = [
    buildCowRig(0xf2ede4, 0x3b2c23),
    buildCowRig(0x8e5d38, 0xf2e7d6),
    buildCowRig(0xeee8dc, 0x564334),
  ];
  cows.forEach((c) => cowHerdGroup.add(c.group));
  cowHerdGroup.visible = false;
  root.add(cowHerdGroup);

  const goatHerdGroup = new THREE.Group();
  const goats: CreatureRig[] = [
    buildGoatRig(0xe5dfd2),
    buildGoatRig(0x6b5644),
    buildGoatRig(0xcabca5),
  ];
  goats.forEach((gt) => goatHerdGroup.add(gt.group));
  goatHerdGroup.visible = false;
  root.add(goatHerdGroup);

  const duckFlockGroup = new THREE.Group();
  const ducks: CreatureRig[] = [
    buildBirdRig(true),
    buildBirdRig(true),
    buildBirdRig(false),
    buildBirdRig(true),
    buildBirdRig(false),
  ];
  ducks.forEach((d) => duckFlockGroup.add(d.group));
  duckFlockGroup.visible = false;
  root.add(duckFlockGroup);

  const crossingPerson = buildVillagerRig(0xc96244, true);
  crossingPerson.group.visible = false;
  root.add(crossingPerson.group);

  const roadWork = buildRoadWorkCluster();
  roadWork.group.visible = false;
  root.add(roadWork.group);

  const stoppedTruck = buildProducePickupRig();
  stoppedTruck.visible = false;
  const hazardLamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xffa824 }),
  );
  hazardLamp.position.set(-2.45, 0.78, 0.65);
  stoppedTruck.add(hazardLamp);
  root.add(stoppedTruck);

  const eventProduceTruck = buildProducePickupRig();
  eventProduceTruck.visible = false;
  root.add(eventProduceTruck);

  const slowClimbTruck = buildBoxTruckRig();
  slowClimbTruck.visible = false;
  root.add(slowClimbTruck);

  const redLightGantry = buildTrafficStopLightRig();
  redLightGantry.group.visible = false;
  root.add(redLightGantry.group);

  const railCrossing = buildRailCrossingRig();
  railCrossing.group.visible = false;
  root.add(railCrossing.group);

  const restAreaGroup = buildRestAreaRig();
  restAreaGroup.visible = false;
  root.add(restAreaGroup);

  const vendorGroup = buildVendorCartRig();
  vendorGroup.visible = false;
  root.add(vendorGroup);

  const parkedMotosGroup = new THREE.Group();
  const pm1 = buildMotorcycleRig();
  pm1.position.set(-1.1, 0, 0);
  pm1.rotation.y = 0.45;
  const pm2 = buildMotorcycleRig();
  pm2.position.set(1.0, 0, 0.3);
  pm2.rotation.y = 0.25;
  parkedMotosGroup.add(pm1, pm2);
  parkedMotosGroup.visible = false;
  root.add(parkedMotosGroup);

  const farmerGroup = new THREE.Group();
  const f1 = buildVillagerRig(0x527a56, true);
  const f2 = buildVillagerRig(0x88623c, true);
  f2.group.position.set(4.5, 0, -2.5);
  farmerGroup.add(f1.group, f2.group);
  farmerGroup.visible = false;
  root.add(farmerGroup);

  const childrenGroup = new THREE.Group();
  const ch1 = buildVillagerRig(0xd96b52, false, false, 0.65);
  const ch2 = buildVillagerRig(0x4b89b8, false, false, 0.62);
  ch2.group.position.set(2.2, 0, 1.2);
  childrenGroup.add(ch1.group, ch2.group);
  childrenGroup.visible = false;
  root.add(childrenGroup);

  const marketGroup = new THREE.Group();
  const m1 = buildVendorCartRig();
  const m2 = buildVendorCartRig();
  m2.position.set(5.2, 0, 0.6);
  marketGroup.add(m1, m2);
  marketGroup.visible = false;
  root.add(marketGroup);

  const potholeGroup = buildPotholePatchRig();
  potholeGroup.visible = false;
  root.add(potholeGroup);

  const touristGroup = new THREE.Group();
  const tc1 = buildCamperSuvRig(0xcab698);
  const tc2 = buildCamperSuvRig(0x4d6b7c);
  tc2.position.set(-12.5, 0, 0);
  touristGroup.add(tc1, tc2);
  touristGroup.visible = false;
  root.add(touristGroup);

  const congestionGroup = new THREE.Group();
  const cg1 = buildCamperSuvRig(0x3a404c);
  const cg2 = buildProducePickupRig();
  cg2.position.set(-9.5, 0, 0.15);
  congestionGroup.add(cg1, cg2);
  congestionGroup.visible = false;
  root.add(congestionGroup);

  // Roadside car repair: sedan with open hood, crouching mechanic, hazard lamp, warning triangle
  const roadsideRepairGroup = new THREE.Group();
  const repairCar = buildCamperSuvRig(0x5b6470);
  roadsideRepairGroup.add(repairCar);
  const hoodLid = new THREE.Mesh(
    new THREE.BoxGeometry(1.15, 0.08, 1.56),
    new THREE.MeshStandardMaterial({ color: 0x5b6470, roughness: 0.42, metalness: 0.48 }),
  );
  hoodLid.position.set(1.52, 1.18, 0);
  hoodLid.rotation.z = 0.62;
  roadsideRepairGroup.add(hoodLid);
  const repairHazard = new THREE.Mesh(
    new THREE.SphereGeometry(0.13, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xffa824 }),
  );
  repairHazard.position.set(-2.22, 0.72, 0.65);
  roadsideRepairGroup.add(repairHazard);
  const triangleMat = new THREE.MeshBasicMaterial({ color: 0xff3b2f });
  const warningTri = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.46, 3), triangleMat);
  warningTri.position.set(-4.6, 0.24, 0.45);
  warningTri.rotation.y = Math.PI / 2;
  roadsideRepairGroup.add(warningTri);
  const mechanic = buildVillagerRig(0x3c6896, false, false, 0.9);
  mechanic.group.position.set(2.38, 0, 0.35);
  mechanic.group.rotation.y = -Math.PI * 0.55;
  roadsideRepairGroup.add(mechanic.group);
  roadsideRepairGroup.visible = false;
  root.add(roadsideRepairGroup);

  // Side road turnout apron + vehicle gently emerging onto main lane
  const sideRoadExitApron = new THREE.Group();
  const turnoutMat = new THREE.MeshStandardMaterial({ color: 0x4b4640, roughness: 0.94 });
  const turnoutMesh = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.06, 11.5), turnoutMat);
  turnoutMesh.position.set(0, 0.015, 9.2);
  sideRoadExitApron.add(turnoutMesh);
  const sideSignPost = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.05, 2.2, 6),
    new THREE.MeshStandardMaterial({ color: 0x626870, roughness: 0.55 }),
  );
  sideSignPost.position.set(-3.6, 1.1, 5.2);
  const sideSignBoard = new THREE.Mesh(
    new THREE.BoxGeometry(0.1, 0.42, 0.42),
    new THREE.MeshBasicMaterial({ color: 0xe6b438 }),
  );
  sideSignBoard.position.set(-3.6, 2.08, 5.2);
  sideSignBoard.rotation.x = Math.PI / 4;
  sideRoadExitApron.add(sideSignPost, sideSignBoard);
  sideRoadExitApron.visible = false;
  root.add(sideRoadExitApron);

  const sideRoadCar = buildCamperSuvRig(0x8e5c4a);
  sideRoadCar.visible = false;
  root.add(sideRoadCar);

  // Distant passing hillside train (`distant_train` atmosphere event)
  const distantTrain = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const car = new THREE.Mesh(
      new THREE.BoxGeometry(8.5, 2.2, 2.1),
      new THREE.MeshStandardMaterial({ color: i === 0 ? 0x3b4d66 : 0xb8bec6, roughness: 0.48 }),
    );
    car.position.set(i * 9.2, 1.1, 0);
    distantTrain.add(car);
    const glow = new THREE.Mesh(new THREE.BoxGeometry(7.0, 0.42, 2.14), new THREE.MeshBasicMaterial({ color: 0xffe49e }));
    glow.position.set(i * 9.2, 1.45, 0);
    distantTrain.add(glow);
  }
  distantTrain.visible = false;
  root.add(distantTrain);

  // --- B. Sparse Physically-Integrated Local Traffic (max 1 visible at a time so total w/ sedans <= 3!) ---
  const localTrafficGroup = new THREE.Group();
  const trafficPool: AmbientTrafficUnit[] = [
    {
      group: buildMotorcycleRig(),
      kind: 'moto',
      dir: -1,
      x: 132,
      active: false,
      cruiseSpeedMps: 10.6,
      currentSpeedMps: 10.6,
      laneOffset: -2.4,
      cooldownSec: 6,
      zones: ['city', 'suburban', 'village', 'plantation'],
    },
    {
      group: buildProducePickupRig(),
      kind: 'pickup',
      dir: -1,
      x: 144,
      active: false,
      cruiseSpeedMps: 9.2,
      currentSpeedMps: 9.2,
      laneOffset: -2.25,
      cooldownSec: 18,
      zones: ['village', 'plantation', 'hill', 'suburban'],
    },
    {
      group: buildBoxTruckRig(),
      kind: 'truck',
      dir: -1,
      x: 152,
      active: false,
      cruiseSpeedMps: 8.5,
      currentSpeedMps: 8.5,
      laneOffset: -2.4,
      cooldownSec: 26,
      zones: ['city', 'suburban', 'mountain', 'hill'],
    },
    {
      group: buildBusRig(),
      kind: 'bus',
      dir: -1,
      x: 156,
      active: false,
      cruiseSpeedMps: 9.4,
      currentSpeedMps: 9.4,
      laneOffset: -2.35,
      cooldownSec: 34,
      zones: ['city', 'suburban'],
    },
  ];
  trafficPool.forEach((t) => {
    t.group.visible = false;
    localTrafficGroup.add(t.group);
  });
  root.add(localTrafficGroup);

  // --- C. Ambient Village / City Roadside Pedestrians ---
  const ambientNpcsGroup = new THREE.Group();
  const ambientNpcs: Array<{
    rig: CreatureRig;
    baseX: number;
    offsetZ: number;
    walkPhase: number;
    zones: WorldZoneId[];
  }> = [
    { rig: buildVillagerRig(0x527a56, true), baseX: 28, offsetZ: -6.8, walkPhase: 0, zones: ['village', 'plantation'] },
    { rig: buildVillagerRig(0x466282, false), baseX: 54, offsetZ: -6.6, walkPhase: 3.1, zones: ['city', 'suburban'] },
  ];
  ambientNpcs.forEach((n) => ambientNpcsGroup.add(n.rig.group));
  root.add(ambientNpcsGroup);

  let trainProgressX = -70;

  function updateFrame(
    dtRaw: number,
    elapsed: number,
    travel: TravelState | null,
    roadSurfaceY: number,
    _timeOfDay: 'day' | 'evening' | 'night',
    activeEnv: EnvironmentPreset,
    curveBlend?: { origin: EnvironmentPreset; dest: EnvironmentPreset; weight: number },
  ) {
    const dt = Math.max(0, Math.min(0.1, Number.isFinite(dtRaw) ? dtRaw : 0));
    const curveZOf = (x: number) =>
      curveBlend
        ? blendRoadCurveZ(x, curveBlend.origin, curveBlend.dest, curveBlend.weight)
        : blendRoadCurveZ(x, activeEnv, activeEnv, 0);

    const scrollDist = travel?.scrollDistance ?? 0;
    const speedMps = travel?.speedMps ?? 0;
    const activeZone: WorldZoneId = travel?.activeZone ?? 'mountain';
    const ev = travel?.roadEvents.active;
    const atmoEv = travel?.roadEvents.atmosphereEvent ?? 'none';

    // 1. Update active dynamic road event models strictly aligned to roadSurfaceY & blended road curve
    cowHerdGroup.visible = ev?.type === 'cow_crossing';
    goatHerdGroup.visible = ev?.type === 'goat_crossing';
    duckFlockGroup.visible = ev?.type === 'duck_flock';
    crossingPerson.group.visible = ev?.type === 'person_crossing';
    roadWork.group.visible = ev?.type === 'road_work';
    stoppedTruck.visible = ev?.type === 'stopped_vehicle';
    eventProduceTruck.visible = ev?.type === 'produce_truck';
    slowClimbTruck.visible = ev?.type === 'slow_truck_climb';
    redLightGantry.group.visible = ev?.type === 'traffic_light_red';
    railCrossing.group.visible = ev?.type === 'rail_crossing';
    restAreaGroup.visible = ev?.type === 'rest_area';
    vendorGroup.visible = ev?.type === 'roadside_vendor';
    parkedMotosGroup.visible = ev?.type === 'parked_motorcycles';
    farmerGroup.visible = ev?.type === 'farmer_activity';
    childrenGroup.visible = ev?.type === 'children_playing';
    marketGroup.visible = ev?.type === 'market_activity';
    potholeGroup.visible = ev?.type === 'pothole_patch';
    touristGroup.visible = ev?.type === 'tourist_convoy';
    congestionGroup.visible = ev?.type === 'light_congestion';
    roadsideRepairGroup.visible = ev?.type === 'roadside_repair';
    sideRoadExitApron.visible = ev?.type === 'side_road_exit';
    sideRoadCar.visible = ev?.type === 'side_road_exit';

    if (ev && ev.type !== 'none') {
      const ex = ev.distAhead;
      const curveZ = curveZOf(ex);
      const curveAhead = curveZOf(ex + 2.5);
      const roadYaw = -Math.atan2(curveAhead - curveZ, 2.5);
      const isMovingAcross = ex <= 38 && !ev.cleared;

      if (ev.type === 'cow_crossing') {
        cows.forEach((c, idx) => {
          const lz = ev.lateralZ - ev.crossDir * idx * 1.75;
          c.group.position.set(ex + (idx % 2 === 0 ? -0.35 : 0.45), roadSurfaceY, curveZ + lz);
          c.group.rotation.y = ev.crossDir > 0 ? -Math.PI / 2 : Math.PI / 2;
          animateRig(c, elapsed + idx * 0.6, 0.85, isMovingAcross || ex > -10);
        });
      } else if (ev.type === 'goat_crossing') {
        goats.forEach((gt, idx) => {
          const lz = ev.lateralZ - ev.crossDir * idx * 1.25;
          gt.group.position.set(ex + (idx - 1) * 0.42, roadSurfaceY, curveZ + lz);
          gt.group.rotation.y = ev.crossDir > 0 ? -Math.PI / 2 : Math.PI / 2;
          animateRig(gt, elapsed + idx * 0.9, 1.15, isMovingAcross);
        });
      } else if (ev.type === 'duck_flock') {
        ducks.forEach((d, idx) => {
          const lz = ev.lateralZ - ev.crossDir * idx * 0.72;
          d.group.position.set(ex + Math.sin(idx * 2.1) * 0.55, roadSurfaceY, curveZ + lz);
          d.group.rotation.y = ev.crossDir > 0 ? -Math.PI / 2 : Math.PI / 2;
          animateRig(d, elapsed + idx * 0.5, 1.4, isMovingAcross);
        });
      } else if (ev.type === 'person_crossing') {
        crossingPerson.group.position.set(ex, roadSurfaceY, curveZ + ev.lateralZ);
        crossingPerson.group.rotation.y = ev.crossDir > 0 ? -Math.PI / 2 : Math.PI / 2;
        animateRig(crossingPerson, elapsed, 1.0, isMovingAcross);
      } else if (ev.type === 'road_work') {
        roadWork.group.position.set(ex, roadSurfaceY, curveZ + 2.1);
        roadWork.group.rotation.y = roadYaw;
        const blink = Math.sin(elapsed * 7.2) > 0;
        roadWork.blinkMeshes.forEach((m) => {
          m.visible = blink;
        });
        animateRig(roadWork.worker, elapsed, 0.7, false);
      } else if (ev.type === 'stopped_vehicle') {
        stoppedTruck.position.set(ex, roadSurfaceY, curveZ + 3.2);
        stoppedTruck.rotation.y = roadYaw;
        hazardLamp.visible = Math.sin(elapsed * 5.8) > 0;
      } else if (ev.type === 'produce_truck') {
        eventProduceTruck.position.set(ex, roadSurfaceY, curveZ + 1.95);
        eventProduceTruck.rotation.y = roadYaw;
      } else if (ev.type === 'slow_truck_climb') {
        slowClimbTruck.position.set(ex, roadSurfaceY, curveZ + 2.0);
        slowClimbTruck.rotation.y = roadYaw;
      } else if (ev.type === 'traffic_light_red') {
        redLightGantry.group.position.set(ex, roadSurfaceY, curveZ);
        redLightGantry.group.rotation.y = roadYaw;
        const greenNow = ev.ageSec >= 10.5;
        redLightGantry.red.color.setHex(greenNow ? 0x3e1412 : 0xff3b2f);
        redLightGantry.green.color.setHex(greenNow ? 0x4cff84 : 0x163820);
      } else if (ev.type === 'rail_crossing') {
        railCrossing.group.position.set(ex, roadSurfaceY, curveZ);
        railCrossing.group.rotation.y = roadYaw;
        const gateDown = ev.ageSec > 1.2 && ev.ageSec < 15.2;
        const targetAng = gateDown ? 0 : Math.PI * 0.44;
        railCrossing.gateL.rotation.x += (targetAng - railCrossing.gateL.rotation.x) * Math.min(1, dt * 3.2);
        railCrossing.gateR.rotation.x += (-targetAng - railCrossing.gateR.rotation.x) * Math.min(1, dt * 3.2);
        const blink = gateDown && Math.sin(elapsed * 8.5) > 0;
        railCrossing.lampA.visible = blink;
        railCrossing.lampB.visible = gateDown && !blink;
        // Train glides smoothly across the crossing during mid-window
        const tTrain = (ev.ageSec - 4.0) / 10.5;
        railCrossing.train.position.set(0, 0, -32 + tTrain * 54);
        railCrossing.train.visible = ev.ageSec >= 3.0 && ev.ageSec <= 15.5;
      } else if (ev.type === 'rest_area') {
        restAreaGroup.position.set(ex, roadSurfaceY, curveZ - 9.0);
        restAreaGroup.rotation.y = roadYaw;
      } else if (ev.type === 'roadside_vendor') {
        vendorGroup.position.set(ex, roadSurfaceY, curveZ + 6.8);
        vendorGroup.rotation.y = Math.PI + roadYaw;
      } else if (ev.type === 'parked_motorcycles') {
        parkedMotosGroup.position.set(ex, roadSurfaceY, curveZ + 6.6);
        parkedMotosGroup.rotation.y = roadYaw;
      } else if (ev.type === 'farmer_activity') {
        farmerGroup.position.set(ex, roadSurfaceY, curveZ - 10.5);
        animateRig(f1, elapsed, 0.55, false);
        animateRig(f2, elapsed + 1.2, 0.55, true);
      } else if (ev.type === 'children_playing') {
        childrenGroup.position.set(ex, roadSurfaceY, curveZ + 9.4);
        animateRig(ch1, elapsed, 1.35, true);
        animateRig(ch2, elapsed + 0.8, 1.2, true);
      } else if (ev.type === 'market_activity') {
        marketGroup.position.set(ex, roadSurfaceY, curveZ + 6.9);
        marketGroup.rotation.y = Math.PI + roadYaw;
      } else if (ev.type === 'pothole_patch') {
        potholeGroup.position.set(ex, roadSurfaceY, curveZ);
        potholeGroup.rotation.y = roadYaw;
      } else if (ev.type === 'tourist_convoy') {
        touristGroup.position.set(ex, roadSurfaceY, curveZ + 2.05);
        touristGroup.rotation.y = roadYaw;
      } else if (ev.type === 'light_congestion') {
        congestionGroup.position.set(ex, roadSurfaceY, curveZ + 2.05);
        congestionGroup.rotation.y = roadYaw;
      } else if (ev.type === 'roadside_repair') {
        roadsideRepairGroup.position.set(ex, roadSurfaceY, curveZ + 3.25);
        roadsideRepairGroup.rotation.y = roadYaw;
        repairHazard.visible = Math.sin(elapsed * 5.6) > 0;
        animateRig(mechanic, elapsed, 0.45, false);
      } else if (ev.type === 'side_road_exit') {
        sideRoadExitApron.position.set(ex, roadSurfaceY, curveZ);
        sideRoadExitApron.rotation.y = roadYaw;
        const mergeProgress = Math.max(0, Math.min(1, (5.2 - ev.lateralZ) / 3.25));
        sideRoadCar.position.set(ex, roadSurfaceY, curveZ + ev.lateralZ);
        sideRoadCar.rotation.y = roadYaw - (1 - mergeProgress) * 0.65;
      }
    }

    // 1B. Distant hillside train passing calmly across the left/ahead vista
    distantTrain.visible = atmoEv === 'distant_train';
    if (distantTrain.visible) {
      trainProgressX += dt * 11.5;
      if (trainProgressX > 140) trainProgressX = -60;
      distantTrain.position.set(trainProgressX, roadSurfaceY + 5.8, -42);
    } else {
      trainProgressX = -60;
    }

    // 2. Sparse world-space integrated local traffic (ZERO elapsed*relSpeed teleportation!)
    // At most 1 vehicle active here at a time so total vehicles incl. outdoorWorlds sedans stays strictly <= 3!
    const activeCount = trafficPool.filter((t) => t.active).length;
    const isBlockedByEvent = Boolean(ev && ev.requiresYield && !ev.cleared);

    for (let i = 0; i < trafficPool.length; i++) {
      const t = trafficPool[i];
      if (!t.active) {
        t.group.visible = false;
        if (!t.zones.includes(activeZone)) continue;
        t.cooldownSec -= dt;
        // Calm spawn pacing — never crowd the road!
        if (t.cooldownSec <= 0 && activeCount === 0 && dt > 0) {
          t.active = true;
          t.x = 132 + (i % 3) * 10; // Always spawn far down the road ahead (never pop near camera!)
          t.currentSpeedMps = t.cruiseSpeedMps;
        }
        continue;
      }

      // Physically consistent dt integration:
      // Oncoming vehicles cruise steadily toward us regardless of van braking; never speed up when van slows!
      const desiredGroundSpeed = isBlockedByEvent && t.dir > 0 ? 0 : t.cruiseSpeedMps;
      t.currentSpeedMps += (desiredGroundSpeed - t.currentSpeedMps) * (1 - Math.exp(-dt * 2.5));
      t.x += (t.dir * t.currentSpeedMps - speedMps) * dt;

      // Despawn cleanly once well behind camera or far beyond horizon
      if (t.x < -46 || t.x > 168) {
        t.active = false;
        t.group.visible = false;
        t.cooldownSec = activeZone === 'city' ? 14 + i * 4 : 24 + i * 8;
        continue;
      }

      const wz = curveZOf(t.x) + t.laneOffset;
      const wzNext = curveZOf(t.x + 2.5) + t.laneOffset;
      const yaw = Math.atan2(wzNext - wz, 2.5);
      t.group.visible = true;
      t.group.position.set(t.x, roadSurfaceY, wz);
      t.group.rotation.y = (t.dir < 0 ? Math.PI : 0) - yaw;
    }

    // 3. Ambient village / city roadside NPCs scrolling naturally along the edge
    for (const n of ambientNpcs) {
      const vis = n.zones.includes(activeZone);
      n.rig.group.visible = vis;
      if (!vis) continue;
      let wx = (((n.baseX - scrollDist + elapsed * 0.72) + 36) % 156);
      if (wx < 0) wx += 156;
      wx -= 36;
      const wz = curveZOf(wx) + n.offsetZ;
      n.rig.group.position.set(wx, roadSurfaceY - 0.04, wz);
      n.rig.group.rotation.y = 0;
      animateRig(n.rig, elapsed + n.walkPhase, 0.78, true);
    }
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
