import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyHomography,
  computeScreenToTvHomography,
  convexHull2D,
  filterSafeTvOccluderPoints,
  isCameraInsideOrGrazingBox,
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

test('filterSafeTvOccluderPoints drops near-plane and exploded UV samples while keeping valid ones', () => {
  const safe = filterSafeTvOccluderPoints(
    [
      { uv: { x: 100, y: 100 }, camZ: -1.1 },
      { uv: { x: 260, y: 120 }, camZ: -1.0 },
      { uv: { x: 260, y: 260 }, camZ: -0.9 },
      { uv: { x: 9000, y: -5000 }, camZ: -0.35 },
      { uv: { x: 300, y: 180 }, camZ: -0.16 }, // too close to near plane
      { uv: { x: 300, y: 180 }, camZ: 0.4 },   // behind camera
    ],
    640,
    360,
  );
  assert.equal(safe.length, 3);
});

test('isCameraInsideOrGrazingBox detects near-eye boxes and allows distant occluders', () => {
  const min = { x: 1.2, y: 0.9, z: -0.5 };
  const max = { x: 1.45, y: 1.28, z: -0.18 };
  assert.equal(isCameraInsideOrGrazingBox({ x: 1.52, y: 1.22, z: -0.34 }, min, max, 0.14), true);
  assert.equal(isCameraInsideOrGrazingBox({ x: -0.05, y: 1.04, z: -0.62 }, min, max, 0.14), false);
});

