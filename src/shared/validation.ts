import type {
  AccessoryType,
  CharacterConfig,
  EmoteType,
  HairStyle,
  OutfitStyle,
  RadioStation,
  SeatDefinition,
} from './types';

export const MAX_ROOM_PLAYERS = 5;
export const MAX_CHAT_LENGTH = 280;
export const MAX_CLEARED_PATCHES = 80;
export const ALLOWED_MEDIA_MIMES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
] as const;
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export const RADIO_STATIONS: RadioStation[] = [
  { id: 'rainy-rhodes', name: 'Rainy Rhodes', genre: 'Lo-Fi Electric Piano', frequency: '88.7 FM', bpm: 72, baseMidi: 53 },
  { id: 'midnight-vinyl', name: 'Midnight Vinyl', genre: 'Dusty Jazz Chords', frequency: '94.3 FM', bpm: 66, baseMidi: 50 },
  { id: 'warm-acoustic', name: 'Warm Acoustic', genre: 'Soft Plucks & Pad', frequency: '101.5 FM', bpm: 80, baseMidi: 55 },
  { id: 'ambient-drift', name: 'Ambient Drift', genre: 'Late Night Synth Wash', frequency: '106.9 FM', bpm: 58, baseMidi: 48 },
];

export const SEATS: SeatDefinition[] = [
  { index: 0, label: 'Sofa Left', x: -0.68, y: 0.36, z: -0.78, rotationY: 0.14, isSitting: true },
  { index: 1, label: 'Sofa Center', x: 0.02, y: 0.36, z: -0.78, rotationY: 0.0, isSitting: true },
  { index: 2, label: 'Sofa Right', x: 0.72, y: 0.36, z: -0.78, rotationY: -0.18, isSitting: true },
  { index: 3, label: 'Passenger Seat', x: 1.5, y: 0.34, z: -0.15, rotationY: -Math.PI * 0.62, isSitting: true },
  { index: 4, label: 'Driver Seat', x: 1.5, y: 0.34, z: 0.68, rotationY: -Math.PI * 0.72, isSitting: true },
];

export const STANDING_SPOT = { x: -1.05, y: 0, z: 0.25, rotationY: Math.PI * 0.6 };

export const HAIR_STYLES: HairStyle[] = ['short', 'wavy', 'bun', 'bob', 'beanie'];
export const OUTFIT_STYLES: OutfitStyle[] = ['hoodie', 'sweater', 'jacket', 'shirt'];
export const ACCESSORIES: AccessoryType[] = ['none', 'glasses', 'headphones', 'scarf', 'cap'];
export const ALLOWED_EMOTES: EmoteType[] = ['idle', 'sit', 'walk', 'wave', 'laugh', 'dance'];
export const ALLOWED_EMOJIS = ['👋', '☕', '🌧️', '😂', '❤️', '🎵', '✨', '🌙'];

export const DEFAULT_CHARACTER: CharacterConfig = {
  hairStyle: 'wavy',
  hairColor: '#2c1f18',
  skinColor: '#e0b898',
  outfitStyle: 'sweater',
  outfitColor: '#b8603a',
  pantsColor: '#2c3038',
  shoeColor: '#d9d2c7',
  accessory: 'headphones',
};

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_RE = /^[A-Z0-9]{4,8}$/;
const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export function generateRoomCode(length = 6, rng: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    const idx = Math.floor(rng() * ROOM_CODE_ALPHABET.length);
    code += ROOM_CODE_ALPHABET[idx];
  }
  return code;
}

export function normalizeRoomCode(input: string): string {
  return String(input || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isValidRoomCode(input: string): boolean {
  const code = normalizeRoomCode(input);
  return ROOM_CODE_RE.test(code);
}

export function canJoinRoom(currentCount: number, maxPlayers: number = MAX_ROOM_PLAYERS): boolean {
  return Number.isFinite(currentCount) && currentCount >= 0 && currentCount < Math.min(maxPlayers, MAX_ROOM_PLAYERS);
}

export function sanitizeNickname(input: string): string {
  const cleaned = String(input || '')
    .replace(/[\r\n\t<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 20);
  return cleaned || 'Traveler';
}

export function sanitizeChatText(input: string): string {
  return String(input || '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, MAX_CHAT_LENGTH);
}

export function sanitizeHexColor(input: unknown, fallback: string): string {
  if (typeof input === 'string' && HEX_COLOR_RE.test(input.trim())) {
    return input.trim().toLowerCase();
  }
  return fallback;
}

export function sanitizeCharacter(input: Partial<CharacterConfig> | null | undefined): CharacterConfig {
  if (!input || typeof input !== 'object') {
    return { ...DEFAULT_CHARACTER };
  }
  return {
    hairStyle: HAIR_STYLES.includes(input.hairStyle as HairStyle) ? (input.hairStyle as HairStyle) : DEFAULT_CHARACTER.hairStyle,
    hairColor: sanitizeHexColor(input.hairColor, DEFAULT_CHARACTER.hairColor),
    skinColor: sanitizeHexColor(input.skinColor, DEFAULT_CHARACTER.skinColor),
    outfitStyle: OUTFIT_STYLES.includes(input.outfitStyle as OutfitStyle) ? (input.outfitStyle as OutfitStyle) : DEFAULT_CHARACTER.outfitStyle,
    outfitColor: sanitizeHexColor(input.outfitColor, DEFAULT_CHARACTER.outfitColor),
    pantsColor: sanitizeHexColor(input.pantsColor, DEFAULT_CHARACTER.pantsColor),
    shoeColor: sanitizeHexColor(input.shoeColor, DEFAULT_CHARACTER.shoeColor),
    accessory: ACCESSORIES.includes(input.accessory as AccessoryType) ? (input.accessory as AccessoryType) : DEFAULT_CHARACTER.accessory,
  };
}

/**
 * Extracts a safe 11-character YouTube video ID from standard watch, short, embed, or shorts URLs.
 * Rejects javascript:, data:, or non-YouTube hosts.
 */
export function extractYouTubeVideoId(rawUrl: string): string | null {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return null;

  // Bare 11-char ID support
  if (YT_ID_RE.test(trimmed)) return trimmed;

  let url: URL;
  try {
    url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');

  if (host === 'youtu.be') {
    const id = url.pathname.slice(1).split('/')[0];
    return YT_ID_RE.test(id) ? id : null;
  }

  if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'music.youtube.com') {
    const vParam = url.searchParams.get('v') || url.searchParams.get('vi');
    if (vParam && YT_ID_RE.test(vParam)) return vParam;

    const match = url.pathname.match(/^\/(embed|shorts|live|v)\/([A-Za-z0-9_-]{11})/);
    if (match && YT_ID_RE.test(match[2])) return match[2];
  }

  return null;
}

/**
 * Builds an official YouTube embed URL with the current origin and JS API enabled.
 */
export function buildYouTubeEmbedUrl(
  videoId: string,
  opts: { origin?: string; autoplay?: boolean; start?: number } = {},
): string | null {
  const cleanId = String(videoId || '').trim();
  if (!YT_ID_RE.test(cleanId)) return null;

  const params = new URLSearchParams({
    enablejsapi: '1',
    playsinline: '1',
    rel: '0',
    modestbranding: '1',
    controls: '1',
    fs: '1',
    iv_load_policy: '3',
  });

  if (opts.autoplay) params.set('autoplay', '1');
  if (typeof opts.start === 'number' && Number.isFinite(opts.start) && opts.start > 0) {
    params.set('start', String(Math.floor(opts.start)));
  }
  if (opts.origin && /^https?:\/\//i.test(opts.origin)) {
    params.set('origin', opts.origin);
    params.set('widget_referrer', opts.origin);
  }

  return `https://www.youtube.com/embed/${cleanId}?${params.toString()}`;
}

export function isAllowedMediaMime(mime: string): boolean {
  return (ALLOWED_MEDIA_MIMES as readonly string[]).includes(String(mime || '').toLowerCase());
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function appendClearedPatch(
  patches: Array<{ x: number; y: number; r: number }>,
  x: number,
  y: number,
  r = 0.085,
): Array<{ x: number; y: number; r: number }> {
  const clamped = {
    x: clamp(x, 0, 1),
    y: clamp(y, 0, 1),
    r: clamp(r, 0.03, 0.22),
  };
  const next = [...patches, clamped];
  return next.length > MAX_CLEARED_PATCHES ? next.slice(next.length - MAX_CLEARED_PATCHES) : next;
}

export function computeEffectiveFog(baseFog: number, clearedCount: number): number {
  const reduced = baseFog - Math.min(0.65, clearedCount * 0.018);
  return clamp(reduced, 0, 1);
}

export function isSafeHttpOrRelativeUrl(raw: string): boolean {
  const s = String(raw || '').trim();
  if (!s) return false;
  if (s.startsWith('/') && !s.startsWith('//')) return true;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function formatPlaybackTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
