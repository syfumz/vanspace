import type { CharacterConfig, UserPreferences, UserProfile } from '../shared/types';
import { DEFAULT_AUDIO_SETTINGS, normalizeAudioSettings } from '../shared/audioMixer';
import { isValidEnvironmentPreset, isValidRainPreset } from '../shared/environment';
import { DEFAULT_CHARACTER, sanitizeCharacter, sanitizeNickname } from '../shared/validation';
import { apiUrl } from './api';

const STORAGE_KEY_PROFILE = 'vanspace.profile.v1';
const STORAGE_KEY_PREFS = 'vanspace.prefs.v1';

export const DEFAULT_PREFS: UserPreferences = {
  quality: 'high',
  cameraSensitivity: 1.0,
  showPlayerLabels: true,
  autoLandscapeHint: true,
  environmentPreset: 'mountain',
  rainPreset: 'medium',
  audio: { ...DEFAULT_AUDIO_SETTINGS },
};

function generateClientId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `u_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  return `u_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
}

export function loadLocalProfile(): UserProfile {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PROFILE);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<UserProfile>;
      if (parsed && typeof parsed.id === 'string' && parsed.id.length >= 4) {
        return {
          id: parsed.id,
          nickname: sanitizeNickname(parsed.nickname ?? 'Traveler'),
          character: sanitizeCharacter(parsed.character),
          updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
        };
      }
    }
  } catch {
    // ignore storage errors
  }

  const fresh: UserProfile = {
    id: generateClientId(),
    nickname: 'Traveler',
    character: { ...DEFAULT_CHARACTER },
    updatedAt: Date.now(),
  };
  saveLocalProfile(fresh);
  return fresh;
}

export function saveLocalProfile(profile: UserProfile): void {
  try {
    localStorage.setItem(STORAGE_KEY_PROFILE, JSON.stringify(profile));
  } catch {
    // ignore quota errors
  }
}

export async function syncProfileFromServer(local: UserProfile): Promise<UserProfile> {
  try {
    const res = await fetch(apiUrl(`/api/profile/${encodeURIComponent(local.id)}`));
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || !ct.includes('application/json')) {
      return local;
    }
    const data = (await res.json()) as { profile?: UserProfile | null };
    if (data.profile && data.profile.updatedAt > local.updatedAt) {
      saveLocalProfile(data.profile);
      return data.profile;
    }
    return local;
  } catch {
    return local;
  }
}

export async function saveProfileToServer(profile: UserProfile): Promise<UserProfile> {
  saveLocalProfile(profile);
  try {
    const res = await fetch(apiUrl(`/api/profile/${encodeURIComponent(profile.id)}`), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nickname: profile.nickname,
        character: profile.character,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { profile?: UserProfile };
      if (data.profile) {
        saveLocalProfile(data.profile);
        return data.profile;
      }
    }
  } catch {
    // offline fallback retains localStorage copy
  }
  return profile;
}

export function updateProfileCharacter(
  profile: UserProfile,
  nickname: string,
  character: CharacterConfig,
): UserProfile {
  return {
    ...profile,
    nickname: sanitizeNickname(nickname),
    character: sanitizeCharacter(character),
    updatedAt: Date.now(),
  };
}

export function loadPreferences(): UserPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PREFS);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<UserPreferences>;
      return {
        quality: parsed.quality === 'low' || parsed.quality === 'medium' || parsed.quality === 'high' ? parsed.quality : DEFAULT_PREFS.quality,
        cameraSensitivity: typeof parsed.cameraSensitivity === 'number' ? Math.min(2, Math.max(0.3, parsed.cameraSensitivity)) : DEFAULT_PREFS.cameraSensitivity,
        showPlayerLabels: typeof parsed.showPlayerLabels === 'boolean' ? parsed.showPlayerLabels : DEFAULT_PREFS.showPlayerLabels,
        autoLandscapeHint: typeof parsed.autoLandscapeHint === 'boolean' ? parsed.autoLandscapeHint : DEFAULT_PREFS.autoLandscapeHint,
        environmentPreset: isValidEnvironmentPreset(parsed.environmentPreset) ? parsed.environmentPreset : DEFAULT_PREFS.environmentPreset,
        rainPreset: isValidRainPreset(parsed.rainPreset) ? parsed.rainPreset : DEFAULT_PREFS.rainPreset,
        audio: normalizeAudioSettings(parsed.audio),
      };
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_PREFS, audio: { ...DEFAULT_AUDIO_SETTINGS } };
}

export function savePreferences(prefs: UserPreferences): void {
  try {
    localStorage.setItem(STORAGE_KEY_PREFS, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}
