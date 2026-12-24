import * as THREE from 'three';
import type {
  EnvironmentPreset,
  LampState,
  QualityPreset,
  RadioState,
  RainPreset,
  TableState,
  TimeOfDay,
  TVState,
  WindowState,
} from '../shared/types';
import { getRainPresetConfig } from '../shared/environment';
import type { TravelState } from '../shared/travelEngine';
import { createProceduralTextures, paintTvStandby, WindowGlassPainter } from './textures';
import { buildOutdoorWorlds } from './outdoorWorlds';

export interface VanSceneController {
  scene: THREE.Scene;
  interactables: THREE.Object3D[];
  occluders: THREE.Object3D[];
  contactShadowTex: THREE.CanvasTexture;
  setQuality: (quality: QualityPreset) => void;
  setThunderHandler: (cb: ((delayMs: number) => void) | null) => void;
  updateState: (params: {
    timeOfDay: TimeOfDay;
    environmentPreset: EnvironmentPreset;
    rainPreset: RainPreset;
    lamp: LampState;
    radio: RadioState;
    window: WindowState;
    table: TableState;
    tv: TVState;
    screenVideoEl?: HTMLVideoElement | null;
    mediaImageEl?: HTMLImageElement | null;
  }) => void;
  updateFrame: (dt: number, elapsed: number, travel?: TravelState | null) => void;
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
    color: 0xd0c6ba,
    map: tex.headlinerMap,
    roughness: 0.94,
    metalness: 0.0,
  });
  const dashPlasticMat = new THREE.MeshStandardMaterial({
    color: 0x1b1d21,
    roughness: 0.5,
    metalness: 0.08,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xd0d5db,
    roughness: 0.2,
    metalness: 0.9,
  });
  const dashClusterMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.dashClusterMap,
    emissive: 0xffffff,
    emissiveMap: tex.dashClusterMap,
    emissiveIntensity: 0.92,
    roughness: 0.16,
    metalness: 0.05,
  });
  const infotainmentMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.infotainmentMap,
    emissive: 0xffffff,
    emissiveMap: tex.infotainmentMap,
    emissiveIntensity: 0.85,
    roughness: 0.14,
    metalness: 0.06,
  });
  const fabricMat = new THREE.MeshPhysicalMaterial({
    color: 0xbca995,
    map: tex.fabricMap,
    bumpMap: tex.fabricBump,
    bumpScale: 0.036,
    roughness: 0.94,
    metalness: 0.0,
    sheen: 0.45,
    sheenRoughness: 0.85,
    sheenColor: new THREE.Color(0xe6d4be),
  });
  const seamCordMat = new THREE.MeshStandardMaterial({
    color: 0x8e7c6a,
    roughness: 0.92,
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
  const brushedSteelMat = new THREE.MeshStandardMaterial({
    color: 0x2a2725,
    roughness: 0.26,
    metalness: 0.84,
  });
  const coffeeLiquidMat = new THREE.MeshStandardMaterial({
    color: 0x28170c,
    roughness: 0.08,
    metalness: 0.12,
  });
  const pageMat = new THREE.MeshStandardMaterial({
    color: 0xe9dec8,
    roughness: 0.9,
  });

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

  // Ceiling with curved automotive cove bolsters & arched walnut roof ribs
  const ceiling = new THREE.Mesh(new THREE.BoxGeometry(4.62, 0.1, 2.54), ceilingMat);
  ceiling.position.set(0.1, 2.09, 0);
  vanGroup.add(ceiling);

  // Curved-feel chamfered upper side-wall-to-headliner automotive cove bolsters (watertight)
  const coveL = new THREE.Mesh(new THREE.BoxGeometry(4.52, 0.24, 0.22), ceilingMat);
  coveL.position.set(0.08, 1.98, -1.15);
  coveL.rotation.x = Math.PI / 4;
  vanGroup.add(coveL);
  const coveR = new THREE.Mesh(new THREE.BoxGeometry(4.52, 0.24, 0.22), ceilingMat);
  coveR.position.set(0.08, 1.98, 1.15);
  coveR.rotation.x = -Math.PI / 4;
  vanGroup.add(coveR);

  // Arched walnut camper roof ribs spanning cabin width
  for (let i = -3; i <= 3; i++) {
    const ribX = i * 0.62;
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.052, 2.16), walnutMat);
    rib.position.set(ribX, 2.02, 0);
    vanGroup.add(rib);
    [-1, 1].forEach((side) => {
      const shoulder = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.048, 0.24), walnutMat);
      shoulder.position.set(ribX, 1.96, side * 1.11);
      shoulder.rotation.x = side * 0.42;
      vanGroup.add(shoulder);
    });
  }

  // Warm recessed ceiling LED cove strips
  const coveStripL = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.018, 0.028), lampGlowMat);
  coveStripL.position.set(-0.08, 2.015, -1.01);
  vanGroup.add(coveStripL);
  const coveStripR = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.018, 0.028), lampGlowMat);
  coveStripR.position.set(-0.08, 2.015, 1.01);
  vanGroup.add(coveStripR);

  // Overhead curved camper storage cabinets (rear-left above sofa sightline)
  const overheadCab = new THREE.Group();
  overheadCab.position.set(-0.92, 1.88, -1.02);
  const cabBody = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.24, 0.34), walnutMat);
  overheadCab.add(cabBody);
  [-0.48, 0.0, 0.48].forEach((cx) => {
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.47, 0.2, 0.022), ceilingMat);
    door.position.set(cx, 0, 0.175);
    overheadCab.add(door);
    const latch = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.018, 0.024), brushedSteelMat);
    latch.position.set(cx, -0.055, 0.188);
    overheadCab.add(latch);
  });
  vanGroup.add(overheadCab);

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

  // TV / Right Wall (Z = +1.24) — solid rear TV wall + wide right-side forward window (X = +0.64..+2.06)
  const tvWallRear = new THREE.Mesh(new THREE.BoxGeometry(2.84, 2.18, 0.1), plasterWallMat);
  tvWallRear.position.set(-0.78, 1.04, 1.24);
  tvWallRear.receiveShadow = true;
  vanGroup.add(tvWallRear);

  const rightWinBot = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.86, 0.1), plasterWallMat);
  rightWinBot.position.set(1.51, 0.43, 1.24);
  vanGroup.add(rightWinBot);

  const rightWinTop = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.36, 0.1), plasterWallMat);
  rightWinTop.position.set(1.51, 1.94, 1.24);
  vanGroup.add(rightWinTop);

  const rightWinPillarF = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.94, 0.12), plasterWallMat);
  rightWinPillarF.position.set(2.22, 1.31, 1.24);
  vanGroup.add(rightWinPillarF);

  // Right-side forward window frame, sill & clear optical glass
  const rWinW = 1.42;
  const rWinH = 0.9;
  const rightWinGroup = new THREE.Group();
  rightWinGroup.position.set(1.35, 1.31, 1.22);
  vanGroup.add(rightWinGroup);
  const rSill = new THREE.Mesh(new THREE.BoxGeometry(rWinW + 0.1, 0.044, 0.18), walnutMat);
  rSill.position.set(0, -rWinH / 2 - 0.015, -0.04);
  rightWinGroup.add(rSill);
  const rFrameT = new THREE.Mesh(new THREE.BoxGeometry(rWinW + 0.06, 0.042, 0.08), glassFrameMat);
  rFrameT.position.set(0, rWinH / 2 + 0.01, 0);
  rightWinGroup.add(rFrameT);
  const rFrameB = rFrameT.clone();
  rFrameB.position.set(0, -rWinH / 2 + 0.008, 0);
  rightWinGroup.add(rFrameB);
  [-rWinW / 2, 0.18, rWinW / 2].forEach((mx) => {
    const mull = new THREE.Mesh(new THREE.BoxGeometry(mx === 0.18 ? 0.024 : 0.044, rWinH, 0.075), glassFrameMat);
    mull.position.set(mx, 0, 0);
    rightWinGroup.add(mull);
  });
  const sideGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0xdcebf6,
    roughness: 0.06,
    metalness: 0.04,
    transparent: true,
    opacity: isSoftwareGl ? 0.09 : 0.08,
    depthWrite: false,
    clearcoat: 1.0,
    side: THREE.DoubleSide,
  });
  const rGlass = new THREE.Mesh(new THREE.PlaneGeometry(rWinW, rWinH), sideGlassMat);
  rGlass.rotation.y = Math.PI;
  rGlass.renderOrder = 2;
  rightWinGroup.add(rGlass);

  // Trim slat panel neatly framing the Smart TV without touching the right forward window
  const tvSlatPanel = new THREE.Mesh(new THREE.BoxGeometry(1.62, 1.44, 0.03), slatMat);
  tvSlatPanel.position.set(-0.25, 1.24, 1.18);
  vanGroup.add(tvSlatPanel);

  // Window / Left Wall (Z = -1.22) — panoramic lounge window + front-left cab quarter window
  const winWallBottom = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.68, 0.14), plasterWallMat);
  winWallBottom.position.set(0.1, 0.34, -1.22);
  vanGroup.add(winWallBottom);

  const winWallTop = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.32, 0.14), plasterWallMat);
  winWallTop.position.set(0.1, 1.92, -1.22);
  vanGroup.add(winWallTop);

  const winWallRear = new THREE.Mesh(new THREE.BoxGeometry(0.92, 1.2, 0.14), plasterWallMat);
  winWallRear.position.set(-1.74, 1.25, -1.22);
  vanGroup.add(winWallRear);

  // B-pillar separating lounge panoramic window from cab side window
  const leftBPillar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.2, 0.14), plasterWallMat);
  leftBPillar.position.set(1.42, 1.25, -1.22);
  vanGroup.add(leftBPillar);

  const leftCabBot = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.2, 0.14), plasterWallMat);
  leftCabBot.position.set(1.98, 0.76, -1.22);
  vanGroup.add(leftCabBot);

  const leftCabPillarF = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.1, 0.14), plasterWallMat);
  leftCabPillarF.position.set(2.3, 1.32, -1.22);
  vanGroup.add(leftCabPillarF);

  const leftCabGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.9), sideGlassMat);
  leftCabGlass.position.set(1.86, 1.31, -1.22);
  leftCabGlass.renderOrder = 2;
  vanGroup.add(leftCabGlass);
  const leftCabFrameBot = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.04, 0.08), glassFrameMat);
  leftCabFrameBot.position.set(1.86, 0.86, -1.22);
  vanGroup.add(leftCabFrameBot);

  // --- MODERN CAMPER VAN COCKPIT, DASHBOARD & WIDE FRONT WINDSHIELD (X = +2.02..+2.48) ---
  const dashGroup = new THREE.Group();
  dashGroup.name = 'CockpitDashboard';
  vanGroup.add(dashGroup);

  // Main contoured lower dash body (strictly below Y = 0.85 so windshield stays HUGE & unobstructed!)
  const dashLower = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.82, 2.46), dashPlasticMat);
  dashLower.position.set(2.25, 0.41, 0);
  dashGroup.add(dashLower);

  // Upper leather dash cowl pad curving gently along windshield base
  const dashTop = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.075, 2.44), leatherMat);
  dashTop.position.set(2.23, 0.84, 0);
  dashGroup.add(dashTop);

  // Subtle exterior hood edge visible just past bottom of windshield for real vehicle depth
  const hoodEdge = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.08, 2.38), matteBlackMat);
  hoodEdge.position.set(2.82, 0.72, 0);
  hoodEdge.rotation.z = -0.11;
  dashGroup.add(hoodEdge);

  // Center dash console & cupholders tray
  const centerConsole = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.34, 0.42), dashPlasticMat);
  centerConsole.position.set(1.98, 0.56, 0.12);
  dashGroup.add(centerConsole);
  [0.02, 0.2].forEach((cz) => {
    const cupRim = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.006, 8, 18), chromeMat);
    cupRim.rotation.x = Math.PI / 2;
    cupRim.position.set(1.94, 0.735, cz);
    dashGroup.add(cupRim);
  });

  // Brushed aluminum horizontal accent trim bar across dashboard
  const dashTrim = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.024, 2.28), brushedSteelMat);
  dashTrim.position.set(1.97, 0.73, 0);
  dashGroup.add(dashTrim);

  // Passenger glovebox seam panel + chrome latch
  const gloveSeam = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.22, 0.62), matteBlackMat);
  gloveSeam.position.set(1.975, 0.56, -0.58);
  dashGroup.add(gloveSeam);
  const gloveHandle = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.02, 0.11), chromeMat);
  gloveHandle.position.set(1.964, 0.62, -0.44);
  dashGroup.add(gloveHandle);

  // 4 AC Air Vents with metallic louver slats
  [-0.92, -0.02, 0.28, 0.96].forEach((vz) => {
    const vent = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.072, 0.14), matteBlackMat);
    vent.position.set(1.97, 0.79, vz);
    dashGroup.add(vent);
    [-0.018, 0.0, 0.018].forEach((vy) => {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.006, 0.12), chromeMat);
      fin.position.set(1.966, 0.79 + vy, vz);
      dashGroup.add(fin);
    });
  });

  // Digital Instrument Cluster inside hooded binnacle behind steering wheel
  const clusterHood = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.42), dashPlasticMat);
  clusterHood.position.set(2.04, 0.92, 0.68);
  dashGroup.add(clusterHood);
  const clusterScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.12), dashClusterMat);
  clusterScreen.position.set(1.965, 0.915, 0.68);
  clusterScreen.rotation.y = -Math.PI / 2;
  dashGroup.add(clusterScreen);

  // Floating Center Infotainment Navigation Display (single group so housing never clips screen)
  const infoGroup = new THREE.Group();
  infoGroup.position.set(1.94, 0.96, 0.13);
  infoGroup.rotation.z = -0.14; // tilts top edge gently forward toward windshield
  dashGroup.add(infoGroup);

  const infoPedestal = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.14, 0.12), matteBlackMat);
  infoPedestal.position.set(0.018, -0.11, 0);
  infoGroup.add(infoPedestal);

  const infoHousing = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.19, 0.34), matteBlackMat);
  infoHousing.position.set(0.0, 0, 0);
  infoGroup.add(infoHousing);

  // Slim metallic outer bezel trim strictly recessed behind screen plane
  const infoTrim = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.198, 0.348), brushedSteelMat);
  infoTrim.position.set(0.004, 0, 0);
  infoGroup.add(infoTrim);

  // Full unobstructed glowing navigation screen flush in front of housing facing cabin (-X)
  const infoScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.312, 0.168), infotainmentMat);
  infoScreen.position.set(-0.015, 0, 0);
  infoScreen.rotation.y = -Math.PI / 2;
  infoGroup.add(infoScreen);

  // Sculpted Steering Wheel & Stalks (driver side Z = +0.68)
  const steerCol = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.046, 0.28, 12), dashPlasticMat);
  steerCol.rotation.z = Math.PI * 0.36;
  steerCol.position.set(1.94, 0.88, 0.68);
  dashGroup.add(steerCol);
  const steerGroup = new THREE.Group();
  steerGroup.position.set(1.83, 0.94, 0.68);
  steerGroup.rotation.z = -0.34;
  dashGroup.add(steerGroup);
  const steerRim = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.022, 12, 28), leatherMat);
  steerRim.rotation.y = Math.PI / 2;
  steerGroup.add(steerRim);
  const steerHub = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.062, 0.045, 16), dashPlasticMat);
  steerHub.rotation.z = Math.PI / 2;
  steerGroup.add(steerHub);
  const steerBadge = new THREE.Mesh(new THREE.CircleGeometry(0.018, 12), chromeMat);
  steerBadge.position.x = -0.024;
  steerBadge.rotation.y = -Math.PI / 2;
  steerGroup.add(steerBadge);
  [0, -Math.PI * 0.5, Math.PI * 0.5].forEach((ang) => {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.12, 0.028), chromeMat);
    spoke.rotation.x = ang;
    spoke.position.set(-0.008, Math.cos(ang) * -0.085, Math.sin(ang) * 0.085);
    steerGroup.add(spoke);
  });

  // Angled A-pillars, header bar, sun visors & rearview mirror framing the wide front windshield
  const pillarL = new THREE.Mesh(new THREE.BoxGeometry(0.13, 1.32, 0.12), ceilingMat);
  pillarL.position.set(2.34, 1.48, -1.16);
  pillarL.rotation.z = 0.22;
  vanGroup.add(pillarL);

  const pillarR = new THREE.Mesh(new THREE.BoxGeometry(0.13, 1.32, 0.12), ceilingMat);
  pillarR.position.set(2.34, 1.48, 1.16);
  pillarR.rotation.z = 0.22;
  vanGroup.add(pillarR);

  const windshieldHeader = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 2.48), ceilingMat);
  windshieldHeader.position.set(2.26, 1.98, 0);
  vanGroup.add(windshieldHeader);

  // Subtle folded sun visors
  [-0.58, 0.58].forEach((vz) => {
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.028, 0.54), dashPlasticMat);
    visor.position.set(2.2, 1.88, vz);
    visor.rotation.z = -0.18;
    vanGroup.add(visor);
  });

  // Interior Rearview Mirror mounted high on windshield stalk
  const mirrorStalk = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.01, 0.14, 8), matteBlackMat);
  mirrorStalk.position.set(2.22, 1.83, 0);
  mirrorStalk.rotation.z = 0.26;
  vanGroup.add(mirrorStalk);
  const mirrorCase = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.072, 0.24), matteBlackMat);
  mirrorCase.position.set(2.18, 1.75, 0);
  vanGroup.add(mirrorCase);

  // Grab handles on A-pillars & left B-pillar
  [-1, 1].forEach((side) => {
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.012, 8, 14, Math.PI), dashPlasticMat);
    handle.position.set(2.17, 1.44, side * 1.09);
    handle.rotation.y = side * (Math.PI / 2);
    handle.rotation.z = -Math.PI * 0.5;
    vanGroup.add(handle);
  });

  // Wide crystal-clear front windshield glass pane
  const windshieldMat = new THREE.MeshPhysicalMaterial({
    color: 0xeaf4ff,
    roughness: 0.05,
    metalness: 0.04,
    transparent: true,
    opacity: isSoftwareGl ? 0.06 : 0.055,
    depthWrite: false,
    clearcoat: 1.0,
    side: THREE.DoubleSide,
  });
  const windshieldPane = new THREE.Mesh(new THREE.PlaneGeometry(2.36, 1.12), windshieldMat);
  windshieldPane.position.set(2.35, 1.38, 0);
  windshieldPane.rotation.order = 'YXZ';
  windshieldPane.rotation.y = -Math.PI / 2;
  windshieldPane.rotation.x = 0.2;
  windshieldPane.renderOrder = 2;
  vanGroup.add(windshieldPane);

  // Dual Synchronized Articulated Windshield Wipers (anchored cleanly to lower cowl, never cross!)
  const wiperPivots: THREE.Group[] = [];
  [-0.52, 0.42].forEach((wz) => {
    const pivot = new THREE.Group();
    pivot.position.set(2.43, 0.87, wz);
    pivot.rotation.order = 'YXZ';
    pivot.rotation.y = Math.PI / 2; // local +X -> world -Z, local +Y -> up along glass
    pivot.rotation.x = -0.19;       // hugs sloped windshield glass plane
    pivot.rotation.z = 1.38;        // parked neatly flat along lower cowl

    // Rubber cowl pivot cap seated firmly on windshield base
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.03, 0.036, 12), matteBlackMat);
    cap.rotation.x = Math.PI / 2;
    cap.position.set(0, 0, 0.012);
    pivot.add(cap);

    // Continuous lower arm shaft extending straight upward from pivot hub
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.34, 0.012), matteBlackMat);
    arm.position.set(0, 0.17, 0.02);
    pivot.add(arm);

    // Metallic connector knuckle joining arm tip to wiper blade center
    const knuckle = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.034, 0.02), brushedSteelMat);
    knuckle.position.set(0, 0.34, 0.022);
    pivot.add(knuckle);

    // Collinear flat squeegee rubber blade centered on the knuckle (realistic automotive profile)
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.46, 0.014), matteBlackMat);
    blade.position.set(0, 0.34, 0.027);
    pivot.add(blade);

    const spoiler = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.44, 0.008), dashPlasticMat);
    spoiler.position.set(0.006, 0.34, 0.034);
    pivot.add(spoiler);

    vanGroup.add(pivot);
    wiperPivots.push(pivot);
  });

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
  // Decorative brass finials on curtain rod ends
  [-1, 1].forEach((s) => {
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 12), brassMat);
    finial.position.set(s * (winW / 2 + 0.22), winH / 2 + 0.1, 0.12);
    windowGroup.add(finial);
  });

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

  // Helper: softly rounded cushion geometry via ExtrudeGeometry bevel
  const makeCushionGeo = (w: number, h: number, d: number, r = 0.045) => {
    const s = new THREE.Shape();
    const hw = w / 2 - r;
    const hh = h / 2 - r;
    s.moveTo(-hw, -hh - r);
    s.lineTo(hw, -hh - r);
    s.quadraticCurveTo(hw + r, -hh - r, hw + r, -hh);
    s.lineTo(hw + r, hh);
    s.quadraticCurveTo(hw + r, hh + r, hw, hh + r);
    s.lineTo(-hw, hh + r);
    s.quadraticCurveTo(-hw - r, hh + r, -hw - r, hh);
    s.lineTo(-hw - r, -hh);
    s.quadraticCurveTo(-hw - r, -hh - r, -hw, -hh - r);
    const geo = new THREE.ExtrudeGeometry(s, {
      depth: d,
      bevelEnabled: true,
      bevelThickness: 0.028,
      bevelSize: 0.026,
      bevelSegments: 3,
      curveSegments: 6,
    });
    geo.center();
    return geo;
  };
  const seatCushGeo = makeCushionGeo(0.68, 0.66, 0.09, 0.04);
  seatCushGeo.rotateX(-Math.PI / 2);
  const backCushGeo = makeCushionGeo(0.67, 0.39, 0.11, 0.042);

  // 3 tufted boucle seat cushions with rounded corners & stitched piping seams
  [-0.73, 0, 0.73].forEach((x) => {
    const seatCush = new THREE.Mesh(seatCushGeo, fabricMat);
    seatCush.position.set(x, 0.405, 0.02);
    seatCush.castShadow = true;
    seatCush.receiveShadow = true;
    sofaGroup.add(seatCush);

    // Front cushion piping seam cord
    const frontPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.66, 8), seamCordMat);
    frontPipe.rotation.z = Math.PI / 2;
    frontPipe.position.set(x, 0.468, 0.365);
    sofaGroup.add(frontPipe);

    const backCush = new THREE.Mesh(backCushGeo, fabricMat);
    backCush.position.set(x, 0.65, -0.26);
    backCush.rotation.x = -0.14;
    backCush.castShadow = true;
    sofaGroup.add(backCush);

    // Tufted button indentations on backrest
    [-0.16, 0.16].forEach((bx) => {
      const tuft = new THREE.Mesh(new THREE.SphereGeometry(0.015, 8, 8), seamCordMat);
      tuft.scale.set(1, 1, 0.55);
      tuft.position.set(x + bx, 0.66, -0.185);
      sofaGroup.add(tuft);
    });
  });

  // Sculpted plush square throw pillows in warm terracotta, sage, cream & ochre
  const pillowColors = [0xb55d38, 0x6f8b6b, 0xe4d4be, 0xc08244];
  const pillowPositions: Array<[number, number, number, number]> = [
    [-0.92, 0.6, -0.13, 0.25],
    [-0.58, 0.57, -0.15, -0.2],
    [0.54, 0.57, -0.15, 0.18],
    [0.92, 0.6, -0.13, -0.26],
  ];
  const pillowGeo = makeCushionGeo(0.29, 0.28, 0.075, 0.065);
  pillowPositions.forEach(([x, y, z, ry], i) => {
    const pMat = new THREE.MeshPhysicalMaterial({
      color: pillowColors[i],
      bumpMap: tex.fabricBump,
      bumpScale: 0.008,
      roughness: 0.94,
      sheen: 0.45,
      sheenRoughness: 0.72,
      sheenColor: new THREE.Color(0xfff1dc),
    });
    const pillow = new THREE.Mesh(pillowGeo, pMat);
    pillow.position.set(x, y, z);
    pillow.rotation.set(-0.24, ry, 0.09 * (i % 2 === 0 ? 1 : -1));
    sofaGroup.add(pillow);
  });

  // Softly draped knitted throw blanket over corner with curved fold
  const blanketMat = new THREE.MeshPhysicalMaterial({
    color: 0x9b5435,
    map: tex.fabricMap,
    bumpMap: tex.fabricBump,
    bumpScale: 0.015,
    roughness: 0.96,
    sheen: 0.5,
    sheenRoughness: 0.8,
  });
  const blanketCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.88, 0.482, -0.14),
    new THREE.Vector3(-0.88, 0.486, 0.16),
    new THREE.Vector3(-0.88, 0.478, 0.35),
    new THREE.Vector3(-0.88, 0.41, 0.39),
    new THREE.Vector3(-0.88, 0.25, 0.392),
  ]);
  const blanketShape = new THREE.BoxGeometry(0.42, 0.028, 0.56);
  const blanketTop = new THREE.Mesh(blanketShape, blanketMat);
  blanketTop.position.set(-0.88, 0.484, 0.08);
  blanketTop.rotation.y = 0.07;
  sofaGroup.add(blanketTop);
  const blanketFold = new THREE.Mesh(
    new THREE.TubeGeometry(blanketCurve, 14, 0.018, 6, false),
    blanketMat,
  );
  blanketFold.scale.set(11.5, 1, 1);
  blanketFold.position.x = -0.88 + 0.88 * 11.5;
  sofaGroup.add(blanketFold);

  // Sofa invisible click proxy
  const sofaHit = new THREE.Mesh(
    new THREE.BoxGeometry(2.3, 0.85, 0.78),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  sofaHit.position.set(0, 0.45, 0.02);
  registerInteractable(sofaHit, 'sofa', 'Sofa · Click to sit / stand');
  sofaGroup.add(sofaHit);

  // --- ERGONOMIC CONTOURED CAPTAIN SEATS (tapered bucket profile, bolsters, headrest & rear trim shell) ---
  function makeTaperedSeatBackGeo(bottomW: number, topW: number, height: number, depth: number) {
    const s = new THREE.Shape();
    const bw = bottomW / 2;
    const tw = topW / 2;
    const h = height / 2;
    s.moveTo(-bw * 0.82, -h);
    s.quadraticCurveTo(0, -h - 0.025, bw * 0.82, -h);
    s.quadraticCurveTo(bw, -h + 0.03, bw, -h + 0.14);
    // Gentle ergonomic waist pinch & shoulder sweep
    s.bezierCurveTo(bw * 1.03, -h * 0.15, tw * 1.08, h * 0.55, tw, h - 0.06);
    s.quadraticCurveTo(tw * 0.72, h + 0.02, 0, h + 0.03);
    s.quadraticCurveTo(-tw * 0.72, h + 0.02, -tw, h - 0.06);
    s.bezierCurveTo(-tw * 1.08, h * 0.55, -bw * 1.03, -h * 0.15, -bw, -h + 0.14);
    s.quadraticCurveTo(-bw, -h + 0.03, -bw * 0.82, -h);
    const geo = new THREE.ExtrudeGeometry(s, {
      depth,
      bevelEnabled: true,
      bevelThickness: 0.028,
      bevelSize: 0.022,
      bevelSegments: 3,
      curveSegments: 10,
    });
    geo.center();
    return geo;
  }

  const capSeatCushGeo = makeCushionGeo(0.45, 0.44, 0.075, 0.05);
  capSeatCushGeo.rotateX(-Math.PI / 2);
  const capBackLowGeo = makeTaperedSeatBackGeo(0.44, 0.34, 0.48, 0.075);
  const capBackHighGeo = makeTaperedSeatBackGeo(0.44, 0.34, 0.54, 0.075);
  const capLumbarGeo = makeCushionGeo(0.32, 0.14, 0.032, 0.045);
  const capBolsterGeo = makeCushionGeo(0.085, 0.36, 0.07, 0.035);
  const capThighGeo = makeCushionGeo(0.085, 0.39, 0.06, 0.035);
  capThighGeo.rotateX(-Math.PI / 2);
  const capHeadrestGeo = makeCushionGeo(0.24, 0.14, 0.062, 0.05);
  const capArmPadGeo = makeCushionGeo(0.058, 0.29, 0.032, 0.024);
  capArmPadGeo.rotateX(-Math.PI / 2);
  const capShellGeo = makeTaperedSeatBackGeo(0.38, 0.29, 0.41, 0.018);

  function buildCaptainSeat(x: number, z: number, rotY: number, lowHeadrest: boolean) {
    const seat = new THREE.Group();
    seat.position.set(x, 0, z);
    seat.rotation.y = rotY;

    // Swivel pedestal & mounting collar
    const floorFlange = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.025, 16), dashPlasticMat);
    floorFlange.position.y = 0.012;
    seat.add(floorFlange);
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.35, 14), matteBlackMat);
    ped.position.y = 0.19;
    seat.add(ped);
    const swivelCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.11, 0.04, 14), brushedSteelMat);
    swivelCollar.position.y = 0.34;
    seat.add(swivelCollar);

    // Sculpted seat base cushion + angled thigh side bolsters
    const base = new THREE.Mesh(capSeatCushGeo, leatherMat);
    base.position.set(0, 0.4, 0.02);
    base.castShadow = true;
    seat.add(base);
    [-0.205, 0.205].forEach((bx, idx) => {
      const thigh = new THREE.Mesh(capThighGeo, leatherMat);
      thigh.position.set(bx, 0.435, 0.015);
      thigh.rotation.z = idx === 0 ? -0.34 : 0.34;
      seat.add(thigh);
    });

    // Contoured reclining backrest assembly
    const backGroup = new THREE.Group();
    backGroup.position.set(0, 0.44, -0.17);
    backGroup.rotation.x = -0.15;
    seat.add(backGroup);

    const backH = lowHeadrest ? 0.48 : 0.54;
    const back = new THREE.Mesh(lowHeadrest ? capBackLowGeo : capBackHighGeo, leatherMat);
    back.position.set(0, backH / 2 + 0.01, 0);
    back.castShadow = true;
    registerOccluder(back);
    backGroup.add(back);

    // Ergonomic lumbar bolster pad facing occupant (+Z)
    const lumbar = new THREE.Mesh(capLumbarGeo, leatherMat);
    lumbar.position.set(0, 0.15, 0.046);
    backGroup.add(lumbar);

    // Sculpted torso side bolsters cradling occupant
    [-0.195, 0.195].forEach((bx, idx) => {
      const bolster = new THREE.Mesh(capBolsterGeo, leatherMat);
      bolster.position.set(bx, backH * 0.46, 0.036);
      bolster.rotation.y = idx === 0 ? 0.38 : -0.38;
      bolster.rotation.z = idx === 0 ? 0.06 : -0.06;
      backGroup.add(bolster);
    });

    // Rear molded automotive hard-shell backing + subtle map pocket lip (facing cabin interior!)
    const rearShell = new THREE.Mesh(capShellGeo, dashPlasticMat);
    rearShell.position.set(0, backH * 0.46, -0.056);
    backGroup.add(rearShell);
    const pocketBar = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.018, 0.022), brushedSteelMat);
    pocketBar.position.set(0, backH * 0.34, -0.088);
    backGroup.add(pocketBar);

    // Subtle leather stitch trim piping along both upper shoulders
    [-0.11, 0.11].forEach((px) => {
      const stitch = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, backH * 0.72, 6), seamCordMat);
      stitch.position.set(px, backH * 0.5, 0.058);
      backGroup.add(stitch);
    });

    // Twin chrome headrest mounting rods + collar bezels + sculpted curved headrest
    const hrLocalY = backH + (lowHeadrest ? 0.085 : 0.11);
    [-0.065, 0.065].forEach((hx) => {
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.018, 10), matteBlackMat);
      collar.position.set(hx, backH + 0.032, -0.004);
      backGroup.add(collar);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.12, 10), chromeMat);
      post.position.set(hx, hrLocalY - 0.05, -0.004);
      backGroup.add(post);
    });
    const headRest = new THREE.Mesh(capHeadrestGeo, leatherMat);
    headRest.position.set(0, hrLocalY + 0.02, 0.018);
    headRest.rotation.x = 0.18; // gentle forward ergonomic tilt
    registerOccluder(headRest);
    backGroup.add(headRest);

    // Rounded padded armrests with chrome pivot caps
    [-1, 1].forEach((s) => {
      const armPad = new THREE.Mesh(capArmPadGeo, leatherMat);
      armPad.position.set(s * 0.275, 0.61, 0.02);
      seat.add(armPad);
      const armCap = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.028, 12), chromeMat);
      armCap.rotation.z = Math.PI / 2;
      armCap.position.set(s * 0.258, 0.608, -0.1);
      seat.add(armCap);
    });

    const hit = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 1.15, 0.56),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hit.position.y = 0.58;
    registerInteractable(hit, 'passengerSeat', 'Passenger Seat · Click to sit');
    seat.add(hit);
    vanGroup.add(seat);
  }
  // Both front captain seats face forward (+X) toward the windshield & highway
  buildCaptainSeat(1.52, -0.34, Math.PI * 0.5, true);
  buildCaptainSeat(1.52, 0.68, Math.PI * 0.5, false);

  // --- WALNUT WOOD TABLE + INTERACTIVE DECOR ---
  const tableGroup = new THREE.Group();
  tableGroup.position.set(0.0, 0, -0.02);
  vanGroup.add(tableGroup);

  const tableBasePlate = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.03, 18), brushedSteelMat);
  tableBasePlate.position.y = 0.03;
  tableGroup.add(tableBasePlate);
  const tablePost = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.64, 14), brushedSteelMat);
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
  // Subtle brass edge inlay framing table perimeter
  const edgeF = new THREE.Mesh(new THREE.BoxGeometry(0.99, 0.012, 0.008), brassMat);
  edgeF.position.set(0, 0.68, 0.26);
  tableGroup.add(edgeF);
  const edgeB = edgeF.clone();
  edgeB.position.z = -0.26;
  tableGroup.add(edgeB);

  // Ceramic Coffee Mug + dark coffee meniscus + brass coaster
  const coaster = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.008, 16), brassMat);
  coaster.position.set(-0.24, 0.708, 0.06);
  tableGroup.add(coaster);
  const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.034, 0.088, 16), ceramicMat);
  mug.position.set(-0.24, 0.752, 0.06);
  mug.castShadow = true;
  tableGroup.add(mug);
  const coffeeDisc = new THREE.Mesh(new THREE.CircleGeometry(0.033, 14), coffeeLiquidMat);
  coffeeDisc.rotation.x = -Math.PI / 2;
  coffeeDisc.position.set(-0.24, 0.793, 0.06);
  tableGroup.add(coffeeDisc);
  const mugHandle = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.006, 8, 12, Math.PI * 1.4), ceramicMat);
  mugHandle.position.set(-0.2, 0.752, 0.06);
  mugHandle.rotation.z = -Math.PI * 0.7;
  tableGroup.add(mugHandle);

  // Vintage Brass Lantern / Candle with wire cage bars
  const lanternGroup = new THREE.Group();
  lanternGroup.position.set(0.05, 0.704, -0.02);
  const lanternBase = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.066, 0.026, 14), brassMat);
  lanternBase.position.y = 0.013;
  lanternGroup.add(lanternBase);
  const lanternGlass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.048, 0.048, 0.125, 14),
    new THREE.MeshStandardMaterial({ color: 0xfff5e0, transparent: true, opacity: 0.35, roughness: 0.1, depthWrite: false }),
  );
  lanternGlass.position.y = 0.088;
  lanternGroup.add(lanternGlass);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.14, 6), brassMat);
    bar.position.set(Math.cos(a) * 0.052, 0.088, Math.sin(a) * 0.052);
    lanternGroup.add(bar);
  }
  const candleFlameMat = new THREE.MeshBasicMaterial({ color: 0xffc668 });
  const candleFlame = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 10), candleFlameMat);
  candleFlame.scale.set(0.8, 1.4, 0.8);
  candleFlame.position.y = 0.078;
  lanternGroup.add(candleFlame);
  const lanternCap = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.06, 0.032, 14), brassMat);
  lanternCap.position.y = 0.165;
  lanternGroup.add(lanternCap);
  const lanternLight = new THREE.PointLight(0xffa94d, 1.35, 3.0, 1.65);
  lanternLight.position.y = 0.11;
  lanternGroup.add(lanternLight);
  tableGroup.add(lanternGroup);

  // Stacked hardcover books with visible cream page blocks
  const book1 = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.028, 0.13), new THREE.MeshStandardMaterial({ color: 0x4b5e4c, roughness: 0.82 }));
  book1.position.set(0.29, 0.718, -0.06);
  book1.rotation.y = 0.18;
  tableGroup.add(book1);
  const book1Pages = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.021, 0.122), pageMat);
  book1Pages.position.set(0.293, 0.718, -0.056);
  book1Pages.rotation.y = 0.18;
  tableGroup.add(book1Pages);
  const book2 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.022, 0.115), new THREE.MeshStandardMaterial({ color: 0xa25d3b, roughness: 0.82 }));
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

  // Small books & brass clock accent on upper shelf
  const sBook1 = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.04), new THREE.MeshStandardMaterial({ color: 0x6f513d, roughness: 0.85 }));
  sBook1.position.set(-1.98, 1.69, -0.15);
  vanGroup.add(sBook1);
  const sBook2 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.19, 0.036), new THREE.MeshStandardMaterial({ color: 0x4d6150, roughness: 0.85 }));
  sBook2.position.set(-1.98, 1.675, -0.2);
  sBook2.rotation.x = 0.12;
  vanGroup.add(sBook2);
  const shelfVase = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.048, 0.14, 12), ceramicMat);
  shelfVase.position.set(-1.96, 1.648, -0.5);
  vanGroup.add(shelfVase);

  // Brass rear wall reading sconce
  const sconceMount = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.024, 14), brassMat);
  sconceMount.rotation.z = Math.PI / 2;
  sconceMount.position.set(-2.09, 1.48, -0.68);
  vanGroup.add(sconceMount);
  const sconceGlobe = new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 12), lampGlowMat);
  sconceGlobe.position.set(-2.0, 1.48, -0.68);
  vanGroup.add(sconceGlobe);

  // Woven storage basket beside TV console
  const basket = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.13, 0.26, 14),
    new THREE.MeshStandardMaterial({ color: 0x8f6b47, roughness: 0.96 }),
  );
  basket.position.set(-1.32, 0.13, 0.96);
  vanGroup.add(basket);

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

  // --- OUTDOOR REALISTIC WORLDS (5 biomes + sky dome + rain + storm lightning) ---
  const outdoorWorld = buildOutdoorWorlds(tex, maxAnisotropy, isSoftwareGl);
  scene.add(outdoorWorld.root);

  // Dynamic state holders
  let curEnv: EnvironmentPreset = 'mountain';
  let curTime: TimeOfDay = 'night';
  let curRainPreset: RainPreset = 'medium';
  let curWindow: WindowState = { fogLevel: 0.52, rainIntensity: 0.58, curtainOpen: 0.85, wipeSeed: 1, clearedPatches: [] };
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
  let baseKeyInt = TIME_PALETTES.night.keyInt;
  let baseHemiInt = TIME_PALETTES.night.hemiInt;
  let thunderHandler: ((delayMs: number) => void) | null = null;

  function setThunderHandler(cb: ((delayMs: number) => void) | null) {
    thunderHandler = cb;
  }

  function updateState(params: {
    timeOfDay: TimeOfDay;
    environmentPreset: EnvironmentPreset;
    rainPreset: RainPreset;
    lamp: LampState;
    radio: RadioState;
    window: WindowState;
    table: TableState;
    tv: TVState;
    screenVideoEl?: HTMLVideoElement | null;
    mediaImageEl?: HTMLImageElement | null;
  }) {
    curEnv = params.environmentPreset;
    curTime = params.timeOfDay;
    curRainPreset = params.rainPreset;
    curLamp = params.lamp;
    curRadio = params.radio;
    curWindow = params.window;
    curTable = params.table;
    curTv = params.tv;

    outdoorWorld.applyEnvironment(curEnv, curTime, curWindow.rainIntensity, curRainPreset);
    const framePal = outdoorWorld.updateFrame(0, 0).skyPalette;
    (scene.background as THREE.Color).setHex(framePal.fog);
    (scene.fog as THREE.FogExp2).color.setHex(framePal.fog);
    (scene.fog as THREE.FogExp2).density = framePal.baseFogDensity;
    hemiLight.color.setHex(framePal.hemiSky);
    hemiLight.groundColor.setHex(framePal.hemiGround);
    baseHemiInt = framePal.hemiInt;
    hemiLight.intensity = baseHemiInt;
    outdoorKey.color.setHex(framePal.keyColor);
    baseKeyInt = framePal.keyInt;
    outdoorKey.intensity = baseKeyInt;

    // Cooler rainy moonlight bounce entering window vs warm cozy cabin interior
    windowBounce.color.setHex(curTime === 'day' ? 0xc6dcf0 : curTime === 'evening' ? 0xc89a8e : 0x6f99ca);
    windowBounce.intensity = (curTime === 'day' ? 1.05 : curTime === 'evening' ? 0.85 : 0.72) * (0.72 + curWindow.rainIntensity * 0.25);

    // Warmth tint on pendant light
    const warmColor = new THREE.Color(0xfff0dd).lerp(new THREE.Color(0xff9d4a), curLamp.warmth);
    pendantLight.color.copy(warmColor);
    const rainWarmBoost = 1 + curWindow.rainIntensity * 0.12;
    pendantLight.intensity = curLamp.isOn ? 2.45 * curLamp.intensity * rainWarmBoost : 0.1;
    sconceLight.intensity = curLamp.isOn ? 1.05 * curLamp.intensity * rainWarmBoost : 0.08;
    lampGlowMat.emissiveIntensity = curLamp.isOn ? 1.9 * curLamp.intensity : 0.08;
    fairyGlowMat.color.setHex(curLamp.isOn ? 0xffd08a : 0x5c4a38);

    // Table lantern & steam
    candleFlame.visible = curTable.lanternOn;
    lanternLight.intensity = curTable.lanternOn ? 1.35 : 0;
    steamGroup.visible = curTable.mugSteam;

    // Curtain open position
    curtainLeft.position.x = -winW / 2 - 0.14 + (1 - curWindow.curtainOpen) * 0.55;
    curtainRight.position.x = winW / 2 + 0.14 - (1 - curWindow.curtainOpen) * 0.55;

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

    // Immediate glass update when fog/wipe/rain changes
    const rCfg = getRainPresetConfig(curRainPreset);
    glassPainter.update(0.016, curWindow.fogLevel, curWindow.rainIntensity, curWindow.clearedPatches, rCfg.windStrength);
  }

  function setQuality(q: QualityPreset) {
    activeQuality = q;
    outdoorWorld.setQuality(q);
    if (!isSoftwareGl) {
      outdoorKey.castShadow = q !== 'low';
      const nextSize = q === 'high' ? 2048 : 1024;
      if (outdoorKey.shadow.mapSize.width !== nextSize) {
        outdoorKey.shadow.mapSize.width = nextSize;
        outdoorKey.shadow.mapSize.height = nextSize;
        outdoorKey.shadow.map?.dispose();
        outdoorKey.shadow.map = null;
      }
    }
  }

  let wiperPhase = 0;

  function updateFrame(dt: number, elapsed: number, travel?: TravelState | null) {
    const outRes = outdoorWorld.updateFrame(dt, elapsed, travel);
    const pal = outRes.skyPalette;
    (scene.background as THREE.Color).setHex(pal.fog);
    (scene.fog as THREE.FogExp2).color.setHex(pal.fog);
    (scene.fog as THREE.FogExp2).density = outRes.effectiveFogDensity;
    baseHemiInt = pal.hemiInt;
    baseKeyInt = pal.keyInt;
    hemiLight.color.setHex(pal.hemiSky);
    hemiLight.groundColor.setHex(pal.hemiGround);
    outdoorKey.color.setHex(pal.keyColor);

    // Smooth storm lightning exterior illumination boost + delayed thunder sound
    if (outRes.lightningBoost > 0.01) {
      outdoorKey.intensity = baseKeyInt + outRes.lightningBoost * 2.2;
      hemiLight.intensity = baseHemiInt + outRes.lightningBoost * 0.95;
      windowBounce.intensity = 0.9 + outRes.lightningBoost * 1.4;
    } else {
      outdoorKey.intensity = baseKeyInt;
      hemiLight.intensity = baseHemiInt;
    }
    if (outRes.thunderDelayMs !== null && thunderHandler) {
      thunderHandler(outRes.thunderDelayMs);
    }

    // Animated dual parallel windshield wipers sweeping cleanly without crossing
    const rainAmt = curWindow.rainIntensity;
    if (rainAmt > 0.06) {
      const travelBoost = travel && travel.speedMps > 0.5 ? 1 + (travel.speedMps / 16.2) * 0.45 : 1;
      const wiperRate = (1.35 + rainAmt * 2.35) * travelBoost;
      wiperPhase += dt * wiperRate;
      const angle = 1.38 - (Math.sin(wiperPhase) * 0.5 + 0.5) * 1.14; // parks flat at 1.38 -> sweeps up to 0.24
      for (const wp of wiperPivots) {
        wp.rotation.z = angle;
      }
    } else {
      // Gently park both wipers neatly flat along the lower cowl edge
      for (const wp of wiperPivots) {
        wp.rotation.z += (1.38 - wp.rotation.z) * Math.min(1, dt * 6);
      }
    }

    // Subtle candle flicker
    if (curTable.lanternOn) {
      lanternLight.intensity = 1.25 + Math.sin(elapsed * 9.5) * 0.14 + Math.cos(elapsed * 15.2) * 0.08;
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
    const glassInterval = isSoftwareGl ? 0.35 : activeQuality === 'low' ? 0.18 : activeQuality === 'medium' ? 0.09 : 0.05;
    if (elapsed - lastGlassPaint > glassInterval) {
      lastGlassPaint = elapsed;
      const rCfg = getRainPresetConfig(curRainPreset);
      glassPainter.update(glassInterval, curWindow.fogLevel, curWindow.rainIntensity, curWindow.clearedPatches, rCfg.windStrength);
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
    outdoorWorld.dispose();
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
    setThunderHandler,
    updateState,
    updateFrame,
    getTvScreenProjection,
    dispose,
  };
}
