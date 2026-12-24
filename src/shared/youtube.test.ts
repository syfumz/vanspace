import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildYouTubeSearchUrl,
  buildYouTubeWatchUrl,
  classifyYouTubeError,
  CURATED_YOUTUBE_VIDEOS,
  filterCuratedVideos,
  getYouTubeStatusLabel,
  makeOEmbedDisabledError,
  makeOEmbedNotFoundError,
  makeTimeoutError,
} from './youtube';
import { extractYouTubeVideoId } from './validation';

test('classifyYouTubeError differentiates owner-disabled embed vs browser verification', () => {
  const err101 = classifyYouTubeError(101, true);
  assert.equal(err101.kind, 'embed_disabled');
  assert.equal(err101.showOpenOnYouTube, true);
  assert.match(err101.message, /VANSPACE/i);

  const err150Allowed = classifyYouTubeError(150, true);
  assert.equal(err150Allowed.kind, 'verification_or_restricted');
  assert.equal(err150Allowed.showOpenOnYouTube, true);
  assert.match(err150Allowed.title, /verifikasi/i);

  const err150Blocked = classifyYouTubeError(150, false);
  assert.equal(err150Blocked.kind, 'embed_disabled');
  assert.equal(err150Blocked.showOpenOnYouTube, true);

  const err150Unknown = classifyYouTubeError(150, null);
  assert.equal(err150Unknown.kind, 'verification_or_restricted');
  assert.equal(err150Unknown.showOpenOnYouTube, true);
});

test('classifyYouTubeError handles invalid, html5, not found, timeout, and unknown errors', () => {
  assert.equal(classifyYouTubeError(2).kind, 'invalid_url');
  assert.equal(classifyYouTubeError(2).showOpenOnYouTube, false);

  assert.equal(classifyYouTubeError(5).kind, 'html5_error');
  assert.equal(classifyYouTubeError(5).showOpenOnYouTube, true);

  assert.equal(classifyYouTubeError(100).kind, 'not_found');
  assert.equal(classifyYouTubeError(100).showOpenOnYouTube, false);

  assert.equal(classifyYouTubeError(999).kind, 'unknown');
  assert.equal(makeOEmbedDisabledError().kind, 'embed_disabled');
  assert.equal(makeOEmbedNotFoundError().kind, 'not_found');
  assert.equal(makeTimeoutError().kind, 'timeout');
});

test('buildYouTubeSearchUrl and buildYouTubeWatchUrl encode safely', () => {
  assert.equal(buildYouTubeSearchUrl(''), 'https://www.youtube.com/');
  assert.equal(
    buildYouTubeSearchUrl('lofi rain & jazz'),
    'https://www.youtube.com/results?search_query=lofi%20rain%20%26%20jazz',
  );
  assert.equal(
    buildYouTubeWatchUrl('lTRiuFIWV54'),
    'https://www.youtube.com/watch?v=lTRiuFIWV54',
  );
});

test('CURATED_YOUTUBE_VIDEOS contain valid extractable IDs and filterCuratedVideos matches cleanly', () => {
  assert.ok(CURATED_YOUTUBE_VIDEOS.length >= 5);
  for (const item of CURATED_YOUTUBE_VIDEOS) {
    assert.equal(extractYouTubeVideoId(item.url), item.id);
    assert.ok(item.title.length > 0);
  }
  const rain = filterCuratedVideos('rain');
  assert.ok(rain.length >= 2);
  assert.ok(rain.every((v) => v.category === 'Rain' || v.title.toLowerCase().includes('rain')));
  assert.equal(filterCuratedVideos('zzz-nonexistent-query').length, 0);
});

test('getYouTubeStatusLabel returns clear Indonesian status text', () => {
  assert.equal(getYouTubeStatusLabel('idle'), 'Standby');
  assert.equal(getYouTubeStatusLabel('checking'), 'Memeriksa');
  assert.equal(getYouTubeStatusLabel('loading'), 'Memuat');
  assert.equal(getYouTubeStatusLabel('playing'), 'Diputar');
  assert.equal(getYouTubeStatusLabel('paused'), 'Dijeda');
  assert.equal(getYouTubeStatusLabel('error'), 'Error');
});
