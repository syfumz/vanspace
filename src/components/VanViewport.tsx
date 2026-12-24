import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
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

export const TV_OVERLAY_WIDTH = 640;
export const TV_OVERLAY_HEIGHT = 360;

export interface VanViewportProps {
  room: RoomState | null;
  players: PlayerState[];
  youId: string;
  cameraPreset: CameraPreset;
  isTitleMode: boolean;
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
  lounge: { pos: [1.55, 1.38, 0.85], target: [-0.35, 0.88, -0.35] },
  window: { pos: [0.45, 1.18, 0.58], target: [-0.08, 1.15, -1.25] },
  cinema: { pos: [0.15, 1.18, -0.78], target: [-0.18, 1.12, 1.1] },
  orbit: { pos: [1.45, 1.35, 0.88], target: [-0.12, 0.9, -0.08] },
  overview: { pos: [1.85, 1.72, 0.92], target: [-0.5, 0.72, -0.25] },
};

const _projVec = new THREE.Vector3();
const _targetPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();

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
  const propsRef = useRef(props);
  propsRef.current = props;

  const [hoveredLabel, setHoveredLabel] = useState<{ text: string; x: number; y: number } | null>(null);
  const [playerLabels, setPlayerLabels] = useState<LabelPos[]>([]);
  const [webglFailed, setWebglFailed] = useState(false);

  // Sync camera preset changes cleanly via ref
  const activePresetRef = useRef<{ preset: CameraPreset; dirty: boolean }>({
    preset: props.cameraPreset,
    dirty: false,
  });

  useEffect(() => {
    if (activePresetRef.current.preset !== props.cameraPreset) {
      activePresetRef.current = { preset: props.cameraPreset, dirty: true };
    }
  }, [props.cameraPreset]);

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

    const applyQuality = (q: QualityPreset) => {
      if (isSoftwareGl) {
        renderer.setPixelRatio(1);
        return;
      }
      const dpr = window.devicePixelRatio || 1;
      const cap = q === 'high' ? 2 : q === 'medium' ? 1.5 : 1;
      renderer.setPixelRatio(Math.min(dpr, cap));
    };
    applyQuality(propsRef.current.quality);

    renderer.setSize(mount.clientWidth || window.innerWidth, mount.clientHeight || window.innerHeight);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    mount.appendChild(renderer.domElement);

    const canvas = renderer.domElement;
    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    canvas.addEventListener('webglcontextlost', onContextLost);

    const camera = new THREE.PerspectiveCamera(
      54,
      (mount.clientWidth || window.innerWidth) / Math.max(1, mount.clientHeight || window.innerHeight),
      0.08,
      140,
    );
    camera.position.set(...CAMERA_PRESETS.lounge.pos);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const vanCtrl: VanSceneController = buildVanScene(maxAniso, isSoftwareGl);

    // Mandatory studio environment map for realistic PBR reflections (kept subtle so night cabin stays warm & moody)
    const pmrem = new THREE.PMREMGenerator(renderer);
    vanCtrl.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    vanCtrl.scene.environmentIntensity = 0.34;
    pmrem.dispose();

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 0.55;
    controls.maxDistance = 2.65;
    controls.minPolarAngle = 0.45;
    controls.maxPolarAngle = Math.PI * 0.62;
    controls.target.set(...CAMERA_PRESETS.lounge.target);
    controls.update();

    controls.addEventListener('start', () => {
      activePresetRef.current.dirty = false;
    });

    if (!isSoftwareGl) {
      renderer.compile(vanCtrl.scene, camera);
    }

    // Character rigs registry keyed by player id
    const charRigs = new Map<string, { rig: CharacterRig; configHash: string; targetX: number; targetY: number; targetZ: number; targetRotY: number; action: PlayerState['action'] }>();

    // Interaction / Raycasting
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };
    let isDraggingWindow = false;
    let lastWipeAt = 0;
    let lastHoverAt = 0;

    const updatePointer = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      pointer.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
      if (propsRef.current.isTitleMode) return;
      updatePointer(e.clientX, e.clientY);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(vanCtrl.interactables, false);
      if (hits.length > 0 && hits[0].object.userData.interactive === 'window' && (e.pointerType === 'touch' || e.buttons === 1)) {
        isDraggingWindow = true;
        controls.enabled = false;
      }
    };

    const endWindowDrag = () => {
      if (isDraggingWindow) {
        isDraggingWindow = false;
        controls.enabled = !propsRef.current.isTitleMode;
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
      endWindowDrag();
      if (propsRef.current.isTitleMode) return;
      const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (dist > 10) return; // was an orbit drag

      updatePointer(e.clientX, e.clientY);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(vanCtrl.interactables, false);
      if (hits.length > 0) {
        const tag = hits[0].object.userData.interactive as InteractiveTarget;
        const uv = hits[0].uv ? { x: hits[0].uv.x, y: hits[0].uv.y } : undefined;
        propsRef.current.onInteract(tag, uv);
      }
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', endWindowDrag);
    canvas.addEventListener('pointerleave', endWindowDrag);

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

      controls.rotateSpeed = 0.55 * p.cameraSensitivity;
      controls.enabled = !p.isTitleMode && !isDraggingWindow;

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

    function tick() {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      elapsed += dt;

      const p = propsRef.current;
      syncPlayersAndScene();

      // Gentle cinematic sway on the Title Screen
      if (p.isTitleMode) {
        camera.position.set(
          1.42 + Math.sin(elapsed * 0.22) * 0.16,
          1.34 + Math.cos(elapsed * 0.18) * 0.04,
          0.78 + Math.cos(elapsed * 0.2) * 0.14,
        );
        camera.lookAt(-0.36, 0.94, -0.38);
      } else if (activePresetRef.current.dirty) {
        const preset = CAMERA_PRESETS[activePresetRef.current.preset];
        _targetPos.set(...preset.pos);
        _targetLook.set(...preset.target);
        const k = 1 - Math.exp(-5.5 * dt);
        camera.position.lerp(_targetPos, k);
        controls.target.lerp(_targetLook, k);
        if (camera.position.distanceTo(_targetPos) < 0.02 && controls.target.distanceTo(_targetLook) < 0.02) {
          activePresetRef.current.dirty = false;
        }
        controls.update();
      } else {
        controls.update();
      }

      // Smoothly move & animate all characters
      const posDamp = 1 - Math.exp(-7.5 * dt);
      for (const entry of charRigs.values()) {
        entry.rig.root.position.x += (entry.targetX - entry.rig.root.position.x) * posDamp;
        entry.rig.root.position.y += (entry.targetY - entry.rig.root.position.y) * posDamp;
        entry.rig.root.position.z += (entry.targetZ - entry.rig.root.position.z) * posDamp;

        let diff = entry.targetRotY - entry.rig.root.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        entry.rig.root.rotation.y += diff * posDamp;

        entry.rig.updateAnimation(entry.action, elapsed, dt);
      }

      vanCtrl.updateFrame(dt, elapsed);
      renderer.render(vanCtrl.scene, camera);

      // Direct DOM projection for live YouTube iframe mapped onto the 3D TV bezel (zero React re-render jitter)
      const overlayEl = p.tvOverlayRef?.current;
      if (overlayEl) {
        const vw = mount?.clientWidth || window.innerWidth;
        const vh = mount?.clientHeight || window.innerHeight;
        const showYoutubeOnTv = !p.isTitleMode && p.room?.tv.mode === 'youtube' && Boolean(p.room?.tv.videoId);
        if (showYoutubeOnTv) {
          const proj = vanCtrl.getTvScreenProjection(camera, vw, vh);
          const matrix = proj.visible ? computeQuadMatrix3d(TV_OVERLAY_WIDTH, TV_OVERLAY_HEIGHT, proj.corners) : null;
          if (matrix) {
            overlayEl.style.visibility = 'visible';
            overlayEl.style.opacity = '1';
            overlayEl.style.transform = matrix;
          } else {
            overlayEl.style.visibility = 'hidden';
            overlayEl.style.opacity = '0';
          }
        } else {
          overlayEl.style.visibility = 'hidden';
          overlayEl.style.opacity = '0';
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
          if (!entry) continue;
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
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', endWindowDrag);
      canvas.removeEventListener('pointerleave', endWindowDrag);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      controls.dispose();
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
    <div className="fixed inset-0 overflow-hidden bg-[#110e0c]" data-testid="van-viewport">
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
                <div
                  key={lbl.reaction.timestamp}
                  className="animate-reaction text-2xl leading-none"
                >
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
