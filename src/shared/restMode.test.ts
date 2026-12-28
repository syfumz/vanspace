import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RELAX_SOUNDSCAPES,
  clampRelaxVolume,
  computeRestLightingTargets,
  createInitialRestModeState,
  enterRelaxMode,
  enterSleepMode,
  exitRestMode,
  getDefaultSoundscapeForEnvironment,
  type RestSnapshot,
} from './restMode';

const BASE_SNAPSHOT: RestSnapshot = {
  lamp: { isOn: true, intensity: 1.0, warmth: 0.6 },
  table: { lanternOn: true, mugSteam: true, bookOpen: false },
  curtainOpen: 0.85,
  tvPowerOn: true,
};

test('rest mode starts off with safe default audio settings and 5 distinct soundscapes', () => {
  const init = createInitialRestModeState();
  assert.equal(init.mode, 'off');
  assert.equal(init.ambientLightOn, true);
  assert.equal(init.relaxSoundsOn, false);
  assert.equal(init.savedSnapshot, null);
  assert.equal(RELAX_SOUNDSCAPES.length, 5);
  assert.deepEqual(
    RELAX_SOUNDSCAPES.map((s) => s.id),
    ['rain', 'forest', 'ocean', 'night', 'wind'],
  );
});

test('getDefaultSoundscapeForEnvironment prioritizes rain and matches environment naturally', () => {
  assert.equal(getDefaultSoundscapeForEnvironment('forest', 0.35), 'rain');
  assert.equal(getDefaultSoundscapeForEnvironment('forest', 0), 'forest');
  assert.equal(getDefaultSoundscapeForEnvironment('lakeside', 0), 'ocean');
  assert.equal(getDefaultSoundscapeForEnvironment('mountain', 0), 'wind');
  assert.equal(getDefaultSoundscapeForEnvironment('countryside', 0), 'night');
  assert.equal(getDefaultSoundscapeForEnvironment('city', 0), 'night');
});

test('clampRelaxVolume guards invalid numbers and clamps into 0..1 range', () => {
  assert.equal(clampRelaxVolume(Number.NaN), 0.48);
  assert.equal(clampRelaxVolume(-0.4), 0);
  assert.equal(clampRelaxVolume(1.5), 1);
  assert.equal(clampRelaxVolume(0.634), 0.63);
});

test('entering Sleep and switching to Relax preserves original snapshot and Exit restores it exactly', () => {
  const init = createInitialRestModeState();
  const sleeping = enterSleepMode(init, BASE_SNAPSHOT, 'mountain', 0);
  assert.equal(sleeping.mode, 'sleep');
  assert.equal(sleeping.relaxSoundsOn, true);
  assert.equal(sleeping.relaxSoundscape, 'wind');
  assert.deepEqual(sleeping.savedSnapshot, BASE_SNAPSHOT);

  // Switch straight to Relax Mode with a different temporary snapshot
  const tempSnap: RestSnapshot = {
    lamp: { isOn: false, intensity: 0.2, warmth: 0.9 },
    table: { lanternOn: false, mugSteam: false, bookOpen: true },
    curtainOpen: 0.2,
    tvPowerOn: false,
  };
  const relaxing = enterRelaxMode(sleeping, tempSnap, 'lakeside', 0.8);
  assert.equal(relaxing.mode, 'relax');
  assert.equal(relaxing.relaxSoundscape, 'wind', 'Switching modes preserves user soundscape selection');
  assert.deepEqual(relaxing.savedSnapshot, BASE_SNAPSHOT, 'Original pre-rest snapshot must remain preserved');

  // Exit Mode restores the true pre-rest snapshot and silences relaxing soundscapes
  const { nextState, restoreSnapshot } = exitRestMode(relaxing);
  assert.equal(nextState.mode, 'off');
  assert.equal(nextState.relaxSoundsOn, false);
  assert.equal(nextState.savedSnapshot, null);
  assert.deepEqual(restoreSnapshot, BASE_SNAPSHOT);
});

test('computeRestLightingTargets creates calm sleep lighting, warmer relax lighting, and respects Ambient Light toggle', () => {
  const off = computeRestLightingTargets(createInitialRestModeState());
  assert.equal(off.active, false);
  assert.equal(off.pendantMul, 1);
  assert.equal(off.ambientLedInt, 0);
  assert.equal(off.sleepVeilOpacity, 0);

  const sleepOn = computeRestLightingTargets({
    ...createInitialRestModeState(),
    mode: 'sleep',
    ambientLightOn: true,
  });
  assert.equal(sleepOn.active, true);
  assert.ok(sleepOn.pendantMul < 0.2);
  assert.ok(sleepOn.ambientLedInt > 0.4);
  assert.ok(sleepOn.exteriorDim < 0.6);
  assert.ok(sleepOn.sleepVeilOpacity > 0.2);
  assert.equal(sleepOn.forceFairyOn, true);

  const sleepLedOff = computeRestLightingTargets({
    ...createInitialRestModeState(),
    mode: 'sleep',
    ambientLightOn: false,
  });
  assert.equal(sleepLedOff.ambientLedInt, 0);
  assert.equal(sleepLedOff.forceFairyOn, false);

  const relaxOn = computeRestLightingTargets({
    ...createInitialRestModeState(),
    mode: 'relax',
    ambientLightOn: true,
  });
  assert.equal(relaxOn.active, true);
  assert.ok(relaxOn.pendantMul > sleepOn.pendantMul, 'Relax Mode stays warmer and brighter than Sleep Mode');
  assert.equal(relaxOn.sleepVeilOpacity, 0, 'Relax Mode never applies a sleep vignette');
});
