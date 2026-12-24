import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyHomography,
  computeScreenToTvHomography,
  convexHull2D,
  polygonMayOverlapRect,
} from './tvOcclusion';

test('convexHull2D returns ordered hull omitting interior points', () => {
  const hull = convexHull2D([
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
    { x: 5, y: 5 },
    { x: 4, y: 6 },
  ]);
  assert.equal(hull.length, 4);
});

test('computeScreenToTvHomography maps screen quad corners back to exact TV coordinates', () => {
  const quad: [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }] = [
    { x: 100, y: 80 },
    { x: 540, y: 110 },
    { x: 510, y: 360 },
    { x: 130, y: 340 },
  ];
  const h = computeScreenToTvHomography(quad, 640, 360);
  assert.ok(h);
  const tl = applyHomography(h!, quad[0]);
  const br = applyHomography(h!, quad[2]);
  assert.ok(tl && Math.abs(tl.x) < 0.01 && Math.abs(tl.y) < 0.01);
  assert.ok(br && Math.abs(br.x - 640) < 0.01 && Math.abs(br.y - 360) < 0.01);
});

test('polygonMayOverlapRect detects overlap and rejects outside hulls', () => {
  assert.equal(
    polygonMayOverlapRect([{ x: -10, y: 50 }, { x: 20, y: 50 }, { x: 20, y: 80 }], 640, 360),
    true,
  );
  assert.equal(
    polygonMayOverlapRect([{ x: 700, y: 50 }, { x: 760, y: 50 }, { x: 760, y: 100 }], 640, 360),
    false,
  );
});
