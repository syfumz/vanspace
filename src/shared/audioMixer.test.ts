import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_AUDIO_SETTINGS,
  computeEffectiveGain,
  computeRainBedGain,
  computeSubGain,
  computeYouTubeAudioTarget,
  getMasterGain,
  normalizeAudioSettings,
  stepVolume,
} from './audioMixer.ts';

test('DEFAULT_AUDIO_SETTINGS starts unmuted with audible YouTube and Master', () => {
  assert.equal(DEFAULT_AUDIO_SETTINGS.master, 1);
  assert.equal(DEFAULT_AUDIO_SETTINGS.masterMuted, false);
  assert.equal(DEFAULT_AUDIO_SETTINGS.muted, false);
  assert.equal(DEFAULT_AUDIO_SETTINGS.video > 0, true);
  assert.equal(DEFAULT_AUDIO_SETTINGS.videoMuted, false);
  const yt = computeYouTubeAudioTarget(DEFAULT_AUDIO_SETTINGS);
  assert.equal(yt.shouldMute, false);
  assert.equal(yt.volumePercent, 80);
});

test('Master volume multiplies every audio category and 0% mutes all', () => {
  const half = {
    ...DEFAULT_AUDIO_SETTINGS,
    master: 0.5,
    video: 0.8,
    rain: 0.6,
    radio: 0.4,
    ambient: 0.5,
    sfx: 0.9,
    voice: 1.0,
  };
  assert.equal(getMasterGain(half), 0.5);
  assert.ok(Math.abs(computeEffectiveGain(half, 'video') - 0.4) < 1e-6);
  assert.ok(Math.abs(computeEffectiveGain(half, 'rain') - 0.3) < 1e-6);
  assert.ok(Math.abs(computeEffectiveGain(half, 'radio') - 0.2) < 1e-6);
  assert.ok(Math.abs(computeEffectiveGain(half, 'ambient') - 0.25) < 1e-6);
  assert.ok(Math.abs(computeEffectiveGain(half, 'sfx') - 0.45) < 1e-6);
  assert.ok(Math.abs(computeEffectiveGain(half, 'voice') - 0.5) < 1e-6);
  assert.equal(computeYouTubeAudioTarget(half).volumePercent, 40);
  assert.equal(computeYouTubeAudioTarget(half).shouldMute, false);

  const zeroMaster = { ...half, master: 0 };
  for (const ch of ['video', 'rain', 'radio', 'ambient', 'sfx', 'voice'] as const) {
    assert.equal(computeEffectiveGain(zeroMaster, ch), 0);
  }
  assert.equal(computeYouTubeAudioTarget(zeroMaster).shouldMute, true);
  assert.equal(computeYouTubeAudioTarget(zeroMaster).volumePercent, 0);
});

test('Category mute flags are strictly isolated and preserve slider value', () => {
  const s = { ...DEFAULT_AUDIO_SETTINGS, video: 0.75, videoMuted: true };
  assert.equal(computeSubGain(s, 'video'), 0);
  assert.equal(s.video, 0.75);
  assert.equal(computeYouTubeAudioTarget(s).shouldMute, true);
  // Other channels remain untouched
  assert.equal(computeEffectiveGain(s, 'rain'), DEFAULT_AUDIO_SETTINGS.rain);
  assert.equal(computeEffectiveGain(s, 'radio'), DEFAULT_AUDIO_SETTINGS.radio);
  assert.equal(computeEffectiveGain(s, 'ambient'), DEFAULT_AUDIO_SETTINGS.ambient);
  assert.equal(computeEffectiveGain(s, 'sfx'), DEFAULT_AUDIO_SETTINGS.sfx);

  const rainMuted = { ...DEFAULT_AUDIO_SETTINGS, rainMuted: true };
  assert.equal(computeRainBedGain(rainMuted, 1), 0);
  assert.equal(computeEffectiveGain(rainMuted, 'ambient'), DEFAULT_AUDIO_SETTINGS.ambient);
});

test('Rain bed gain reaches strictly 0 when rain intensity is 0 or slider is 0', () => {
  assert.equal(computeRainBedGain(DEFAULT_AUDIO_SETTINGS, 0), 0);
  assert.equal(computeRainBedGain({ ...DEFAULT_AUDIO_SETTINGS, rain: 0 }, 1), 0);
  assert.ok(computeRainBedGain(DEFAULT_AUDIO_SETTINGS, 0.8) > 0);
});

test('normalizeAudioSettings migrates legacy v1 settings and clamps invalid values', () => {
  const migrated = normalizeAudioSettings({
    environment: 0.35,
    music: 0.65,
    radio: 0.42,
    video: 1.5,
    voice: -0.2,
    sfx: Number.NaN,
    muted: true,
  });
  assert.equal(migrated.master, 1);
  assert.equal(migrated.masterMuted, true);
  assert.equal(migrated.muted, true);
  assert.equal(migrated.rain, 0.35);
  assert.equal(migrated.ambient, 0.35);
  assert.equal(migrated.radio, 0.42);
  assert.equal(migrated.video, 1);
  assert.equal(migrated.voice, 0);
  assert.equal(migrated.sfx, DEFAULT_AUDIO_SETTINGS.sfx);
});

test('stepVolume steps cleanly and clamps between 0 and 1', () => {
  assert.equal(stepVolume(0.7, 0.1), 0.8);
  assert.equal(stepVolume(0.7, -0.1), 0.6);
  assert.equal(stepVolume(0.95, 0.1), 1);
  assert.equal(stepVolume(0.05, -0.1), 0);
});
