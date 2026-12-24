import * as THREE from 'three';
import type { CharacterConfig, EmoteType } from '../shared/types';

export interface CharacterRig {
  root: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftForearm: THREE.Group;
  rightForearm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftShin: THREE.Group;
  rightShin: THREE.Group;
  headAnchor: THREE.Vector3;
  applyConfig: (config: CharacterConfig) => void;
  updateAnimation: (action: EmoteType, time: number, dt: number) => void;
  dispose: () => void;
}

export function buildCharacter(initialConfig: CharacterConfig, contactShadowTex?: THREE.Texture): CharacterRig {
  const root = new THREE.Group();
  root.name = 'CharacterRoot';
  root.scale.setScalar(0.76);

  const hips = new THREE.Group();
  hips.position.set(0, 0.82, 0);
  root.add(hips);

  // Soft contact shadow disc on floor
  const shadowGeo = new THREE.CircleGeometry(0.32, 24);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex ?? null,
    color: contactShadowTex ? 0xffffff : 0x000000,
    transparent: true,
    opacity: contactShadowTex ? 0.52 : 0.25,
    depthWrite: false,
  });
  const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.016;
  root.add(shadowDisc);

  // Shared materials (updated via applyConfig)
  const skinMat = new THREE.MeshStandardMaterial({ color: initialConfig.skinColor, roughness: 0.66, metalness: 0.0 });
  const hairMat = new THREE.MeshStandardMaterial({ color: initialConfig.hairColor, roughness: 0.78, metalness: 0.02 });
  const outfitMat = new THREE.MeshStandardMaterial({ color: initialConfig.outfitColor, roughness: 0.9, metalness: 0.0 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: initialConfig.pantsColor, roughness: 0.86, metalness: 0.0 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: initialConfig.shoeColor, roughness: 0.58, metalness: 0.04 });
  const soleMat = new THREE.MeshStandardMaterial({ color: 0xd8d0c4, roughness: 0.82, metalness: 0.0 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x1a1412, roughness: 0.22, metalness: 0.08 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0xc8a472, roughness: 0.3, metalness: 0.85 });
  const accentDarkMat = new THREE.MeshStandardMaterial({ color: 0x26211e, roughness: 0.42, metalness: 0.22 });

  // Pelvis / hips (clean tailored fit matching torso & legs)
  const pelvisMesh = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.13, 0.175), pantsMat);
  pelvisMesh.position.y = 0.01;
  pelvisMesh.castShadow = true;
  hips.add(pelvisMesh);

  // Torso group
  const torso = new THREE.Group();
  torso.position.set(0, 0.06, 0);
  hips.add(torso);

  const chestMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.146, 0.128, 0.44, 18), outfitMat);
  chestMesh.scale.set(1.06, 1, 0.74);
  chestMesh.position.y = 0.23;
  chestMesh.castShadow = true;
  chestMesh.receiveShadow = true;
  torso.add(chestMesh);

  // Smooth rounded shoulders blending seamlessly into arms
  const shoulderBar = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.23, 8, 16), outfitMat);
  shoulderBar.rotation.z = Math.PI / 2;
  shoulderBar.position.set(0, 0.41, 0);
  shoulderBar.scale.set(1, 1, 0.82);
  torso.add(shoulderBar);

  // Outfit collar / hood detail group
  const outfitDetailGroup = new THREE.Group();
  torso.add(outfitDetailGroup);

  // Neck
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.052, 0.1, 12), skinMat);
  neck.position.set(0, 0.48, 0);
  torso.add(neck);

  // Head group
  const head = new THREE.Group();
  head.position.set(0, 0.605, 0.01);
  torso.add(head);

  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.118, 22, 20), skinMat);
  cranium.scale.set(0.92, 1.04, 0.96);
  cranium.castShadow = true;
  head.add(cranium);

  // Subtle sculpted nose
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 10), skinMat);
  nose.scale.set(0.82, 1.05, 1.25);
  nose.position.set(0, -0.01, 0.11);
  head.add(nose);

  // Ears
  [-1, 1].forEach((side) => {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 10), skinMat);
    ear.scale.set(0.5, 1.05, 0.78);
    ear.position.set(side * 0.106, -0.004, -0.005);
    head.add(ear);
  });

  // Eyes & eyebrows (clean visible placement well below hairline)
  [-1, 1].forEach((side) => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 10), eyeMat);
    eye.position.set(side * 0.039, 0.01, 0.102);
    head.add(eye);

    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.007, 0.008), hairMat);
    brow.position.set(side * 0.039, 0.034, 0.103);
    brow.rotation.z = side * -0.05;
    head.add(brow);
  });

  // Gentle warm smile
  const smile = new THREE.Mesh(new THREE.TorusGeometry(0.019, 0.0038, 6, 12, Math.PI), accentDarkMat);
  smile.position.set(0, -0.036, 0.101);
  smile.rotation.x = Math.PI;
  head.add(smile);

  const hairGroup = new THREE.Group();
  head.add(hairGroup);

  const accessoryGroup = new THREE.Group();
  head.add(accessoryGroup);

  const scarfGroup = new THREE.Group();
  torso.add(scarfGroup);

  // Arms (tucked slightly inward so shoulders blend cleanly)
  function createArm(side: number) {
    const arm = new THREE.Group();
    arm.position.set(side * 0.168, 0.41, 0);
    torso.add(arm);

    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.17, 6, 14), outfitMat);
    upper.position.y = -0.115;
    upper.castShadow = true;
    arm.add(upper);

    const forearm = new THREE.Group();
    forearm.position.set(0, -0.23, 0);
    arm.add(forearm);

    const lower = new THREE.Mesh(new THREE.CapsuleGeometry(0.038, 0.16, 6, 14), outfitMat);
    lower.position.y = -0.095;
    lower.castShadow = true;
    forearm.add(lower);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.033, 10, 10), skinMat);
    hand.scale.set(0.85, 1.05, 0.72);
    hand.position.y = -0.21;
    forearm.add(hand);

    return { arm, forearm };
  }

  const left = createArm(-1);
  const right = createArm(1);

  // Legs
  function createLeg(side: number) {
    const leg = new THREE.Group();
    leg.position.set(side * 0.072, -0.04, 0);
    hips.add(leg);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.27, 8, 14), pantsMat);
    thigh.position.y = -0.18;
    thigh.castShadow = true;
    leg.add(thigh);

    const shin = new THREE.Group();
    shin.position.set(0, -0.35, 0);
    leg.add(shin);

    const calf = new THREE.Mesh(new THREE.CapsuleGeometry(0.047, 0.27, 8, 14), pantsMat);
    calf.position.y = -0.175;
    calf.castShadow = true;
    shin.add(calf);

    // Sneaker shoe
    const shoeGroup = new THREE.Group();
    shoeGroup.position.set(0, -0.375, 0.038);
    shin.add(shoeGroup);

    const upperShoe = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.056, 0.175), shoeMat);
    upperShoe.position.y = 0.025;
    upperShoe.castShadow = true;
    shoeGroup.add(upperShoe);

    const toeCap = new THREE.Mesh(new THREE.SphereGeometry(0.044, 10, 10), shoeMat);
    toeCap.scale.set(0.98, 0.6, 1.0);
    toeCap.position.set(0, 0.02, 0.074);
    shoeGroup.add(toeCap);

    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.094, 0.02, 0.192), soleMat);
    sole.position.set(0, -0.008, 0.008);
    shoeGroup.add(sole);

    return { leg, shin };
  }

  const leftLeg = createLeg(-1);
  const rightLeg = createLeg(1);

  function clearGroup(g: THREE.Group) {
    while (g.children.length > 0) {
      const child = g.children.pop()!;
      child.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).geometry.dispose();
        }
      });
    }
  }

  function applyConfig(config: CharacterConfig) {
    skinMat.color.set(config.skinColor);
    hairMat.color.set(config.hairColor);
    outfitMat.color.set(config.outfitColor);
    pantsMat.color.set(config.pantsColor);
    shoeMat.color.set(config.shoeColor);

    // Outfit details
    clearGroup(outfitDetailGroup);
    if (config.outfitStyle === 'hoodie') {
      const hood = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.032, 10, 16), outfitMat);
      hood.rotation.x = Math.PI / 2 - 0.25;
      hood.position.set(0, 0.43, -0.03);
      outfitDetailGroup.add(hood);
      const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.085, 0.022), outfitMat);
      pocket.position.set(0, 0.14, 0.1);
      outfitDetailGroup.add(pocket);
    } else if (config.outfitStyle === 'jacket') {
      const lapelMat = new THREE.MeshStandardMaterial({ color: 0xe6ddd0, roughness: 0.88 });
      const innerShirt = new THREE.Mesh(new THREE.BoxGeometry(0.086, 0.35, 0.028), lapelMat);
      innerShirt.position.set(0, 0.24, 0.095);
      outfitDetailGroup.add(innerShirt);
      [-1, 1].forEach((side) => {
        const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.15, 0.02), accentDarkMat);
        lapel.position.set(side * 0.056, 0.35, 0.1);
        lapel.rotation.z = side * -0.18;
        outfitDetailGroup.add(lapel);
      });
    } else if (config.outfitStyle === 'sweater') {
      const rib = new THREE.Mesh(new THREE.CylinderGeometry(0.132, 0.13, 0.042, 16), outfitMat);
      rib.scale.set(1.05, 1, 0.74);
      rib.position.y = 0.045;
      outfitDetailGroup.add(rib);
    } else {
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.064, 0.014, 8, 14), outfitMat);
      collar.rotation.x = Math.PI / 2;
      collar.position.set(0, 0.44, 0);
      outfitDetailGroup.add(collar);
    }

    // Hair styles (seated slightly higher and angled back so eyes/brows stay crystal clear!)
    clearGroup(hairGroup);
    const capBase = new THREE.Mesh(new THREE.SphereGeometry(0.123, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.48), hairMat);
    capBase.scale.set(0.95, 1.02, 0.99);
    capBase.position.set(0, 0.032, -0.012);
    capBase.rotation.x = -0.22;
    hairGroup.add(capBase);

    if (config.hairStyle === 'short') {
      const fringe = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.03, 0.055), hairMat);
      fringe.position.set(0, 0.088, 0.072);
      fringe.rotation.x = 0.25;
      hairGroup.add(fringe);
    } else if (config.hairStyle === 'wavy') {
      [-0.086, 0.086].forEach((x, idx) => {
        const lock = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.1, 6, 10), hairMat);
        lock.position.set(x, 0.01, -0.032);
        lock.rotation.z = idx === 0 ? 0.18 : -0.18;
        hairGroup.add(lock);
      });
      const back = new THREE.Mesh(new THREE.SphereGeometry(0.108, 14, 12), hairMat);
      back.scale.set(1.0, 1.06, 0.72);
      back.position.set(0, -0.005, -0.056);
      hairGroup.add(back);
    } else if (config.hairStyle === 'bun') {
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.058, 14, 12), hairMat);
      bun.position.set(0, 0.11, -0.102);
      hairGroup.add(bun);
    } else if (config.hairStyle === 'bob') {
      const bob = new THREE.Mesh(new THREE.CylinderGeometry(0.112, 0.136, 0.17, 16, 1, false, Math.PI * 0.2, Math.PI * 1.6), hairMat);
      bob.position.set(0, -0.01, -0.025);
      bob.rotation.y = Math.PI;
      hairGroup.add(bob);
    } else if (config.hairStyle === 'beanie') {
      const beanieMat = new THREE.MeshStandardMaterial({ color: 0xb8603a, roughness: 0.94 });
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.128, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.52), beanieMat);
      dome.position.set(0, 0.044, -0.01);
      dome.rotation.x = -0.16;
      hairGroup.add(dome);
      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.02, 8, 20), beanieMat);
      cuff.rotation.x = Math.PI / 2 - 0.16;
      cuff.position.set(0, 0.06, -0.002);
      hairGroup.add(cuff);
    }

    // Accessories
    clearGroup(accessoryGroup);
    clearGroup(scarfGroup);
    if (config.accessory === 'glasses') {
      [-1, 1].forEach((side) => {
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.0045, 8, 16), metalMat);
        rim.position.set(side * 0.044, 0.018, 0.116);
        accessoryGroup.add(rim);
      });
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.005, 0.005), metalMat);
      bridge.position.set(0, 0.02, 0.118);
      accessoryGroup.add(bridge);
    } else if (config.accessory === 'headphones') {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.128, 0.012, 8, 22, Math.PI), accentDarkMat);
      band.position.set(0, 0.02, 0);
      accessoryGroup.add(band);
      [-1, 1].forEach((side) => {
        const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.032, 14), accentDarkMat);
        cup.rotation.z = Math.PI / 2;
        cup.position.set(side * 0.122, 0.008, 0);
        accessoryGroup.add(cup);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.004, 6, 14), metalMat);
        ring.rotation.y = Math.PI / 2;
        ring.position.set(side * 0.139, 0.008, 0);
        accessoryGroup.add(ring);
      });
    } else if (config.accessory === 'scarf') {
      const scarfMat = new THREE.MeshStandardMaterial({ color: 0xd9c6a8, roughness: 0.94 });
      const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.032, 10, 18), scarfMat);
      wrap.rotation.x = Math.PI / 2;
      wrap.position.set(0, 0.46, 0);
      scarfGroup.add(wrap);
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.18, 0.024), scarfMat);
      tail.position.set(0.04, 0.36, 0.112);
      tail.rotation.z = -0.14;
      scarfGroup.add(tail);
    } else if (config.accessory === 'cap') {
      const capMat = new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.78 });
      const crown = new THREE.Mesh(new THREE.SphereGeometry(0.13, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), capMat);
      crown.position.set(0, 0.038, 0);
      accessoryGroup.add(crown);
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.125, 0.014, 16, 1, false, -0.7, 1.4), capMat);
      brim.position.set(0, 0.042, 0.07);
      brim.rotation.x = 0.08;
      accessoryGroup.add(brim);
    }
  }

  applyConfig(initialConfig);

  let phase = Math.random() * Math.PI * 2;
  const headAnchor = new THREE.Vector3();

  function updateAnimation(action: EmoteType, time: number, dt: number) {
    const t = time + phase;
    const damp = dt >= 1 ? 1 : 1 - Math.exp(-8 * Math.min(dt, 0.05));

    const lerp = (cur: number, target: number) => cur + (target - cur) * damp;

    // Default idle standing targets
    let hipsY = 0.82 + Math.sin(t * 2.2) * 0.01;
    let torsoRx = Math.sin(t * 1.4) * 0.018;
    let torsoRz = Math.sin(t * 0.9) * 0.012;
    let headRy = Math.sin(t * 0.7) * 0.09;
    let headRx = Math.sin(t * 1.1) * 0.035;
    let lArmRx = 0.05;
    let lArmRz = 0.1;
    let rArmRx = 0.05;
    let rArmRz = -0.1;
    let lForeRx = -0.18;
    let rForeRx = -0.18;
    let lLegRx = 0;
    let rLegRx = 0;
    let lShinRx = 0;
    let rShinRx = 0;

    if (action === 'sit') {
      hipsY = 0.19 + Math.sin(t * 1.8) * 0.006;
      torsoRx = -0.05 + Math.sin(t * 1.4) * 0.012;
      lLegRx = -1.48;
      rLegRx = -1.48;
      lShinRx = 1.48;
      rShinRx = 1.48;
      lArmRx = -0.35;
      rArmRx = -0.35;
      lForeRx = -0.72;
      rForeRx = -0.72;
    } else if (action === 'walk') {
      const w = t * 7.5;
      hipsY = 0.86 + Math.abs(Math.sin(w)) * 0.035;
      lLegRx = Math.sin(w) * 0.55;
      rLegRx = -Math.sin(w) * 0.55;
      lShinRx = Math.max(0, -Math.sin(w) * 0.55);
      rShinRx = Math.max(0, Math.sin(w) * 0.55);
      lArmRx = -Math.sin(w) * 0.42;
      rArmRx = Math.sin(w) * 0.42;
      lForeRx = -0.35;
      rForeRx = -0.35;
    } else if (action === 'wave') {
      rArmRx = -2.25;
      rArmRz = -0.55 + Math.sin(t * 11) * 0.34;
      rForeRx = -0.32 + Math.sin(t * 11) * 0.18;
      headRzWave();
    } else if (action === 'laugh') {
      torsoRx = -0.14 + Math.sin(t * 14) * 0.06;
      hipsY = 0.86 + Math.abs(Math.sin(t * 14)) * 0.018;
      lArmRx = -0.55;
      rArmRx = -0.55;
      lForeRx = -1.25;
      rForeRx = -1.25;
      headRx = -0.16 + Math.sin(t * 14) * 0.08;
    } else if (action === 'dance') {
      const d = t * 6.2;
      hipsY = 0.85 + Math.abs(Math.sin(d)) * 0.045;
      torsoRz = Math.sin(d) * 0.14;
      headRy = Math.sin(d * 0.5) * 0.25;
      lArmRx = -1.0 + Math.sin(d) * 0.55;
      rArmRx = -1.0 - Math.sin(d) * 0.55;
      lArmRz = 0.35;
      rArmRz = -0.35;
      lForeRx = -0.85;
      rForeRx = -0.85;
      lLegRx = Math.sin(d) * 0.18;
      rLegRx = -Math.sin(d) * 0.18;
    }

    function headRzWave() {
      head.rotation.z = lerp(head.rotation.z, 0.12);
    }

    hips.position.y = lerp(hips.position.y, hipsY);
    torso.rotation.x = lerp(torso.rotation.x, torsoRx);
    torso.rotation.z = lerp(torso.rotation.z, torsoRz);
    head.rotation.y = lerp(head.rotation.y, headRy);
    head.rotation.x = lerp(head.rotation.x, headRx);
    if (action !== 'wave') {
      head.rotation.z = lerp(head.rotation.z, 0);
    }

    left.arm.rotation.x = lerp(left.arm.rotation.x, lArmRx);
    left.arm.rotation.z = lerp(left.arm.rotation.z, lArmRz);
    right.arm.rotation.x = lerp(right.arm.rotation.x, rArmRx);
    right.arm.rotation.z = lerp(right.arm.rotation.z, rArmRz);
    left.forearm.rotation.x = lerp(left.forearm.rotation.x, lForeRx);
    right.forearm.rotation.x = lerp(right.forearm.rotation.x, rForeRx);

    leftLeg.leg.rotation.x = lerp(leftLeg.leg.rotation.x, lLegRx);
    rightLeg.leg.rotation.x = lerp(rightLeg.leg.rotation.x, rLegRx);
    leftLeg.shin.rotation.x = lerp(leftLeg.shin.rotation.x, lShinRx);
    rightLeg.shin.rotation.x = lerp(rightLeg.shin.rotation.x, rShinRx);

    shadowDisc.visible = action !== 'sit';
    head.getWorldPosition(headAnchor);
    headAnchor.y += 0.28;
  }

  function dispose() {
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        (obj as THREE.Mesh).geometry.dispose();
      }
    });
    [skinMat, hairMat, outfitMat, pantsMat, shoeMat, soleMat, eyeMat, metalMat, accentDarkMat, shadowMat].forEach((m) => m.dispose());
  }

  return {
    root,
    hips,
    torso,
    head,
    leftArm: left.arm,
    rightArm: right.arm,
    leftForearm: left.forearm,
    rightForearm: right.forearm,
    leftLeg: leftLeg.leg,
    rightLeg: rightLeg.leg,
    leftShin: leftLeg.shin,
    rightShin: rightLeg.shin,
    headAnchor,
    applyConfig,
    updateAnimation,
    dispose,
  };
}
