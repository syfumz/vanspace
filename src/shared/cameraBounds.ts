export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Aabb3 {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

/**
 * Exact interior shell volume of the VANSPACE cabin (derived from buildVanScene.ts):
 * Rear bulkhead X = -2.10, Front dash/windshield X = +2.10,
 * Window wall Z = -1.14, TV/slat wall Z = +1.14,
 * Floor Y = 0.0, Ceiling ribs Y = 1.99.
 */
export const VAN_INTERIOR_BOUNDS: Aabb3 = {
  id: 'van_shell',
  minX: -2.06,
  maxX: 2.04,
  minY: 0.02,
  maxY: 1.97,
  minZ: -1.12,
  maxZ: 1.1,
};

/**
 * Minimum clearance radius between the first-person camera eye and any wall/ceiling/floor/prop.
 */
export const CAMERA_COLLISION_RADIUS = 0.2;

/**
 * Solid interior furniture collision boxes kept slightly tighter than visual meshes
 * so the player can lean comfortably near the sofa, table, console, and seats
 * without clipping through geometry or jittering.
 */
export const VAN_FURNITURE_OBSTACLES: Aabb3[] = [
  // Rear wall framed art & upper shelf
  { id: 'upper_shelf', minX: -2.12, maxX: -1.84, minY: 1.5, maxY: 1.72, minZ: -1.16, maxZ: 0.2 },
  // Sofa lower walnut base & back cushion volume (allows leaning above cushion seat height)
  { id: 'sofa_base', minX: -1.13, maxX: 1.13, minY: 0, maxY: 0.44, minZ: -1.14, maxZ: -0.44 },
  { id: 'sofa_back', minX: -1.13, maxX: 1.13, minY: 0.42, maxY: 0.88, minZ: -1.14, maxZ: -0.88 },
  // Coffee table pedestal + tabletop
  { id: 'table_post', minX: -0.14, maxX: 0.14, minY: 0, maxY: 0.66, minZ: -0.16, maxZ: 0.12 },
  { id: 'table_top', minX: -0.5, maxX: 0.5, minY: 0.63, maxY: 0.74, minZ: -0.3, maxZ: 0.26 },
  // TV console cabinet + radio/speakers lower shelf
  { id: 'tv_console', minX: -1.1, maxX: 0.74, minY: 0, maxY: 0.46, minZ: 0.8, maxZ: 1.18 },
  // Front cab dashboard lower slope (sleeker contour keeping wide windshield open)
  { id: 'front_dash', minX: 2.02, maxX: 2.52, minY: 0, maxY: 0.88, minZ: -1.2, maxZ: 1.2 },
  // Wall-mounted TV backing plate
  { id: 'tv_body', minX: -0.82, maxX: 0.46, minY: 0.86, maxY: 1.62, minZ: 1.09, maxZ: 1.2 },
];

export const PITCH_MIN = -1.22; // ~-70 deg down
export const PITCH_MAX = 1.18;  // ~+67 deg up

// Strict Look-Only First-Person bounds (keeps view naturally inside interior walls/floor/ceiling)
export const LOOK_PITCH_MIN = -0.78; // ~-45 deg down
export const LOOK_PITCH_MAX = 0.72;  // ~+41 deg up
export const LOOK_YAW_OFFSET_LIMIT = 2.25; // ~±129 deg so windshield, side windows & TV are all reachable

/**
 * Single fixed comfortable First-Person eye anchor inside the van interior.
 * Framed down the camper van center aisle looking forward through the wide windshield & highway.
 */
export const FIXED_CAMERA_ANCHOR: Vec3 = {
  x: 0.24,
  y: 1.32,
  z: 0.08,
};

/**
 * Default scenic direction framing the cockpit dashboard, steering wheel, side windows, and road ahead.
 */
export const DEFAULT_VIEW_TARGET: Vec3 = {
  x: 12.0,
  y: 0.92,
  z: -0.18,
};

/**
 * Exact center of the wall-mounted Smart TV display surface (buildVanScene.ts tvGroup + tvScreenMesh offset).
 */
export const TV_FOCUS_TARGET: Vec3 = {
  x: -0.18,
  y: 1.24,
  z: 1.105,
};

export const EYE_HEIGHT_STANDING = 1.46;
export const EYE_HEIGHT_SEATED = 1.08;
export const EYE_HEIGHT_MIN = 0.72;
export const EYE_HEIGHT_MAX = 1.72;

export type PovPresetId = 'default' | 'sofa' | 'bed' | 'seat' | 'tv';

export interface PovPreset {
  id: PovPresetId;
  label: string;
  shortLabel: string;
  description: string;
  position: Vec3;
  target: Vec3;
  yawOffsetLimit: number;
  pitchMin: number;
  pitchMax: number;
}

/**
 * Distinct, collision-free First-Person POV camera presets derived strictly
 * from the actual van interior geometry (buildVanScene.ts).
 */
export const POV_PRESETS: Record<PovPresetId, PovPreset> = {
  default: {
    id: 'default',
    label: 'Reset View',
    shortLabel: 'Reset',
    description: 'Balanced cabin view looking forward through the wide windshield',
    position: { ...FIXED_CAMERA_ANCHOR },
    target: { ...DEFAULT_VIEW_TARGET },
    yawOffsetLimit: LOOK_YAW_OFFSET_LIMIT,
    pitchMin: LOOK_PITCH_MIN,
    pitchMax: LOOK_PITCH_MAX,
  },
  sofa: {
    id: 'sofa',
    label: 'Sofa',
    shortLabel: 'Sofa',
    description: 'Seated on the center sofa overlooking the table, TV, and front road',
    position: { x: -0.05, y: 1.04, z: -0.62 },
    target: { x: 0.42, y: 0.98, z: 0.92 },
    yawOffsetLimit: 2.25,
    pitchMin: -0.68,
    pitchMax: 0.74,
  },
  bed: {
    id: 'bed',
    label: 'Bed',
    shortLabel: 'Bed',
    description: 'Reclined low on the lounge daybed gazing across the ceiling & windshield',
    position: { x: -0.78, y: 0.72, z: -0.62 },
    target: { x: 1.25, y: 1.38, z: -0.02 },
    yawOffsetLimit: 2.05,
    pitchMin: -0.45,
    pitchMax: 1.05,
  },
  seat: {
    id: 'seat',
    label: 'Seat',
    shortLabel: 'Seat',
    description: 'Front captain chair view straight out the windshield down the highway',
    position: { x: 1.56, y: 1.22, z: -0.22 },
    target: { x: 14.0, y: 0.96, z: -0.06 },
    yawOffsetLimit: 2.15,
    pitchMin: -0.68,
    pitchMax: 0.72,
  },
  tv: {
    id: 'tv',
    label: 'TV View',
    shortLabel: 'TV View',
    description: 'Centered straight-on viewing angle facing the Smart TV screen',
    position: { x: -0.18, y: 1.18, z: -0.22 },
    target: { ...TV_FOCUS_TARGET },
    yawOffsetLimit: 1.95,
    pitchMin: -0.62,
    pitchMax: 0.65,
  },
};

export const POV_MENU_ORDER: Array<'sofa' | 'bed' | 'seat' | 'tv'> = ['sofa', 'bed', 'seat', 'tv'];

export function getPovPreset(id: PovPresetId): PovPreset {
  return POV_PRESETS[id] ?? POV_PRESETS.default;
}

export function getSafePovState(id: PovPresetId): {
  id: PovPresetId;
  position: Vec3;
  yaw: number;
  pitch: number;
  centerYaw: number;
  yawOffsetLimit: number;
  pitchMin: number;
  pitchMax: number;
} {
  const preset = getPovPreset(id);
  const position = resolveCameraPosition(preset.position);
  const angles = computeLookAngles(position, preset.target);
  const clamped = clampLookAngles(angles.yaw, angles.pitch, angles.yaw, preset.yawOffsetLimit, preset.pitchMin, preset.pitchMax);
  return {
    id: preset.id,
    position,
    yaw: clamped.yaw,
    pitch: clamped.pitch,
    centerYaw: angles.yaw,
    yawOffsetLimit: preset.yawOffsetLimit,
    pitchMin: preset.pitchMin,
    pitchMax: preset.pitchMax,
  };
}

export function clampPitch(pitch: number): number {
  if (!Number.isFinite(pitch)) return 0;
  return Math.max(PITCH_MIN, Math.min(PITCH_MAX, pitch));
}

export function normalizeYaw(yaw: number): number {
  if (!Number.isFinite(yaw)) return 0;
  let y = yaw;
  while (y > Math.PI) y -= Math.PI * 2;
  while (y < -Math.PI) y += Math.PI * 2;
  return y;
}

export function shortestAngleDelta(from: number, to: number): number {
  return normalizeYaw(to - from);
}

/**
 * Clamps First-Person Look-Only yaw & pitch within natural interior rotation limits
 * around `centerYaw` so the camera never flips or twists beyond the cabin sweep.
 */
export function clampLookAngles(
  yaw: number,
  pitch: number,
  centerYaw: number,
  maxYawOffset: number = LOOK_YAW_OFFSET_LIMIT,
  minPitch: number = LOOK_PITCH_MIN,
  maxPitch: number = LOOK_PITCH_MAX,
): { yaw: number; pitch: number } {
  const safePitch = Number.isFinite(pitch)
    ? Math.max(minPitch, Math.min(maxPitch, pitch))
    : 0;
  const rel = shortestAngleDelta(centerYaw, yaw);
  const clampedRel = Math.max(-maxYawOffset, Math.min(maxYawOffset, rel));
  return {
    yaw: normalizeYaw(centerYaw + clampedRel),
    pitch: safePitch,
  };
}

/**
 * Resolves a sphere of radius `radius` against the interior shell bounds (keeping it strictly inside)
 * and against each solid furniture AABB (pushing it gently outward along the minimum penetration axis).
 * Runs 2 smooth relaxation passes so corners between walls and furniture never jitter or trap the camera.
 */
export function resolveCameraPosition(
  pos: Vec3,
  radius: number = CAMERA_COLLISION_RADIUS,
  bounds: Aabb3 = VAN_INTERIOR_BOUNDS,
  obstacles: Aabb3[] = VAN_FURNITURE_OBSTACLES,
): Vec3 {
  let x = Number.isFinite(pos.x) ? pos.x : 0;
  let y = Number.isFinite(pos.y) ? pos.y : EYE_HEIGHT_STANDING;
  let z = Number.isFinite(pos.z) ? pos.z : 0.35;

  const r = Math.max(0.05, Math.min(0.45, radius));
  const minX = bounds.minX + r;
  const maxX = bounds.maxX - r;
  const minY = bounds.minY + r;
  const maxY = bounds.maxY - r;
  const minZ = bounds.minZ + r;
  const maxZ = bounds.maxZ - r;

  const clampShell = () => {
    if (x < minX) x = minX;
    else if (x > maxX) x = maxX;
    if (y < minY) y = minY;
    else if (y > maxY) y = maxY;
    if (z < minZ) z = minZ;
    else if (z > maxZ) z = maxZ;
  };

  for (let pass = 0; pass < 3; pass++) {
    clampShell();

    for (let i = 0; i < obstacles.length; i++) {
      const box = obstacles[i];
      const cx = Math.max(box.minX, Math.min(x, box.maxX));
      const cy = Math.max(box.minY, Math.min(y, box.maxY));
      const cz = Math.max(box.minZ, Math.min(z, box.maxZ));

      const dx = x - cx;
      const dy = y - cy;
      const dz = z - cz;
      const distSq = dx * dx + dy * dy + dz * dz;

      if (distSq >= r * r) continue;

      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        const push = r - dist;
        x += (dx / dist) * push;
        y += (dy / dist) * push;
        z += (dz / dist) * push;
      } else {
        // Sphere center is inside the box; eject along nearest face
        const dLeft = Math.abs(x - box.minX);
        const dRight = Math.abs(box.maxX - x);
        const dDown = Math.abs(y - box.minY);
        const dUp = Math.abs(box.maxY - y);
        const dBack = Math.abs(z - box.minZ);
        const dFront = Math.abs(box.maxZ - z);
        const m = Math.min(dLeft, dRight, dDown, dUp, dBack, dFront);
        if (m === dLeft) x = box.minX - r;
        else if (m === dRight) x = box.maxX + r;
        else if (m === dUp) y = box.maxY + r;
        else if (m === dDown) y = box.minY - r;
        else if (m === dBack) z = box.minZ - r;
        else z = box.maxZ + r;
      }
    }

    clampShell();
  }

  return { x, y, z };
}

/**
 * Checks whether a camera position lies strictly inside the van interior shell.
 */
export function isInsideVanBounds(
  pos: Vec3,
  radius: number = CAMERA_COLLISION_RADIUS,
  bounds: Aabb3 = VAN_INTERIOR_BOUNDS,
): boolean {
  const eps = 1e-4;
  return (
    pos.x >= bounds.minX + radius - eps &&
    pos.x <= bounds.maxX - radius + eps &&
    pos.y >= bounds.minY + radius - eps &&
    pos.y <= bounds.maxY - radius + eps &&
    pos.z >= bounds.minZ + radius - eps &&
    pos.z <= bounds.maxZ - radius + eps
  );
}

/**
 * Computes yaw & pitch (YXZ Euler order) so a camera at `from` looks straight at `to`.
 */
export function computeLookAngles(from: Vec3, to: Vec3): { yaw: number; pitch: number } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const horiz = Math.max(1e-6, Math.hypot(dx, dz));
  // Three.js camera forward vector in YXZ Euler order is (-sin(yaw)*cos(pitch), sin(pitch), -cos(yaw)*cos(pitch))
  const yaw = Math.atan2(-dx, -dz);
  const pitch = clampPitch(Math.atan2(dy, horiz));
  return { yaw, pitch };
}

/**
 * Moves a camera position forward/right along its horizontal yaw vector and clamps cleanly inside the cabin.
 */
export function stepFirstPersonMovement(
  pos: Vec3,
  yaw: number,
  forwardInput: number, // -1 (back) .. +1 (forward)
  strafeInput: number,  // -1 (left) .. +1 (right)
  speed: number,
  dt: number,
): Vec3 {
  const mag = Math.hypot(forwardInput, strafeInput);
  if (mag < 1e-4 || dt <= 0) return resolveCameraPosition(pos);

  const nf = mag > 1 ? forwardInput / mag : forwardInput;
  const ns = mag > 1 ? strafeInput / mag : strafeInput;

  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);

  // forward = (-sinY, 0, -cosY), right = (cosY, 0, -sinY)
  const vx = (-sinY * nf + cosY * ns) * speed * dt;
  const vz = (-cosY * nf - sinY * ns) * speed * dt;

  return resolveCameraPosition({ x: pos.x + vx, y: pos.y, z: pos.z + vz });
}
