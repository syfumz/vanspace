import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type {
  EnvironmentPreset,
  InteractiveTarget,
  PlayerState,
  QualityPreset,
  RainPreset,
  RoomState,
} from '../shared/types';
import { buildVanScene, type VanSceneController } from '../three/buildVanScene';
import type { RestModeState } from '../shared/restMode';
import type { CampingState } from '../shared/camping';
import { buildCharacter, type CharacterRig } from '../three/buildCharacter';
import { computeQuadMatrix3d } from '../shared/homography';
import {
  clampLookAngles,
  computeLookAngles,
  getSafePovState,
  normalizeYaw,
  resolveCameraPosition,
  shortestAngleDelta,
  type PovPresetId,
  type Vec3,
} from '../shared/cameraBounds';
import {
  applyHomography,
  computeScreenToTvHomography,
  convexHull2D,
  filterSafeTvOccluderPoints,
  isCameraInsideOrGrazingBox,
  polygonMayOverlapRect,
  type Point2D,
  type ProjectedCornerSample,
} from '../shared/tvOcclusion';
import {
  brakeToPark,
  createInitialTravelState,
  jumpToZone,
  setContinuousCruise,
  startTravel,
  stepTravelState,
  triggerRoadEvent,
  type TravelPhase,
  type TravelState,
} from '../shared/travelEngine';
import type { WorldZoneId } from '../shared/worldZones';
import type { RoadEventType } from '../shared/roadEvents';
import {
  getShortInteractLabel,
  type CabinInteractState,
} from '../shared/cabinInteractables';

export const TV_OVERLAY_WIDTH = 640;
export const TV_OVERLAY_HEIGHT = 360;

export interface ViewTrigger {
  target: PovPresetId;
  nonce: number;
}

export interface TravelTarget {
  destination: EnvironmentPreset;
  nonce: number;
}

export interface ZoneJumpTarget {
  zone: WorldZoneId;
  nonce: number;
}

export interface RoadEventTrigger {
  event: RoadEventType;
  nonce: number;
}

export interface TravelStatusSnapshot {
  phase: TravelPhase;
  destination: EnvironmentPreset;
  activeBiome: EnvironmentPreset;
  activeZone: WorldZoneId;
  worldS: number;
  isContinuousCruise: boolean;
  eventLabel: string;
  speedKmh: number;
  progress: number;
}

export interface VanViewportProps {
  room: RoomState | null;
  players: PlayerState[];
  youId: string;
  viewTrigger: ViewTrigger;
  travelTarget: TravelTarget;
  continuousCruise?: boolean;
  zoneJumpTarget?: ZoneJumpTarget;
  roadEventTrigger?: RoadEventTrigger;
  activePov: PovPresetId;
  isFocusTv: boolean;
  isTitleMode: boolean;
  isSeated: boolean;
  hudHidden: boolean;
  quality: QualityPreset;
  environmentPreset: EnvironmentPreset;
  rainPreset: RainPreset;
  cameraSensitivity: number;
  showPlayerLabels: boolean;
  screenVideoEl: HTMLVideoElement | null;
  mediaImageEl: HTMLImageElement | null;
  tvOverlayRef?: React.RefObject<HTMLDivElement | null>;
  cabinState?: CabinInteractState;
  restMode?: RestModeState;
  camping?: CampingState;
  parkTarget?: { destination: EnvironmentPreset; nonce: number };
  selectedTarget?: InteractiveTarget | null;
  onThunder?: (delayMs: number) => void;
  onTunnelFactor?: (factor: number) => void;
  onTravelUpdate?: (snapshot: TravelStatusSnapshot) => void;
  onParkingArrived?: () => void;
  onManualLook?: () => void;
  onSelectTarget?: (target: InteractiveTarget | null, uv?: { x: number; y: number }) => void;
  onInteract: (target: InteractiveTarget, uv?: { x: number; y: number }) => void;
  onWipeWindow: (uv: { x: number; y: number }) => void;
}

const DEFAULT_POV = getSafePovState('default');

const _projVec = new THREE.Vector3();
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

  const [hoveredLabel, setHoveredLabel] = useState<{ text: string; x: number; y: number } | null>(null);
  const [aimPrompt, setAimPrompt] = useState<string | null>(null);
  const [playerLabels, setPlayerLabels] = useState<LabelPos[]>([]);
  const [webglFailed, setWebglFailed] = useState(false);

  // Decoupled POV camera transition state (smoothly moves position + rotation; never teleports!)
  const povTransitionRef = useRef<{
    target: PovPresetId;
    nonce: number;
    pending: boolean;
    active: boolean;
    startMs: number;
    durationMs: number;
    startPos: Vec3;
    startYaw: number;
    startPitch: number;
    goal: ReturnType<typeof getSafePovState>;
  }>({
    target: props.viewTrigger.target,
    nonce: props.viewTrigger.nonce,
    pending: false,
    active: false,
    startMs: 0,
    durationMs: 820,
    startPos: { ...DEFAULT_POV.position },
    startYaw: DEFAULT_POV.yaw,
    startPitch: DEFAULT_POV.pitch,
    goal: DEFAULT_POV,
  });

  useEffect(() => {
    if (povTransitionRef.current.nonce !== props.viewTrigger.nonce) {
      // Safely cancel any in-progress transition and queue the newest POV target
      const goal = getSafePovState(props.viewTrigger.target);
      povTransitionRef.current.target = props.viewTrigger.target;
      povTransitionRef.current.nonce = props.viewTrigger.nonce;
      povTransitionRef.current.goal = goal;
      povTransitionRef.current.pending = true;
      povTransitionRef.current.active = true;
    }
  }, [props.viewTrigger.nonce, props.viewTrigger.target]);

  // Decoupled camper van travel state (never resets active camera POV!)
  const travelRef = useRef<TravelState>(createInitialTravelState(props.environmentPreset));
  const lastTravelNonceRef = useRef(props.travelTarget.nonce);

  useEffect(() => {
    if (lastTravelNonceRef.current !== props.travelTarget.nonce) {
      lastTravelNonceRef.current = props.travelTarget.nonce;
      travelRef.current = startTravel(travelRef.current, props.travelTarget.destination);
    }
  }, [props.travelTarget.nonce, props.travelTarget.destination]);

  const lastCruiseRef = useRef<boolean>(Boolean(props.continuousCruise));
  useEffect(() => {
    const nextCruise = Boolean(props.continuousCruise);
    if (nextCruise !== lastCruiseRef.current) {
      lastCruiseRef.current = nextCruise;
      travelRef.current = setContinuousCruise(travelRef.current, nextCruise);
    }
  }, [props.continuousCruise]);

  const lastZoneJumpNonceRef = useRef<number>(props.zoneJumpTarget?.nonce ?? 0);
  useEffect(() => {
    const zj = props.zoneJumpTarget;
    if (zj && zj.nonce !== lastZoneJumpNonceRef.current) {
      lastZoneJumpNonceRef.current = zj.nonce;
      travelRef.current = jumpToZone(travelRef.current, zj.zone);
    }
  }, [props.zoneJumpTarget?.nonce, props.zoneJumpTarget?.zone]);

  const lastEventNonceRef = useRef<number>(props.roadEventTrigger?.nonce ?? 0);
  useEffect(() => {
    const ev = props.roadEventTrigger;
    if (ev && ev.nonce !== lastEventNonceRef.current) {
      lastEventNonceRef.current = ev.nonce;
      travelRef.current = triggerRoadEvent(travelRef.current, ev.event);
    }
  }, [props.roadEventTrigger?.nonce, props.roadEventTrigger?.event]);

  const lastParkNonceRef = useRef<number>(props.parkTarget?.nonce ?? 0);
  const parkingPendingRef = useRef<boolean>(false);
  useEffect(() => {
    const pt = props.parkTarget;
    if (pt && pt.nonce !== lastParkNonceRef.current) {
      lastParkNonceRef.current = pt.nonce;
      travelRef.current = brakeToPark(travelRef.current, pt.destination);
      parkingPendingRef.current = true;
    }
  }, [props.parkTarget?.nonce, props.parkTarget?.destination]);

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
    vanCtrl.setThunderHandler((delayMs) => propsRef.current.onThunder?.(delayMs));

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
      210,
    );
    camera.rotation.order = 'YXZ';

    // Active First-Person POV anchor & look-bounds state (decoupled from look-around controls)
    const activeAnchor: Vec3 = { ...DEFAULT_POV.position };
    let currentCenterYaw = DEFAULT_POV.centerYaw;
    let currentYawLimit = DEFAULT_POV.yawOffsetLimit;
    let currentPitchMin = DEFAULT_POV.pitchMin;
    let currentPitchMax = DEFAULT_POV.pitchMax;
    camera.position.set(activeAnchor.x, activeAnchor.y, activeAnchor.z);
    let camYaw = DEFAULT_POV.yaw;
    let camPitch = DEFAULT_POV.pitch;
    let targetYaw = DEFAULT_POV.yaw;
    let targetPitch = DEFAULT_POV.pitch;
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
      if (e.code === 'KeyE') {
        if (currentAimHit) {
          propsRef.current.onInteract(currentAimHit.tag, currentAimHit.uv);
        } else {
          raycaster.setFromCamera(_centerRay, camera);
          const hits = raycaster.intersectObjects(vanCtrl.interactables, false);
          if (hits.length > 0 && hits[0].distance <= 3.6) {
            const tag = hits[0].object.userData.interactive as InteractiveTarget;
            const uv = hits[0].uv ? { x: hits[0].uv.x, y: hits[0].uv.y } : undefined;
            propsRef.current.onInteract(tag, uv);
          }
        }
      }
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

      // First-person look drag (paused cleanly during POV travel; resumes automatically upon arrival!)
      if (activeLookPointerId === e.pointerId) {
        const dx = e.clientX - lastLookPos.x;
        const dy = e.clientY - lastLookPos.y;
        lastLookPos = { x: e.clientX, y: e.clientY };
        if (povTransitionRef.current.active) {
          return;
        }
        if (Math.abs(dx) > 0 || Math.abs(dy) > 0) {
          setHoveredLabel(null);
          const sens = 0.0042 * propsRef.current.cameraSensitivity * (e.pointerType === 'touch' ? 1.28 : 1);
          const next = clampLookAngles(
            targetYaw - dx * sens,
            targetPitch - dy * sens,
            currentCenterYaw,
            currentYawLimit,
            currentPitchMin,
            currentPitchMax,
          );
          targetYaw = next.yaw;
          targetPitch = next.pitch;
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
          if (propsRef.current.onSelectTarget) {
            propsRef.current.onSelectTarget(tag, uv);
          } else {
            propsRef.current.onInteract(tag, uv);
          }
        } else {
          propsRef.current.onSelectTarget?.(null);
        }
      }
    };

    const onPointerCancel = (e: PointerEvent) => {
      endPointer(e);
      canvas.style.cursor = 'grab';
    };

    window.addEventListener('keydown', onKeyDown);
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerCancel);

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
    let fpsFrameCount = 0;
    let fpsWindowStart = performance.now();
    let smoothedFps = 0;
    let lastQuality = propsRef.current.quality;
    let lastSceneStateSig = '';
    let wasTitleMode = propsRef.current.isTitleMode;
    let lastTravelReportAt = 0;
    let lastReportedPhase: TravelPhase = 'idle';
    let recentRainTimer = 0;
    let lastTunnelReported = -1;
    let lastDatasetAt = 0;
    let lastReportedBiome: EnvironmentPreset = travelRef.current.activeBiome;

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

      // Sync room scene state (outdoorWorlds handles continuous dual-biome transitions every frame without snapping)
      if (p.room) {
        const trv = travelRef.current;
        const isMidPointTrip =
          !p.isTitleMode &&
          !trv.isContinuousCruise &&
          trv.origin !== trv.destination &&
          (trv.phase === 'departing' || trv.phase === 'cruising' || trv.phase === 'approaching');
        const renderedEnv = p.isTitleMode ? p.environmentPreset : isMidPointTrip ? trv.origin : trv.activeBiome;
        const cabin = p.cabinState;
        const cabinSig = cabin
          ? `${cabin.sideDoorOpen}|${cabin.leftWindowOpen}|${cabin.rightWindowOpen}|${cabin.cabWindowOpen}|${cabin.acOn}|${cabin.tvPowerOn}|${cabin.fridgeOpen}|${cabin.consoleDoorsOpen}|${cabin.overheadDoorsOpen.join('')}|${cabin.sofaDrawersOpen.join('')}|${cabin.gloveboxOpen}|${cabin.cupPlaced}|${p.selectedTarget ?? ''}`
          : '';
        const restSig = p.restMode
          ? `${p.restMode.mode}|${p.restMode.ambientLightOn}|${p.restMode.relaxSoundsOn}|${p.restMode.relaxSoundscape}`
          : '';
        const campSig = p.camping
          ? `${p.camping.active}|${p.camping.phase}|${p.camping.locationId}|${p.camping.timePreset}|${p.camping.exteriorLightsOn}|${p.camping.engineOn}|${p.camping.campingChairsOpen}|${p.camping.campingTableOpen}|${p.camping.campingLanternOn}|${p.camping.campfireOn}|${p.camping.relaxingOutside}`
          : '';
        const sig = `${renderedEnv}|${p.rainPreset}|${p.room.timeOfDay}|${p.room.lamp.isOn}|${p.room.lamp.intensity}|${p.room.lamp.warmth}|${p.room.radio.isPlaying}|${p.room.radio.stationIndex}|${p.room.window.fogLevel}|${p.room.window.rainIntensity}|${p.room.window.curtainOpen}|${p.room.window.wipeSeed}|${p.room.window.clearedPatches.length}|${p.room.table.lanternOn}|${p.room.table.mugSteam}|${p.room.tv.mode}|${p.room.tv.videoId}|${p.room.tv.isPlaying}|${p.room.tv.volume}|${p.room.tv.activeMediaId}|${p.room.tv.activeMediaPage}|${p.screenVideoEl?.readyState ?? 0}|${p.mediaImageEl?.src ?? ''}|${cabinSig}|${restSig}|${campSig}`;
        if (sig !== lastSceneStateSig) {
          lastSceneStateSig = sig;
          vanCtrl.updateState({
            environmentPreset: renderedEnv,
            rainPreset: p.rainPreset,
            timeOfDay: p.room.timeOfDay,
            lamp: p.room.lamp,
            radio: p.room.radio,
            window: p.room.window,
            table: p.room.table,
            tv: p.room.tv,
            cabin: p.cabinState,
            restMode: p.restMode,
            camping: p.camping,
            selectedTarget: p.selectedTarget ?? null,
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
      activePov: PovPresetId,
      forceRebuild: boolean,
    ) {
      const clearHiddenMask = () => {
        if (lastMaskState !== 'none') {
          lastMaskState = 'none';
          overlayEl.style.maskImage = 'none';
          (overlayEl.style as CSSStyleDeclaration & { webkitMaskImage?: string }).webkitMaskImage = 'none';
        }
      };

      const proj = vanCtrl.getTvScreenProjection(camera, vw, vh);
      if (!proj.visible) {
        overlayEl.style.visibility = 'hidden';
        overlayEl.style.opacity = '0';
        clearHiddenMask();
        return;
      }

      const matrix = computeQuadMatrix3d(TV_OVERLAY_WIDTH, TV_OVERLAY_HEIGHT, proj.corners);
      if (!matrix) {
        overlayEl.style.visibility = 'hidden';
        overlayEl.style.opacity = '0';
        clearHiddenMask();
        return;
      }

      // Compute exact 3D occlusion polygons from scene furniture + visible player rigs sitting in front of TV plane
      const invH = computeScreenToTvHomography(proj.corners, TV_OVERLAY_WIDTH, TV_OVERLAY_HEIGHT);
      let occludedCount = 0;

      const maskThrottleMs = isSoftwareGl ? 120 : 32;
      if (maskCtx && invH && (forceRebuild || lastMaskState === 'hidden' || nowMs - lastMaskBuildAt > maskThrottleMs)) {
        lastMaskBuildAt = nowMs;
        _tvNormalV.set(proj.normal.x, proj.normal.y, proj.normal.z);
        _tvCenterV.set(proj.center.x, proj.center.y, proj.center.z);
        const camToTvDist = camera.position.distanceTo(_tvCenterV);

        const hullsToCut: Point2D[][] = [];

        const testOccluder = (obj: THREE.Object3D) => {
          if (!obj.visible) return;
          // Never let the captain seat the viewer is currently sitting in occlude their TV view
          if (activePov === 'seat' && obj.userData.occluderSeat === 'passenger') return;
          _occBox.setFromObject(obj);
          if (_occBox.isEmpty()) return;
          // Skip geometry enclosing or grazing the camera lens so near-plane clipping cannot blanket the TV
          if (isCameraInsideOrGrazingBox(camera.position, _occBox.min, _occBox.max, 0.14)) return;

          // Quick reject: skip boxes completely behind the TV plane or farther than the TV from camera
          let closerInFront = false;
          const xs = [_occBox.min.x, _occBox.max.x];
          const ys = [_occBox.min.y, _occBox.max.y];
          const zs = [_occBox.min.z, _occBox.max.z];

          const cornerSamples: ProjectedCornerSample[] = [];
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
                if (_occCamSpace.z >= -0.25) continue;
                _occCorner.project(camera);
                if (!Number.isFinite(_occCorner.x) || !Number.isFinite(_occCorner.y)) continue;
                const sx = (_occCorner.x + 1) * 0.5 * vw;
                const sy = (1 - _occCorner.y) * 0.5 * vh;
                const uv = applyHomography(invH, { x: sx, y: sy });
                if (uv) cornerSamples.push({ uv, camZ: _occCamSpace.z });
              }
            }
          }

          if (!closerInFront) return;
          const tvPts = filterSafeTvOccluderPoints(cornerSamples, TV_OVERLAY_WIDTH, TV_OVERLAY_HEIGHT, 0.25, 2.0);
          if (tvPts.length < 3) return;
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

      // Track recent rain so post-rain rainbow phenomena appear naturally after a shower eases
      const curRain = p.room?.window.rainIntensity ?? 0;
      if (curRain > 0.25) {
        recentRainTimer = 95;
      } else if (recentRainTimer > 0) {
        recentRainTimer = Math.max(0, recentRainTimer - dt);
      }

      // Advance camper van travel physics synchronously so continuous dual-biome transitions update every frame
      if (!p.isTitleMode) {
        const isParkedInCamp = Boolean(p.camping?.active && p.camping.phase === 'parked');
        if (isParkedInCamp && !parkingPendingRef.current) {
          // Stop unnecessary travel physics updates while peacefully parked at campsite
          if (travelRef.current.speedMps !== 0 || travelRef.current.speedKmh !== 0) {
            travelRef.current = {
              ...travelRef.current,
              speedMps: 0,
              speedKmh: 0,
              suspensionBobY: 0,
              suspensionRollZ: 0,
              pitchImpulse: 0,
            };
          }
        } else {
          const prevPhase = travelRef.current.phase;
          travelRef.current = stepTravelState(travelRef.current, dt, elapsed, {
            timeOfDay: p.room?.timeOfDay ?? 'night',
            rainIntensity: curRain,
            recentRain: recentRainTimer > 0,
          });
          if (travelRef.current.phase !== prevPhase && (travelRef.current.phase === 'arrived' || travelRef.current.phase === 'idle')) {
            lastSceneStateSig = '';
          }
          if (
            parkingPendingRef.current &&
            travelRef.current.speedMps <= 0.12 &&
            (travelRef.current.phase === 'idle' || travelRef.current.phase === 'arrived')
          ) {
            parkingPendingRef.current = false;
            travelRef.current = {
              ...travelRef.current,
              phase: 'idle',
              speedMps: 0,
              speedKmh: 0,
              suspensionBobY: 0,
              suspensionRollZ: 0,
              pitchImpulse: 0,
              eventLabel: '',
            };
            lastSceneStateSig = '';
            p.onParkingArrived?.();
          }
        }
      } else if (travelRef.current.activeBiome !== p.environmentPreset || travelRef.current.phase !== 'idle') {
        parkingPendingRef.current = false;
        travelRef.current = createInitialTravelState(p.environmentPreset);
        lastSceneStateSig = '';
      }

      syncPlayersAndScene();

      if (p.isTitleMode) {
        wasTitleMode = true;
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
        if (wasTitleMode) {
          wasTitleMode = false;
          activeAnchor.x = DEFAULT_POV.position.x;
          activeAnchor.y = DEFAULT_POV.position.y;
          activeAnchor.z = DEFAULT_POV.position.z;
          currentCenterYaw = DEFAULT_POV.centerYaw;
          currentYawLimit = DEFAULT_POV.yawOffsetLimit;
          currentPitchMin = DEFAULT_POV.pitchMin;
          currentPitchMax = DEFAULT_POV.pitchMax;
          camYaw = DEFAULT_POV.yaw;
          camPitch = DEFAULT_POV.pitch;
          targetYaw = DEFAULT_POV.yaw;
          targetPitch = DEFAULT_POV.pitch;
          povTransitionRef.current.active = false;
          povTransitionRef.current.pending = false;
        }

        // Smooth decoupled POV position + angle transition with cubic ease-in-out & collision safety
        const tr = povTransitionRef.current;
        if (tr.pending) {
          tr.pending = false;
          tr.startMs = now;
          tr.startPos = { x: activeAnchor.x, y: activeAnchor.y, z: activeAnchor.z };
          tr.startYaw = camYaw;
          tr.startPitch = camPitch;
          const dist = Math.hypot(
            tr.goal.position.x - tr.startPos.x,
            tr.goal.position.y - tr.startPos.y,
            tr.goal.position.z - tr.startPos.z,
          );
          // Calm duration proportional to travel distance (never snaps or spins dizzyingly)
          tr.durationMs = Math.round(Math.max(580, Math.min(980, 560 + dist * 220)));
        }

        if (tr.active) {
          setHoveredLabel(null);
          const rawT = Math.min(1, Math.max(0, (now - tr.startMs) / Math.max(1, tr.durationMs)));
          const ease = rawT < 0.5 ? 4 * rawT * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 3) / 2;

          // Subtle upward clearance arc when crossing cabin width so path clears coffee table cleanly
          const spanXZ = Math.hypot(tr.goal.position.x - tr.startPos.x, tr.goal.position.z - tr.startPos.z);
          const arcLift = Math.sin(rawT * Math.PI) * Math.min(0.14, spanXZ * 0.08);
          const safeStep = resolveCameraPosition({
            x: tr.startPos.x + (tr.goal.position.x - tr.startPos.x) * ease,
            y: tr.startPos.y + (tr.goal.position.y - tr.startPos.y) * ease + arcLift,
            z: tr.startPos.z + (tr.goal.position.z - tr.startPos.z) * ease,
          });
          activeAnchor.x = safeStep.x;
          activeAnchor.y = safeStep.y;
          activeAnchor.z = safeStep.z;

          const yawDelta = shortestAngleDelta(tr.startYaw, tr.goal.yaw);
          camYaw = normalizeYaw(tr.startYaw + yawDelta * ease);
          camPitch = tr.startPitch + (tr.goal.pitch - tr.startPitch) * ease;
          targetYaw = camYaw;
          targetPitch = camPitch;

          if (rawT >= 1) {
            tr.active = false;
            activeAnchor.x = tr.goal.position.x;
            activeAnchor.y = tr.goal.position.y;
            activeAnchor.z = tr.goal.position.z;
            currentCenterYaw = tr.goal.centerYaw;
            currentYawLimit = tr.goal.yawOffsetLimit;
            currentPitchMin = tr.goal.pitchMin;
            currentPitchMax = tr.goal.pitchMax;
            camYaw = tr.goal.yaw;
            camPitch = tr.goal.pitch;
            targetYaw = tr.goal.yaw;
            targetPitch = tr.goal.pitch;
          }
        } else {
          // Smoothly damp look yaw/pitch within the active POV's safe interior limits
          const lookDamp = isSoftwareGl ? 1 : 1 - Math.exp(-14 * dt);
          const yawDiff = shortestAngleDelta(camYaw, targetYaw);
          const nextClamped = clampLookAngles(
            camYaw + yawDiff * lookDamp,
            camPitch + (targetPitch - camPitch) * lookDamp,
            currentCenterYaw,
            currentYawLimit,
            currentPitchMin,
            currentPitchMax,
          );
          camYaw = nextClamped.yaw;
          camPitch = nextClamped.pitch;
        }

        // Camera strictly stays on the resolved safe anchor + subtle travel suspension & hill slope pitch (zero at rest)
        const trv = travelRef.current;
        camera.position.set(activeAnchor.x, activeAnchor.y + trv.suspensionBobY, activeAnchor.z);
        camera.rotation.set(camPitch + trv.pitchImpulse + trv.roadSlopePitch, camYaw, trv.suspensionRollZ, 'YXZ');
      }

      // Smoothly move & animate characters (hide own rig in First-Person playing mode)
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
        entry.rig.root.visible = !(id === p.youId && !p.isTitleMode);
      }

      vanCtrl.updateFrame(dt, elapsed, travelRef.current);
      renderer.render(vanCtrl.scene, camera);

      // Throttled tunnel acoustic factor + read-only viewport travel attributes for inspection
      const trvNow = travelRef.current;
      if (p.onTunnelFactor && Math.abs(trvNow.tunnelFactor - lastTunnelReported) > 0.02) {
        lastTunnelReported = trvNow.tunnelFactor;
        p.onTunnelFactor(trvNow.tunnelFactor);
      }
      if (rootRef.current && now - lastDatasetAt > 200) {
        lastDatasetAt = now;
        const ds = rootRef.current.dataset;
        ds.travelWorldS = trvNow.worldS.toFixed(1);
        ds.travelZone = trvNow.activeZone;
        ds.travelTunnelFactor = trvNow.tunnelFactor.toFixed(2);
        ds.travelEvent = trvNow.roadEvents.active.type;
        ds.travelAtmo = trvNow.roadEvents.atmosphereEvent;
        ds.travelSpeedKmh = String(Math.round(trvNow.speedKmh));
      }

      // Throttled travel status updates to HUD (~6 Hz or immediately on phase/biome transition)
      if (
        p.onTravelUpdate &&
        (trvNow.phase !== lastReportedPhase ||
          trvNow.activeBiome !== lastReportedBiome ||
          (trvNow.phase !== 'idle' && now - lastTravelReportAt > 160))
      ) {
        lastReportedPhase = trvNow.phase;
        lastReportedBiome = trvNow.activeBiome;
        lastTravelReportAt = now;
        p.onTravelUpdate({
          phase: trvNow.phase,
          destination: trvNow.destination,
          activeBiome: trvNow.activeBiome,
          activeZone: trvNow.activeZone,
          worldS: trvNow.worldS,
          isContinuousCruise: trvNow.isContinuousCruise,
          eventLabel: trvNow.eventLabel,
          speedKmh: trvNow.speedKmh,
          progress: trvNow.progress,
        });
      }

      // Update live YouTube TV 3D transform + real-time 3D occlusion mask
      const overlayEl = p.tvOverlayRef?.current;
      if (overlayEl) {
        const vw = mount?.clientWidth || window.innerWidth;
        const vh = mount?.clientHeight || window.innerHeight;
        const tvPowered = p.cabinState?.tvPowerOn ?? true;
        const showYoutubeOnTv = !p.isTitleMode && tvPowered && p.room?.tv.mode === 'youtube' && Boolean(p.room?.tv.videoId);
        if (showYoutubeOnTv) {
          updateTvOverlayAndOcclusion(overlayEl, vw, vh, now, p.youId, p.activePov, povTransitionRef.current.active);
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
          const label = getShortInteractLabel(tag);
          const uv = hits[0].uv ? { x: hits[0].uv.x, y: hits[0].uv.y } : undefined;
          currentAimHit = { tag, label, uv };
          setAimPrompt(`[E] ${label}`);
        } else {
          currentAimHit = null;
          setAimPrompt(null);
        }
      }

      // Track smoothed FPS over 1s windows
      fpsFrameCount += 1;
      const fpsElapsed = now - fpsWindowStart;
      if (fpsElapsed >= 1000) {
        smoothedFps = Math.round((fpsFrameCount * 1000) / fpsElapsed);
        fpsFrameCount = 0;
        fpsWindowStart = now;
      }

      // Throttled world coords attribute for automated interior-boundary verification
      if (rootRef.current && now - lastAttrSync > 220) {
        lastAttrSync = now;
        rootRef.current.dataset.cameraPos = `${camera.position.x.toFixed(3)},${camera.position.y.toFixed(3)},${camera.position.z.toFixed(3)}`;
        rootRef.current.dataset.cameraYaw = camYaw.toFixed(3);
        rootRef.current.dataset.cameraPitch = camPitch.toFixed(3);
        rootRef.current.dataset.focusTv = p.isFocusTv ? 'true' : 'false';
        rootRef.current.dataset.pov = p.activePov;
        rootRef.current.dataset.povTransitioning = povTransitionRef.current.active ? 'true' : 'false';
        rootRef.current.dataset.environment = p.environmentPreset;
        rootRef.current.dataset.rainPreset = p.rainPreset;
        rootRef.current.dataset.travelPhase = travelRef.current.phase;
        rootRef.current.dataset.travelOrigin = travelRef.current.origin;
        rootRef.current.dataset.travelDest = travelRef.current.destination;
        rootRef.current.dataset.travelBiome = travelRef.current.activeBiome;
        rootRef.current.dataset.travelSpeed = String(travelRef.current.speedKmh);
        rootRef.current.dataset.travelProgress = travelRef.current.progress.toFixed(3);
        rootRef.current.dataset.travelTransition = travelRef.current.transitionProgress.toFixed(3);
        rootRef.current.dataset.travelFrontX = travelRef.current.transitionFrontX.toFixed(1);
        rootRef.current.dataset.travelScroll = travelRef.current.scrollDistance.toFixed(2);
        rootRef.current.dataset.softwareGl = isSoftwareGl ? 'true' : 'false';
        if (p.cabinState) {
          rootRef.current.dataset.sideDoorOpen = String(p.cabinState.sideDoorOpen);
          rootRef.current.dataset.leftWindowOpen = String(p.cabinState.leftWindowOpen);
          rootRef.current.dataset.rightWindowOpen = String(p.cabinState.rightWindowOpen);
          rootRef.current.dataset.cabWindowOpen = String(p.cabinState.cabWindowOpen);
          rootRef.current.dataset.acOn = String(p.cabinState.acOn);
          rootRef.current.dataset.tvPowerOn = String(p.cabinState.tvPowerOn);
          rootRef.current.dataset.fridgeOpen = String(p.cabinState.fridgeOpen);
          rootRef.current.dataset.gloveboxOpen = String(p.cabinState.gloveboxOpen);
          rootRef.current.dataset.cupPlaced = String(p.cabinState.cupPlaced);
        }
        if (p.restMode) {
          rootRef.current.dataset.restMode = p.restMode.mode;
          rootRef.current.dataset.ambientLightOn = String(p.restMode.ambientLightOn);
          rootRef.current.dataset.relaxSoundsOn = String(p.restMode.relaxSoundsOn);
          rootRef.current.dataset.relaxSoundscape = p.restMode.relaxSoundscape;
        }
        if (p.camping) {
          rootRef.current.dataset.campingActive = String(p.camping.active);
          rootRef.current.dataset.campingPhase = p.camping.phase;
          rootRef.current.dataset.campingLocation = p.camping.locationId;
          rootRef.current.dataset.campingTime = p.camping.timePreset;
          rootRef.current.dataset.campingFire = String(p.camping.campfireOn);
          rootRef.current.dataset.extLights = String(p.camping.exteriorLightsOn);
          rootRef.current.dataset.engineOn = String(p.camping.engineOn);
        }
        rootRef.current.dataset.selectedTarget = p.selectedTarget ?? '';
        if (smoothedFps > 0) {
          rootRef.current.dataset.fps = String(smoothedFps);
        }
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
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      for (const entry of charRigs.values()) {
        entry.rig.dispose();
      }
      charRigs.clear();
      vanCtrl.setThunderHandler(null);
      vanCtrl.dispose();
      renderer.dispose();
      if (canvas.parentElement === mount) {
        mount.removeChild(canvas);
      }
    };
  }, []);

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

      {/* Subtle center aim interact hint for keyboard [E] (desktop, hidden while action prompt is open) */}
      {!props.isTitleMode && !props.hudHidden && !props.selectedTarget && aimPrompt && (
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

      {/* Subtle hover affordance tooltip (suppressed while action prompt is open; reappears when closed if cursor stays on object) */}
      {hoveredLabel && !props.isTitleMode && !props.selectedTarget && (
        <div
          data-testid="hover-tooltip"
          className="pointer-events-none fixed z-20 px-2.5 py-1 rounded-md text-xs text-[#f6f0e8] whitespace-nowrap"
          style={{
            left: `min(${hoveredLabel.x + 14}px, calc(100vw - 260px))`,
            top: `max(12px, ${hoveredLabel.y - 12}px)`,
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
