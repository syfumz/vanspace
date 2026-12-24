import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendClearedPatch,
  buildYouTubeEmbedUrl,
  canJoinRoom,
  clamp,
  computeEffectiveFog,
  DEFAULT_CHARACTER,
  extractYouTubeVideoId,
  formatPlaybackTime,
  generateRoomCode,
  isAllowedMediaMime,
  isSafeHttpOrRelativeUrl,
  isValidRoomCode,
  MAX_CLEARED_PATCHES,
  normalizeRoomCode,
  sanitizeCharacter,
  sanitizeChatText,
  sanitizeNickname,
} from './validation';
import { computeQuadMatrix3d } from './homography';

test('generateRoomCode produces expected length and allowed alphabet', () => {
  const code = generateRoomCode(6, () => 0.1);
  assert.equal(code.length, 6);
  assert.equal(isValidRoomCode(code), true);
  assert.equal(normalizeRoomCode(' ab-12c '), 'AB12C');
  assert.equal(isValidRoomCode('!!'), false);
});

test('canJoinRoom enforces max 5 players', () => {
  assert.equal(canJoinRoom(0, 5), true);
  assert.equal(canJoinRoom(4, 5), true);
  assert.equal(canJoinRoom(5, 5), false);
  assert.equal(canJoinRoom(3, 10), true);
  assert.equal(canJoinRoom(5, 10), false);
});

test('extractYouTubeVideoId parses valid URLs and rejects unsafe inputs', () => {
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=jfKfPfyJRdk'), 'jfKfPfyJRdk');
  assert.equal(extractYouTubeVideoId('https://youtu.be/5qap5aO4i9A?t=12'), '5qap5aO4i9A');
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeVideoId('https://www.youtube-nocookie.com/embed/jfKfPfyJRdk'), 'jfKfPfyJRdk');
  assert.equal(extractYouTubeVideoId('jfKfPfyJRdk'), 'jfKfPfyJRdk');
  assert.equal(extractYouTubeVideoId('javascript:alert(1)'), null);
  assert.equal(extractYouTubeVideoId('https://evil.example.com/watch?v=jfKfPfyJRdk'), null);
  assert.equal(extractYouTubeVideoId(''), null);
});

test('sanitizeNickname and sanitizeChatText strip control chars and bound length', () => {
  assert.equal(sanitizeNickname('  <b>Ayu</b>\n '), 'bAyu/b');
  assert.equal(sanitizeNickname('   '), 'Traveler');
  assert.equal(sanitizeNickname('A'.repeat(40)).length, 20);
  assert.equal(sanitizeChatText('hello\u0007 world'), 'hello world');
  assert.equal(sanitizeChatText('x'.repeat(500)).length, 280);
});

test('sanitizeCharacter falls back cleanly for invalid fields', () => {
  const c = sanitizeCharacter({
    hairStyle: 'invalid' as never,
    hairColor: 'not-a-hex',
    outfitColor: '#3A5F4D',
    accessory: 'glasses',
  });
  assert.equal(c.hairStyle, DEFAULT_CHARACTER.hairStyle);
  assert.equal(c.hairColor, DEFAULT_CHARACTER.hairColor);
  assert.equal(c.outfitColor, '#3a5f4d');
  assert.equal(c.accessory, 'glasses');
});

test('window fog wiping clamps coordinates and caps patch history', () => {
  let patches: Array<{ x: number; y: number; r: number }> = [];
  for (let i = 0; i < MAX_CLEARED_PATCHES + 10; i++) {
    patches = appendClearedPatch(patches, 1.5, -0.2, 0.5);
  }
  assert.equal(patches.length, MAX_CLEARED_PATCHES);
  assert.equal(patches[0].x, 1);
  assert.equal(patches[0].y, 0);
  assert.equal(patches[0].r, 0.22);
  assert.ok(computeEffectiveFog(0.8, 20) < 0.8);
});

test('media mime and URL safety validators work correctly', () => {
  assert.equal(isAllowedMediaMime('image/png'), true);
  assert.equal(isAllowedMediaMime('application/pdf'), true);
  assert.equal(isAllowedMediaMime('text/html'), false);
  assert.equal(isSafeHttpOrRelativeUrl('/api/media/abc-123'), true);
  assert.equal(isSafeHttpOrRelativeUrl('https://example.com/file.png'), true);
  assert.equal(isSafeHttpOrRelativeUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpOrRelativeUrl('//evil.com/x.png'), false);
  assert.equal(clamp(NaN, 0, 1), 0);
  assert.equal(formatPlaybackTime(125), '2:05');
});

test('buildYouTubeEmbedUrl generates safe embed URLs with origin and enablejsapi', () => {
  const url = buildYouTubeEmbedUrl('jfKfPfyJRdk', {
    origin: 'https://vanspace.vercel.app',
    autoplay: true,
    start: 42.8,
  });
  assert.ok(url);
  const parsed = new URL(url!);
  assert.equal(parsed.origin, 'https://www.youtube.com');
  assert.equal(parsed.pathname, '/embed/jfKfPfyJRdk');
  assert.equal(parsed.searchParams.get('enablejsapi'), '1');
  assert.equal(parsed.searchParams.get('autoplay'), '1');
  assert.equal(parsed.searchParams.get('start'), '42');
  assert.equal(parsed.searchParams.get('origin'), 'https://vanspace.vercel.app');
  assert.equal(buildYouTubeEmbedUrl('bad-id'), null);
});

test('computeQuadMatrix3d produces exact identity transform for unwarped rectangle and rejects degenerate quads', () => {
  const m = computeQuadMatrix3d(640, 360, [
    { x: 0, y: 0 },
    { x: 640, y: 0 },
    { x: 640, y: 360 },
    { x: 0, y: 360 },
  ]);
  assert.ok(m);
  assert.match(m!, /^matrix3d\(/);
  assert.equal(m, 'matrix3d(1.00000000,0,0,0,0,1.00000000,0,0,0,0,1.00000000,0,0,0,0,1.00000000)');

  const warped = computeQuadMatrix3d(640, 360, [
    { x: 100, y: 80 },
    { x: 520, y: 95 },
    { x: 500, y: 320 },
    { x: 120, y: 310 },
  ]);
  assert.ok(warped && warped.startsWith('matrix3d('));

  const collapsed = computeQuadMatrix3d(640, 360, [
    { x: 10, y: 10 },
    { x: 10, y: 10 },
    { x: 10, y: 10 },
    { x: 10, y: 10 },
  ]);
  assert.equal(collapsed, null);
});
