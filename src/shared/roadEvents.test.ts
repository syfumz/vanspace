import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_EVENT_GRACE_SEC,
  MAJOR_COOLDOWN_MIN_SEC,
  createInitialRoadEventState,
  pickAtmosphereForZone,
  pickEventForZone,
  spawnRoadEvent,
  stepRoadEvents,
} from './roadEvents';
import {
  createInitialTravelState,
  setContinuousCruise,
  stepTravelState,
} from './travelEngine';
import {
  MOUNTAIN_TUNNEL_END_S,
  MOUNTAIN_TUNNEL_START_S,
  computeTunnelMetrics,
} from './worldZones';

test('cow crossing forces van to slow and stop safely, then resume once all cows clear road', () => {
  let state = spawnRoadEvent(createInitialRoadEventState(), 'cow_crossing', 18);
  // Make sure cows start entering the road on the negative side
  state.active.crossDir = 1;
  state.active.lateralZ = -4.2;

  // Approach & stop safely while cows occupy lane
  for (let i = 0; i < 30; i++) {
    state = stepRoadEvents(state, 0.08, 6.0, 'village', true, false, false, i * 0.08);
  }
  assert.equal(state.active.cleared, false);
  assert.ok(state.targetSpeedFactor < 0.25, `Expected van to brake/stop for cows (got ${state.targetSpeedFactor})`);

  // Wait until trailing cow clears full road width
  for (let i = 0; i < 120; i++) {
    state = stepRoadEvents(state, 0.1, state.targetSpeedFactor * 8, 'village', true, false, false, 3 + i * 0.1);
  }
  assert.ok(state.targetSpeedFactor > 0.75, `Expected van to resume after cows cleared (got ${state.targetSpeedFactor})`);
});

test('speedbump slows target speed and generates gentle vertical suspension impulse while driving only', () => {
  let state = createInitialRoadEventState();
  state.cooldownSec = 99;
  for (let i = 0; i < 20; i++) {
    state = stepRoadEvents(state, 0.05, 10, 'village', true, true, false, i * 0.18 + 0.5);
  }
  assert.ok(state.targetSpeedFactor <= 0.56, 'Expected speedbump to reduce target speed');
  assert.ok(state.bumpImpulseY >= 0 && state.bumpImpulseY <= 0.05, 'Speedbump impulse must stay realistic and gentle');
});

test('continuous cruise loops smoothly across zones without resetting scrollDistance', () => {
  let trv = setContinuousCruise(createInitialTravelState('city'), true);
  trv.worldS = 398;
  const startScroll = trv.scrollDistance;
  for (let i = 0; i < 25; i++) {
    trv = stepTravelState(trv, 0.1, i * 0.1);
  }
  assert.ok(trv.scrollDistance > startScroll, 'scrollDistance must advance monotonically');
  assert.equal(trv.activeZone, 'suburban', 'Expected smooth transition from city to suburban');
});

test('tunnel metrics smoothly approach, enter, reach full interior darkness, and exit into mountain valley', () => {
  const farBefore = computeTunnelMetrics(MOUNTAIN_TUNNEL_START_S - 240);
  assert.equal(farBefore.isVisible, false);
  assert.equal(farBefore.isInside, false);
  assert.equal(farBefore.insideFactor, 0);

  const approaching = computeTunnelMetrics(MOUNTAIN_TUNNEL_START_S - 45);
  assert.equal(approaching.isVisible, true);
  assert.ok(approaching.entranceX > 40, 'Tunnel portal should appear ahead in the distance');
  assert.equal(approaching.isInside, false);
  assert.equal(approaching.insideFactor, 0);

  const entering = computeTunnelMetrics(MOUNTAIN_TUNNEL_START_S + 7);
  assert.equal(entering.isInside, true);
  assert.ok(entering.insideFactor > 0.2 && entering.insideFactor < 0.85, 'Lighting should dim progressively near entrance');

  const deepInside = computeTunnelMetrics((MOUNTAIN_TUNNEL_START_S + MOUNTAIN_TUNNEL_END_S) / 2);
  assert.equal(deepInside.isInside, true);
  assert.ok(deepInside.insideFactor > 0.99, 'Middle of tunnel should reach full interior factor');
  assert.ok(deepInside.entranceX < 0 && deepInside.exitX > 0, 'Van sits between entrance and exit portals');

  const exiting = computeTunnelMetrics(MOUNTAIN_TUNNEL_END_S - 4);
  assert.equal(exiting.isInside, true);
  assert.ok(exiting.insideFactor > 0 && exiting.insideFactor < 0.6, 'Lighting should brighten smoothly near exit');

  const farAfter = computeTunnelMetrics(MOUNTAIN_TUNNEL_END_S + 120);
  assert.equal(farAfter.isInside, false);
  assert.equal(farAfter.insideFactor, 0);
  assert.equal(farAfter.isVisible, false);
});

test('event cadence starts calm with long cooldowns and avoids repeating recent events', () => {
  const init = createInitialRoadEventState();
  assert.ok(INITIAL_EVENT_GRACE_SEC >= 40, 'Initial travel stretch must be calm');
  assert.ok(MAJOR_COOLDOWN_MIN_SEC >= 95, 'Major road events must be spaced over 1.5+ minutes');
  assert.ok(init.cooldownSec >= INITIAL_EVENT_GRACE_SEC);

  let prev = pickEventForZone('village', 1, { timeOfDay: 'day', rainIntensity: 0 });
  for (let i = 2; i < 18; i++) {
    const next = pickEventForZone('village', i * 3.17, { timeOfDay: 'day', rainIntensity: 0 }, [prev]);
    assert.notEqual(next, prev, 'Consecutive picked events should not repeat');
    prev = next;
  }
});

test('event selection respects biome, time, and weather context gating', () => {
  const cityPicks = Array.from({ length: 24 }, (_, i) =>
    pickEventForZone('city', i * 1.9 + 0.3, { timeOfDay: 'night', rainIntensity: 0 }),
  );
  assert.ok(!cityPicks.includes('cow_crossing'), 'City roads should never spawn crossing cows');
  assert.ok(cityPicks.includes('traffic_light_red') || cityPicks.includes('market_activity'));

  const nightAtmo = Array.from({ length: 20 }, (_, i) =>
    pickAtmosphereForZone('village', i * 1.3 + 0.2, { timeOfDay: 'night', rainIntensity: 0.1, recentRain: true }),
  );
  assert.ok(!nightAtmo.includes('rainbow_after_rain'), 'Rainbow must not appear at night');

  const dayRainbow = Array.from({ length: 24 }, (_, i) =>
    pickAtmosphereForZone('village', i * 1.7 + 0.1, { timeOfDay: 'day', rainIntensity: 0.05, recentRain: true }),
  );
  assert.ok(dayRainbow.includes('rainbow_after_rain'), 'Post-rain daylight should allow rainbow phenomenon');
});

test('red traffic light stops van gently and resumes once light turns green', () => {
  let state = spawnRoadEvent(createInitialRoadEventState(), 'traffic_light_red', 16);
  for (let i = 0; i < 40; i++) {
    state = stepRoadEvents(state, 0.1, 7.5 * state.targetSpeedFactor, 'city', true, false, false, i * 0.1);
  }
  assert.equal(state.active.cleared, false);
  assert.ok(state.targetSpeedFactor < 0.2, `Expected van to stop at red light (got ${state.targetSpeedFactor})`);

  for (let i = 0; i < 95; i++) {
    state = stepRoadEvents(state, 0.1, 7.5 * state.targetSpeedFactor, 'city', true, false, false, 4 + i * 0.1);
  }
  assert.equal(state.active.cleared, true);
  assert.ok(state.targetSpeedFactor > 0.75, `Expected van to resume on green light (got ${state.targetSpeedFactor})`);
});

test('rail crossing stops van for passing train and clears after boom gates lift', () => {
  let state = spawnRoadEvent(createInitialRoadEventState(), 'rail_crossing', 19);
  for (let i = 0; i < 45; i++) {
    state = stepRoadEvents(state, 0.1, 8 * state.targetSpeedFactor, 'suburban', true, false, false, i * 0.1);
  }
  assert.equal(state.active.cleared, false);
  assert.ok(state.targetSpeedFactor < 0.2, `Expected van to stop at rail crossing (got ${state.targetSpeedFactor})`);

  for (let i = 0; i < 150; i++) {
    state = stepRoadEvents(state, 0.1, 8 * state.targetSpeedFactor, 'suburban', true, false, false, 4.5 + i * 0.1);
  }
  assert.equal(state.active.cleared, true);
  assert.ok(state.targetSpeedFactor > 0.75, `Expected van to resume after train passes (got ${state.targetSpeedFactor})`);
});

test('strict biome gating prevents mismatched events across all five environments', () => {
  const sampleEvents = (zone: 'mountain' | 'hill' | 'village' | 'plantation' | 'city', timeOfDay: 'day' | 'evening' | 'night' = 'day') =>
    Array.from({ length: 60 }, (_, i) =>
      pickEventForZone(zone, i * 1.37 + 0.19, { timeOfDay, rainIntensity: 0.1 }),
    );
  const sampleAtmo = (zone: 'mountain' | 'hill' | 'village' | 'plantation' | 'city', timeOfDay: 'day' | 'evening' | 'night' = 'day') =>
    Array.from({ length: 60 }, (_, i) =>
      pickAtmosphereForZone(zone, i * 1.71 + 0.11, { timeOfDay, rainIntensity: 0.15, recentRain: true }),
    );

  // Mountain Retreat
  const mountainEv = sampleEvents('mountain');
  assert.ok(!mountainEv.includes('cow_crossing') && !mountainEv.includes('goat_crossing') && !mountainEv.includes('duck_flock'));
  assert.ok(!mountainEv.includes('traffic_light_red') && !mountainEv.includes('market_activity'));

  // Lakeside (hill)
  const hillEv = sampleEvents('hill');
  assert.ok(!hillEv.includes('cow_crossing') && !hillEv.includes('goat_crossing') && !hillEv.includes('duck_flock'));
  assert.ok(!hillEv.includes('traffic_light_red') && !hillEv.includes('market_activity'));

  // Forest Retreat (plantation)
  const forestEv = sampleEvents('plantation');
  assert.ok(!forestEv.includes('cow_crossing') && !forestEv.includes('goat_crossing') && !forestEv.includes('duck_flock'));
  assert.ok(!forestEv.includes('traffic_light_red') && !forestEv.includes('market_activity'));

  // Countryside (village)
  const villageEv = sampleEvents('village');
  assert.ok(!villageEv.includes('traffic_light_red'));
  assert.ok(sampleAtmo('village', 'day').includes('morning_fog_village'));

  // City Night
  const cityEv = sampleEvents('city', 'night');
  assert.ok(!cityEv.includes('cow_crossing') && !cityEv.includes('goat_crossing') && !cityEv.includes('duck_flock'));
  assert.ok(!cityEv.includes('farmer_activity'));
  assert.ok(!sampleAtmo('city', 'night').includes('morning_fog_village'));
});

test('new travel phenomena animate envelopes and yield smoothly without abrupt teleports', () => {
  // Morning village fog boosts fog density smoothly
  let fogState = spawnRoadEvent(createInitialRoadEventState(), 'morning_fog_village');
  for (let i = 0; i < 60; i++) {
    fogState = stepRoadEvents(fogState, 0.1, 8, 'village', true, false, false, i * 0.1, { timeOfDay: 'day' });
  }
  assert.ok(fogState.fogBoostFactor > 1.4, `Expected village fog boost (got ${fogState.fogBoostFactor})`);

  // Dark clouds before rain darken sky tint factor
  let cloudState = spawnRoadEvent(createInitialRoadEventState(), 'dark_clouds_before_rain');
  for (let i = 0; i < 60; i++) {
    cloudState = stepRoadEvents(cloudState, 0.1, 8, 'mountain', true, false, false, i * 0.1, { rainIntensity: 0.1 });
  }
  assert.ok(cloudState.cloudDarkenFactor > 0.4, `Expected cloud darkening factor (got ${cloudState.cloudDarkenFactor})`);

  // Distant lightning pulses gently outside tunnel and stays silent inside tunnel
  let flashState = spawnRoadEvent(createInitialRoadEventState(), 'distant_lightning');
  let maxFlashOutside = 0;
  for (let i = 0; i < 70; i++) {
    flashState = stepRoadEvents(flashState, 0.1, 8, 'mountain', true, false, false, i * 0.1, {
      rainIntensity: 0.2,
      isTunnel: false,
    });
    if (flashState.distantFlashFactor > maxFlashOutside) maxFlashOutside = flashState.distantFlashFactor;
  }
  assert.ok(maxFlashOutside > 0.25, `Expected distant lightning pulse outside tunnel (got ${maxFlashOutside})`);

  // Side road exit merges vehicle toward main lane & slows van gently
  let exitState = spawnRoadEvent(createInitialRoadEventState(), 'side_road_exit', 26);
  const startLat = exitState.active.lateralZ;
  for (let i = 0; i < 20; i++) {
    exitState = stepRoadEvents(exitState, 0.1, 7 * exitState.targetSpeedFactor, 'village', true, false, false, i * 0.1);
  }
  assert.ok(exitState.active.lateralZ < startLat, 'Expected emerging car to glide toward main lane');
  assert.ok(exitState.targetSpeedFactor < 0.78, 'Expected van to slow gently for side road exit');

  // Roadside repair slows van modestly on approach
  let repairState = spawnRoadEvent(createInitialRoadEventState(), 'roadside_repair', 20);
  for (let i = 0; i < 15; i++) {
    repairState = stepRoadEvents(repairState, 0.1, 7 * repairState.targetSpeedFactor, 'suburban', true, false, false, i * 0.1);
  }
  assert.ok(repairState.targetSpeedFactor < 0.85, 'Expected van to ease speed beside roadside repair');
});
