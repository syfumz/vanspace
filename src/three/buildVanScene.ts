import * as THREE from 'three';
import type { LampState, QualityPreset, RadioState, TableState, TimeOfDay, TVState, WindowState } from '../shared/types';
import { createProceduralTextures, paintTvStandby, WindowGlassPainter } from './textures';

export interface VanSceneController {
  scene: THREE.Scene;
  interactables: THREE.Object3D[];
  occluders: THREE.Object3D[];
  contactShadowTex: THREE.CanvasTexture;
  setQuality: (quality: QualityPreset) => void;
  updateState: (params: {
    timeOfDay: TimeOfDay;
    lamp: LampState;
    radio: RadioState;
    window: WindowState;
    table: TableState;
    tv: TVState;
    screenVideoEl?: HTMLVideoElement | null;
    mediaImageEl?: HTMLImageElement | null;
  }) => void;
  updateFrame: (dt: number, elapsed: number) => void;
  getTvScreenProjection: (
    camera: THREE.Camera,
    viewportWidth: number,
    viewportHeight: number,
  ) => {
    visible: boolean;
    corners: [
      { x: number; y: number },
      { x: number; y: number },
      { x: number; y: number },
      { x: number; y: number },
    ];
    normal: { x: number; y: number; z: number };
    center: { x: number; y: number; z: number };
  };
  dispose: () => void;
}

const TIME_PALETTES: Record<TimeOfDay, {
  sky: number;
  fog: number;
  hemiSky: number;
  hemiGround: number;
  hemiInt: number;
  keyColor: number;
  keyInt: number;
  cityGlow: number;
}> = {
  day: {
    sky: 0x5d7282,
    fog: 0x566b7a,
    hemiSky: 0xbfd4e2,
    hemiGround: 0x453a30,
    hemiInt: 0.72,
    keyColor: 0xffe4c4,
    keyInt: 0.95,
    cityGlow: 0.25,
  },
  evening: {
    sky: 0x261d2e,
    fog: 0x241b2c,
    hemiSky: 0x7a6070,
    hemiGround: 0x241913,
    hemiInt: 0.42,
    keyColor: 0xff9f60,
    keyInt: 0.65,
    cityGlow: 0.85,
  },
  night: {
    sky: 0x090f1b,
    fog: 0x0a101d,
    hemiSky: 0x2e4160,
    hemiGround: 0x16100c,
    hemiInt: 0.26,
    keyColor: 0x8eb4e0,
    keyInt: 0.28,
    cityGlow: 1.0,
  },
};

export function buildVanScene(maxAnisotropy: number, isSoftwareGl: boolean): VanSceneController {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(TIME_PALETTES.night.sky);
  scene.fog = new THREE.FogExp2(TIME_PALETTES.night.fog, 0.028);

  const tex = createProceduralTextures(maxAnisotropy);
  const glassPainter = new WindowGlassPainter();
  const interactables: THREE.Object3D[] = [];
  const occluders: THREE.Object3D[] = [];
  let activeQuality: QualityPreset = 'medium';

  const registerInteractable = (obj: THREE.Object3D, tag: string, label: string) => {
    obj.userData.interactive = tag;
    obj.userData.interactiveLabel = label;
    interactables.push(obj);
  };
  const registerOccluder = (obj: THREE.Object3D) => {
    occluders.push(obj);
  };

  // --- Shared PBR Materials ---
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0xcab6a0,
    map: tex.floorMap,
    bumpMap: tex.floorBump,
    bumpScale: 0.015,
    roughness: 0.72,
    metalness: 0.02,
  });
  const walnutMat = new THREE.MeshStandardMaterial({
    color: 0xdcc4aa,
    map: tex.walnutMap,
    bumpMap: tex.walnutBump,
    bumpScale: 0.012,
    roughness: 0.54,
    metalness: 0.04,
  });
  const slatMat = new THREE.MeshStandardMaterial({
    color: 0xd8be9e,
    map: tex.slatMap,
    bumpMap: tex.slatBump,
    bumpScale: 0.04,
    roughness: 0.8,
    metalness: 0.0,
  });
  const plasterWallMat = new THREE.MeshStandardMaterial({
    color: 0x261f1b,
    roughness: 0.92,
    metalness: 0.0,
  });
  const ceilingMat = new THREE.MeshStandardMaterial({
    color: 0x2f241d,
    roughness: 0.88,
    metalness: 0.0,
  });
  const fabricMat = new THREE.MeshStandardMaterial({
    color: 0xb6a490,
    map: tex.fabricMap,
    bumpMap: tex.fabricBump,
    bumpScale: 0.028,
    roughness: 0.96,
    metalness: 0.0,
  });
  const rugMat = new THREE.MeshStandardMaterial({
    color: 0xe6d6c4,
    map: tex.rugMap,
    bumpMap: tex.rugBump,
    bumpScale: 0.02,
    roughness: 0.96,
    metalness: 0.0,
  });
  const linenMat = new THREE.MeshStandardMaterial({
    color: 0xc9b9a6,
    map: tex.linenMap,
    roughness: 0.94,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const matteBlackMat = new THREE.MeshStandardMaterial({
    color: 0x171413,
    roughness: 0.36,
    metalness: 0.45,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xcfa05f,
    roughness: 0.24,
    metalness: 0.9,
  });
  const ceramicMat = new THREE.MeshStandardMaterial({
    color: 0xe0d5c7,
    roughness: 0.34,
    metalness: 0.04,
  });
  const terracottaMat = new THREE.MeshStandardMaterial({
    color: 0xa65c3e,
    roughness: 0.86,
    metalness: 0.0,
  });
  const plantLeafMat = new THREE.MeshStandardMaterial({
    color: 0x3f643d,
    roughness: 0.62,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const speakerMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.speakerMap,
    roughness: 0.72,
    metalness: 0.2,
  });
  const glassFrameMat = new THREE.MeshStandardMaterial({
    color: 0x16171a,
    roughness: 0.3,
    metalness: 0.65,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x34261e,
    roughness: 0.5,
    metalness: 0.06,
  });
  const lampGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffe4be,
    emissive: 0xffa64d,
    emissiveIntensity: 2.0,
    roughness: 0.2,
  });
  const fairyGlowMat = new THREE.MeshBasicMaterial({ color: 0xffcf88 });
  const cityWinMat = new THREE.MeshBasicMaterial({ color: 0xffcc80 });

  // --- LIGHTING RIG (cinematic warm amber cabin vs cool indigo rainy night) ---
  const hemiLight = new THREE.HemisphereLight(
    TIME_PALETTES.night.hemiSky,
    TIME_PALETTES.night.hemiGround,
    TIME_PALETTES.night.hemiInt,
  );
  scene.add(hemiLight);

  const outdoorKey = new THREE.DirectionalLight(TIME_PALETTES.night.keyColor, TIME_PALETTES.night.keyInt);
  outdoorKey.position.set(-4.5, 4.2, -6.5);
  outdoorKey.castShadow = !isSoftwareGl;
  if (!isSoftwareGl) {
    outdoorKey.shadow.mapSize.width = 1024;
    outdoorKey.shadow.mapSize.height = 1024;
    outdoorKey.shadow.camera.near = 0.5;
    outdoorKey.shadow.camera.far = 16;
    outdoorKey.shadow.camera.left = -3.8;
    outdoorKey.shadow.camera.right = 3.8;
    outdoorKey.shadow.camera.top = 3.4;
    outdoorKey.shadow.camera.bottom = -2.2;
    outdoorKey.shadow.bias = -0.0005;
    outdoorKey.shadow.normalBias = 0.02;
  }
  scene.add(outdoorKey);

  // Warm cozy amber pendant light pool centered over the table
  const pendantLight = new THREE.PointLight(0xffa652, 2.35, 6.8, 1.5);
  pendantLight.position.set(0.0, 1.58, -0.06);
  scene.add(pendantLight);

  // Subtle rear wall sconce warmth
  const sconceLight = new THREE.PointLight(0xff9644, 0.95, 4.5, 1.65);
  sconceLight.position.set(-1.35, 1.48, -0.82);
  scene.add(sconceLight);

  // Cool blue rainy moonlight rim from the panoramic window
  const windowBounce = new THREE.PointLight(0x6692c4, 0.72, 4.5, 1.6);
  windowBounce.position.set(-0.2, 1.25, -1.08);
  scene.add(windowBounce);

  // Gentle warm fill near TV console
  const cabinFill = new THREE.PointLight(0xffc996, 0.58, 5.2, 1.55);
  cabinFill.position.set(1.05, 1.42, 0.85);
  scene.add(cabinFill);

  // --- VAN INTERIOR SHELL ---
  // Dimensions: X = -2.15 (rear) to +2.35 (cab), Z = -1.22 (window side) to +1.22 (TV/door side), Y = 0 to 2.08
  const vanGroup = new THREE.Group();
  vanGroup.name = 'VanCabin';
  scene.add(vanGroup);

  // Floor
  const floorMesh = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.12, 2.52), floorMat);
  floorMesh.position.set(0.1, -0.06, 0);
  floorMesh.receiveShadow = true;
  vanGroup.add(floorMesh);

  // Cozy boho rug (offset Y >= 0.018 to prevent Z-fighting)
  const rugMesh = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.018, 1.35), rugMat);
  rugMesh.position.set(0.05, 0.009, 0.06);
  rugMesh.receiveShadow = true;
  vanGroup.add(rugMesh);

  // Ceiling with subtle curved ribs
  const ceiling = new THREE.Mesh(new THREE.BoxGeometry(4.62, 0.1, 2.54), ceilingMat);
  ceiling.position.set(0.1, 2.09, 0);
  vanGroup.add(ceiling);

  for (let i = -3; i <= 3; i++) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.055, 2.42), walnutMat);
    rib.position.set(i * 0.62, 2.02, 0);
    vanGroup.add(rib);
  }

  // Warm recessed ceiling LED cove strips
  const coveStripL = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.018, 0.03), lampGlowMat);
  coveStripL.position.set(0.0, 2.035, -1.04);
  vanGroup.add(coveStripL);
  const coveStripR = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.018, 0.03), lampGlowMat);
  coveStripR.position.set(0.0, 2.035, 1.04);
  vanGroup.add(coveStripR);

  // Rear bulkhead wall (X = -2.15) with acoustic slats
  const rearWall = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.18, 2.56), slatMat);
  rearWall.position.set(-2.16, 1.04, 0);
  rearWall.receiveShadow = true;
  vanGroup.add(rearWall);

  // Framed minimalist print on rear wall
  const rearFrame = new THREE.Group();
  rearFrame.position.set(-2.08, 1.38, 0.28);
  const frameBorder = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.62, 0.48), walnutMat);
  rearFrame.add(frameBorder);
  const artCanvas = document.createElement('canvas');
  artCanvas.width = 256;
  artCanvas.height = 320;
  const aCtx = artCanvas.getContext('2d')!;
  aCtx.fillStyle = '#e7dccb';
  aCtx.fillRect(0, 0, 256, 320);
  aCtx.fillStyle = '#c87e4c';
  aCtx.beginPath();
  aCtx.arc(128, 118, 52, 0, Math.PI * 2);
  aCtx.fill();
  aCtx.fillStyle = '#2d2520';
  aCtx.beginPath();
  aCtx.moveTo(0, 240);
  aCtx.quadraticCurveTo(80, 155, 150, 210);
  aCtx.quadraticCurveTo(210, 165, 256, 220);
  aCtx.lineTo(256, 320);
  aCtx.lineTo(0, 320);
  aCtx.closePath();
  aCtx.fill();
  const artTex = new THREE.CanvasTexture(artCanvas);
  artTex.colorSpace = THREE.SRGBColorSpace;
  const artMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.41, 0.55),
    new THREE.MeshStandardMaterial({ map: artTex, roughness: 0.85 }),
  );
  artMesh.position.x = 0.02;
  artMesh.rotation.y = Math.PI / 2;
  rearFrame.add(artMesh);
  vanGroup.add(rearFrame);

  // TV / Right Wall (Z = +1.22) — acoustic slats + lower walnut wainscoting
  const tvWall = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.18, 0.1), plasterWallMat);
  tvWall.position.set(0.1, 1.04, 1.24);
  tvWall.receiveShadow = true;
  vanGroup.add(tvWall);

  const tvSlatPanel = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.4, 0.03), slatMat);
  tvSlatPanel.position.set(-0.2, 1.22, 1.18);
  vanGroup.add(tvSlatPanel);

  // Window / Left Wall (Z = -1.22) — solid frame around HUGE panoramic window
  const winWallBottom = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.68, 0.14), plasterWallMat);
  winWallBottom.position.set(0.1, 0.34, -1.22);
  vanGroup.add(winWallBottom);

  const winWallTop = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.32, 0.14), plasterWallMat);
  winWallTop.position.set(0.1, 1.92, -1.22);
  vanGroup.add(winWallTop);

  const winWallRear = new THREE.Mesh(new THREE.BoxGeometry(0.92, 1.2, 0.14), plasterWallMat);
  winWallRear.position.set(-1.74, 1.25, -1.22);
  vanGroup.add(winWallRear);

  const winWallFront = new THREE.Mesh(new THREE.BoxGeometry(1.12, 1.2, 0.14), plasterWallMat);
  winWallFront.position.set(1.86, 1.25, -1.22);
  vanGroup.add(winWallFront);

  // Front windshield / cab frame (X = +2.35)
  const dashLower = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.88, 2.48), matteBlackMat);
  dashLower.position.set(2.26, 0.44, 0);
  vanGroup.add(dashLower);

  const dashTop = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.08, 2.46), leatherMat);
  dashTop.position.set(2.24, 0.9, 0);
  vanGroup.add(dashTop);

  const pillarL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.25, 0.14), plasterWallMat);
  pillarL.position.set(2.34, 1.48, -1.16);
  pillarL.rotation.z = 0.18;
  vanGroup.add(pillarL);

  const pillarR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.25, 0.14), plasterWallMat);
  pillarR.position.set(2.34, 1.48, 1.16);
  pillarR.rotation.z = 0.18;
  vanGroup.add(pillarR);

  // Steering wheel on driver side
  const steerCol = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.28, 10), matteBlackMat);
  steerCol.rotation.z = Math.PI * 0.36;
  steerCol.position.set(1.94, 0.94, 0.68);
  vanGroup.add(steerCol);
  const steerWheel = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.02, 10, 24), leatherMat);
  steerWheel.rotation.y = Math.PI / 2;
  steerWheel.rotation.x = 0.28;
  steerWheel.position.set(1.82, 0.99, 0.68);
  vanGroup.add(steerWheel);

  // --- PANORAMIC INTERACTIVE WINDOW ---
  const windowGroup = new THREE.Group();
  windowGroup.position.set(0.02, 1.24, -1.21);
  vanGroup.add(windowGroup);

  const winW = 2.6;
  const winH = 1.08;

  // Walnut window sill
  const sill = new THREE.Mesh(new THREE.BoxGeometry(winW + 0.12, 0.05, 0.24), walnutMat);
  sill.position.set(0, -winH / 2 - 0.02, 0.05);
  windowGroup.add(sill);

  // Black aluminum window mullions
  const frameTop = new THREE.Mesh(new THREE.BoxGeometry(winW + 0.08, 0.05, 0.09), glassFrameMat);
  frameTop.position.set(0, winH / 2 + 0.015, 0);
  windowGroup.add(frameTop);
  const frameBot = new THREE.Mesh(new THREE.BoxGeometry(winW + 0.08, 0.05, 0.09), glassFrameMat);
  frameBot.position.set(0, -winH / 2 + 0.005, 0);
  windowGroup.add(frameBot);
  [-winW / 2, 0, winW / 2].forEach((x) => {
    const mullion = new THREE.Mesh(new THREE.BoxGeometry(x === 0 ? 0.028 : 0.055, winH, 0.08), glassFrameMat);
    mullion.position.set(x, 0, 0);
    windowGroup.add(mullion);
  });

  // Optical glass + wipeable rain condensation layer
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xdce8f4,
    roughness: 0.08,
    metalness: 0.05,
    transparent: true,
    opacity: isSoftwareGl ? 0.14 : 0.12,
    depthWrite: false,
    clearcoat: 1.0,
  });
  const glassPane = new THREE.Mesh(new THREE.PlaneGeometry(winW, winH), glassMat);
  glassPane.position.set(0, 0, 0.01);
  glassPane.renderOrder = 2;
  windowGroup.add(glassPane);

  const fogOverlayMat = new THREE.MeshBasicMaterial({
    map: glassPainter.texture,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const fogPane = new THREE.Mesh(new THREE.PlaneGeometry(winW - 0.04, winH - 0.04), fogOverlayMat);
  fogPane.position.set(0, 0, 0.032);
  fogPane.renderOrder = 3;
  registerInteractable(fogPane, 'window', 'Window · Click/drag to wipe fog');
  windowGroup.add(fogPane);

  // Brass curtain rod & pleated linen curtains
  const curtainRod = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, winW + 0.42, 12), brassMat);
  curtainRod.rotation.z = Math.PI / 2;
  curtainRod.position.set(0, winH / 2 + 0.1, 0.12);
  windowGroup.add(curtainRod);

  const curtainLeft = new THREE.Group();
  const curtainRight = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const pleatGeo = new THREE.CylinderGeometry(0.042, 0.048, winH + 0.24, 10);
    const pL = new THREE.Mesh(pleatGeo, linenMat);
    pL.position.set(i * 0.058, -0.02, Math.sin(i) * 0.012);
    pL.scale.set(1, 1, 0.45);
    curtainLeft.add(pL);

    const pR = new THREE.Mesh(pleatGeo, linenMat);
    pR.position.set(-i * 0.058, -0.02, Math.sin(i) * 0.012);
    pR.scale.set(1, 1, 0.45);
    curtainRight.add(pR);
  }
  curtainLeft.position.set(-winW / 2 - 0.08, 0, 0.12);
  curtainRight.position.set(winW / 2 + 0.08, 0, 0.12);
  windowGroup.add(curtainLeft);
  windowGroup.add(curtainRight);

  // --- COZY BENCH SOFA (composite multi-part group under panoramic window) ---
  const sofaGroup = new THREE.Group();
  sofaGroup.position.set(0.0, 0, -0.78);
  vanGroup.add(sofaGroup);

  const sofaBase = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.34, 0.72), walnutMat);
  sofaBase.position.set(0, 0.17, 0);
  sofaBase.castShadow = true;
  sofaBase.receiveShadow = true;
  sofaGroup.add(sofaBase);

  // Drawer pulls on sofa base
  [-0.7, 0, 0.7].forEach((x) => {
    const pull = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.018, 0.025), brassMat);
    pull.position.set(x, 0.19, 0.37);
    sofaGroup.add(pull);
  });

  // 3 tufted boucle seat cushions
  [-0.73, 0, 0.73].forEach((x) => {
    const seatCush = new THREE.Mesh(new THREE.BoxGeometry(0.71, 0.13, 0.7), fabricMat);
    seatCush.position.set(x, 0.405, 0.02);
    seatCush.castShadow = true;
    seatCush.receiveShadow = true;
    sofaGroup.add(seatCush);

    const backCush = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.42, 0.16), fabricMat);
    backCush.position.set(x, 0.65, -0.26);
    backCush.rotation.x = -0.14;
    backCush.castShadow = true;
    sofaGroup.add(backCush);
  });

  // Throw pillows in warm terracotta, sage, cream
  const pillowColors = [0xb8603a, 0x7c9678, 0xe8d9c5, 0xc88a4a];
  const pillowPositions: Array<[number, number, number, number]> = [
    [-0.92, 0.59, -0.13, 0.25],
    [-0.58, 0.56, -0.15, -0.22],
    [0.54, 0.56, -0.15, 0.18],
    [0.92, 0.59, -0.13, -0.28],
  ];
  pillowPositions.forEach(([x, y, z, ry], i) => {
    const pMat = new THREE.MeshStandardMaterial({ color: pillowColors[i], roughness: 0.96 });
    const pillow = new THREE.Mesh(new THREE.SphereGeometry(0.165, 14, 12), pMat);
    pillow.scale.set(1.05, 0.95, 0.42);
    pillow.position.set(x, y, z);
    pillow.rotation.set(-0.25, ry, 0.08 * (i % 2 === 0 ? 1 : -1));
    sofaGroup.add(pillow);
  });

  // Draped knitted blanket over corner
  const blanketMat = new THREE.MeshStandardMaterial({ color: 0xa45d3c, roughness: 0.97 });
  const blanketTop = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.04, 0.56), blanketMat);
  blanketTop.position.set(-0.88, 0.48, 0.08);
  blanketTop.rotation.y = 0.08;
  sofaGroup.add(blanketTop);
  const blanketDrape = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.26, 0.04), blanketMat);
  blanketDrape.position.set(-0.88, 0.35, 0.365);
  sofaGroup.add(blanketDrape);

  // Sofa invisible click proxy
  const sofaHit = new THREE.Mesh(
    new THREE.BoxGeometry(2.3, 0.85, 0.78),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  sofaHit.position.set(0, 0.45, 0.02);
  registerInteractable(sofaHit, 'sofa', 'Sofa · Click to sit / stand');
  sofaGroup.add(sofaHit);

  // --- PASSENGER & DRIVER CAPTAIN SEATS ---
  function buildCaptainSeat(x: number, z: number, rotY: number) {
    const seat = new THREE.Group();
    seat.position.set(x, 0, z);
    seat.rotation.y = rotY;
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.38, 12), matteBlackMat);
    ped.position.y = 0.19;
    seat.add(ped);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.11, 0.48), leatherMat);
    base.position.y = 0.42;
    base.castShadow = true;
    seat.add(base);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.12), leatherMat);
    back.position.set(0, 0.74, -0.2);
    back.rotation.x = -0.14;
    back.castShadow = true;
    registerOccluder(back);
    seat.add(back);
    const headRest = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.09), leatherMat);
    headRest.position.set(0, 1.12, -0.25);
    registerOccluder(headRest);
    seat.add(headRest);
    [-1, 1].forEach((s) => {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.055, 0.32), matteBlackMat);
      arm.position.set(s * 0.26, 0.62, -0.02);
      seat.add(arm);
    });
    const hit = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 1.2, 0.56),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hit.position.y = 0.62;
    registerInteractable(hit, 'passengerSeat', 'Passenger Seat · Click to sit');
    seat.add(hit);
    vanGroup.add(seat);
  }
  buildCaptainSeat(1.52, -0.15, -Math.PI * 0.62);
  buildCaptainSeat(1.52, 0.68, -Math.PI * 0.72);

  // --- WALNUT WOOD TABLE + INTERACTIVE DECOR ---
  const tableGroup = new THREE.Group();
  tableGroup.position.set(0.0, 0, -0.02);
  vanGroup.add(tableGroup);

  const tableBasePlate = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.03, 18), matteBlackMat);
  tableBasePlate.position.y = 0.03;
  tableGroup.add(tableBasePlate);
  const tablePost = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.64, 14), matteBlackMat);
  tablePost.position.y = 0.35;
  tablePost.castShadow = true;
  registerOccluder(tablePost);
  tableGroup.add(tablePost);
  const tableTop = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.048, 0.52), walnutMat);
  tableTop.position.y = 0.68;
  tableTop.castShadow = true;
  tableTop.receiveShadow = true;
  registerOccluder(tableTop);
  tableGroup.add(tableTop);

  // Ceramic Coffee Mug + brass coaster
  const coaster = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.008, 16), brassMat);
  coaster.position.set(-0.24, 0.708, 0.06);
  tableGroup.add(coaster);
  const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.034, 0.088, 16), ceramicMat);
  mug.position.set(-0.24, 0.752, 0.06);
  mug.castShadow = true;
  tableGroup.add(mug);
  const mugHandle = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.006, 8, 12, Math.PI * 1.4), ceramicMat);
  mugHandle.position.set(-0.2, 0.752, 0.06);
  mugHandle.rotation.z = -Math.PI * 0.7;
  tableGroup.add(mugHandle);

  // Vintage Brass Lantern / Candle
  const lanternGroup = new THREE.Group();
  lanternGroup.position.set(0.05, 0.704, -0.02);
  const lanternBase = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.066, 0.026, 14), brassMat);
  lanternBase.position.y = 0.013;
  lanternGroup.add(lanternBase);
  const lanternGlass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.048, 0.048, 0.125, 14),
    new THREE.MeshStandardMaterial({ color: 0xfff5e0, transparent: true, opacity: 0.35, roughness: 0.12, depthWrite: false }),
  );
  lanternGlass.position.y = 0.088;
  lanternGroup.add(lanternGlass);
  const candleFlameMat = new THREE.MeshBasicMaterial({ color: 0xffc668 });
  const candleFlame = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 10), candleFlameMat);
  candleFlame.scale.set(0.8, 1.4, 0.8);
  candleFlame.position.y = 0.078;
  lanternGroup.add(candleFlame);
  const lanternCap = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.06, 0.032, 14), brassMat);
  lanternCap.position.y = 0.165;
  lanternGroup.add(lanternCap);
  const lanternLight = new THREE.PointLight(0xffa94d, 1.25, 2.8, 1.7);
  lanternLight.position.y = 0.11;
  lanternGroup.add(lanternLight);
  tableGroup.add(lanternGroup);

  // Stacked hardcover books
  const book1 = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.028, 0.13), new THREE.MeshStandardMaterial({ color: 0x4b5e4c, roughness: 0.85 }));
  book1.position.set(0.29, 0.718, -0.06);
  book1.rotation.y = 0.18;
  tableGroup.add(book1);
  const book2 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.022, 0.115), new THREE.MeshStandardMaterial({ color: 0xa25d3b, roughness: 0.85 }));
  book2.position.set(0.29, 0.743, -0.06);
  book2.rotation.y = -0.1;
  tableGroup.add(book2);

  // Small potted succulent
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.034, 0.072, 12), terracottaMat);
  pot.position.set(0.32, 0.74, 0.12);
  tableGroup.add(pot);
  for (let i = 0; i < 6; i++) {
    const petal = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), plantLeafMat);
    petal.scale.set(1.2, 0.55, 0.75);
    const a = (i / 6) * Math.PI * 2;
    petal.position.set(0.32 + Math.cos(a) * 0.024, 0.785, 0.12 + Math.sin(a) * 0.024);
    petal.rotation.y = -a;
    tableGroup.add(petal);
  }

  // Rising coffee steam particles (zero GC ring)
  const steamGroup = new THREE.Group();
  steamGroup.position.set(-0.24, 0.82, 0.06);
  tableGroup.add(steamGroup);
  const steamPuffs: Array<{ mesh: THREE.Mesh; offset: number }> = [];
  const steamGeo = new THREE.SphereGeometry(0.02, 8, 8);
  const steamMat = new THREE.MeshBasicMaterial({ color: 0xf4eee6, transparent: true, opacity: 0.22, depthWrite: false });
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(steamGeo, steamMat.clone());
    steamGroup.add(m);
    steamPuffs.push({ mesh: m, offset: i / 6 });
  }

  const tableHit = new THREE.Mesh(
    new THREE.BoxGeometry(1.04, 0.36, 0.58),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  tableHit.position.y = 0.72;
  registerInteractable(tableHit, 'table', 'Table · Click to toggle lantern & steam');
  tableGroup.add(tableHit);

  // --- WALL-MOUNTED MODERN TV (Z = +1.14) ---
  const tvGroup = new THREE.Group();
  tvGroup.position.set(-0.18, 1.24, 1.13);
  vanGroup.add(tvGroup);

  const tvBezel = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.72, 0.045), matteBlackMat);
  tvBezel.castShadow = true;
  tvGroup.add(tvBezel);
  const tvRim = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.74, 0.018), brassMat);
  tvRim.position.z = 0.018;
  tvGroup.add(tvRim);

  const tvCanvas = document.createElement('canvas');
  tvCanvas.width = 640;
  tvCanvas.height = 360;
  const tvCtx = tvCanvas.getContext('2d')!;
  paintTvStandby(tvCtx, 640, 360, 'idle', 'Rainy Overlook', 'Your Little Space, Anywhere.', false, 0);
  const tvCanvasTex = new THREE.CanvasTexture(tvCanvas);
  tvCanvasTex.colorSpace = THREE.SRGBColorSpace;
  tvCanvasTex.anisotropy = Math.max(1, maxAnisotropy);

  const tvScreenMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tvCanvasTex,
    emissive: 0xffffff,
    emissiveMap: tvCanvasTex,
    emissiveIntensity: 0.65,
    roughness: 0.14,
    metalness: 0.08,
  });
  const tvScreenMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 0.66), tvScreenMat);
  tvScreenMesh.position.z = -0.025;
  tvScreenMesh.rotation.y = Math.PI;
  registerInteractable(tvScreenMesh, 'tv', 'Smart TV · Watch Together & Share Screen (E)');
  tvGroup.add(tvScreenMesh);

  // Subtle recessed bezel lips framing the TV screen edges so video sits flush inside the frame
  const lipH = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.028, 0.016), matteBlackMat);
  lipH.position.set(0, 0.345, -0.031);
  tvGroup.add(lipH);
  const lipBot = lipH.clone();
  lipBot.position.y = -0.345;
  tvGroup.add(lipBot);
  const lipL = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.72, 0.016), matteBlackMat);
  lipL.position.set(-0.606, 0, -0.031);
  tvGroup.add(lipL);
  const lipR = lipL.clone();
  lipR.position.x = 0.606;
  tvGroup.add(lipR);

  // Subtle TV stand / media console below TV
  const consoleCabinet = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.36, 0.36), walnutMat);
  consoleCabinet.position.set(-0.18, 0.18, 1.0);
  consoleCabinet.castShadow = true;
  consoleCabinet.receiveShadow = true;
  registerOccluder(consoleCabinet);
  vanGroup.add(consoleCabinet);

  // --- RADIO & DUAL SPEAKERS on console ---
  const radioGroup = new THREE.Group();
  radioGroup.position.set(-0.18, 0.48, 0.99);
  vanGroup.add(radioGroup);

  const radioBody = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.2, 0.22), walnutMat);
  radioBody.castShadow = true;
  radioGroup.add(radioBody);

  const radioGrilleL = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.14), speakerMat);
  radioGrilleL.position.set(-0.135, 0, -0.112);
  radioGrilleL.rotation.y = Math.PI;
  radioGroup.add(radioGrilleL);

  const radioGrilleR = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.14), speakerMat);
  radioGrilleR.position.set(0.135, 0, -0.112);
  radioGrilleR.rotation.y = Math.PI;
  radioGroup.add(radioGrilleR);

  const radioDialMat = new THREE.MeshStandardMaterial({
    color: 0xffe4b8,
    emissive: 0xffa64d,
    emissiveIntensity: 0.9,
    roughness: 0.25,
  });
  const radioDial = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.048, 0.015), radioDialMat);
  radioDial.position.set(0, 0.04, -0.11);
  radioGroup.add(radioDial);

  [-0.032, 0.032].forEach((x) => {
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.022, 12), brassMat);
    knob.rotation.x = Math.PI / 2;
    knob.position.set(x, -0.042, -0.115);
    radioGroup.add(knob);
  });

  // Side bookshelf speakers flanking TV console
  const speakerWoofers: THREE.Mesh[] = [];
  [-0.68, 0.68].forEach((dx) => {
    const spk = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.28, 0.2), matteBlackMat);
    spk.position.set(dx, 0.04, 0.01);
    radioGroup.add(spk);
    const grille = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.24), speakerMat);
    grille.position.set(dx, 0.04, -0.092);
    grille.rotation.y = Math.PI;
    radioGroup.add(grille);
    const woofer = new THREE.Mesh(new THREE.CircleGeometry(0.048, 16), brassMat);
    woofer.position.set(dx, 0.01, -0.094);
    woofer.rotation.y = Math.PI;
    radioGroup.add(woofer);
    speakerWoofers.push(woofer);
  });

  const radioHit = new THREE.Mesh(
    new THREE.BoxGeometry(0.56, 0.28, 0.3),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  registerInteractable(radioHit, 'radio', 'Radio · Click to toggle cozy music');
  radioGroup.add(radioHit);

  // --- PENDANT LAMP & WALL SCONCE ---
  const lampGroup = new THREE.Group();
  lampGroup.position.set(0.0, 2.02, -0.02);
  vanGroup.add(lampGroup);

  const lampCord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.36, 8), matteBlackMat);
  lampCord.position.y = -0.18;
  lampGroup.add(lampCord);

  const shadeMat = new THREE.MeshStandardMaterial({
    color: 0x2a211b,
    roughness: 0.42,
    metalness: 0.45,
    side: THREE.DoubleSide,
  });
  const lampShade = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.19, 0.14, 20, 1, true), shadeMat);
  lampShade.position.y = -0.36;
  registerOccluder(lampShade);
  lampGroup.add(lampShade);

  const lampBulb = new THREE.Mesh(new THREE.SphereGeometry(0.046, 12, 12), lampGlowMat);
  lampBulb.position.y = -0.4;
  lampGroup.add(lampBulb);

  const lampHit = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.24, 0.34, 12),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  lampHit.position.y = -0.38;
  registerInteractable(lampHit, 'lamp', 'Lamp · Click to toggle warm light');
  lampGroup.add(lampHit);

  // --- UPPER STORAGE SHELF + DECOR (Trailing Pothos, Camera, Books) ---
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.036, 1.35), walnutMat);
  shelf.position.set(-1.98, 1.56, -0.48);
  vanGroup.add(shelf);

  // Trailing pothos plant on shelf with connected vine stems
  const shelfPot = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.052, 0.11, 12), terracottaMat);
  shelfPot.position.set(-1.94, 1.635, -0.92);
  vanGroup.add(shelfPot);
  const vinePtsA: THREE.Vector3[] = [];
  const vinePtsB: THREE.Vector3[] = [];
  for (let i = 0; i < 9; i++) {
    vinePtsA.push(new THREE.Vector3(-1.86 + Math.sin(i * 0.7) * 0.03, 1.64 - i * 0.052, -0.9 + Math.cos(i * 0.9) * 0.04));
    vinePtsB.push(new THREE.Vector3(-1.88 + Math.cos(i * 0.6) * 0.025, 1.64 - i * 0.044, -0.97 + Math.sin(i * 0.8) * 0.04));
  }
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x2e4a2b, roughness: 0.78 });
  vanGroup.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(vinePtsA), 18, 0.006, 6, false), stemMat));
  vanGroup.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(vinePtsB), 18, 0.005, 6, false), stemMat));
  [...vinePtsA, ...vinePtsB].forEach((pt, i) => {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.034, 8, 8), plantLeafMat);
    leaf.scale.set(1.25, 0.32, 0.82);
    leaf.position.copy(pt);
    leaf.rotation.set(0.35, i * 0.8, (i % 2 === 0 ? 0.3 : -0.3));
    vanGroup.add(leaf);
  });

  // Draped ceiling fairy lights
  const fairyPoints: THREE.Vector3[] = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    fairyPoints.push(new THREE.Vector3(
      -1.85 + t * 3.6,
      1.96 - Math.sin(t * Math.PI * 2) * 0.06,
      -1.08,
    ));
  }
  const fairyWire = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(fairyPoints), 32, 0.004, 6, false),
    matteBlackMat,
  );
  vanGroup.add(fairyWire);
  const bulbGeo = new THREE.SphereGeometry(0.014, 8, 8);
  const fairyInst = new THREE.InstancedMesh(bulbGeo, fairyGlowMat, fairyPoints.length);
  const _m = new THREE.Matrix4();
  fairyPoints.forEach((p, idx) => {
    _m.makeTranslation(p.x, p.y - 0.018, p.z);
    fairyInst.setMatrixAt(idx, _m);
  });
  fairyInst.computeBoundingSphere();
  vanGroup.add(fairyInst);

  // --- OUTDOOR RAINY OVERLOOK (extends deep into fog, never a floating box) ---
  const outdoorGroup = new THREE.Group();
  outdoorGroup.name = 'OutdoorRainyWorld';
  scene.add(outdoorGroup);

  const roadMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.asphaltMap,
    bumpMap: tex.asphaltBump,
    bumpScale: 0.02,
    roughness: 0.28,
    metalness: 0.14,
  });
  const roadMesh = new THREE.Mesh(new THREE.PlaneGeometry(160, 120), roadMat);
  roadMesh.rotation.x = -Math.PI / 2;
  roadMesh.position.set(0, -0.78, -28);
  outdoorGroup.add(roadMesh);

  // Wooden overlook guardrail just outside window
  const railMat = new THREE.MeshStandardMaterial({ color: 0x3b3028, roughness: 0.85 });
  for (let i = -4; i <= 4; i++) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.9, 0.14), railMat);
    post.position.set(i * 2.1, -0.35, -3.5);
    outdoorGroup.add(post);
  }
  const topRail = new THREE.Mesh(new THREE.BoxGeometry(18, 0.1, 0.16), railMat);
  topRail.position.set(0, 0.05, -3.5);
  outdoorGroup.add(topRail);

  // Distant rolling hills / skyline silhouettes
  const buildingMat = new THREE.MeshStandardMaterial({ color: 0x181c24, roughness: 0.92 });
  for (let i = 0; i < 22; i++) {
    const bw = 2.2 + ((i * 1.7) % 3.4);
    const bh = 3.5 + ((i * 2.9) % 8.5);
    const bx = -24 + i * 2.3;
    const bz = -20 - ((i * 5.3) % 14);
    const bldg = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bw * 0.7), buildingMat);
    bldg.position.set(bx, bh / 2 - 1.2, bz);
    outdoorGroup.add(bldg);
  }

  // Instanced glowing distant city windows positioned inside the window sightline
  const winBoxGeo = new THREE.PlaneGeometry(0.32, 0.36);
  const cityWinCount = 120;
  const cityWins = new THREE.InstancedMesh(winBoxGeo, cityWinMat, cityWinCount);
  let wi = 0;
  for (let b = 0; b < 20 && wi < cityWinCount; b++) {
    const bx = -20 + b * 2.1;
    const bz = -17.5 - ((b * 4.7) % 12);
    for (let r = 0; r < 6 && wi < cityWinCount; r++) {
      _m.makeTranslation(
        bx + ((r % 3) - 1) * 0.56,
        0.15 + Math.floor(r / 2) * 1.1 + (b % 3) * 0.42,
        bz,
      );
      cityWins.setMatrixAt(wi, _m);
      wi += 1;
    }
  }
  cityWins.computeBoundingSphere();
  outdoorGroup.add(cityWins);

  // Amber streetlamps along the overlook road
  const streetLampGlowMat = new THREE.MeshBasicMaterial({ color: 0xffb86c });
  [-6.2, 5.4].forEach((x) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.065, 3.8, 8), matteBlackMat);
    pole.position.set(x, 1.1, -4.6);
    outdoorGroup.add(pole);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), streetLampGlowMat);
    bulb.position.set(x, 2.95, -4.45);
    outdoorGroup.add(bulb);
  });

  // Distant passing car light streak
  const carLightMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xff5a4a }),
  );
  carLightMesh.position.set(-18, -0.1, -11);
  outdoorGroup.add(carLightMesh);

  // Falling outdoor rain streaks (LineSegments updated in-place, zero GC)
  const rainCount = 360;
  const rainPositions = new Float32Array(rainCount * 6);
  const rainSeeds = new Float32Array(rainCount * 3);
  for (let i = 0; i < rainCount; i++) {
    rainSeeds[i * 3] = (Math.random() - 0.5) * 16;
    rainSeeds[i * 3 + 1] = Math.random() * 7 - 0.5;
    rainSeeds[i * 3 + 2] = -1.6 - Math.random() * 9.5;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  const rainMat = new THREE.LineBasicMaterial({ color: 0xb6cde0, transparent: true, opacity: 0.42 });
  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  outdoorGroup.add(rainLines);

  // Dynamic state holders
  let curWindow: WindowState = { fogLevel: 0.52, rainIntensity: 0.72, curtainOpen: 0.85, wipeSeed: 1, clearedPatches: [] };
  let curLamp: LampState = { isOn: true, intensity: 1.0, warmth: 0.85 };
  let curRadio: RadioState = { isPlaying: false, stationIndex: 0, volume: 0.55 };
  let curTable: TableState = { lanternOn: true, mugSteam: true, bookOpen: true };
  let curTv: TVState = {
    mode: 'idle',
    youtubeUrl: '',
    videoId: null,
    title: 'Rainy Overlook',
    isPlaying: false,
    currentTime: 0,
    updatedAt: Date.now(),
    volume: 0.7,
    controllerId: null,
    screenSharerId: null,
    activeMediaId: null,
    activeMediaPage: 1,
  };
  let videoTexture: THREE.VideoTexture | null = null;
  let activeVideoEl: HTMLVideoElement | null = null;
  let mediaTexture: THREE.Texture | null = null;
  let lastMediaSrc = '';
  let lastTvPaint = 0;
  let lastGlassPaint = 0;

  function updateState(params: {
    timeOfDay: TimeOfDay;
    lamp: LampState;
    radio: RadioState;
    window: WindowState;
    table: TableState;
    tv: TVState;
    screenVideoEl?: HTMLVideoElement | null;
    mediaImageEl?: HTMLImageElement | null;
  }) {
    const pal = TIME_PALETTES[params.timeOfDay];
    (scene.background as THREE.Color).setHex(pal.sky);
    (scene.fog as THREE.FogExp2).color.setHex(pal.fog);
    hemiLight.color.setHex(pal.hemiSky);
    hemiLight.groundColor.setHex(pal.hemiGround);
    hemiLight.intensity = pal.hemiInt;
    outdoorKey.color.setHex(pal.keyColor);
    outdoorKey.intensity = pal.keyInt;
    cityWinMat.color.setHex(params.timeOfDay === 'day' ? 0x6b7c8a : 0xffcb80);
    streetLampGlowMat.color.setHex(params.timeOfDay === 'day' ? 0xe5d9c8 : 0xffb86c);

    curLamp = params.lamp;
    curRadio = params.radio;
    curWindow = params.window;
    curTable = params.table;
    curTv = params.tv;

    // Warmth tint on pendant light
    const warmColor = new THREE.Color(0xfff0dd).lerp(new THREE.Color(0xff9d4a), curLamp.warmth);
    pendantLight.color.copy(warmColor);
    pendantLight.intensity = curLamp.isOn ? 2.35 * curLamp.intensity : 0.1;
    sconceLight.intensity = curLamp.isOn ? 0.95 * curLamp.intensity : 0.08;
    lampGlowMat.emissiveIntensity = curLamp.isOn ? 1.85 * curLamp.intensity : 0.08;
    fairyGlowMat.color.setHex(curLamp.isOn ? 0xffd08a : 0x5c4a38);

    // Table lantern & steam
    candleFlame.visible = curTable.lanternOn;
    lanternLight.intensity = curTable.lanternOn ? 1.25 : 0;
    steamGroup.visible = curTable.mugSteam;

    // Curtain open position
    const openOffset = curWindow.curtainOpen * 0.42;
    curtainLeft.position.x = -winW / 2 - 0.14 + (1 - curWindow.curtainOpen) * 0.55;
    curtainRight.position.x = winW / 2 + 0.14 - (1 - curWindow.curtainOpen) * 0.55;
    void openOffset;

    // TV texture routing: screen share > media image > dynamic canvas
    if (curTv.mode === 'screen' && params.screenVideoEl && params.screenVideoEl.readyState >= 2) {
      if (activeVideoEl !== params.screenVideoEl) {
        videoTexture?.dispose();
        videoTexture = new THREE.VideoTexture(params.screenVideoEl);
        videoTexture.colorSpace = THREE.SRGBColorSpace;
        activeVideoEl = params.screenVideoEl;
      }
      tvScreenMat.map = videoTexture;
      tvScreenMat.emissiveMap = videoTexture;
      tvScreenMat.emissiveIntensity = 0.85;
      tvScreenMat.needsUpdate = true;
    } else if (curTv.mode === 'media' && params.mediaImageEl && params.mediaImageEl.complete && params.mediaImageEl.naturalWidth > 0) {
      if (lastMediaSrc !== params.mediaImageEl.src) {
        mediaTexture?.dispose();
        mediaTexture = new THREE.Texture(params.mediaImageEl);
        mediaTexture.colorSpace = THREE.SRGBColorSpace;
        mediaTexture.needsUpdate = true;
        lastMediaSrc = params.mediaImageEl.src;
      }
      tvScreenMat.map = mediaTexture;
      tvScreenMat.emissiveMap = mediaTexture;
      tvScreenMat.emissiveIntensity = 0.78;
      tvScreenMat.needsUpdate = true;
    } else {
      tvScreenMat.map = tvCanvasTex;
      tvScreenMat.emissiveMap = tvCanvasTex;
      tvScreenMat.emissiveIntensity = 0.65;
    }

    // Immediate glass update when fog/wipe changes
    glassPainter.update(0.016, curWindow.fogLevel, curWindow.rainIntensity, curWindow.clearedPatches);
    rainMat.opacity = 0.08 + curWindow.rainIntensity * 0.45;
  }

  function setQuality(q: QualityPreset) {
    activeQuality = q;
    const drawCount = q === 'low' ? 140 : q === 'medium' ? 240 : rainCount;
    rainGeo.setDrawRange(0, drawCount * 2);
    if (!isSoftwareGl) {
      outdoorKey.castShadow = q !== 'low';
      const nextSize = q === 'high' ? 1024 : 512;
      if (outdoorKey.shadow.mapSize.width !== nextSize) {
        outdoorKey.shadow.mapSize.width = nextSize;
        outdoorKey.shadow.mapSize.height = nextSize;
        outdoorKey.shadow.map?.dispose();
        outdoorKey.shadow.map = null;
      }
    }
  }

  function updateFrame(dt: number, elapsed: number) {
    // Animate rain streaks (respecting active quality budget)
    const pos = rainGeo.attributes.position as THREE.BufferAttribute;
    const activeRainCount = activeQuality === 'low' ? 140 : activeQuality === 'medium' ? 240 : rainCount;
    const speed = (6.5 + curWindow.rainIntensity * 8.5) * dt;
    const streakLen = 0.28 + curWindow.rainIntensity * 0.35;
    for (let i = 0; i < activeRainCount; i++) {
      let y = rainSeeds[i * 3 + 1] - speed;
      if (y < -1.1) y = 5.8 + Math.random() * 1.2;
      rainSeeds[i * 3 + 1] = y;
      const x = rainSeeds[i * 3];
      const z = rainSeeds[i * 3 + 2];
      const base = i * 6;
      rainPositions[base] = x;
      rainPositions[base + 1] = y;
      rainPositions[base + 2] = z;
      rainPositions[base + 3] = x + 0.05;
      rainPositions[base + 4] = y - streakLen;
      rainPositions[base + 5] = z;
    }
    pos.needsUpdate = true;

    // Distant passing car glow
    carLightMesh.position.x = -20 + ((elapsed * 3.4) % 44);

    // Subtle candle flicker
    if (curTable.lanternOn) {
      lanternLight.intensity = 1.15 + Math.sin(elapsed * 9.5) * 0.14 + Math.cos(elapsed * 15.2) * 0.08;
      candleFlame.scale.y = 1.35 + Math.sin(elapsed * 11.2) * 0.18;
    }

    // Coffee mug steam animation
    if (curTable.mugSteam) {
      for (const puff of steamPuffs) {
        const p = (elapsed * 0.45 + puff.offset) % 1;
        puff.mesh.position.set(
          Math.sin(elapsed * 1.8 + puff.offset * 6) * 0.028 * p,
          p * 0.26,
          Math.cos(elapsed * 1.4 + puff.offset * 4) * 0.018 * p,
        );
        const s = 0.65 + p * 1.65;
        puff.mesh.scale.set(s, s, s);
        (puff.mesh.material as THREE.MeshBasicMaterial).opacity = Math.sin(p * Math.PI) * 0.22;
      }
    }

    // Radio woofer pulse when playing
    if (curRadio.isPlaying) {
      const pulse = 1 + Math.abs(Math.sin(elapsed * 6.5)) * 0.09;
      speakerWoofers.forEach((w) => w.scale.set(pulse, pulse, 1));
      radioDialMat.emissiveIntensity = 1.05 + Math.sin(elapsed * 3.2) * 0.12;
    } else {
      speakerWoofers.forEach((w) => w.scale.set(1, 1, 1));
      radioDialMat.emissiveIntensity = 0.28;
    }

    // Throttle dynamic window rain canvas update (saves CPU on software GL & Low quality)
    const glassInterval = isSoftwareGl ? 0.35 : activeQuality === 'low' ? 0.2 : activeQuality === 'medium' ? 0.11 : 0.06;
    if (elapsed - lastGlassPaint > glassInterval) {
      lastGlassPaint = elapsed;
      glassPainter.update(glassInterval, curWindow.fogLevel, curWindow.rainIntensity, curWindow.clearedPatches);
    }

    // Throttle TV standby canvas redraw
    if (curTv.mode !== 'screen' && curTv.mode !== 'media' && elapsed - lastTvPaint > 0.6) {
      lastTvPaint = elapsed;
      paintTvStandby(
        tvCtx,
        640,
        360,
        curTv.mode,
        curTv.title || 'Rainy Overlook',
        curTv.mode === 'youtube' ? 'Playing YouTube on screen' : 'Click TV to watch, share screen, or present',
        curTv.isPlaying,
        elapsed,
      );
      tvCanvasTex.needsUpdate = true;
    }
  }

  // Zero-GC scratch vectors for exact 3D TV screen corner projection
  const TV_W = 1.18;
  const TV_H = 0.66;
  const _tvWorldNormal = new THREE.Vector3();
  const _tvCenter = new THREE.Vector3();
  const _tvToCam = new THREE.Vector3();
  const _tvCornersLocal = [
    new THREE.Vector3(-TV_W / 2, TV_H / 2, 0.004),
    new THREE.Vector3(TV_W / 2, TV_H / 2, 0.004),
    new THREE.Vector3(TV_W / 2, -TV_H / 2, 0.004),
    new THREE.Vector3(-TV_W / 2, -TV_H / 2, 0.004),
  ];
  const _tvCornerCam = new THREE.Vector3();
  const _tvProj = new THREE.Vector3();
  const _tvNormalMatrix = new THREE.Matrix3();
  const _tvOutCorners: [
    { x: number; y: number },
    { x: number; y: number },
    { x: number; y: number },
    { x: number; y: number },
  ] = [
    { x: 0, y: 0 },
    { x: 0, y: 0 },
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ];

  function getTvScreenProjection(
    camera: THREE.Camera,
    viewportWidth: number,
    viewportHeight: number,
  ) {
    tvScreenMesh.updateWorldMatrix(true, false);
    camera.updateMatrixWorld();
    _tvNormalMatrix.getNormalMatrix(tvScreenMesh.matrixWorld);
    _tvWorldNormal.set(0, 0, 1).applyMatrix3(_tvNormalMatrix).normalize();
    _tvCenter.set(0, 0, 0).applyMatrix4(tvScreenMesh.matrixWorld);
    _tvToCam.copy(camera.position).sub(_tvCenter).normalize();

    const normalOut = { x: _tvWorldNormal.x, y: _tvWorldNormal.y, z: _tvWorldNormal.z };
    const centerOut = { x: _tvCenter.x, y: _tvCenter.y, z: _tvCenter.z };

    // Strict backface culling: TV video never shows from behind or extreme edge angles
    if (_tvWorldNormal.dot(_tvToCam) < 0.12) {
      return { visible: false, corners: _tvOutCorners, normal: normalOut, center: centerOut };
    }

    let anyInView = false;
    for (let i = 0; i < 4; i++) {
      _tvProj.copy(_tvCornersLocal[i]).applyMatrix4(tvScreenMesh.matrixWorld);
      // Verify corner lies strictly in front of camera near plane in view space
      _tvCornerCam.copy(_tvProj).applyMatrix4(camera.matrixWorldInverse);
      if (_tvCornerCam.z > -0.05) {
        return { visible: false, corners: _tvOutCorners, normal: normalOut, center: centerOut };
      }
      _tvProj.project(camera);
      if (!Number.isFinite(_tvProj.x) || !Number.isFinite(_tvProj.y) || !Number.isFinite(_tvProj.z)) {
        return { visible: false, corners: _tvOutCorners, normal: normalOut, center: centerOut };
      }
      const sx = ((_tvProj.x + 1) * 0.5) * viewportWidth;
      const sy = ((1 - _tvProj.y) * 0.5) * viewportHeight;
      _tvOutCorners[i].x = sx;
      _tvOutCorners[i].y = sy;
      if (sx >= -160 && sx <= viewportWidth + 160 && sy >= -160 && sy <= viewportHeight + 160) {
        anyInView = true;
      }
    }

    return { visible: anyInView, corners: _tvOutCorners, normal: normalOut, center: centerOut };
  }

  function dispose() {
    tex.dispose();
    glassPainter.dispose();
    tvCanvasTex.dispose();
    videoTexture?.dispose();
    mediaTexture?.dispose();
    artTex.dispose();
    scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        (obj as THREE.Mesh).geometry?.dispose();
      }
    });
  }

  return {
    scene,
    interactables,
    occluders,
    contactShadowTex: tex.contactShadow,
    setQuality,
    updateState,
    updateFrame,
    getTvScreenProjection,
    dispose,
  };
}
