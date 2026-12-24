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
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  // 1. Oak Wood Plank Floor
  const [floorC, fCtx] = makeCanvas(512, 512);
  const [floorB, fbCtx] = makeCanvas(512, 512);
  const planks = 6;
  const plankH = 512 / planks;
  for (let i = 0; i < planks; i++) {
    const y = i * plankH;
    const tone = 112 + ((i * 37) % 28) - 14;
    fCtx.fillStyle = `rgb(${tone + 22}, ${tone - 8}, ${tone - 36})`;
    fCtx.fillRect(0, y, 512, plankH);

    fbCtx.fillStyle = '#909090';
    fbCtx.fillRect(0, y, 512, plankH);

    // Subtle wood grain lines
    for (let g = 0; g < 36; g++) {
      const gy = y + (g / 36) * plankH;
      const alpha = 0.08 + Math.sin(g * 1.9 + i) * 0.05;
      fCtx.strokeStyle = `rgba(48, 28, 14, ${alpha})`;
      fCtx.lineWidth = 1 + (g % 2);
      fCtx.beginPath();
      fCtx.moveTo(0, gy);
      fCtx.bezierCurveTo(170, gy + Math.sin(i + g) * 3, 340, gy - Math.cos(i + g) * 3, 512, gy);
      fCtx.stroke();

      fbCtx.strokeStyle = `rgba(210, 210, 210, ${alpha})`;
      fbCtx.beginPath();
      fbCtx.moveTo(0, gy);
      fbCtx.lineTo(512, gy);
      fbCtx.stroke();
    }

    // Plank seam
    fCtx.fillStyle = 'rgba(28, 16, 8, 0.72)';
    fCtx.fillRect(0, y, 512, 3);
    fbCtx.fillStyle = '#202020';
    fbCtx.fillRect(0, y, 512, 4);

    // Staggered vertical butt joint
    const jx = ((i * 197 + 90) % 440) + 30;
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
  for (let i = 0; i < 140; i++) {
    const y = (i / 140) * 512;
    const wave = Math.sin(i * 0.25) * 14;
    const dark = (i % 7 === 0) ? 0.28 : 0.11;
    wCtx.strokeStyle = i % 3 === 0 ? `rgba(42, 24, 12, ${dark})` : `rgba(148, 102, 66, ${dark * 0.8})`;
    wCtx.lineWidth = 1.5 + (i % 3);
    wCtx.beginPath();
    wCtx.moveTo(0, y);
    wCtx.bezierCurveTo(160, y + wave, 340, y - wave, 512, y);
    wCtx.stroke();

    wbCtx.strokeStyle = i % 2 === 0 ? 'rgba(60,60,60,0.22)' : 'rgba(180,180,180,0.18)';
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
  sCtx.fillStyle = '#1e1916'; // Dark felt backing
  sCtx.fillRect(0, 0, 512, 512);
  sbCtx.fillStyle = '#181818';
  sbCtx.fillRect(0, 0, 512, 512);
  const slats = 16;
  const pitch = 512 / slats;
  for (let i = 0; i < slats; i++) {
    const x = i * pitch + 4;
    const w = pitch - 10;
    const tint = 132 + ((i * 19) % 24) - 12;
    sCtx.fillStyle = `rgb(${tint + 22}, ${tint - 12}, ${tint - 42})`;
    sCtx.fillRect(x, 0, w, 512);
    // Highlight left bevel
    sCtx.fillStyle = 'rgba(255, 226, 190, 0.14)';
    sCtx.fillRect(x, 0, 2, 512);
    // Darken right bevel
    sCtx.fillStyle = 'rgba(24, 12, 6, 0.25)';
    sCtx.fillRect(x + w - 2, 0, 2, 512);

    sbCtx.fillStyle = '#e0e0e0';
    sbCtx.fillRect(x, 0, w, 512);
  }
  const slatMap = finalizeTexture(slatC, true, 2, 1, maxAnisotropy);
  const slatBump = finalizeTexture(slatB, false, 2, 1, maxAnisotropy);

  // 4. Boucle Woven Sofa Fabric
  const [fabC, faCtx] = makeCanvas(256, 256);
  const [fabB, fabCtx] = makeCanvas(256, 256);
  faCtx.fillStyle = '#c8b8a4';
  faCtx.fillRect(0, 0, 256, 256);
  fabCtx.fillStyle = '#808080';
  fabCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 4) {
    for (let x = 0; x < 256; x += 4) {
      const n = Math.sin(x * 0.7 + y * 1.1) * Math.cos(x * 0.4 - y * 0.8);
      const bright = Math.round(n * 18);
      faCtx.fillStyle = `rgb(${198 + bright}, ${181 + bright}, ${160 + bright})`;
      faCtx.fillRect(x, y, 3, 3);
      fabCtx.fillStyle = n > 0 ? '#bcbcbc' : '#585858';
      fabCtx.fillRect(x, y, 3, 3);
    }
  }
  const fabricMap = finalizeTexture(fabC, true, 3, 3, maxAnisotropy);
  const fabricBump = finalizeTexture(fabB, false, 3, 3, maxAnisotropy);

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

  // Center diamond medallion motif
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

  // Geometric border dashes
  for (let i = 64; i < 448; i += 32) {
    rCtx.fillStyle = '#e5d6c3';
    rCtx.fillRect(i, 64, 16, 8);
    rCtx.fillRect(i, 440, 16, 8);
  }
  rbCtx.fillStyle = '#808080';
  rbCtx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 3) {
    rbCtx.fillStyle = y % 6 === 0 ? '#a8a8a8' : '#666666';
    rbCtx.fillRect(0, y, 512, 1);
  }
  const rugMap = finalizeTexture(rugC, true, 1, 1, maxAnisotropy);
  const rugBump = finalizeTexture(rugB, false, 1, 1, maxAnisotropy);

  // 6. Soft Linen Curtain
  const [linC, lCtx] = makeCanvas(256, 256);
  lCtx.fillStyle = '#d4c8b8';
  lCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 256; i += 4) {
    lCtx.fillStyle = i % 8 === 0 ? 'rgba(130, 114, 96, 0.16)' : 'rgba(255, 250, 244, 0.12)';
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

  // 8. Wet Asphalt Road
  const [aspC, aCtx] = makeCanvas(512, 512);
  const [aspB, abCtx] = makeCanvas(512, 512);
  aCtx.fillStyle = '#202226';
  aCtx.fillRect(0, 0, 512, 512);
  abCtx.fillStyle = '#707070';
  abCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4200; i++) {
    const x = (i * 173) % 512;
    const y = (i * 293 + Math.floor(i / 5) * 19) % 512;
    const c = 24 + (i % 28);
    aCtx.fillStyle = `rgb(${c}, ${c + 2}, ${c + 5})`;
    aCtx.fillRect(x, y, 2, 2);
    abCtx.fillStyle = i % 2 === 0 ? '#a8a8a8' : '#424242';
    abCtx.fillRect(x, y, 2, 2);
  }
  // Damp puddle streaks
  aCtx.fillStyle = 'rgba(10, 14, 22, 0.35)';
  aCtx.beginPath();
  aCtx.ellipse(180, 260, 140, 48, 0.1, 0, Math.PI * 2);
  aCtx.fill();
  const asphaltMap = finalizeTexture(aspC, true, 6, 6, maxAnisotropy);
  const asphaltBump = finalizeTexture(aspB, false, 6, 6, maxAnisotropy);

  // 9. Soft Radial Contact Shadow Disc
  const [shC, shCtx] = makeCanvas(128, 128);
  const grad = shCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.22)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  shCtx.fillStyle = grad;
  shCtx.fillRect(0, 0, 128, 128);
  const contactShadow = new THREE.CanvasTexture(shC);
  contactShadow.needsUpdate = true;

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
    contactShadow,
    dispose: () => {
      [
        floorMap, floorBump, walnutMap, walnutBump, slatMap, slatBump,
        fabricMap, fabricBump, rugMap, rugBump, linenMap, speakerMap,
        asphaltMap, asphaltBump, contactShadow,
      ].forEach((t) => t.dispose());
    },
  };
}

/**
 * Wipeable raindrop + condensation canvas layer rendered directly over the panoramic van window.
 */
export class WindowGlassPainter {
  public canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  public texture: THREE.CanvasTexture;
  private drops: Array<{ x: number; y: number; speed: number; r: number; len: number }> = [];

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 512;
    this.canvas.height = 256;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;

    for (let i = 0; i < 65; i++) {
      this.drops.push({
        x: Math.random() * 512,
        y: Math.random() * 256,
        speed: 18 + Math.random() * 44,
        r: 1.4 + Math.random() * 2.2,
        len: 8 + Math.random() * 22,
      });
    }
  }

  public update(
    dt: number,
    fogLevel: number,
    rainIntensity: number,
    clearedPatches: Array<{ x: number; y: number; r: number }>,
  ): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, 512, 256);

    // Fog / condensation mist base
    if (fogLevel > 0.02) {
      ctx.fillStyle = `rgba(170, 188, 210, ${Math.min(0.22, fogLevel * 0.22)})`;
      ctx.fillRect(0, 0, 512, 256);

      // Erase wiped hand patches
      if (clearedPatches.length > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        for (const p of clearedPatches) {
          const px = p.x * 512;
          const py = (1 - p.y) * 256;
          const pr = p.r * 340;
          const g = ctx.createRadialGradient(px, py, pr * 0.15, px, py, pr);
          g.addColorStop(0, 'rgba(0,0,0,0.95)');
          g.addColorStop(0.7, 'rgba(0,0,0,0.65)');
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(px, py, pr, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // Moving raindrop streaks on glass
    const activeCount = Math.floor(this.drops.length * Math.max(0.1, rainIntensity));
    for (let i = 0; i < activeCount; i++) {
      const d = this.drops[i];
      d.y += d.speed * dt * (0.5 + rainIntensity * 0.8);
      if (d.y > 270) {
        d.y = -20;
        d.x = Math.random() * 512;
      }

      // Thin water trail
      ctx.strokeStyle = 'rgba(220, 232, 245, 0.32)';
      ctx.lineWidth = Math.max(1, d.r * 0.45);
      ctx.beginPath();
      ctx.moveTo(d.x, d.y - d.len);
      ctx.lineTo(d.x, d.y);
      ctx.stroke();

      // Glinting water bead
      ctx.fillStyle = 'rgba(240, 246, 255, 0.72)';
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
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

  // Warm ambient arcs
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
