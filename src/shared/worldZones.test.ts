import test from 'node:test';
import assert from 'node:assert/strict';
import {
  continuousRoadElevationY,
  continuousRoadOffsetZ,
  relativeRoadCurveZ,
  sampleWorldZone,
  WORLD_LOOP_LENGTH,
  WORLD_ZONES,
  wrapWorldS,
  ZONE_ORDER,
} from './worldZones';

test('WORLD_ZONES form a contiguous 2,400m loop with all 6 requested zones', () => {
  assert.deepEqual(ZONE_ORDER, ['city', 'suburban', 'hill', 'mountain', 'village', 'plantation']);
  let cursor = 0;
  for (const z of WORLD_ZONES) {
    assert.equal(z.startS, cursor);
    cursor += z.length;
  }
  assert.equal(cursor, WORLD_LOOP_LENGTH);
});

test('sampleWorldZone smoothly transitions road width across zone borders with zero discontinuity', () => {
  const before = sampleWorldZone(399.5);
  const after = sampleWorldZone(400.5);
  assert.ok(Math.abs(before.roadHalfWidth - after.roadHalfWidth) < 0.08, 'Road width must remain seamless across border');
  assert.equal(wrapWorldS(-10), WORLD_LOOP_LENGTH - 10);
});

test('mountain zone includes bridge, waterfall, and tunnel landmarks', () => {
  assert.equal(sampleWorldZone(1320).isBridge, true);
  assert.equal(sampleWorldZone(1390).isWaterfallSpot, true);
  assert.equal(sampleWorldZone(1480).isTunnel, true);
  assert.equal(sampleWorldZone(1696).isSpeedbumpZone, true);
  assert.equal(sampleWorldZone(112).isIntersection, true);
});

test('relativeRoadCurveZ stays straight inside van cabin footprint and curves smoothly ahead', () => {
  assert.equal(relativeRoadCurveZ(0, 1250), 0);
  assert.equal(relativeRoadCurveZ(4, 1250), 0);
  const curveAhead = relativeRoadCurveZ(60, 1250);
  assert.ok(Number.isFinite(curveAhead));
  const elev = continuousRoadElevationY(1300);
  const curve = continuousRoadOffsetZ(1300);
  assert.ok(Number.isFinite(elev) && Number.isFinite(curve));
});
