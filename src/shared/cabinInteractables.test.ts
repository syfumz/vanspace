import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CABIN_LIMITS,
  DEFAULT_CABIN_STATE,
  getInteractablePrompt,
  getShortInteractLabel,
  normalizeCabinState,
  toggleCabinTarget,
} from './cabinInteractables';
import type { InteractiveTarget } from './types';

const BASE_ROOM = {
  lamp: { isOn: true },
  radio: { isPlaying: false },
  table: { lanternOn: true, mugSteam: true },
  tv: { mode: 'youtube' as const, videoId: 'abc123', isPlaying: true },
  isSeated: false,
};

test('side door toggles open/closed with outward hinge angle and distinct one-shot SFX', () => {
  assert.ok(CABIN_LIMITS.sideDoorOpenRad < 0, 'negative Y rotation swings right-side door outward (+Z)');
  const opened = toggleCabinTarget(DEFAULT_CABIN_STATE, 'sideDoor');
  assert.equal(opened.changed, true);
  assert.equal(opened.next.sideDoorOpen, true);
  assert.equal(opened.sfx, 'doorOpen');

  const closed = toggleCabinTarget(opened.next, 'sideDoor');
  assert.equal(closed.changed, true);
  assert.equal(closed.next.sideDoorOpen, false);
  assert.equal(closed.sfx, 'doorClose');
});

test('all three vehicle windows toggle independently with window SFX', () => {
  let state = DEFAULT_CABIN_STATE;
  for (const w of ['leftWindow', 'rightWindow', 'cabWindow'] as const) {
    const r1 = toggleCabinTarget(state, w);
    assert.equal(r1.changed, true);
    assert.equal(r1.sfx, 'windowOpen');
    const r2 = toggleCabinTarget(r1.next, w);
    assert.equal(r2.sfx, 'windowClose');
    state = r2.next;
  }
  assert.ok(CABIN_LIMITS.rightWindowDropY > -0.86, 'roll-down window stays above floor');
  assert.ok(CABIN_LIMITS.cabWindowDropY > -0.86, 'cab roll-down window stays above floor');
});

test('fridge, AC, TV power, cup holder, glovebox, console, overhead cabinets, and sofa drawers toggle cleanly', () => {
  const cases: Array<[InteractiveTarget, string, string]> = [
    ['fridge', 'fridgeOpen', 'fridgeClose'],
    ['ac', 'acOn', 'acOff'],
    ['tv', 'switch', 'switch'],
    ['consoleDoor', 'doorOpen', 'doorClose'],
    ['overheadCab0', 'drawerOpen', 'drawerClose'],
    ['overheadCab1', 'drawerOpen', 'drawerClose'],
    ['overheadCab2', 'drawerOpen', 'drawerClose'],
    ['sofaDrawer0', 'drawerOpen', 'drawerClose'],
    ['sofaDrawer1', 'drawerOpen', 'drawerClose'],
    ['sofaDrawer2', 'drawerOpen', 'drawerClose'],
    ['glovebox', 'drawerOpen', 'drawerClose'],
    ['cupHolder', 'cup', 'cup'],
  ];

  for (const [target, sfx1, sfx2] of cases) {
    const a = toggleCabinTarget(DEFAULT_CABIN_STATE, target);
    assert.equal(a.changed, true, `${target} first toggle should change`);
    assert.equal(a.sfx, sfx1, `${target} open/on SFX`);
    const b = toggleCabinTarget(a.next, target);
    assert.equal(b.changed, true, `${target} second toggle should change`);
    assert.equal(b.sfx, sfx2, `${target} close/off SFX`);
  }
});

test('center sofa drawer slide distance respects coffee table pedestal clearance', () => {
  assert.ok(
    CABIN_LIMITS.sofaDrawerCenterSlideZ < CABIN_LIMITS.sofaDrawerSideSlideZ,
    'center drawer must stop shorter than side drawers to clear the table base',
  );
  assert.ok(CABIN_LIMITS.sofaDrawerCenterSlideZ <= 0.17);
  assert.ok(CABIN_LIMITS.fridgeOpenRad < 0, 'fridge door hinges on right edge and opens outward (-Z) into cabin');
});

test('normalizeCabinState safely recovers malformed persisted data', () => {
  const recovered = normalizeCabinState({
    sideDoorOpen: true,
    overheadDoorsOpen: [true],
    acOn: 'not-a-bool',
  });
  assert.equal(recovered.sideDoorOpen, true);
  assert.equal(recovered.acOn, false);
  assert.deepEqual(recovered.overheadDoorsOpen, [false, false, false]);
  assert.equal(recovered.tvPowerOn, true);
});

test('getInteractablePrompt returns accurate compact Indonesian labels and actions for every target', () => {
  const tvOn = getInteractablePrompt('tv', DEFAULT_CABIN_STATE, BASE_ROOM);
  assert.equal(tvOn.title, 'TV');
  assert.equal(tvOn.actions[0].label, 'Matikan');

  const tvOff = getInteractablePrompt('tv', { ...DEFAULT_CABIN_STATE, tvPowerOn: false }, BASE_ROOM);
  assert.equal(tvOff.status, 'Mati');
  assert.equal(tvOff.actions[0].label, 'Nyalakan');

  const fridgeClosed = getInteractablePrompt('fridge', DEFAULT_CABIN_STATE, BASE_ROOM);
  assert.equal(fridgeClosed.title, 'Kulkas');
  assert.equal(fridgeClosed.actions[0].label, 'Buka');

  const fridgeOpen = getInteractablePrompt('fridge', { ...DEFAULT_CABIN_STATE, fridgeOpen: true }, BASE_ROOM);
  assert.match(fridgeOpen.status, /Lampu Hidup/);
  assert.equal(fridgeOpen.actions[0].label, 'Tutup');

  const allTargets: InteractiveTarget[] = [
    'tv', 'radio', 'window', 'leftWindow', 'rightWindow', 'cabWindow', 'sideDoor',
    'lamp', 'ac', 'fridge', 'consoleDoor', 'overheadCab0', 'overheadCab1', 'overheadCab2',
    'sofaDrawer0', 'sofaDrawer1', 'sofaDrawer2', 'glovebox', 'cupHolder', 'controlPanel',
    'sofa', 'table', 'passengerSeat', 'driverSeat',
  ];
  for (const t of allTargets) {
    assert.ok(getShortInteractLabel(t).length > 0, `${t} has short label`);
    const p = getInteractablePrompt(t, DEFAULT_CABIN_STATE, BASE_ROOM);
    assert.ok(p.actions.length >= 1, `${t} has at least one action`);
  }
});
