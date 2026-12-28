import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAMERA_COLLISION_RADIUS,
  clampLookAngles,
  clampPitch,
  computeLookAngles,
  DEFAULT_VIEW_TARGET,
  EYE_HEIGHT_STANDING,
  FIXED_CAMERA_ANCHOR,
  getSafePovState,
  isInsideVanBounds,
  LOOK_PITCH_MAX,
  LOOK_PITCH_MIN,
  LOOK_YAW_OFFSET_LIMIT,
  PITCH_MAX,
  PITCH_MIN,
  POV_MENU_ORDER,
  POV_PRESETS,
  resolveCameraPosition,
  shortestAngleDelta,
  stepFirstPersonMovement,
  TV_FOCUS_TARGET,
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

test('FIXED_CAMERA_ANCHOR stays safely inside cabin and clear of all furniture', () => {
  assert.equal(isInsideVanBounds(FIXED_CAMERA_ANCHOR), true);
  const resolved = resolveCameraPosition(FIXED_CAMERA_ANCHOR);
  assert.ok(Math.abs(resolved.x - FIXED_CAMERA_ANCHOR.x) < 1e-4);
  assert.ok(Math.abs(resolved.y - FIXED_CAMERA_ANCHOR.y) < 1e-4);
  assert.ok(Math.abs(resolved.z - FIXED_CAMERA_ANCHOR.z) < 1e-4);
});

test('DEFAULT_VIEW_TARGET and TV_FOCUS_TARGET lie cleanly within Look-Only rotation bounds', () => {
  const def = computeLookAngles(FIXED_CAMERA_ANCHOR, DEFAULT_VIEW_TARGET);
  const tv = computeLookAngles(FIXED_CAMERA_ANCHOR, TV_FOCUS_TARGET);

  const tvClamped = clampLookAngles(tv.yaw, tv.pitch, def.yaw);
  assert.ok(Math.abs(shortestAngleDelta(tv.yaw, tvClamped.yaw)) < 1e-5);
  assert.ok(Math.abs(tv.pitch - tvClamped.pitch) < 1e-5);

  const extremeLeft = clampLookAngles(def.yaw + 3.0, 2.0, def.yaw);
  assert.ok(Math.abs(shortestAngleDelta(def.yaw, extremeLeft.yaw) - LOOK_YAW_OFFSET_LIMIT) < 1e-5);
  assert.equal(extremeLeft.pitch, LOOK_PITCH_MAX);

  const extremeRight = clampLookAngles(def.yaw - 3.0, -2.0, def.yaw);
  assert.ok(Math.abs(shortestAngleDelta(def.yaw, extremeRight.yaw) + LOOK_YAW_OFFSET_LIMIT) < 1e-5);
  assert.equal(extremeRight.pitch, LOOK_PITCH_MIN);
});

test('all POV presets are collision-free inside van shell and occupy distinct coordinates', () => {
  const ids = ['default', ...POV_MENU_ORDER] as const;
  for (const id of ids) {
    const preset = POV_PRESETS[id];
    assert.equal(isInsideVanBounds(preset.position), true, `POV ${id} must lie inside van bounds`);
    const resolved = resolveCameraPosition(preset.position);
    assert.ok(
      Math.hypot(
        resolved.x - preset.position.x,
        resolved.y - preset.position.y,
        resolved.z - preset.position.z,
      ) < 1e-4,
      `POV ${id} collided with obstacle: raw=${JSON.stringify(preset.position)} resolved=${JSON.stringify(resolved)}`,
    );
  }

  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = POV_PRESETS[ids[i]].position;
      const b = POV_PRESETS[ids[j]].position;
      const dist = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      assert.ok(dist >= 0.35, `POV ${ids[i]} and ${ids[j]} should have distinct positions (dist=${dist})`);
    }
  }
});

test('Bed POV is lower with upward ceiling pitch limit and TV View faces Smart TV center', () => {
  const bed = getSafePovState('bed');
  const sofa = getSafePovState('sofa');
  const seat = getSafePovState('seat');
  const tv = getSafePovState('tv');

  assert.ok(bed.position.y < sofa.position.y - 0.25);
  assert.ok(bed.position.y < seat.position.y - 0.3);
  assert.ok(bed.pitch > 0.2, 'Bed POV should angle gently upward when lying down');

  const highLook = clampLookAngles(bed.yaw, 2.0, bed.centerYaw, bed.yawOffsetLimit, bed.pitchMin, bed.pitchMax);
  assert.equal(highLook.pitch, bed.pitchMax);

  const expectedTv = computeLookAngles(tv.position, TV_FOCUS_TARGET);
  assert.ok(Math.abs(shortestAngleDelta(tv.yaw, expectedTv.yaw)) < 1e-4);
  assert.ok(Math.abs(tv.pitch - expectedTv.pitch) < 1e-4);
});

test('Seat POV can smoothly pan to view the entire Smart TV without hitting yaw or pitch limits', () => {
  const seat = getSafePovState('seat');
  assert.ok(Math.abs(seat.position.x - 1.52) < 1e-4);
  assert.ok(Math.abs(seat.position.z - -0.34) < 1e-4);

  const targets = [
    TV_FOCUS_TARGET,
    { x: -0.82, y: TV_FOCUS_TARGET.y, z: TV_FOCUS_TARGET.z }, // rear edge of TV screen
    { x: 0.46, y: TV_FOCUS_TARGET.y, z: TV_FOCUS_TARGET.z },  // front edge of TV screen
  ];
  for (const pt of targets) {
    const look = computeLookAngles(seat.position, pt);
    const clamped = clampLookAngles(
      look.yaw,
      look.pitch,
      seat.centerYaw,
      seat.yawOffsetLimit,
      seat.pitchMin,
      seat.pitchMax,
    );
    assert.ok(
      Math.abs(shortestAngleDelta(look.yaw, clamped.yaw)) < 1e-4,
      `Expected TV point ${JSON.stringify(pt)} to be reachable from Seat POV (delta=${shortestAngleDelta(seat.centerYaw, look.yaw)}, limit=${seat.yawOffsetLimit})`,
    );
    assert.ok(
      Math.abs(look.pitch - clamped.pitch) < 1e-4,
      `Expected TV point pitch ${look.pitch} to stay inside [${seat.pitchMin}, ${seat.pitchMax}]`,
    );
  }
});

