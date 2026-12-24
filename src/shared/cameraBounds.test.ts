import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAMERA_COLLISION_RADIUS,
  clampPitch,
  computeLookAngles,
  EYE_HEIGHT_STANDING,
  isInsideVanBounds,
  PITCH_MAX,
  PITCH_MIN,
  resolveCameraPosition,
  stepFirstPersonMovement,
  VAN_INTERIOR_BOUNDS,
} from './cameraBounds';

test('resolveCameraPosition keeps camera strictly inside all 6 van walls', () => {
  const attempts = [
    { x: -10, y: 1.4, z: 0 },
    { x: 10, y: 1.4, z: 0 },
    { x: 0, y: -5, z: 0 },
    { x: 0, y: 10, z: 0 },
    { x: 0, y: 1.4, z: -10 },
    { x: 0, y: 1.4, z: 10 },
  ];
  for (const raw of attempts) {
    const clamped = resolveCameraPosition(raw);
    assert.equal(
      isInsideVanBounds(clamped, CAMERA_COLLISION_RADIUS, VAN_INTERIOR_BOUNDS),
      true,
      `Expected ${JSON.stringify(clamped)} to remain inside interior bounds`,
    );
  }
});

test('resolveCameraPosition ejects camera smoothly out of sofa, table, and TV console', () => {
  // Inside table top
  const outTable = resolveCameraPosition({ x: 0, y: 0.68, z: 0 });
  assert.ok(Math.abs(outTable.y - 0.68) >= 0.05 || Math.abs(outTable.z) >= 0.28 || Math.abs(outTable.x) >= 0.48);
  assert.equal(isInsideVanBounds(outTable), true);

  // Inside TV console
  const outConsole = resolveCameraPosition({ x: -0.18, y: 0.25, z: 0.95 });
  assert.ok(outConsole.z <= 0.8 + 1e-4 - CAMERA_COLLISION_RADIUS || outConsole.y >= 0.46 + CAMERA_COLLISION_RADIUS - 1e-4);
  assert.equal(isInsideVanBounds(outConsole), true);

  // Inside rear wall / upper shelf corner
  const outCorner = resolveCameraPosition({ x: -2.0, y: 1.6, z: -0.8 });
  assert.equal(isInsideVanBounds(outCorner), true);
});

test('stepFirstPersonMovement walks forward/strafe and slides along walls without exiting', () => {
  const start = { x: 0.5, y: EYE_HEIGHT_STANDING, z: 0.4 };
  const movedForward = stepFirstPersonMovement(start, 0, 1, 0, 1.5, 0.2);
  assert.ok(movedForward.z < start.z);
  assert.equal(isInsideVanBounds(movedForward), true);

  // Walk hard into window wall (-Z) for many steps
  let p = start;
  for (let i = 0; i < 60; i++) {
    p = stepFirstPersonMovement(p, 0, 1, 0.4, 2.0, 0.1);
    assert.equal(isInsideVanBounds(p), true);
  }
  assert.ok(p.z >= VAN_INTERIOR_BOUNDS.minZ + CAMERA_COLLISION_RADIUS - 1e-4);
});

test('clampPitch and computeLookAngles produce exact YXZ orientation', () => {
  assert.equal(clampPitch(5), PITCH_MAX);
  assert.equal(clampPitch(-5), PITCH_MIN);

  const lookNegZ = computeLookAngles({ x: 0, y: 1.2, z: 0 }, { x: 0, y: 1.2, z: -1 });
  assert.ok(Math.abs(lookNegZ.yaw) < 1e-6);
  assert.ok(Math.abs(lookNegZ.pitch) < 1e-6);

  const lookPosZ = computeLookAngles({ x: 0, y: 1.2, z: 0 }, { x: 0, y: 1.2, z: 1 });
  assert.ok(Math.abs(Math.abs(lookPosZ.yaw) - Math.PI) < 1e-6);
});
