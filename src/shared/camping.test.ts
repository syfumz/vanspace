import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAMPING_LOCATIONS,
  CAMPING_TIME_OPTIONS,
  beginParking,
  beginReturnToTravel,
  campingTimeToRoomTime,
  createInitialCampingState,
  exitCampingMode,
  finishParking,
  finishReturnToTravel,
  getCampingActivityLabel,
  getCampingLocation,
  getCampingStatusBadge,
  getCampingTimeLightingBias,
  roomTimeToCampingTime,
} from './camping';
import { brakeToPark, createInitialTravelState, setContinuousCruise, stepTravelState } from './travelEngine';

test('camping defines all 5 required campsite locations with distinct audio/atmosphere', () => {
  const ids = CAMPING_LOCATIONS.map((l) => l.id);
  assert.deepEqual(ids, ['mountain', 'lakeside', 'forest', 'countryside', 'rest_area']);
  const restArea = getCampingLocation('rest_area');
  assert.equal(restArea.hasShelter, true);
  assert.equal(getCampingLocation('mountain').audioTrack, 'mountain_wind');
  assert.equal(getCampingLocation('lakeside').audioTrack, 'lake_water');
  assert.equal(getCampingLocation('forest').audioTrack, 'forest_birds');
  assert.equal(getCampingLocation('countryside').audioTrack, 'country_nature');
});

test('camping time presets map cleanly to room timeOfDay and lighting bias', () => {
  assert.equal(CAMPING_TIME_OPTIONS.length, 4);
  assert.equal(campingTimeToRoomTime('morning'), 'day');
  assert.equal(campingTimeToRoomTime('afternoon'), 'day');
  assert.equal(campingTimeToRoomTime('sunset'), 'evening');
  assert.equal(campingTimeToRoomTime('night'), 'night');
  assert.equal(roomTimeToCampingTime('day'), 'afternoon');
  assert.equal(roomTimeToCampingTime('evening'), 'sunset');
  assert.equal(roomTimeToCampingTime('night'), 'night');
  assert.equal(getCampingTimeLightingBias('night').showStars, true);
  assert.equal(getCampingTimeLightingBias('afternoon').showStars, false);
});

test('camping lifecycle transitions cleanly from driving -> parking -> parked -> departing -> driving', () => {
  let state = createInitialCampingState();
  assert.equal(getCampingStatusBadge(state), 'DRIVING');

  state = beginParking(state, 'mountain', 'day');
  assert.equal(state.active, true);
  assert.equal(state.phase, 'parking');
  assert.equal(state.locationId, 'mountain');
  assert.equal(state.timePreset, 'sunset');
  assert.equal(state.savedTimeOfDay, 'day');
  assert.equal(getCampingStatusBadge(state), 'PARKING');
  assert.match(getCampingActivityLabel(state), /Mountain Campsite/);

  state = finishParking(state);
  assert.equal(state.phase, 'parked');
  assert.equal(state.engineOn, false);
  assert.equal(state.exteriorLightsOn, true); // auto on for sunset
  assert.equal(state.campingChairsOpen, true);
  assert.equal(state.campingTableOpen, true);
  assert.equal(state.campingLanternOn, true);
  assert.equal(getCampingStatusBadge(state), 'PARKED');

  state = { ...state, campfireOn: true, relaxingOutside: true };
  assert.match(getCampingActivityLabel(state), /Bersantai/);

  state = beginReturnToTravel(state);
  assert.equal(state.phase, 'preparing_depart');
  assert.equal(state.campfireOn, false);
  assert.equal(state.campingChairsOpen, false);
  assert.equal(state.campingTableOpen, false);
  assert.equal(state.campingLanternOn, false);
  assert.equal(state.engineOn, true);
  assert.equal(getCampingStatusBadge(state), 'DEPARTING');
  assert.equal(getCampingActivityLabel(state), 'Persiapan keberangkatan...');

  state = finishReturnToTravel(state);
  assert.equal(state.active, false);
  assert.equal(state.phase, 'driving');
  assert.equal(state.exteriorLightsOn, false);
  assert.equal(state.savedTimeOfDay, null);
  assert.equal(getCampingStatusBadge(state), 'DRIVING');

  const exited = exitCampingMode(finishParking(beginParking(createInitialCampingState(), 'lakeside', 'night')));
  assert.equal(exited.active, false);
  assert.equal(exited.campfireOn, false);
  assert.equal(exited.campingChairsOpen, false);
});

test('brakeToPark decelerates smoothly without resetting scrollDistance and stops at destination biome', () => {
  let trv = createInitialTravelState('mountain');
  trv = setContinuousCruise(trv, true);
  for (let i = 0; i < 40; i += 1) {
    trv = stepTravelState(trv, 0.05, i * 0.05);
  }
  const scrollBeforeBrake = trv.scrollDistance;
  assert.ok(scrollBeforeBrake > 0);
  assert.ok(trv.speedMps > 2);

  trv = brakeToPark(trv, 'lakeside');
  assert.equal(trv.isContinuousCruise, false);
  assert.equal(trv.phase, 'approaching');
  assert.equal(trv.destination, 'lakeside');
  assert.equal(trv.scrollDistance, scrollBeforeBrake);

  let steps = 0;
  while (trv.phase !== 'arrived' && trv.phase !== 'idle' && steps < 300) {
    trv = stepTravelState(trv, 0.05, 2 + steps * 0.05);
    steps += 1;
  }
  assert.ok(trv.phase === 'arrived' || trv.phase === 'idle');
  assert.ok(trv.speedMps <= 0.15);
  assert.equal(trv.destination, 'lakeside');
  assert.ok(trv.scrollDistance >= scrollBeforeBrake);
});

test('brakeToPark from stopped state switches biome cleanly at 0 km/h', () => {
  const idle = createInitialTravelState('mountain');
  const parked = brakeToPark(idle, 'forest');
  assert.equal(parked.activeBiome, 'forest');
  assert.equal(parked.destination, 'forest');
  assert.equal(parked.speedMps, 0);
  assert.equal(parked.scrollDistance, 0);
});
