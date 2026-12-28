import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BIOME_SWAP_PROGRESS,
  blendRoadCurveZ,
  computeSpeedFactor,
  computeTransitionFrontX,
  computeTransitionProgress,
  createInitialTravelState,
  CRUISE_SPEED_MPS,
  getTravelStatusLabel,
  roadCurveOffsetZ,
  startTravel,
  stepTravelState,
  TRANSITION_FRONT_END_X,
  TRANSITION_FRONT_START_X,
  TRAVEL_DURATION_SEC,
  wrapCorridorX,
} from './travelEngine';
import { computeAtmospherePalette, lerpAtmospherePalette } from './environment';

test('travelEngine progresses cleanly through 42s 4-stage seamless journey with continuous transitionProgress', () => {
  assert.ok(TRAVEL_DURATION_SEC >= 36 && TRAVEL_DURATION_SEC <= 49, `duration ${TRAVEL_DURATION_SEC}s must be 36-49s`);

  let state = createInitialTravelState('mountain');
  assert.equal(state.phase, 'idle');
  assert.equal(state.speedMps, 0);
  assert.equal(state.transitionProgress, 0);

  // Start travel to lakeside
  state = startTravel(state, 'lakeside');
  assert.equal(state.phase, 'departing');
  assert.equal(state.origin, 'mountain');
  assert.equal(state.activeBiome, 'mountain');
  assert.equal(state.destination, 'lakeside');
  assert.equal(state.transitionProgress, 0);

  const seenPhases = new Set<string>([state.phase]);
  let lastScroll = state.scrollDistance;
  let lastTrans = 0;
  let maxSpeed = 0;
  let maxMistVeil = 0;
  let midTransitionSampled = false;

  // Step up to 64 seconds at 20Hz (0.05s steps; covers 42s trip + 3s dwell + any dynamic road event yield)
  for (let i = 1; i <= 1280; i++) {
    state = stepTravelState(state, 0.05, i * 0.05);
    seenPhases.add(state.phase);
    assert.ok(state.scrollDistance >= lastScroll, 'scrollDistance must never jump backward');
    lastScroll = state.scrollDistance;
    if (state.speedMps > maxSpeed) maxSpeed = state.speedMps;
    if (state.horizonMistVeil > maxMistVeil) maxMistVeil = state.horizonMistVeil;

    // Early departure must remain strictly 100% pure origin scenery
    if (state.phase === 'departing') {
      assert.equal(state.transitionProgress, 0, 'departing phase must keep 100% pure origin scenery');
      assert.equal(state.origin, 'mountain');
    }

    if (state.phase !== 'idle' && state.phase !== 'arrived') {
      assert.ok(
        state.transitionProgress >= lastTrans - 1e-9,
        `transitionProgress must advance monotonically (${state.transitionProgress} < ${lastTrans})`,
      );
      lastTrans = state.transitionProgress;
      if (state.transitionProgress > 0.2 && state.transitionProgress < 0.8) {
        midTransitionSampled = true;
        assert.ok(
          state.transitionFrontX < TRANSITION_FRONT_START_X && state.transitionFrontX > TRANSITION_FRONT_END_X,
          'transitionFrontX must sweep across the visible corridor',
        );
      }
      if (state.transitionProgress >= BIOME_SWAP_PROGRESS) {
        assert.equal(state.activeBiome, 'lakeside');
      } else {
        assert.equal(state.activeBiome, 'mountain');
      }
    }
  }

  assert.equal(seenPhases.has('departing'), true);
  assert.equal(seenPhases.has('cruising'), true);
  assert.equal(seenPhases.has('approaching'), true);
  assert.equal(seenPhases.has('arrived'), true);
  assert.equal(seenPhases.has('idle'), true);
  assert.equal(midTransitionSampled, true, 'must sample gradual intermediate transition states');
  assert.equal(maxMistVeil, 0, 'must NOT rely on fog mist veil to mask scene swaps');

  assert.ok(maxSpeed >= CRUISE_SPEED_MPS * 0.99);
  assert.ok(state.scrollDistance > 400, 'van should travel long meaningful distance over ~42s');
  assert.equal(state.activeBiome, 'lakeside');
  assert.equal(state.speedMps, 0);
  assert.equal(state.suspensionBobY, 0);
  assert.equal(state.pitchImpulse, 0);
});

test('computeSpeedFactor, computeTransitionProgress, and computeTransitionFrontX interpolate smoothly', () => {
  assert.equal(computeSpeedFactor(0), 0);
  assert.equal(computeSpeedFactor(1), 0);
  assert.ok(computeSpeedFactor(0.03) > 0 && computeSpeedFactor(0.03) < 1);
  assert.equal(computeSpeedFactor(0.4), 1);
  assert.ok(computeSpeedFactor(0.88) > 0 && computeSpeedFactor(0.88) < 1);

  assert.equal(computeTransitionProgress(0), 0);
  assert.equal(computeTransitionProgress(0.07), 0);
  assert.ok(computeTransitionProgress(0.5) > 0.45 && computeTransitionProgress(0.5) < 0.55);
  assert.equal(computeTransitionProgress(0.92), 1);

  assert.equal(computeTransitionFrontX(0), TRANSITION_FRONT_START_X);
  assert.equal(computeTransitionFrontX(1), TRANSITION_FRONT_END_X);
  assert.ok(computeTransitionFrontX(0.5) < 80 && computeTransitionFrontX(0.5) > 10);
});

test('blendRoadCurveZ and lerpAtmospherePalette interpolate continuously across endpoints', () => {
  assert.equal(roadCurveOffsetZ(-10, 'mountain'), 0);
  assert.equal(roadCurveOffsetZ(0, 'mountain'), 0);
  assert.equal(roadCurveOffsetZ(14, 'mountain'), 0);

  const zA = roadCurveOffsetZ(65, 'mountain');
  const zB = roadCurveOffsetZ(65, 'lakeside');
  assert.equal(blendRoadCurveZ(65, 'mountain', 'lakeside', 0), zA);
  assert.equal(blendRoadCurveZ(65, 'mountain', 'lakeside', 1), zB);
  const zMid = blendRoadCurveZ(65, 'mountain', 'lakeside', 0.5);
  assert.ok(Math.abs(zMid - (zA + zB) * 0.5) < 1e-6);

  const palA = computeAtmospherePalette('forest', 'day', 0.2);
  const palB = computeAtmospherePalette('city', 'day', 0.2);
  const palMid = lerpAtmospherePalette(palA, palB, 0.5);
  assert.equal(lerpAtmospherePalette(palA, palB, 0).zenith, palA.zenith);
  assert.equal(lerpAtmospherePalette(palA, palB, 1).zenith, palB.zenith);
  assert.ok(Number.isFinite(palMid.baseFogDensity));
});

test('wrapCorridorX wraps monotonically across [minX, maxX)', () => {
  const minX = -38;
  const maxX = 122;
  for (let s = 0; s <= 400; s += 13) {
    const x = wrapCorridorX(20, s, minX, maxX);
    assert.ok(x >= minX && x < maxX, `Wrapped x=${x} out of range`);
  }
});

test('startTravel handles same-destination no-op, mid-trip re-route safely, and all 4 Indonesian status labels', () => {
  const parked = createInitialTravelState('mountain');
  assert.equal(startTravel(parked, 'mountain').phase, 'idle');

  let moving = startTravel(parked, 'forest');
  for (let i = 0; i < 60; i++) {
    moving = stepTravelState(moving, 0.05, i * 0.05);
  }
  const prevScroll = moving.scrollDistance;
  const rerouted = startTravel(moving, 'city');
  assert.equal(rerouted.destination, 'city');
  assert.equal(rerouted.scrollDistance, prevScroll);
  assert.equal(rerouted.phase, 'cruising');
  assert.equal(rerouted.transitionProgress, 0);

  assert.ok(getTravelStatusLabel('departing', 'Lakeside', 12).includes('Bersiap berangkat'));
  assert.ok(getTravelStatusLabel('cruising', 'City Night', 58).includes('Dalam perjalanan menuju City Night'));
  assert.ok(getTravelStatusLabel('approaching', 'Forest', 28).includes('Mendekati tujuan (Forest)'));
  assert.ok(getTravelStatusLabel('arrived', 'Mountain', 0).includes('Tiba di Mountain'));
});
