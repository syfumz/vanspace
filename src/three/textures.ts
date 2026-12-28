import * as THREE from 'three';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

export interface ProceduralTextureSet {
  floorMap: THREE.CanvasTexture;
  floorBump: THREE.CanvasTexture;
  walnutMap: THREE.CanvasTexture;
  walnutBump: THREE.CanvasTexture;
  slatMap: THREE.CanvasTexture;
  slatBump: THREE.CanvasTexture;
  fabricMap: THREE.CanvasTexture;
  fabricBump: THREE.CanvasTexture;
  rugMap: THREE.CanvasTexture;
  rugBump: THREE.CanvasTexture;
  linenMap: THREE.CanvasTexture;
  speakerMap: THREE.CanvasTexture;
  asphaltMap: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  asphaltRough: THREE.CanvasTexture;
  grassMap: THREE.CanvasTexture;
  grassBump: THREE.CanvasTexture;
  gravelMap: THREE.CanvasTexture;
  barkMap: THREE.CanvasTexture;
  barkBump: THREE.CanvasTexture;
  sidingMap: THREE.CanvasTexture;
  cityFacadeMap: THREE.CanvasTexture;
  cityFacadeEmissive: THREE.CanvasTexture;
  highwayRoadMap: THREE.CanvasTexture;
  headlinerMap: THREE.CanvasTexture;
  dashClusterMap: THREE.CanvasTexture;
  infotainmentMap: THREE.CanvasTexture;
  mistTex: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  rockCliffMap: THREE.CanvasTexture;
  rockCliffBump: THREE.CanvasTexture;
  waterFlowMap: THREE.CanvasTexture;
  sidewalkMap: THREE.CanvasTexture;
  stuccoMap: THREE.CanvasTexture;
  paddyMap: THREE.CanvasTexture;
  plantationGroundMap: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  // 1. Oak Wood Plank Floor (richer plank tone variation + knots + micro grain)
  const [floorC, fCtx] = makeCanvas(512, 512);
  const [floorB, fbCtx] = makeCanvas(512, 512);
  const planks = 6;
  const plankH = 512 / planks;
  for (let i = 0; i < planks; i++) {
    const y = i * plankH;
    const tone = 116 + ((i * 37) % 30) - 15;
    fCtx.fillStyle = `rgb(${tone + 26}, ${tone - 5}, ${tone - 34})`;
    fCtx.fillRect(0, y, 512, plankH);
    fbCtx.fillStyle = '#929292';
    fbCtx.fillRect(0, y, 512, plankH);

    // Subtle knot
    const kx = ((i * 157 + 70) % 400) + 50;
    const ky = y + plankH * 0.48 + ((i % 2 === 0 ? 1 : -1) * 8);
    const kGrad = fCtx.createRadialGradient(kx, ky, 2, kx, ky, 14);
    kGrad.addColorStop(0, 'rgba(38, 22, 10, 0.52)');
    kGrad.addColorStop(1, 'rgba(38, 22, 10, 0)');
    fCtx.fillStyle = kGrad;
    fCtx.beginPath();
    fCtx.ellipse(kx, ky, 18, 8, 0.1, 0, Math.PI * 2);
    fCtx.fill();

    // Organic wood grain lines
    for (let g = 0; g < 44; g++) {
      const gy = y + (g / 44) * plankH;
      const alpha = 0.08 + Math.sin(g * 1.9 + i) * 0.05;
      fCtx.strokeStyle = g % 4 === 0 ? `rgba(180, 134, 92, ${alpha * 0.55})` : `rgba(42, 24, 12, ${alpha})`;
      fCtx.lineWidth = 1 + (g % 2);
      fCtx.beginPath();
      fCtx.moveTo(0, gy);
      fCtx.bezierCurveTo(170, gy + Math.sin(i + g) * 3.5, 340, gy - Math.cos(i + g) * 3.5, 512, gy);
      fCtx.stroke();

      fbCtx.strokeStyle = `rgba(215, 215, 215, ${alpha})`;
      fbCtx.beginPath();
      fbCtx.moveTo(0, gy);
      fbCtx.lineTo(512, gy);
      fbCtx.stroke();
    }

    // Beveled plank seam
    fCtx.fillStyle = 'rgba(22, 12, 6, 0.8)';
    fCtx.fillRect(0, y, 512, 3);
    fCtx.fillStyle = 'rgba(255, 220, 180, 0.09)';
    fCtx.fillRect(0, y + 3, 512, 2);
    fbCtx.fillStyle = '#181818';
    fbCtx.fillRect(0, y, 512, 4);

    // Staggered vertical butt joint
    const jx = ((i * 197 + 90) % 440) + 30;
    fCtx.fillStyle = 'rgba(22, 12, 6, 0.72)';
    fCtx.fillRect(jx, y, 2, plankH);
    fbCtx.fillRect(jx, y, 3, plankH);
  }
  const floorMap = finalizeTexture(floorC, true, 2, 2, maxAnisotropy);
  const floorBump = finalizeTexture(floorB, false, 2, 2, maxAnisotropy);

  // 2. Rich Walnut Wood (Table, Cabinets, Shelf, Radio)
  const [walC, wCtx] = makeCanvas(512, 512);
  const [walB, wbCtx] = makeCanvas(512, 512);
  wCtx.fillStyle = '#6c472e';
  wCtx.fillRect(0, 0, 512, 512);
  wbCtx.fillStyle = '#888888';
  wbCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 165; i++) {
    const y = (i / 165) * 512;
    const wave = Math.sin(i * 0.24) * 16 + Math.cos(i * 0.09) * 8;
    const dark = i % 7 === 0 ? 0.3 : 0.12;
    wCtx.strokeStyle = i % 3 === 0 ? `rgba(38, 22, 10, ${dark})` : `rgba(160, 112, 72, ${dark * 0.85})`;
    wCtx.lineWidth = 1.4 + (i % 3);
    wCtx.beginPath();
    wCtx.moveTo(0, y);
    wCtx.bezierCurveTo(160, y + wave, 340, y - wave, 512, y);
    wCtx.stroke();

    wbCtx.strokeStyle = i % 2 === 0 ? 'rgba(56,56,56,0.24)' : 'rgba(188,188,188,0.2)';
    wbCtx.beginPath();
    wbCtx.moveTo(0, y);
    wbCtx.bezierCurveTo(160, y + wave, 340, y - wave, 512, y);
    wbCtx.stroke();
  }
  const walnutMap = finalizeTexture(walC, true, 1, 1, maxAnisotropy);
  const walnutBump = finalizeTexture(walB, false, 1, 1, maxAnisotropy);

  // 3. Acoustic Wood Slat Wall Paneling
  const [slatC, sCtx] = makeCanvas(512, 512);
  const [slatB, sbCtx] = makeCanvas(512, 512);
  sCtx.fillStyle = '#1b1613';
  sCtx.fillRect(0, 0, 512, 512);
  sbCtx.fillStyle = '#141414';
  sbCtx.fillRect(0, 0, 512, 512);
  const slats = 16;
  const pitch = 512 / slats;
  for (let i = 0; i < slats; i++) {
    const x = i * pitch + 4;
    const w = pitch - 10;
    const tint = 136 + ((i * 19) % 26) - 13;
    sCtx.fillStyle = `rgb(${tint + 24}, ${tint - 10}, ${tint - 40})`;
    sCtx.fillRect(x, 0, w, 512);
    // Fine vertical wood fiber
    for (let f = 0; f < 5; f++) {
      sCtx.fillStyle = 'rgba(42, 24, 12, 0.14)';
      sCtx.fillRect(x + (f * w) / 5 + 1, 0, 1, 512);
    }
    sCtx.fillStyle = 'rgba(255, 226, 190, 0.16)';
    sCtx.fillRect(x, 0, 2, 512);
    sCtx.fillStyle = 'rgba(22, 12, 6, 0.32)';
    sCtx.fillRect(x + w - 2, 0, 2, 512);

    sbCtx.fillStyle = '#e6e6e6';
    sbCtx.fillRect(x, 0, w, 512);
  }
  const slatMap = finalizeTexture(slatC, true, 2, 1, maxAnisotropy);
  const slatBump = finalizeTexture(slatB, false, 2, 1, maxAnisotropy);

  // 4. Boucle Woven Sofa Fabric with stitched tuft seams
  const [fabC, faCtx] = makeCanvas(512, 512);
  const [fabB, fabCtx] = makeCanvas(512, 512);
  faCtx.fillStyle = '#c8b8a4';
  faCtx.fillRect(0, 0, 512, 512);
  fabCtx.fillStyle = '#848484';
  fabCtx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 4) {
    for (let x = 0; x < 512; x += 4) {
      const n = Math.sin(x * 0.65 + y * 1.05) * Math.cos(x * 0.38 - y * 0.85);
      const bright = Math.round(n * 18);
      faCtx.fillStyle = `rgb(${198 + bright}, ${181 + bright}, ${160 + bright})`;
      faCtx.fillRect(x, y, 3, 3);
      fabCtx.fillStyle = n > 0 ? '#c4c4c4' : '#525252';
      fabCtx.fillRect(x, y, 3, 3);
    }
  }
  // Subtle quilted diamond seam lines
  faCtx.strokeStyle = 'rgba(72, 58, 44, 0.16)';
  faCtx.lineWidth = 2;
  fabCtx.strokeStyle = 'rgba(40, 40, 40, 0.48)';
  fabCtx.lineWidth = 3;
  for (let i = -512; i < 1024; i += 128) {
    faCtx.beginPath();
    faCtx.moveTo(i, 0);
    faCtx.lineTo(i + 512, 512);
    faCtx.stroke();
    faCtx.beginPath();
    faCtx.moveTo(i + 512, 0);
    faCtx.lineTo(i, 512);
    faCtx.stroke();

    fabCtx.beginPath();
    fabCtx.moveTo(i, 0);
    fabCtx.lineTo(i + 512, 512);
    fabCtx.stroke();
    fabCtx.beginPath();
    fabCtx.moveTo(i + 512, 0);
    fabCtx.lineTo(i, 512);
    fabCtx.stroke();
  }
  const fabricMap = finalizeTexture(fabC, true, 2, 2, maxAnisotropy);
  const fabricBump = finalizeTexture(fabB, false, 2, 2, maxAnisotropy);

  // 5. Warm Bohemian Patterned Rug
  const [rugC, rCtx] = makeCanvas(512, 512);
  const [rugB, rbCtx] = makeCanvas(512, 512);
  rCtx.fillStyle = '#8b4d38';
  rCtx.fillRect(0, 0, 512, 512);
  rCtx.strokeStyle = '#e5d6c3';
  rCtx.lineWidth = 14;
  rCtx.strokeRect(24, 24, 464, 464);
  rCtx.strokeStyle = '#2d241f';
  rCtx.lineWidth = 6;
  rCtx.strokeRect(48, 48, 416, 416);

  rCtx.fillStyle = '#d8c5ae';
  rCtx.beginPath();
  rCtx.moveTo(256, 98);
  rCtx.lineTo(396, 256);
  rCtx.lineTo(256, 414);
  rCtx.lineTo(116, 256);
  rCtx.closePath();
  rCtx.fill();

  rCtx.fillStyle = '#332924';
  rCtx.beginPath();
  rCtx.moveTo(256, 152);
  rCtx.lineTo(344, 256);
  rCtx.lineTo(256, 360);
  rCtx.lineTo(168, 256);
  rCtx.closePath();
  rCtx.fill();

  rCtx.fillStyle = '#c8804a';
  rCtx.beginPath();
  rCtx.moveTo(256, 200);
  rCtx.lineTo(300, 256);
  rCtx.lineTo(256, 312);
  rCtx.lineTo(212, 256);
  rCtx.closePath();
  rCtx.fill();

  for (let i = 64; i < 448; i += 32) {
    rCtx.fillStyle = '#e5d6c3';
    rCtx.fillRect(i, 64, 16, 8);
    rCtx.fillRect(i, 440, 16, 8);
  }
  rbCtx.fillStyle = '#808080';
  rbCtx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 3) {
    rbCtx.fillStyle = y % 6 === 0 ? '#b2b2b2' : '#5f5f5f';
    rbCtx.fillRect(0, y, 512, 1);
  }
  const rugMap = finalizeTexture(rugC, true, 1, 1, maxAnisotropy);
  const rugBump = finalizeTexture(rugB, false, 1, 1, maxAnisotropy);

  // 6. Soft Linen Curtain
  const [linC, lCtx] = makeCanvas(256, 256);
  lCtx.fillStyle = '#d4c8b8';
  lCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 256; i += 4) {
    lCtx.fillStyle = i % 8 === 0 ? 'rgba(128, 110, 92, 0.18)' : 'rgba(255, 250, 244, 0.12)';
    lCtx.fillRect(i, 0, 1, 256);
    lCtx.fillRect(0, i, 256, 1);
  }
  const linenMap = finalizeTexture(linC, true, 2, 2, maxAnisotropy);

  // 7. Speaker Perforated Grille
  const [spkC, spCtx] = makeCanvas(128, 128);
  spCtx.fillStyle = '#1b1817';
  spCtx.fillRect(0, 0, 128, 128);
  spCtx.fillStyle = '#090808';
  for (let y = 4; y < 128; y += 8) {
    for (let x = 4; x < 128; x += 8) {
      spCtx.beginPath();
      spCtx.arc(x, y, 2.1, 0, Math.PI * 2);
      spCtx.fill();
    }
  }
  const speakerMap = finalizeTexture(spkC, true, 2, 2, maxAnisotropy);

  // 8. Wet Asphalt Road with dashed markings & puddle roughness map
  const [aspC, aCtx] = makeCanvas(512, 512);
  const [aspB, abCtx] = makeCanvas(512, 512);
  const [aspR, arCtx] = makeCanvas(512, 512);
  aCtx.fillStyle = '#202329';
  aCtx.fillRect(0, 0, 512, 512);
  abCtx.fillStyle = '#707070';
  abCtx.fillRect(0, 0, 512, 512);
  arCtx.fillStyle = '#b8b8b8'; // slightly rough dry baseline
  arCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 5500; i++) {
    const x = (i * 173) % 512;
    const y = (i * 293 + Math.floor(i / 5) * 19) % 512;
    const c = 26 + (i % 32);
    aCtx.fillStyle = `rgb(${c}, ${c + 2}, ${c + 5})`;
    aCtx.fillRect(x, y, 2, 2);
    abCtx.fillStyle = i % 2 === 0 ? '#b2b2b2' : '#404040';
    abCtx.fillRect(x, y, 2, 2);
  }
  // Smooth glossy puddle patches (dark = low roughness = mirror-like)
  const puddles = [
    [160, 210, 110, 44, 0.14],
    [350, 340, 128, 52, -0.18],
    [90, 410, 82, 34, 0.08],
    [400, 120, 96, 38, 0.22],
  ];
  for (const [px, py, rx, ry, rot] of puddles) {
    aCtx.fillStyle = 'rgba(10, 14, 22, 0.34)';
    aCtx.beginPath();
    aCtx.ellipse(px, py, rx, ry, rot, 0, Math.PI * 2);
    aCtx.fill();

    const pGrad = arCtx.createRadialGradient(px, py, rx * 0.15, px, py, rx);
    pGrad.addColorStop(0, 'rgba(16, 16, 16, 0.95)');
    pGrad.addColorStop(0.7, 'rgba(32, 32, 32, 0.8)');
    pGrad.addColorStop(1, 'rgba(180, 180, 180, 0)');
    arCtx.fillStyle = pGrad;
    arCtx.beginPath();
    arCtx.ellipse(px, py, rx, ry, rot, 0, Math.PI * 2);
    arCtx.fill();
  }
  const asphaltMap = finalizeTexture(aspC, true, 5, 5, maxAnisotropy);
  const asphaltBump = finalizeTexture(aspB, false, 5, 5, maxAnisotropy);
  const asphaltRough = finalizeTexture(aspR, false, 5, 5, maxAnisotropy);

  // 9. Meadow Grass Texture & Bump
  const [grC, gCtx] = makeCanvas(512, 512);
  const [grB, gbCtx] = makeCanvas(512, 512);
  gCtx.fillStyle = '#334d2c';
  gCtx.fillRect(0, 0, 512, 512);
  gbCtx.fillStyle = '#707070';
  gbCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4200; i++) {
    const x = (i * 197 + 13) % 512;
    const y = (i * 317 + 7) % 512;
    const h = 4 + (i % 9);
    const tilt = ((i % 7) - 3) * 0.9;
    const gShade = 62 + (i % 46);
    gCtx.strokeStyle = `rgb(${Math.round(gShade * 0.65)}, ${gShade + 18}, ${Math.round(gShade * 0.48)})`;
    gCtx.lineWidth = 1.2 + (i % 2) * 0.5;
    gCtx.beginPath();
    gCtx.moveTo(x, y);
    gCtx.lineTo(x + tilt, y - h);
    gCtx.stroke();

    gbCtx.strokeStyle = i % 2 === 0 ? '#a8a8a8' : '#4a4a4a';
    gbCtx.beginPath();
    gbCtx.moveTo(x, y);
    gbCtx.lineTo(x + tilt, y - h);
    gbCtx.stroke();
  }
  const grassMap = finalizeTexture(grC, true, 12, 12, maxAnisotropy);
  const grassBump = finalizeTexture(grB, false, 12, 12, maxAnisotropy);

  // 10. Country Wet Gravel Lane
  const [gvC, gvCtx] = makeCanvas(512, 512);
  gvCtx.fillStyle = '#4e4841';
  gvCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 6000; i++) {
    const x = (i * 151) % 512;
    const y = (i * 271) % 512;
    const c = 52 + (i % 48);
    gvCtx.fillStyle = `rgb(${c + 10}, ${c + 4}, ${c - 4})`;
    gvCtx.beginPath();
    gvCtx.arc(x, y, 1 + (i % 3) * 0.8, 0, Math.PI * 2);
    gvCtx.fill();
  }
  const gravelMap = finalizeTexture(gvC, true, 6, 3, maxAnisotropy);

  // 11. Organic Fissured Tree Bark
  const [bkC, bCtx] = makeCanvas(256, 512);
  const [bkB, bbCtx] = makeCanvas(256, 512);
  bCtx.fillStyle = '#403025';
  bCtx.fillRect(0, 0, 256, 512);
  bbCtx.fillStyle = '#808080';
  bbCtx.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 110; i++) {
    const x = (i / 110) * 256;
    const drift = Math.sin(i * 0.7) * 6;
    const dark = i % 3 === 0 ? 0.42 : 0.18;
    bCtx.strokeStyle = i % 4 === 0 ? `rgba(110, 88, 68, ${dark})` : `rgba(26, 18, 12, ${dark})`;
    bCtx.lineWidth = 2 + (i % 4);
    bCtx.beginPath();
    bCtx.moveTo(x, 0);
    bCtx.bezierCurveTo(x + drift, 170, x - drift, 340, x, 512);
    bCtx.stroke();

    bbCtx.strokeStyle = i % 2 === 0 ? '#303030' : '#c0c0c0';
    bbCtx.lineWidth = 2 + (i % 3);
    bbCtx.beginPath();
    bbCtx.moveTo(x, 0);
    bbCtx.bezierCurveTo(x + drift, 170, x - drift, 340, x, 512);
    bbCtx.stroke();
  }
  const barkMap = finalizeTexture(bkC, true, 1, 2, maxAnisotropy);
  const barkBump = finalizeTexture(bkB, false, 1, 2, maxAnisotropy);

  // 12. Countryside Clapboard Timber Siding
  const [sdC, sdCtx] = makeCanvas(256, 256);
  sdCtx.fillStyle = '#cabda8';
  sdCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 24) {
    sdCtx.fillStyle = y % 48 === 0 ? '#c3b59f' : '#cfc3ae';
    sdCtx.fillRect(0, y, 256, 22);
    sdCtx.fillStyle = 'rgba(42, 30, 18, 0.35)';
    sdCtx.fillRect(0, y + 22, 256, 2);
  }
  const sidingMap = finalizeTexture(sdC, true, 2, 1, maxAnisotropy);

  // 13. Realistic Skyscraper Facade (albedo + emissive window grid)
  const [cfC, cfCtx] = makeCanvas(256, 512);
  const [cfE, cfeCtx] = makeCanvas(256, 512);
  cfCtx.fillStyle = '#1b212e';
  cfCtx.fillRect(0, 0, 256, 512);
  cfeCtx.fillStyle = '#000000';
  cfeCtx.fillRect(0, 0, 256, 512);

  // Structural horizontal floor spandrels & vertical mullions
  for (let row = 0; row < 28; row++) {
    const wy = 10 + row * 17.5;
    for (let col = 0; col < 10; col++) {
      const wx = 10 + col * 24;
      const hash = Math.sin(row * 19.3 + col * 47.7) * 43758.5;
      const frac = hash - Math.floor(hash);
      cfCtx.fillStyle = frac > 0.5 ? '#283244' : '#161c28';
      cfCtx.fillRect(wx, wy, 15, 11);

      if (frac > 0.42) {
        // Varied warm interior tungsten vs soft cool office light
        const isWarm = frac > 0.55;
        const alpha = 0.55 + (frac - 0.42) * 0.7;
        cfeCtx.fillStyle = isWarm
          ? `rgba(255, 206, 134, ${Math.min(1, alpha)})`
          : `rgba(176, 214, 248, ${Math.min(0.85, alpha * 0.7)})`;
        cfeCtx.fillRect(wx + 1, wy + 1, 13, 9);
      }
    }
  }
  const cityFacadeMap = finalizeTexture(cfC, true, 1, 1, maxAnisotropy);
  const cityFacadeEmissive = finalizeTexture(cfE, true, 1, 1, maxAnisotropy);

  // 14. Soft layered mist puff for valley clouds & rain curtains
  const [mC, mCtx] = makeCanvas(256, 128);
  const mGrad = mCtx.createRadialGradient(128, 64, 12, 128, 64, 110);
  mGrad.addColorStop(0, 'rgba(218, 228, 238, 0.55)');
  mGrad.addColorStop(0.55, 'rgba(195, 210, 226, 0.22)');
  mGrad.addColorStop(1, 'rgba(195, 210, 226, 0)');
  mCtx.fillStyle = mGrad;
  mCtx.fillRect(0, 0, 256, 128);
  const mistTex = new THREE.CanvasTexture(mC);
  mistTex.needsUpdate = true;

  // 15. Soft Radial Contact Shadow Disc
  const [shC, shCtx] = makeCanvas(128, 128);
  const grad = shCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.22)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  shCtx.fillStyle = grad;
  shCtx.fillRect(0, 0, 128, 128);
  const contactShadow = new THREE.CanvasTexture(shC);
  contactShadow.needsUpdate = true;

  // 16. Scrolling Two-Lane Highway Road Texture (U = forward X axis, V = road width Z)
  const [hwC, hwCtx] = makeCanvas(512, 512);
  hwCtx.fillStyle = '#252930';
  hwCtx.fillRect(0, 0, 512, 512);
  // Subtle aggregate grain & longitudinal tire tracks
  for (let i = 0; i < 6400; i++) {
    const x = (i * 179) % 512;
    const y = (i * 283 + Math.floor(i / 4) * 17) % 512;
    const c = 30 + (i % 26);
    hwCtx.fillStyle = `rgb(${c}, ${c + 2}, ${c + 5})`;
    hwCtx.fillRect(x, y, 2, 2);
  }
  // Darker worn tire-track lanes
  const tireYs = [128, 198, 314, 384];
  for (const ty of tireYs) {
    const g = hwCtx.createLinearGradient(0, ty - 18, 0, ty + 18);
    g.addColorStop(0, 'rgba(10, 12, 16, 0)');
    g.addColorStop(0.5, 'rgba(10, 12, 16, 0.28)');
    g.addColorStop(1, 'rgba(10, 12, 16, 0)');
    hwCtx.fillStyle = g;
    hwCtx.fillRect(0, ty - 18, 512, 36);
  }
  // Gravel edge shoulders
  hwCtx.fillStyle = '#3b3732';
  hwCtx.fillRect(0, 0, 512, 42);
  hwCtx.fillRect(0, 470, 512, 42);
  for (let i = 0; i < 1100; i++) {
    const x = (i * 131) % 512;
    const y = i % 2 === 0 ? (i * 29) % 42 : 470 + ((i * 31) % 42);
    const v = 52 + (i % 34);
    hwCtx.fillStyle = `rgb(${v + 6}, ${v + 2}, ${v - 4})`;
    hwCtx.fillRect(x, y, 2, 2);
  }
  // Subtle asphalt repair patches & hairline tar cracks for semi-realistic weathered depth
  hwCtx.fillStyle = 'rgba(26, 28, 32, 0.36)';
  hwCtx.fillRect(68, 120, 74, 58);
  hwCtx.fillRect(320, 318, 92, 66);
  hwCtx.strokeStyle = 'rgba(18, 19, 22, 0.55)';
  hwCtx.lineWidth = 2;
  hwCtx.beginPath();
  hwCtx.moveTo(40, 180);
  hwCtx.lineTo(120, 192);
  hwCtx.lineTo(188, 174);
  hwCtx.moveTo(270, 360);
  hwCtx.lineTo(340, 344);
  hwCtx.lineTo(418, 368);
  hwCtx.stroke();
  // Crisp white solid edge lines
  hwCtx.fillStyle = 'rgba(232, 228, 218, 0.88)';
  hwCtx.fillRect(0, 48, 512, 9);
  hwCtx.fillRect(0, 455, 512, 9);
  // Crisp dashed warm-amber center highway markings (runs along X!)
  hwCtx.fillStyle = 'rgba(236, 186, 84, 0.92)';
  hwCtx.fillRect(28, 250, 176, 12);
  hwCtx.fillRect(284, 250, 176, 12);
  const highwayRoadMap = finalizeTexture(hwC, true, 12, 1, maxAnisotropy);

  // 17. Automotive Felt Headliner Texture
  const [hlC, hlCtx] = makeCanvas(256, 256);
  hlCtx.fillStyle = '#2d2621';
  hlCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3600; i++) {
    const x = (i * 97) % 256;
    const y = (i * 149) % 256;
    const shade = 38 + (i % 16);
    hlCtx.fillStyle = `rgb(${shade + 6}, ${shade}, ${shade - 5})`;
    hlCtx.fillRect(x, y, 2, 2);
  }
  const headlinerMap = finalizeTexture(hlC, true, 4, 2, maxAnisotropy);

  // 18. Digital Instrument Cluster (speedometer / RPM / fuel / gear)
  const [dcC, dcCtx] = makeCanvas(512, 192);
  dcCtx.fillStyle = '#090b0f';
  dcCtx.fillRect(0, 0, 512, 192);
  // Left RPM arc
  dcCtx.strokeStyle = 'rgba(232, 164, 104, 0.25)';
  dcCtx.lineWidth = 10;
  dcCtx.beginPath();
  dcCtx.arc(118, 108, 62, Math.PI * 0.78, Math.PI * 2.1);
  dcCtx.stroke();
  dcCtx.strokeStyle = '#e8a468';
  dcCtx.beginPath();
  dcCtx.arc(118, 108, 62, Math.PI * 0.78, Math.PI * 1.38);
  dcCtx.stroke();
  // Right speed arc
  dcCtx.strokeStyle = 'rgba(130, 180, 224, 0.24)';
  dcCtx.beginPath();
  dcCtx.arc(394, 108, 62, Math.PI * 0.9, Math.PI * 2.22);
  dcCtx.stroke();
  dcCtx.strokeStyle = '#8ec5f0';
  dcCtx.beginPath();
  dcCtx.arc(394, 108, 62, Math.PI * 0.9, Math.PI * 1.5);
  dcCtx.stroke();
  dcCtx.fillStyle = '#f6f0e8';
  dcCtx.textAlign = 'center';
  dcCtx.font = '600 34px monospace';
  dcCtx.fillText('0', 394, 114);
  dcCtx.fillStyle = '#9db4c8';
  dcCtx.font = '500 13px monospace';
  dcCtx.fillText('KM/H', 394, 136);
  dcCtx.fillStyle = '#e8a468';
  dcCtx.font = '600 28px monospace';
  dcCtx.fillText('P', 118, 114);
  dcCtx.fillStyle = '#9c8c7c';
  dcCtx.font = '500 13px monospace';
  dcCtx.fillText('RPM', 118, 136);
  // Center miniature road indicator
  dcCtx.strokeStyle = 'rgba(232, 164, 104, 0.45)';
  dcCtx.lineWidth = 3;
  dcCtx.beginPath();
  dcCtx.moveTo(222, 152);
  dcCtx.lineTo(246, 72);
  dcCtx.moveTo(290, 152);
  dcCtx.lineTo(266, 72);
  dcCtx.stroke();
  dcCtx.fillStyle = '#f6f0e8';
  dcCtx.font = '500 14px monospace';
  dcCtx.fillText('VANSPACE', 256, 48);
  const dashClusterMap = new THREE.CanvasTexture(dcC);
  dashClusterMap.colorSpace = THREE.SRGBColorSpace;
  dashClusterMap.anisotropy = Math.max(1, maxAnisotropy);
  dashClusterMap.needsUpdate = true;

  // 19. Center Infotainment Navigation Display
  const [inC, inCtx] = makeCanvas(512, 288);
  inCtx.fillStyle = '#11161d';
  inCtx.fillRect(0, 0, 512, 288);
  // Stylized topo contour lines
  inCtx.strokeStyle = 'rgba(92, 128, 146, 0.25)';
  inCtx.lineWidth = 2;
  for (let i = 0; i < 6; i++) {
    inCtx.beginPath();
    inCtx.ellipse(140 + i * 35, 130 + (i % 2) * 20, 70 + i * 18, 42 + i * 12, 0.3, 0, Math.PI * 2);
    inCtx.stroke();
  }
  // Glowing amber nav route
  inCtx.strokeStyle = '#e8a468';
  inCtx.lineWidth = 8;
  inCtx.lineCap = 'round';
  inCtx.beginPath();
  inCtx.moveTo(256, 260);
  inCtx.quadraticCurveTo(248, 175, 290, 112);
  inCtx.quadraticCurveTo(320, 70, 368, 42);
  inCtx.stroke();
  inCtx.fillStyle = '#f6f0e8';
  inCtx.beginPath();
  inCtx.arc(256, 224, 9, 0, Math.PI * 2);
  inCtx.fill();
  inCtx.fillStyle = '#11161d';
  inCtx.fillRect(0, 0, 512, 34);
  inCtx.fillStyle = '#e8a468';
  inCtx.font = '600 14px system-ui, sans-serif';
  inCtx.textAlign = 'left';
  inCtx.fillText('NAV · SCENIC ROUTE', 16, 22);
  inCtx.fillStyle = '#9db4c8';
  inCtx.textAlign = 'right';
  inCtx.fillText('21°C', 496, 22);
  const infotainmentMap = new THREE.CanvasTexture(inC);
  infotainmentMap.colorSpace = THREE.SRGBColorSpace;
  infotainmentMap.anisotropy = Math.max(1, maxAnisotropy);
  infotainmentMap.needsUpdate = true;

  // 20. Layered Rock Cliff Texture & Bump (mountain cliffs, tunnel portals, gorge walls)
  const [rcC, rcCtx] = makeCanvas(512, 512);
  const [rcB, rcbCtx] = makeCanvas(512, 512);
  rcCtx.fillStyle = '#4e5256';
  rcCtx.fillRect(0, 0, 512, 512);
  rcbCtx.fillStyle = '#808080';
  rcbCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 48; i++) {
    const y = (i / 48) * 512;
    const h = 8 + (i % 5) * 4;
    const v = 64 + ((i * 23) % 34);
    rcCtx.fillStyle = `rgb(${v + (i % 3 === 0 ? 8 : 0)}, ${v + 2}, ${v + 4})`;
    rcCtx.fillRect(0, y, 512, h);
    rcCtx.fillStyle = 'rgba(24, 26, 28, 0.42)';
    rcCtx.fillRect(0, y + h - 2, 512, 2);
    const bv = 90 + ((i * 37) % 85);
    rcbCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    rcbCtx.fillRect(0, y, 512, h);
  }
  for (let i = 0; i < 900; i++) {
    const x = (i * 157) % 512;
    const y = (i * 89) % 512;
    const d = (i % 2 === 0 ? 1 : -1) * 18;
    rcCtx.fillStyle = `rgba(${80 + d}, ${82 + d}, ${84 + d}, 0.28)`;
    rcCtx.fillRect(x, y, 6 + (i % 10), 3 + (i % 5));
    // Subtle moss pockets
    if (i % 11 === 0) {
      rcCtx.fillStyle = 'rgba(54, 78, 44, 0.34)';
      rcCtx.fillRect(x, y, 10 + (i % 12), 4 + (i % 4));
    }
  }
  const rockCliffMap = finalizeTexture(rcC, true, 2, 2, maxAnisotropy);
  const rockCliffBump = finalizeTexture(rcB, false, 2, 2, maxAnisotropy);

  // 21. Flowing Waterfall Foam & Streak Texture
  const [wfC, wfCtx] = makeCanvas(256, 512);
  const wfGrad = wfCtx.createLinearGradient(0, 0, 256, 0);
  wfGrad.addColorStop(0, '#5d8ca8');
  wfGrad.addColorStop(0.5, '#9bc6de');
  wfGrad.addColorStop(1, '#5d8ca8');
  wfCtx.fillStyle = wfGrad;
  wfCtx.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 120; i++) {
    const x = (i * 43) % 256;
    const y = (i * 71) % 512;
    const len = 48 + (i % 5) * 32;
    const alpha = 0.22 + (i % 4) * 0.14;
    wfCtx.fillStyle = `rgba(238, 248, 255, ${alpha})`;
    wfCtx.fillRect(x, y, 3 + (i % 6), len);
    if (y + len > 512) wfCtx.fillRect(x, y - 512, 3 + (i % 6), len);
  }
  const waterFlowMap = finalizeTexture(wfC, true, 1, 1, maxAnisotropy);

  // 22. Urban Concrete Sidewalk Paving Blocks
  const [swC, swCtx] = makeCanvas(256, 256);
  swCtx.fillStyle = '#7e8185';
  swCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 64) {
    for (let x = 0; x < 256; x += 64) {
      const shade = 118 + (((x + y) * 7) % 18);
      swCtx.fillStyle = `rgb(${shade}, ${shade + 1}, ${shade + 3})`;
      swCtx.fillRect(x + 2, y + 2, 60, 60);
    }
  }
  const sidewalkMap = finalizeTexture(swC, true, 8, 1, maxAnisotropy);

  // 23. Warm Plaster / Stucco Wall (Village & Suburban homes, warungs, bengkel)
  const [stC, stCtx] = makeCanvas(256, 256);
  stCtx.fillStyle = '#d8cec0';
  stCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1800; i++) {
    const x = (i * 83) % 256;
    const y = (i * 127) % 256;
    const v = 202 + (i % 26) - 13;
    stCtx.fillStyle = `rgba(${v}, ${v - 8}, ${v - 18}, 0.25)`;
    stCtx.fillRect(x, y, 4, 4);
  }
  const stuccoMap = finalizeTexture(stC, true, 2, 1, maxAnisotropy);

  // 24. Rice Paddy Terrace Texture (rows of lush rice over glinting shallow water)
  const [pdC, pdCtx] = makeCanvas(256, 256);
  pdCtx.fillStyle = '#475c3c';
  pdCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 16) {
    pdCtx.fillStyle = 'rgba(72, 98, 110, 0.35)';
    pdCtx.fillRect(0, y, 256, 7);
    pdCtx.fillStyle = y % 32 === 0 ? '#5c7c39' : '#6c8d3f';
    pdCtx.fillRect(0, y + 7, 256, 7);
    for (let x = 0; x < 256; x += 12) {
      pdCtx.fillStyle = 'rgba(132, 162, 72, 0.55)';
      pdCtx.fillRect(x + (y % 7), y + 5, 3, 9);
    }
  }
  const paddyMap = finalizeTexture(pdC, true, 2, 2, maxAnisotropy);

  // 25. Tropical Plantation Soil & Fallen Mulch Texture
  const [plC, plCtx] = makeCanvas(256, 256);
  plCtx.fillStyle = '#4f3d2b';
  plCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1600; i++) {
    const x = (i * 109) % 256;
    const y = (i * 73) % 256;
    plCtx.fillStyle = i % 5 === 0 ? 'rgba(66, 92, 42, 0.34)' : i % 2 === 0 ? 'rgba(92, 68, 46, 0.38)' : 'rgba(54, 40, 28, 0.35)';
    plCtx.fillRect(x, y, 4 + (i % 4), 2 + (i % 3));
  }
  const plantationGroundMap = finalizeTexture(plC, true, 3, 3, maxAnisotropy);

  return {
    floorMap,
    floorBump,
    walnutMap,
    walnutBump,
    slatMap,
    slatBump,
    fabricMap,
    fabricBump,
    rugMap,
    rugBump,
    linenMap,
    speakerMap,
    asphaltMap,
    asphaltBump,
    asphaltRough,
    grassMap,
    grassBump,
    gravelMap,
    barkMap,
    barkBump,
    sidingMap,
    cityFacadeMap,
    cityFacadeEmissive,
    highwayRoadMap,
    headlinerMap,
    dashClusterMap,
    infotainmentMap,
    mistTex,
    contactShadow,
    rockCliffMap,
    rockCliffBump,
    waterFlowMap,
    sidewalkMap,
    stuccoMap,
    paddyMap,
    plantationGroundMap,
    dispose: () => {
      [
        floorMap, floorBump, walnutMap, walnutBump, slatMap, slatBump,
        fabricMap, fabricBump, rugMap, rugBump, linenMap, speakerMap,
        asphaltMap, asphaltBump, asphaltRough, grassMap, grassBump,
        gravelMap, barkMap, barkBump, sidingMap, cityFacadeMap,
        cityFacadeEmissive, highwayRoadMap, headlinerMap, dashClusterMap,
        infotainmentMap, mistTex, contactShadow,
        rockCliffMap, rockCliffBump, waterFlowMap, sidewalkMap,
        stuccoMap, paddyMap, plantationGroundMap,
      ].forEach((t) => t.dispose());
    },
  };
}

interface GlassBead {
  x: number;
  y: number;
  r: number;
  moving: boolean;
  vy: number;
  driftPhase: number;
  trail: Array<{ x: number; y: number }>;
}

/**
 * Upgraded realistic rain-on-window glass simulation:
 * - Multi-size sticky water beads with refraction rim + specular highlight
 * - Gravity-driven wandering rivulets leaving glistening wet trails
 * - Droplet merging (moving beads absorb nearby stationary beads & accelerate)
 * - Soft condensation mist layer that respects user-wiped hand patches
 */
export class WindowGlassPainter {
  public canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  public texture: THREE.CanvasTexture;
  private beads: GlassBead[] = [];
  private staticDrops: Array<{ x: number; y: number; r: number }> = [];
  private readonly W = 640;
  private readonly H = 320;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.W;
    this.canvas.height = this.H;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.needsUpdate = true;

    // Fine realistic static condensation micro-beads across glass
    for (let i = 0; i < 220; i++) {
      this.staticDrops.push({
        x: Math.random() * this.W,
        y: Math.random() * this.H,
        r: 0.5 + Math.random() * 1.15,
      });
    }

    // Delicate gravity-driven rivulet droplets
    for (let i = 0; i < 96; i++) {
      const startY = Math.random() * this.H;
      this.beads.push({
        x: Math.random() * this.W,
        y: startY,
        r: 0.9 + Math.random() * 1.35,
        moving: Math.random() < 0.48,
        vy: 16 + Math.random() * 48,
        driftPhase: Math.random() * Math.PI * 2,
        trail: [],
      });
    }
  }

  public update(
    dt: number,
    fogLevel: number,
    rainIntensity: number,
    clearedPatches: Array<{ x: number; y: number; r: number }>,
    windStrength = 0.35,
  ): void {
    const ctx = this.ctx;
    const W = this.W;
    const H = this.H;
    ctx.clearRect(0, 0, W, H);

    // Subtle cool wet sheen & condensation mist base (keeps outdoor scenery crisp!)
    const effFog = Math.min(0.22, fogLevel * 0.19 + rainIntensity * 0.035);
    if (effFog > 0.015) {
      ctx.fillStyle = `rgba(176, 198, 222, ${effFog})`;
      ctx.fillRect(0, 0, W, H);

      // Erase wiped hand patches softly
      if (clearedPatches.length > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        for (const p of clearedPatches) {
          const px = p.x * W;
          const py = (1 - p.y) * H;
          const pr = p.r * 410;
          const g = ctx.createRadialGradient(px, py, pr * 0.14, px, py, pr);
          g.addColorStop(0, 'rgba(0,0,0,0.96)');
          g.addColorStop(0.68, 'rgba(0,0,0,0.72)');
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(px, py, pr, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    if (rainIntensity <= 0.02) {
      this.texture.needsUpdate = true;
      return;
    }

    // 1. Delicate sticky micro droplets with crisp specular pinpoint
    const activeStatic = Math.floor(this.staticDrops.length * Math.min(1, 0.25 + rainIntensity * 0.85));
    for (let i = 0; i < activeStatic; i++) {
      const sd = this.staticDrops[i];
      ctx.fillStyle = 'rgba(12, 22, 36, 0.16)';
      ctx.beginPath();
      ctx.arc(sd.x, sd.y + 0.35, sd.r * 1.04, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(225, 238, 250, 0.18)';
      ctx.beginPath();
      ctx.arc(sd.x, sd.y, sd.r, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
      ctx.beginPath();
      ctx.arc(sd.x - sd.r * 0.28, sd.y - sd.r * 0.28, Math.max(0.35, sd.r * 0.32), 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Thin gravity-driven rivulets with wandering path & droplet merging
    const activeBeads = Math.floor(this.beads.length * Math.max(0.18, rainIntensity));
    for (let i = 0; i < activeBeads; i++) {
      const b = this.beads[i];

      if (!b.moving && Math.random() < dt * (0.28 + rainIntensity * 0.6)) {
        b.moving = true;
        b.vy = 20 + Math.random() * 52 * (0.6 + rainIntensity * 0.7);
      }

      if (b.moving) {
        b.driftPhase += dt * (4.5 + windStrength * 3.8);
        const speedMul = 0.58 + rainIntensity * 0.95;
        b.y += b.vy * dt * speedMul;
        b.x += (Math.sin(b.driftPhase) * 6.5 + windStrength * 5.2) * dt;

        if (b.trail.length === 0 || Math.hypot(b.x - b.trail[b.trail.length - 1].x, b.y - b.trail[b.trail.length - 1].y) > 4.0) {
          b.trail.push({ x: b.x, y: b.y });
          if (b.trail.length > 18) b.trail.shift();
        }

        // Merge with nearby stationary micro droplets
        for (let j = 0; j < Math.min(activeStatic, 70); j++) {
          const sd = this.staticDrops[j];
          const dx = sd.x - b.x;
          const dy = sd.y - b.y;
          if (dx * dx + dy * dy < (b.r + sd.r + 2.0) ** 2) {
            b.r = Math.min(2.55, Math.hypot(b.r, sd.r * 0.42));
            b.vy = Math.min(118, b.vy + 6.5);
            sd.x = Math.random() * W;
            sd.y = Math.random() * H;
            break;
          }
        }

        if (b.y > H + 16) {
          b.y = -10 - Math.random() * 24;
          b.x = Math.random() * W;
          b.r = 0.9 + Math.random() * 1.25;
          b.moving = Math.random() < 0.62;
          b.vy = 18 + Math.random() * 48;
          b.trail.length = 0;
        }
      }

      // Draw delicate glistening water trail behind moving bead
      if (b.trail.length > 1) {
        ctx.strokeStyle = 'rgba(220, 236, 250, 0.24)';
        ctx.lineWidth = Math.max(0.65, b.r * 0.42);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(b.trail[0].x, b.trail[0].y);
        for (let t = 1; t < b.trail.length; t++) {
          ctx.lineTo(b.trail[t].x, b.trail[t].y);
        }
        ctx.lineTo(b.x, b.y);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.lineWidth = 0.45;
        ctx.beginPath();
        ctx.moveTo(b.trail[0].x - 0.35, b.trail[0].y);
        for (let t = 1; t < b.trail.length; t++) {
          ctx.lineTo(b.trail[t].x - 0.35, b.trail[t].y);
        }
        ctx.stroke();
      }

      // Crisp tear-shaped translucent water bead
      ctx.fillStyle = 'rgba(10, 18, 30, 0.22)';
      ctx.beginPath();
      ctx.ellipse(b.x, b.y + 0.5, b.r * 0.92, b.r * 1.24, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(218, 236, 252, 0.34)';
      ctx.beginPath();
      ctx.ellipse(b.x, b.y, b.r * 0.88, b.r * 1.18, 0, 0, Math.PI * 2);
      ctx.fill();

      // Razor-sharp glint
      ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
      ctx.beginPath();
      ctx.arc(b.x - b.r * 0.22, b.y - b.r * 0.34, Math.max(0.4, b.r * 0.34), 0, Math.PI * 2);
      ctx.fill();
    }

    this.texture.needsUpdate = true;
  }

  public dispose(): void {
    this.texture.dispose();
  }
}

/**
 * Draws the dynamic virtual TV screen content (standby cozy channel, YouTube info, media slide, or screen share indicator).
 */
export function paintTvStandby(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  mode: 'idle' | 'youtube' | 'screen' | 'media',
  title: string,
  subtitle: string,
  isPlaying: boolean,
  timeSec: number,
): void {
  const grad = ctx.createLinearGradient(0, 0, w, h);
  if (mode === 'screen') {
    grad.addColorStop(0, '#1e242b');
    grad.addColorStop(1, '#121519');
  } else if (mode === 'youtube') {
    grad.addColorStop(0, '#2a1d17');
    grad.addColorStop(1, '#16110e');
  } else {
    grad.addColorStop(0, '#241914');
    grad.addColorStop(0.55, '#191310');
    grad.addColorStop(1, '#0f0c0a');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(232, 164, 104, 0.14)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.5, 92 + Math.sin(timeSec * 0.8) * 6, 0, Math.PI * 2);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#e8a468';
  ctx.font = '600 18px system-ui, sans-serif';
  ctx.fillText(mode === 'idle' ? 'VANSPACE TV' : mode === 'youtube' ? 'WATCH TOGETHER' : mode === 'screen' ? 'LIVE SCREEN SHARE' : 'PRESENTATION', w / 2, h * 0.34);

  ctx.fillStyle = '#f6f0e8';
  ctx.font = '600 28px Georgia, serif';
  ctx.fillText(title.slice(0, 32), w / 2, h * 0.53);

  ctx.fillStyle = '#b2a392';
  ctx.font = '400 16px system-ui, sans-serif';
  ctx.fillText(subtitle.slice(0, 48), w / 2, h * 0.66);

  if (mode === 'youtube' || mode === 'idle') {
    ctx.fillStyle = isPlaying ? '#7c9678' : '#d98a4e';
    ctx.font = '500 14px monospace';
    ctx.fillText(mode === 'idle' ? 'Click TV to play YouTube, share screen, or present PDF' : isPlaying ? 'Synced Playing' : 'Synced Paused', w / 2, h * 0.82);
  }
}
