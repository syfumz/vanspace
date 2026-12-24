import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ENVIRONMENT_OPTIONS,
  RAIN_PRESETS,
  computeAtmospherePalette,
  fbm2D,
  getRainPresetConfig,
  inferRainPresetFromIntensity,
  isValidEnvironmentPreset,
  isValidRainPreset,
  terrainHeightAt,
} from './environment.ts';

test('ENVIRONMENT_OPTIONS includes all 5 requested biomes with unique IDs', () => {
  const ids = ENVIRONMENT_OPTIONS.map((o) => o.id);
  assert.deepEqual(ids, ['mountain', 'lakeside', 'countryside', 'forest', 'city']);
  ids.forEach((id) => assert.equal(isValidEnvironmentPreset(id), true));
  assert.equal(isValidEnvironmentPreset('space'), false);
});

test('RAIN_PRESETS scales intensity, wind, clouds, and storm lightning accurately', () => {
  assert.equal(getRainPresetConfig('off').rainIntensity, 0);
  assert.equal(getRainPresetConfig('light').rainIntensity < getRainPresetConfig('medium').rainIntensity, true);
  assert.equal(getRainPresetConfig('medium').rainIntensity < getRainPresetConfig('heavy').rainIntensity, true);
  assert.equal(getRainPresetConfig('heavy').rainIntensity < getRainPresetConfig('storm').rainIntensity, true);
  assert.equal(getRainPresetConfig('storm').lightningEnabled, true);
  assert.equal(getRainPresetConfig('heavy').lightningEnabled, false);
  for (const p of RAIN_PRESETS) {
    assert.equal(isValidRainPreset(p.id), true);
  }
  assert.equal(inferRainPresetFromIntensity(0), 'off');
  assert.equal(inferRainPresetFromIntensity(0.3), 'light');
  assert.equal(inferRainPresetFromIntensity(0.58), 'medium');
  assert.equal(inferRainPresetFromIntensity(0.82), 'heavy');
  assert.equal(inferRainPresetFromIntensity(1.0, 'storm'), 'storm');
});

test('computeAtmospherePalette darkens lighting and increases fog during storm', () => {
  const clearDay = computeAtmospherePalette('mountain', 'day', 0);
  const stormDay = computeAtmospherePalette('mountain', 'day', 1);
  assert.ok(stormDay.keyInt < clearDay.keyInt);
  assert.ok(stormDay.hemiInt < clearDay.hemiInt);
  assert.ok(stormDay.baseFogDensity > clearDay.baseFogDensity);

  const forestDay = computeAtmospherePalette('forest', 'day', 0.2);
  const lakesideDay = computeAtmospherePalette('lakeside', 'day', 0.2);
  assert.ok(forestDay.baseFogDensity > lakesideDay.baseFogDensity);
});

test('terrainHeightAt keeps van overlook flat and raises organic distant mountains', () => {
  assert.equal(terrainHeightAt(0, -2, 'mountain'), -0.78);
  assert.ok(terrainHeightAt(0, -55, 'mountain') > 6);
  assert.ok(terrainHeightAt(0, -20, 'lakeside') < -1.0); // Lake basin submerged
  assert.ok(terrainHeightAt(0, -68, 'lakeside') > 6); // Far peaks
  assert.equal(terrainHeightAt(10, -40, 'city'), -0.78);
  const n = fbm2D(1.5, 2.3, 4, 11);
  assert.ok(n >= 0 && n <= 1);
});
