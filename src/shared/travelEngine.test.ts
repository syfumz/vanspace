import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BIOME_SWAP_PROGRESS,
  computeSpeedFactor,
  createInitialTravelState,
  CRUISE_SPEED_MPS,
  getTravelStatusLabel,
  roadCurveOffsetZ,
  startTravel,
  stepTravelState,
  wrapCorridorX,
} from './travelEngine';

test('travelEngine progresses cleanly through departing -> cruising -> approaching -> arrived -> idle', () => {
  let state = createInitialTravelState('mountain');
  assert.equal(state.phase, 'idle');
  assert.equal(state.speedMps, 0);

  // Start travel to lakeside
  state = startTravel(state, 'lakeside');
  assert.equal(state.phase, 'departing');
  assert.equal(state.activeBiome, 'mountain');
  assert.equal(state.destination, 'lakeside');

  const seenPhases = new Set<string>([state.phase]);
  let lastScroll = state.scrollDistance;
  let maxSpeed = 0;

  // Step 14 seconds at 60Hz equivalent (0.05s steps)
  for (let i = 1; i <= 280; i++) {
    state = stepTravelState(state, 0.05, i * 0.05);
    seenPhases.add(state.phase);
    assert.ok(state.scrollDistance >= lastScroll, 'scrollDistance must never jump backward');
    lastScroll = state.scrollDistance;
    if (state.speedMps > maxSpeed) maxSpeed = state.speedMps;

    if (state.progress >= BIOME_SWAP_PROGRESS && state.phase !== 'idle') {
      assert.equal(state.activeBiome, 'lakeside');
    }
  }

  assert.equal(seenPhases.has('departing'), true);
  assert.equal(seenPhases.has('cruising'), true);
  assert.equal(seenPhases.has('approaching'), true);
  assert.equal(seenPhases.has('arrived'), true);
  assert.equal(seenPhases.has('idle'), true);

  assert.ok(maxSpeed >= CRUISE_SPEED_MPS * 0.99);
  assert.ok(state.scrollDistance > 80, 'van should travel meaningful distance');
  assert.equal(state.activeBiome, 'lakeside');
  assert.equal(state.speedMps, 0);
  assert.equal(state.suspensionBobY, 0);
  assert.equal(state.pitchImpulse, 0);
});

test('computeSpeedFactor starts and ends smoothly at zero with peak 1.0 during cruise', () => {
  assert.equal(computeSpeedFactor(0), 0);
  assert.equal(computeSpeedFactor(1), 0);
  assert.ok(computeSpeedFactor(0.1) > 0 && computeSpeedFactor(0.1) < 1);
  assert.equal(computeSpeedFactor(0.5), 1);
  assert.ok(computeSpeedFactor(0.9) > 0 && computeSpeedFactor(0.9) < 1);
});

test('roadCurveOffsetZ stays strictly flat near the van and curves smoothly ahead', () => {
  assert.equal(roadCurveOffsetZ(-10, 'mountain'), 0);
  assert.equal(roadCurveOffsetZ(0, 'mountain'), 0);
  assert.equal(roadCurveOffsetZ(14, 'mountain'), 0);
  const ahead = roadCurveOffsetZ(65, 'mountain');
  assert.ok(Math.abs(ahead) > 0.2, 'distant road should curve organically ahead');
  assert.ok(Number.isFinite(roadCurveOffsetZ(120, 'lakeside')));
});

test('wrapCorridorX wraps monotonically across [minX, maxX)', () => {
  const minX = -38;
  const maxX = 122;
  for (let s = 0; s <= 400; s += 13) {
    const x = wrapCorridorX(20, s, minX, maxX);
    assert.ok(x >= minX && x < maxX, `Wrapped x=${x} out of range`);
  }
});

test('startTravel handles same-destination no-op and mid-trip re-route safely', () => {
  const parked = createInitialTravelState('mountain');
  assert.equal(startTravel(parked, 'mountain').phase, 'idle');

  let moving = startTravel(parked, 'forest');
  for (let i = 0; i < 40; i++) {
    moving = stepTravelState(moving, 0.05, i * 0.05);
  }
  const prevScroll = moving.scrollDistance;
  const rerouted = startTravel(moving, 'city');
  assert.equal(rerouted.destination, 'city');
  assert.equal(rerouted.scrollDistance, prevScroll);
  assert.equal(rerouted.phase, 'cruising');
  assert.ok(getTravelStatusLabel('cruising', 'City Night', 58).includes('City Night'));
});
