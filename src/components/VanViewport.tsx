import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type {
  CameraPreset,
  InteractiveTarget,
  PlayerState,
  QualityPreset,
  RoomState,
} from '../shared/types';
import { buildVanScene, type VanSceneController } from '../three/buildVanScene';
import { buildCharacter, type CharacterRig } from '../three/buildCharacter';
import { computeQuadMatrix3d } from '../shared/homography';
import {
  clampPitch,
  computeLookAngles,
  EYE_HEIGHT_SEATED,
  EYE_HEIGHT_STANDING,
  normalizeYaw,
  resolveCameraPosition,
  stepFirstPersonMovement,
} from '../shared/cameraBounds';
import {
  applyHomography,
  computeScreenToTvHomography,
  convexHull2D,
  polygonMayOverlapRect,
  type Point2D,
} from '../shared/tvOcclusion';

export const TV_OVERLAY_WIDTH = 640;
export const TV_OVERLAY_HEIGHT = 360;

export interface VanViewportProps {
  room: RoomState | null;
  players: PlayerState[];
  youId: string;
  cameraPreset: CameraPreset;
  isTitleMode: boolean;
  isSeated: boolean;
  hudHidden: boolean;
  quality: QualityPreset;
  cameraSensitivity: number;
  showPlayerLabels: boolean;
  screenVideoEl: HTMLVideoElement | null;
  mediaImageEl: HTMLImageElement | null;
  tvOverlayRef?: React.RefObject<HTMLDivElement | null>;
  onInteract: (target: InteractiveTarget, uv?: { x: number; y: number }) => void;
  onWipeWindow: (uv: { x: number; y: number }) => void;
}

const CAMERA_PRESETS: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
  lounge: { pos: [1.5, 1.38, 0.72], target: [-0.35, 0.92, -0.35] },
  window: { pos: [0.35, 1.24, 0.42], target: [-0.08, 1.15, -1.2] },
  cinema: { pos: [-0.12, 1.24, -0.34], target: [-0.18, 1.24, 1.13] },
  orbit: { pos: [1.38, 1.38, 0.76], target: [-0.18, 0.96, -0.02] },
  overview: { pos: [1.72, 1.62, 0.82], target: [-0.55, 0.78, -0.18] },
};

const _projVec = new THREE.Vector3();
const _targetPos = new THREE.Vector3();
const _occBox = new THREE.Box3();
const _occCorner = new THREE.Vector3();
const _occCamSpace = new THREE.Vector3();
const _toOcc = new THREE.Vector3();
const _tvNormalV = new THREE.Vector3();
const _tvCenterV = new THREE.Vector3();
const _centerRay = new THREE.Vector2(0, 0);

const MASK_W = 160;
const MASK_H = 90;
const MASK_SCALE_X = MASK_W / TV_OVERLAY_WIDTH;
const MASK_SCALE_Y = MASK_H / TV_OVERLAY_HEIGHT;

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

interface LabelPos {
  id: string;
  name: string;
  x: number;
  y: number;
  isYou: boolean;
  isHost: boolean;
  isMuted: boolean;
  isSpeaking: boolean;
  reaction?: { emoji: string; timestamp: number };
}

export function VanViewport(props: VanViewportProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  // Virtual mobile joystick vector (ref to avoid 60Hz React re-renders)
  const joystickRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const joyKnobRef = useRef<HTMLDivElement>(null);
  const joyBaseRef = useRef<HTMLDivElement>(null);
  const joyPointerIdRef = useRef<number | null>(null);

  const [hoveredLabel, setHoveredLabel] = useState<{ text: string; x: number; y: number } | null>(null);
  const [aimPrompt, setAimPrompt] = useState<string | null>(null);
  const [playerLabels, setPlayerLabels] = useState<LabelPos[]>([]);
  const [webglFailed, setWebglFailed] = useState(false);

  // Smooth camera preset transitions
  const activePresetRef = useRef<{ preset: CameraPreset; dirty: boolean }>({
    preset: props.cameraPreset,
    dirty: false,
  });
  const seatedTransitionRef = useRef<{ wasSeated: boolean; targetY: number | null }>({
    wasSeated: props.isSeated,
    targetY: null,
  });

  useEffect(() => {
    if (activePresetRef.current.preset !== props.cameraPreset) {
      activePresetRef.current = { preset: props.cameraPreset, dirty: true };
    }
  }, [props.cameraPreset]);

  useEffect(() => {
    if (seatedTransitionRef.current.wasSeated !== props.isSeated) {
      seatedTransitionRef.current.wasSeated = props.isSeated;
      seatedTransitionRef.current.targetY = props.isSeated ? EYE_HEIGHT_SEATED : EYE_HEIGHT_STANDING;
    }
  }, [props.isSeated]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const isSoftwareGl = detectSoftwareGl();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.88;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const vanCtrl: VanSceneController = buildVanScene(maxAniso, isSoftwareGl);

    const applyQuality = (q: QualityPreset) => {
      vanCtrl.setQuality(q);
      if (isSoftwareGl) {
        renderer.setPixelRatio(1);
        return;
      }
      const dpr = window.devicePixelRatio || 1;
      const cap = q === 'high' ? 2 : q === 'medium' ? 1.5 : 1;
      renderer.setPixelRatio(Math.min(dpr, cap));
      renderer.shadowMap.enabled = q !== 'low';
    };
    applyQuality(propsRef.current.quality);

    renderer.setSize(mount.clientWidth || window.innerWidth, mount.clientHeight || window.innerHeight);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    mount.appendChild(renderer.domElement);

    const canvas = renderer.domElement;
    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    canvas.addEventListener('webglcontextlost', onContextLost);

    const camera = new THREE.PerspectiveCamera(
      56,
      (mount.clientWidth || window.innerWidth) / Math.max(1, mount.clientHeight || window.innerHeight),
      0.08,
      140,
    );
    camera.rotation.order = 'YXZ';

    // Initialize First-Person pose strictly inside van interior bounds
    const startPreset = CAMERA_PRESETS.lounge;
    const clampedStart = resolveCameraPosition({
      x: startPreset.pos[0],
      y: startPreset.pos[1],
      z: startPreset.pos[2],
    });
    const initAngles = computeLookAngles(clampedStart, {
      x: startPreset.target[0],
      y: startPreset.target[1],
      z: startPreset.target[2],
    });
    camera.position.set(clampedStart.x, clampedStart.y, clampedStart.z);
    let camYaw = initAngles.yaw;
    let camPitch = initAngles.pitch;
    let targetYaw = initAngles.yaw;
    let targetPitch = initAngles.pitch;
    camera.rotation.set(camPitch, camYaw, 0, 'YXZ');

    // Mandatory studio environment map for realistic PBR reflections
    const pmrem = new THREE.PMREMGenerator(renderer);
    vanCtrl.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    vanCtrl.scene.environmentIntensity = 0.34;
    pmrem.dispose();

    if (!isSoftwareGl) {
      renderer.compile(vanCtrl.scene, camera);
    }

    // Character rigs registry keyed by player id
    const charRigs = new Map<
      string,
      {
        rig: CharacterRig;
        configHash: string;
        targetX: number;
        targetY: number;
        targetZ: number;
        targetRotY: number;
        action: PlayerState['action'];
      }
    >();

    // Offscreen 3D TV occlusion mask canvas (160x90)
    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = MASK_W;
    maskCanvas.height = MASK_H;
    const maskCtx = maskCanvas.getContext('2d', { willReadFrequently: true });
    let lastMaskState = 'none';
    let lastMaskBuildAt = 0;

    // Keyboard movement state (WASD / Arrow keys)
    const keysDown = new Set<string>();
    const isEditableTarget = (el: EventTarget | null) => {
      const tag = (el as HTMLElement | null)?.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    };

    // Raycasting & First-Person Pointer Look
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let activeLookPointerId: number | null = null;
    let lastLookPos = { x: 0, y: 0 };
    let pointerDownPos = { x: 0, y: 0 };
    let isDraggingWindow = false;
    let lastWipeAt = 0;
    let lastHoverAt = 0;
    let lastAimCheckAt = 0;
    let currentAimHit: { tag: InteractiveTarget; label: string; uv?: { x: number; y: number } } | null = null;

    const updatePointer = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      pointer.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (propsRef.current.isTitleMode || isEditableTarget(e.target)) return;
      const code = e.code;
      if (code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD' ||
          code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight') {
        keysDown.add(code);
        activePresetRef.current.dirty = false;
        seatedTransitionRef.current.targetY = null;
      } else if (code === 'KeyE') {
        // Trigger interaction with whatever interactive prop the camera is aiming at
        if (currentAimHit) {
          propsRef.current.onInteract(currentAimHit.tag, currentAimHit.uv);
        } else {
          raycaster.setFromCamera(_centerRay, camera);
          const hits = raycaster.intersectObjects(vanCtrl.interactables, false);
          if (hits.length > 0 && hits[0].distance <= 3.2) {
            const tag = hits[0].object.userData.interactive as InteractiveTarget;
            const uv = hits[0].uv ? { x: hits[0].uv.x, y: hits[0].uv.y } : undefined;
            propsRef.current.onInteract(tag, uv);
          }
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysDown.delete(e.code);
    };

    const onWindowBlur = () => {
      keysDown.clear();
    };

    const onPointerDown = (e: PointerEvent) => {
      if (propsRef.current.isTitleMode) return;
      pointerDownPos = { x: e.clientX, y: e.clientY };
      lastLookPos = { x: e.clientX, y: e.clientY };
      updatePointer(e.clientX, e.clientY);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(vanCtrl.interactables, false);
      if (
        hits.length > 0 &&
        hits[0].object.userData.interactive === 'window' &&
        (e.pointerType === 'touch' || e.buttons === 1)
      ) {
        isDraggingWindow = true;
        activeLookPointerId = null;
        return;
      }
      if (activeLookPointerId === null && (e.pointerType === 'touch' || e.button === 0)) {
        activeLookPointerId = e.pointerId;
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch {
          // ignore capture failure on synthetic events
        }
      }
    };

    const endPointer = (e?: PointerEvent) => {
      if (isDraggingWindow) {
        isDraggingWindow = false;
      }
      if (e && activeLookPointerId === e.pointerId) {
        activeLookPointerId = null;
        try {
          canvas.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      } else if (!e) {
        activeLookPointerId = null;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (propsRef.current.isTitleMode) {
        setHoveredLabel(null);
        return;
      }

      if (isDraggingWindow && (e.pointerType === 'touch' || e.buttons === 1) && now - lastWipeAt > 75) {
        lastWipeAt = now;
        updatePointer(e.clientX, e.clientY);
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(vanCtrl.interactables, false);
        const winHit = hits.find((h) => h.object.userData.interactive === 'window');
        if (winHit && winHit.uv) {
          propsRef.current.onWipeWindow({ x: winHit.uv.x, y: winHit.uv.y });
        }
        return;
      }

      // First-person look drag (works cleanly on mouse drag & mobile swipe)
      if (activeLookPointerId === e.pointerId) {
        const dx = e.clientX - lastLookPos.x;
        const dy = e.clientY - lastLookPos.y;
        lastLookPos = { x: e.clientX, y: e.clientY };
        if (Math.abs(dx) > 0 || Math.abs(dy) > 0) {
          activePresetRef.current.dirty = false;
          setHoveredLabel(null);
          const sens = 0.0042 * propsRef.current.cameraSensitivity * (e.pointerType === 'touch' ? 1.25 : 1);
          targetYaw = normalizeYaw(targetYaw - dx * sens);
          targetPitch = clampPitch(targetPitch - dy * sens);
        }
        canvas.style.cursor = 'grabbing';
        return;
      }

      if (e.pointerType === 'touch') return;
      if (now - lastHoverAt < 90) return;
      lastHoverAt = now;

      updatePointer(e.clientX, e.clientY);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(vanCtrl.interactables, false);
      if (hits.length > 0) {
        canvas.style.cursor = 'pointer';
        const lbl = String(hits[0].object.userData.interactiveLabel || '');
        if (lbl) {
          setHoveredLabel({ text: lbl, x: e.clientX, y: e.clientY });
        }
      } else {
        canvas.style.cursor = 'grab';
        setHoveredLabel(null);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const wasWindowDrag = isDraggingWindow;
      endPointer(e);
      canvas.style.cursor = 'grab';
      if (propsRef.current.isTitleMode) return;
      const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (dist > 10 && !wasWindowDrag) return; // was a look swipe/drag

      if (dist <= 10) {
        updatePointer(e.clientX, e.clientY);
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(vanCtrl.interactables, false);
        if (hits.length > 0) {
          const tag = hits[0].object.userData.interactive as InteractiveTarget;
          const uv = hits[0].uv ? { x: hits[0].uv.x, y: hits[0].uv.y } : undefined;
          propsRef.current.onInteract(tag, uv);
        }
      }
    };

    // Subtle wheel forward/backward step inside cabin (always clamped to interior bounds!)
    const onWheel = (e: WheelEvent) => {
      if (propsRef.current.isTitleMode) return;
      if (e.ctrlKey) return;
      activePresetRef.current.dirty = false;
      const dir = e.deltaY > 0 ? -1 : 1;
      const next = stepFirstPersonMovement(
        { x: camera.position.x, y: camera.position.y, z: camera.position.z },
        camYaw,
        dir,
        0,
        0.14,
        1,
      );
      camera.position.set(next.x, next.y, next.z);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: true });

    // ResizeObserver for crisp full-bleed responsive rendering
    const resize = () => {
      const w = mount.clientWidth || window.innerWidth;
      const h = Math.max(1, mount.clientHeight || window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(mount);

    let disposed = false;
    let frameId = 0;
    let lastTime = performance.now();
    let elapsed = 0;
    let lastLabelSync = 0;
    let lastAttrSync = 0;
    let lastQuality = propsRef.current.quality;
    let lastSceneStateSig = '';

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (sync) {
        gl.flush();
        const poll = () => {
          if (disposed) {
            gl.deleteSync(sync);
            return;
          }
          const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    }

    function syncPlayersAndScene() {
      const p = propsRef.current;

      if (p.quality !== lastQuality) {
        lastQuality = p.quality;
        applyQuality(p.quality);
      }

      // Sync room scene state
      if (p.room) {
        const sig = `${p.room.timeOfDay}|${p.room.lamp.isOn}|${p.room.lamp.intensity}|${p.room.lamp.warmth}|${p.room.radio.isPlaying}|${p.room.radio.stationIndex}|${p.room.window.fogLevel}|${p.room.window.rainIntensity}|${p.room.window.curtainOpen}|${p.room.window.wipeSeed}|${p.room.window.clearedPatches.length}|${p.room.table.lanternOn}|${p.room.table.mugSteam}|${p.room.tv.mode}|${p.room.tv.videoId}|${p.room.tv.isPlaying}|${p.room.tv.volume}|${p.room.tv.activeMediaId}|${p.room.tv.activeMediaPage}|${p.screenVideoEl?.readyState ?? 0}|${p.mediaImageEl?.src ?? ''}`;
        if (sig !== lastSceneStateSig) {
          lastSceneStateSig = sig;
          vanCtrl.updateState({
            timeOfDay: p.room.timeOfDay,
            lamp: p.room.lamp,
            radio: p.room.radio,
            window: p.room.window,
            table: p.room.table,
            tv: p.room.tv,
            screenVideoEl: p.screenVideoEl,
            mediaImageEl: p.mediaImageEl,
          });
        }
      }

      // Sync active players -> 3D character rigs
      const liveIds = new Set(p.players.map((pl) => pl.id));
      for (const [id, entry] of charRigs.entries()) {
        if (!liveIds.has(id)) {
          vanCtrl.scene.remove(entry.rig.root);
          entry.rig.dispose();
          charRigs.delete(id);
        }
      }

      for (const pl of p.players) {
        const configHash = JSON.stringify(pl.character);
        let entry = charRigs.get(pl.id);
        if (!entry) {
          const rig = buildCharacter(pl.character, vanCtrl.contactShadowTex);
          rig.root.position.set(pl.x, pl.y, pl.z);
          rig.root.rotation.y = pl.rotationY;
          rig.updateAnimation(pl.action, 0, 5);
          vanCtrl.scene.add(rig.root);
          entry = {
            rig,
            configHash,
            targetX: pl.x,
            targetY: pl.y,
            targetZ: pl.z,
            targetRotY: pl.rotationY,
            action: pl.action,
          };
          charRigs.set(pl.id, entry);
        } else {
          if (entry.configHash !== configHash) {
            entry.rig.applyConfig(pl.character);
            entry.configHash = configHash;
          }
          entry.targetX = pl.x;
          entry.targetY = pl.y;
          entry.targetZ = pl.z;
          entry.targetRotY = pl.rotationY;
          entry.action = pl.action;
        }
      }
    }

    function updateTvOverlayAndOcclusion(
      overlayEl: HTMLDivElement,
      vw: number,
      vh: number,
      nowMs: number,
      youId: string,
    ) {
      const proj = vanCtrl.getTvScreenProjection(camera, vw, vh);
      if (!proj.visible) {
        overlayEl.style.visibility = 'hidden';
        overlayEl.style.opacity = '0';
        return;
      }

      const matrix = computeQuadMatrix3d(TV_OVERLAY_WIDTH, TV_OVERLAY_HEIGHT, proj.corners);
      if (!matrix) {
        overlayEl.style.visibility = 'hidden';
        overlayEl.style.opacity = '0';
        return;
      }

      // Compute exact 3D occlusion polygons from scene furniture + visible player rigs sitting in front of TV plane
      const invH = computeScreenToTvHomography(proj.corners, TV_OVERLAY_WIDTH, TV_OVERLAY_HEIGHT);
      let occludedCount = 0;

      if (maskCtx && invH && nowMs - lastMaskBuildAt > (isSoftwareGl ? 120 : 32)) {
        lastMaskBuildAt = nowMs;
        _tvNormalV.set(proj.normal.x, proj.normal.y, proj.normal.z);
        _tvCenterV.set(proj.center.x, proj.center.y, proj.center.z);
        const camToTvDist = camera.position.distanceTo(_tvCenterV);

        const hullsToCut: Point2D[][] = [];

        const testOccluder = (obj: THREE.Object3D) => {
          if (!obj.visible) return;
          _occBox.setFromObject(obj);
          if (_occBox.isEmpty()) return;

          // Quick reject: skip boxes completely behind the TV plane or farther than the TV from camera
          let closerInFront = false;
          const xs = [_occBox.min.x, _occBox.max.x];
          const ys = [_occBox.min.y, _occBox.max.y];
          const zs = [_occBox.min.z, _occBox.max.z];

          const tvPts: Point2D[] = [];
          for (let ix = 0; ix < 2; ix++) {
            for (let iy = 0; iy < 2; iy++) {
              for (let iz = 0; iz < 2; iz++) {
                _occCorner.set(xs[ix], ys[iy], zs[iz]);
                _toOcc.copy(_occCorner).sub(_tvCenterV);
                const planeDist = _toOcc.dot(_tvNormalV);
                const distToCam = _occCorner.distanceTo(camera.position);
                if (planeDist > 0.035 && distToCam < camToTvDist - 0.03) {
                  closerInFront = true;
                }
                _occCamSpace.copy(_occCorner).applyMatrix4(camera.matrixWorldInverse);
                if (_occCamSpace.z >= -0.15) continue;
                _occCorner.project(camera);
                if (!Number.isFinite(_occCorner.x) || !Number.isFinite(_occCorner.y)) continue;
                const sx = (_occCorner.x + 1) * 0.5 * vw;
                const sy = (1 - _occCorner.y) * 0.5 * vh;
                const uv = applyHomography(invH, { x: sx, y: sy });
                if (uv) tvPts.push(uv);
              }
            }
          }

          if (!closerInFront || tvPts.length < 3) return;
          const hull = convexHull2D(tvPts);
          if (polygonMayOverlapRect(hull, TV_OVERLAY_WIDTH, TV_OVERLAY_HEIGHT)) {
            hullsToCut.push(hull);
          }
        };

        for (let i = 0; i < vanCtrl.occluders.length; i++) {
          testOccluder(vanCtrl.occluders[i]);
        }
        for (const [id, entry] of charRigs.entries()) {
          // Never let the local player's own avatar occlude their First-Person TV view
          if (id === youId) continue;
          if (!entry.rig.root.visible) continue;
          testOccluder(entry.rig.root);
        }

        occludedCount = hullsToCut.length;

        if (occludedCount === 0) {
          if (lastMaskState !== 'none') {
            lastMaskState = 'none';
            overlayEl.style.maskImage = 'none';
            (overlayEl.style as CSSStyleDeclaration & { webkitMaskImage?: string }).webkitMaskImage = 'none';
          }
        } else {
          maskCtx.globalCompositeOperation = 'source-over';
          maskCtx.clearRect(0, 0, MASK_W, MASK_H);
          maskCtx.fillStyle = '#ffffff';
          maskCtx.fillRect(0, 0, MASK_W, MASK_H);
          maskCtx.globalCompositeOperation = 'destination-out';
          maskCtx.fillStyle = '#000000';
          for (const hull of hullsToCut) {
            maskCtx.beginPath();
            maskCtx.moveTo(hull[0].x * MASK_SCALE_X, hull[0].y * MASK_SCALE_Y);
            for (let k = 1; k < hull.length; k++) {
              maskCtx.lineTo(hull[k].x * MASK_SCALE_X, hull[k].y * MASK_SCALE_Y);
            }
            maskCtx.closePath();
            maskCtx.fill();
          }

          // Check whether TV screen is effectively 100% hidden behind closer 3D objects
          const data = maskCtx.getImageData(0, 0, MASK_W, MASK_H).data;
          let visibleSamples = 0;
          let totalSamples = 0;
          for (let py = 4; py < MASK_H; py += 9) {
            for (let px = 4; px < MASK_W; px += 16) {
              totalSamples += 1;
              if (data[(py * MASK_W + px) * 4 + 3] > 20) visibleSamples += 1;
            }
          }
          if (totalSamples > 0 && visibleSamples / totalSamples < 0.04) {
            overlayEl.style.visibility = 'hidden';
            overlayEl.style.opacity = '0';
            lastMaskState = 'hidden';
            return;
          }

          const url = `url(${maskCanvas.toDataURL('image/png')})`;
          if (lastMaskState !== url) {
            lastMaskState = url;
            overlayEl.style.maskImage = url;
            overlayEl.style.maskSize = '100% 100%';
            overlayEl.style.maskRepeat = 'no-repeat';
            const styleExt = overlayEl.style as CSSStyleDeclaration & {
              webkitMaskImage?: string;
              webkitMaskSize?: string;
              webkitMaskRepeat?: string;
            };
            styleExt.webkitMaskImage = url;
            styleExt.webkitMaskSize = '100% 100%';
            styleExt.webkitMaskRepeat = 'no-repeat';
          }
        }
      } else if (lastMaskState === 'hidden') {
        overlayEl.style.visibility = 'hidden';
        overlayEl.style.opacity = '0';
        return;
      }

      overlayEl.style.visibility = 'visible';
      overlayEl.style.opacity = '1';
      overlayEl.style.transform = matrix;
    }

    function tick() {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      elapsed += dt;

      const p = propsRef.current;
      syncPlayersAndScene();

      if (p.isTitleMode) {
        // Gentle cinematic interior sway on the Title Screen (strictly inside bounds)
        const sway = resolveCameraPosition({
          x: 1.42 + Math.sin(elapsed * 0.22) * 0.14,
          y: 1.34 + Math.cos(elapsed * 0.18) * 0.04,
          z: 0.72 + Math.cos(elapsed * 0.2) * 0.12,
        });
        camera.position.set(sway.x, sway.y, sway.z);
        const look = computeLookAngles(sway, { x: -0.36, y: 0.94, z: -0.38 });
        camYaw = look.yaw;
        camPitch = look.pitch;
        targetYaw = look.yaw;
        targetPitch = look.pitch;
        camera.rotation.set(camPitch, camYaw, 0, 'YXZ');
      } else {
        // Smooth preset glide when triggered by HUD buttons
        if (activePresetRef.current.dirty) {
          setHoveredLabel(null);
          const preset = CAMERA_PRESETS[activePresetRef.current.preset];
          const clampedGoal = resolveCameraPosition({
            x: preset.pos[0],
            y: preset.pos[1],
            z: preset.pos[2],
          });
          const goalLook = computeLookAngles(clampedGoal, {
            x: preset.target[0],
            y: preset.target[1],
            z: preset.target[2],
          });
          _targetPos.set(clampedGoal.x, clampedGoal.y, clampedGoal.z);
          const k = 1 - Math.exp(-7.5 * dt);
          camera.position.lerp(_targetPos, k);

          let dYaw = normalizeYaw(goalLook.yaw - targetYaw);
          targetYaw = normalizeYaw(targetYaw + dYaw * k);
          targetPitch = clampPitch(targetPitch + (goalLook.pitch - targetPitch) * k);

          if (camera.position.distanceTo(_targetPos) < 0.025 && Math.abs(dYaw) < 0.025 && Math.abs(goalLook.pitch - targetPitch) < 0.025) {
            activePresetRef.current.dirty = false;
          }
        } else {
          // Live First-Person WASD / Arrow / Mobile Virtual Joystick movement
          let fwd = joystickRef.current.y;
          let strafe = joystickRef.current.x;
          if (keysDown.has('KeyW') || keysDown.has('ArrowUp')) fwd += 1;
          if (keysDown.has('KeyS') || keysDown.has('ArrowDown')) fwd -= 1;
          if (keysDown.has('KeyD') || keysDown.has('ArrowRight')) strafe += 1;
          if (keysDown.has('KeyA') || keysDown.has('ArrowLeft')) strafe -= 1;

          if (Math.abs(fwd) > 0.01 || Math.abs(strafe) > 0.01) {
            const moved = stepFirstPersonMovement(
              { x: camera.position.x, y: camera.position.y, z: camera.position.z },
              camYaw,
              fwd,
              strafe,
              1.65,
              dt,
            );
            camera.position.set(moved.x, moved.y, moved.z);
          }

          // Smooth sit/stand eye height transition
          if (seatedTransitionRef.current.targetY !== null) {
            const kY = 1 - Math.exp(-6.5 * dt);
            const nextY = camera.position.y + (seatedTransitionRef.current.targetY - camera.position.y) * kY;
            camera.position.y = nextY;
            if (Math.abs(seatedTransitionRef.current.targetY - nextY) < 0.01) {
              seatedTransitionRef.current.targetY = null;
            }
          }
        }

        // Smoothly damp look yaw/pitch
        const lookDamp = isSoftwareGl ? 1 : 1 - Math.exp(-16 * dt);
        const yawDiff = normalizeYaw(targetYaw - camYaw);
        camYaw = normalizeYaw(camYaw + yawDiff * lookDamp);
        camPitch = clampPitch(camPitch + (targetPitch - camPitch) * lookDamp);
        camera.rotation.set(camPitch, camYaw, 0, 'YXZ');

        // Final hard sphere-vs-hull & obstacle boundary enforcement every frame (zero wall clipping!)
        const finalSafe = resolveCameraPosition({
          x: camera.position.x,
          y: camera.position.y,
          z: camera.position.z,
        });
        camera.position.set(finalSafe.x, finalSafe.y, finalSafe.z);
      }

      // Smoothly move & animate all characters (hide own rig only if camera sits inside its head)
      const posDamp = 1 - Math.exp(-7.5 * dt);
      for (const [id, entry] of charRigs.entries()) {
        entry.rig.root.position.x += (entry.targetX - entry.rig.root.position.x) * posDamp;
        entry.rig.root.position.y += (entry.targetY - entry.rig.root.position.y) * posDamp;
        entry.rig.root.position.z += (entry.targetZ - entry.rig.root.position.z) * posDamp;

        let diff = entry.targetRotY - entry.rig.root.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        entry.rig.root.rotation.y += diff * posDamp;

        entry.rig.updateAnimation(entry.action, elapsed, dt);

        if (id === p.youId && !p.isTitleMode) {
          const dHead = camera.position.distanceTo(entry.rig.headAnchor);
          entry.rig.root.visible = dHead > 0.42;
        } else {
          entry.rig.root.visible = true;
        }
      }

      vanCtrl.updateFrame(dt, elapsed);
      renderer.render(vanCtrl.scene, camera);

      // Update live YouTube TV 3D transform + real-time 3D occlusion mask
      const overlayEl = p.tvOverlayRef?.current;
      if (overlayEl) {
        const vw = mount?.clientWidth || window.innerWidth;
        const vh = mount?.clientHeight || window.innerHeight;
        const showYoutubeOnTv = !p.isTitleMode && p.room?.tv.mode === 'youtube' && Boolean(p.room?.tv.videoId);
        if (showYoutubeOnTv) {
          updateTvOverlayAndOcclusion(overlayEl, vw, vh, now, p.youId);
        } else {
          overlayEl.style.visibility = 'hidden';
          overlayEl.style.opacity = '0';
          if (lastMaskState !== 'none') {
            lastMaskState = 'none';
            overlayEl.style.maskImage = 'none';
            (overlayEl.style as CSSStyleDeclaration & { webkitMaskImage?: string }).webkitMaskImage = 'none';
          }
        }
      }

      // Throttled center-aim interaction hint for [E] key
      if (!p.isTitleMode && now - lastAimCheckAt > 180) {
        lastAimCheckAt = now;
        raycaster.setFromCamera(_centerRay, camera);
        const hits = raycaster.intersectObjects(vanCtrl.interactables, false);
        if (hits.length > 0 && hits[0].distance <= 2.9) {
          const tag = hits[0].object.userData.interactive as InteractiveTarget;
          const label = String(hits[0].object.userData.interactiveLabel || '').split('·')[0].trim();
          const uv = hits[0].uv ? { x: hits[0].uv.x, y: hits[0].uv.y } : undefined;
          currentAimHit = { tag, label, uv };
          setAimPrompt(`[E] ${label}`);
        } else {
          currentAimHit = null;
          setAimPrompt(null);
        }
      }

      // Throttled world coords attribute for automated interior-boundary verification
      if (rootRef.current && now - lastAttrSync > 220) {
        lastAttrSync = now;
        rootRef.current.dataset.cameraPos = `${camera.position.x.toFixed(3)},${camera.position.y.toFixed(3)},${camera.position.z.toFixed(3)}`;
        rootRef.current.dataset.cameraYaw = camYaw.toFixed(3);
        rootRef.current.dataset.cameraPitch = camPitch.toFixed(3);
      }

      // Throttle React world-to-screen label projection to ~12 Hz
      if (!p.isTitleMode && p.showPlayerLabels && now - lastLabelSync > 85) {
        lastLabelSync = now;
        const w = mount?.clientWidth || window.innerWidth;
        const h = mount?.clientHeight || window.innerHeight;
        const nextLabels: LabelPos[] = [];
        for (const pl of p.players) {
          const entry = charRigs.get(pl.id);
          if (!entry || !entry.rig.root.visible) continue;
          _projVec.copy(entry.rig.headAnchor);
          _projVec.project(camera);
          if (_projVec.z >= -1 && _projVec.z <= 1) {
            const sx = ((_projVec.x + 1) / 2) * w;
            const sy = (-(_projVec.y - 1) / 2) * h;
            nextLabels.push({
              id: pl.id,
              name: pl.nickname,
              x: sx,
              y: sy,
              isYou: pl.id === p.youId,
              isHost: pl.isHost,
              isMuted: pl.isMuted,
              isSpeaking: pl.isSpeaking,
              reaction: pl.lastReaction && Date.now() - pl.lastReaction.timestamp < 2400 ? pl.lastReaction : undefined,
            });
          }
        }
        setPlayerLabels(nextLabels);
      } else if ((p.isTitleMode || !p.showPlayerLabels) && playerLabels.length > 0) {
        setPlayerLabels([]);
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    frameId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      for (const entry of charRigs.values()) {
        entry.rig.dispose();
      }
      charRigs.clear();
      vanCtrl.dispose();
      renderer.dispose();
      if (canvas.parentElement === mount) {
        mount.removeChild(canvas);
      }
    };
  }, []);

  // Mobile Virtual Joystick handlers (zero re-renders during drag)
  const updateJoystick = (clientX: number, clientY: number) => {
    const base = joyBaseRef.current;
    const knob = joyKnobRef.current;
    if (!base || !knob) return;
    const rect = base.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.34;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    joystickRef.current.x = dx / maxR;
    joystickRef.current.y = -dy / maxR;
    activePresetRef.current.dirty = false;
  };

  const resetJoystick = () => {
    joyPointerIdRef.current = null;
    joystickRef.current.x = 0;
    joystickRef.current.y = 0;
    if (joyKnobRef.current) {
      joyKnobRef.current.style.transform = 'translate(0px, 0px)';
    }
  };

  if (webglFailed) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-[#181310] text-[#e7ddd0] p-6 text-center">
        <div className="max-w-sm">
          <h2 className="font-display text-2xl mb-2">3D View Unavailable</h2>
          <p className="text-sm text-[#b2a392]">Your browser could not initialize WebGL. Please enable hardware acceleration or try a modern browser.</p>
        </div>
      </div>
    );
  }

  return (
    <div ref={rootRef} className="fixed inset-0 overflow-hidden bg-[#110e0c]" data-testid="van-viewport">
      {/* Isolated WebGL canvas mount */}
      <div ref={mountRef} className="w-full h-full" />

      {/* Projected world-to-screen player nameplates & emoji reactions */}
      {!props.isTitleMode && props.showPlayerLabels && (
        <div className="pointer-events-none fixed inset-0 overflow-hidden">
          {playerLabels.map((lbl) => (
            <div
              key={lbl.id}
              className="absolute -translate-x-1/2 -translate-y-full flex flex-col items-center gap-1"
              style={{ left: `${lbl.x}px`, top: `${lbl.y}px` }}
            >
              {lbl.reaction && (
                <div key={lbl.reaction.timestamp} className="animate-reaction text-2xl leading-none">
                  {lbl.reaction.emoji}
                </div>
              )}
              <div
                className="px-2 py-0.5 rounded-md text-[11px] font-medium whitespace-nowrap text-[#f6f0e8]"
                style={{
                  backgroundColor: lbl.isSpeaking ? 'rgba(217, 138, 78, 0.88)' : 'rgba(20, 16, 14, 0.78)',
                  border: lbl.isSpeaking ? '1px solid rgba(255, 226, 188, 0.55)' : '1px solid rgba(246, 240, 232, 0.14)',
                }}
              >
                {lbl.name}
                {lbl.isYou ? ' · You' : ''}
                {lbl.isHost ? ' · Host' : ''}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Subtle center aim interact hint for keyboard [E] (desktop, raised above Hide Controls handle) */}
      {!props.isTitleMode && !props.hudHidden && aimPrompt && (
        <div
          className="hidden sm:flex pointer-events-none fixed bottom-32 left-1/2 -translate-x-1/2 z-20 px-2.5 py-1 rounded-md text-[11px] font-medium text-[#f6f0e8] items-center gap-1.5"
          style={{
            backgroundColor: 'rgba(22, 17, 14, 0.86)',
            border: '1px solid rgba(232, 164, 104, 0.35)',
          }}
        >
          {aimPrompt}
        </div>
      )}

      {/* Mobile virtual thumbstick for smooth interior walking (hidden on desktop mouse screens) */}
      {!props.isTitleMode && !props.hudHidden && (
        <div
          ref={joyBaseRef}
          aria-label="Move joystick"
          data-testid="mobile-joystick"
          className="hidden [@media(pointer:coarse)]:flex [@media(max-width:639px)]:flex fixed bottom-20 left-4 z-25 w-20 h-20 rounded-full items-center justify-center touch-none select-none"
          style={{
            backgroundColor: 'rgba(22, 17, 14, 0.52)',
            border: '1px solid rgba(246, 240, 232, 0.22)',
            left: 'max(1rem, env(safe-area-inset-left))',
            bottom: 'max(5rem, calc(env(safe-area-inset-bottom) + 4.5rem))',
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
            joyPointerIdRef.current = e.pointerId;
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore
            }
            updateJoystick(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (joyPointerIdRef.current !== e.pointerId) return;
            e.stopPropagation();
            updateJoystick(e.clientX, e.clientY);
          }}
          onPointerUp={(e) => {
            if (joyPointerIdRef.current === e.pointerId) {
              e.stopPropagation();
              resetJoystick();
            }
          }}
          onPointerCancel={resetJoystick}
        >
          <div
            ref={joyKnobRef}
            className="w-8 h-8 rounded-full pointer-events-none"
            style={{
              backgroundColor: 'rgba(232, 164, 104, 0.82)',
              border: '1.5px solid rgba(20, 16, 14, 0.8)',
            }}
          />
        </div>
      )}

      {/* Subtle hover affordance tooltip */}
      {hoveredLabel && !props.isTitleMode && (
        <div
          className="pointer-events-none fixed z-20 px-2.5 py-1 rounded-md text-xs text-[#f6f0e8] whitespace-nowrap"
          style={{
            left: `${hoveredLabel.x + 14}px`,
            top: `${hoveredLabel.y - 12}px`,
            backgroundColor: 'rgba(22, 17, 14, 0.9)',
            border: '1px solid rgba(232, 164, 104, 0.3)',
          }}
        >
          {hoveredLabel.text}
        </div>
      )}
    </div>
  );
}
