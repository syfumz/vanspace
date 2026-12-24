import type { AudioSettings } from './types';

export type AudioChannel = 'video' | 'rain' | 'radio' | 'ambient' | 'sfx' | 'voice';

export interface LegacyAudioSettings {
  master?: number;
  masterMuted?: boolean;
  video?: number;
  videoMuted?: boolean;
  rain?: number;
  rainMuted?: boolean;
  radio?: number;
  radioMuted?: boolean;
  ambient?: number;
  ambientMuted?: boolean;
  sfx?: number;
  sfxMuted?: boolean;
  voice?: number;
  voiceMuted?: boolean;
  muted?: boolean;
  // Legacy v1 keys migrated automatically
  environment?: number;
  music?: number;
}

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  master: 1.0,
  masterMuted: false,
  video: 0.8,
  videoMuted: false,
  rain: 0.7,
  rainMuted: false,
  radio: 0.55,
  radioMuted: false,
  ambient: 0.5,
  ambientMuted: false,
  sfx: 0.6,
  sfxMuted: false,
  voice: 0.85,
  voiceMuted: false,
  muted: false,
};

export function clampVolume(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

export function stepVolume(current: number, delta: number): number {
  const rounded = Math.round((current + delta) * 100) / 100;
  return Math.max(0, Math.min(1, rounded));
}

/**
 * Normalizes and migrates saved audio preferences from localStorage (including legacy v1 keys)
 * so upgrading never resets valid user settings or leaves NaN/out-of-range values.
 */
export function normalizeAudioSettings(raw?: LegacyAudioSettings | null): AudioSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }

  const masterMuted =
    typeof raw.masterMuted === 'boolean'
      ? raw.masterMuted
      : typeof raw.muted === 'boolean'
        ? raw.muted
        : DEFAULT_AUDIO_SETTINGS.masterMuted;

  const hasLegacyEnv = typeof raw.environment === 'number' && Number.isFinite(raw.environment);
  const rainFallback = hasLegacyEnv ? clampVolume(raw.environment, DEFAULT_AUDIO_SETTINGS.rain) : DEFAULT_AUDIO_SETTINGS.rain;
  const ambientFallback = hasLegacyEnv ? clampVolume(raw.environment, DEFAULT_AUDIO_SETTINGS.ambient) : DEFAULT_AUDIO_SETTINGS.ambient;

  const radioFallback =
    typeof raw.radio === 'number' && Number.isFinite(raw.radio)
      ? clampVolume(raw.radio, DEFAULT_AUDIO_SETTINGS.radio)
      : typeof raw.music === 'number' && Number.isFinite(raw.music)
        ? clampVolume(raw.music, DEFAULT_AUDIO_SETTINGS.radio)
        : DEFAULT_AUDIO_SETTINGS.radio;

  return {
    master: clampVolume(raw.master, DEFAULT_AUDIO_SETTINGS.master),
    masterMuted,
    video: clampVolume(raw.video, DEFAULT_AUDIO_SETTINGS.video),
    videoMuted: typeof raw.videoMuted === 'boolean' ? raw.videoMuted : DEFAULT_AUDIO_SETTINGS.videoMuted,
    rain: clampVolume(raw.rain, rainFallback),
    rainMuted: typeof raw.rainMuted === 'boolean' ? raw.rainMuted : DEFAULT_AUDIO_SETTINGS.rainMuted,
    radio: clampVolume(raw.radio, radioFallback),
    radioMuted: typeof raw.radioMuted === 'boolean' ? raw.radioMuted : DEFAULT_AUDIO_SETTINGS.radioMuted,
    ambient: clampVolume(raw.ambient, ambientFallback),
    ambientMuted: typeof raw.ambientMuted === 'boolean' ? raw.ambientMuted : DEFAULT_AUDIO_SETTINGS.ambientMuted,
    sfx: clampVolume(raw.sfx, DEFAULT_AUDIO_SETTINGS.sfx),
    sfxMuted: typeof raw.sfxMuted === 'boolean' ? raw.sfxMuted : DEFAULT_AUDIO_SETTINGS.sfxMuted,
    voice: clampVolume(raw.voice, DEFAULT_AUDIO_SETTINGS.voice),
    voiceMuted: typeof raw.voiceMuted === 'boolean' ? raw.voiceMuted : DEFAULT_AUDIO_SETTINGS.voiceMuted,
    muted: masterMuted,
  };
}

export function getMasterGain(settings: AudioSettings): number {
  if (settings.masterMuted || settings.muted) return 0;
  return clampVolume(settings.master, 0);
}

export function isChannelMuted(settings: AudioSettings, channel: AudioChannel): boolean {
  switch (channel) {
    case 'video':
      return settings.videoMuted;
    case 'rain':
      return settings.rainMuted;
    case 'radio':
      return settings.radioMuted;
    case 'ambient':
      return settings.ambientMuted;
    case 'sfx':
      return settings.sfxMuted;
    case 'voice':
      return settings.voiceMuted;
  }
}

export function getChannelVolume(settings: AudioSettings, channel: AudioChannel): number {
  switch (channel) {
    case 'video':
      return clampVolume(settings.video, 0);
    case 'rain':
      return clampVolume(settings.rain, 0);
    case 'radio':
      return clampVolume(settings.radio, 0);
    case 'ambient':
      return clampVolume(settings.ambient, 0);
    case 'sfx':
      return clampVolume(settings.sfx, 0);
    case 'voice':
      return clampVolume(settings.voice, 0);
  }
}

/**
 * Computes the isolated channel gain BEFORE masterGain (useful inside Web Audio graph where
 * channels feed into a single masterGain node).
 */
export function computeSubGain(settings: AudioSettings, channel: AudioChannel): number {
  if (isChannelMuted(settings, channel)) return 0;
  return getChannelVolume(settings, channel);
}

/**
 * Computes the final effective gain (0..1) after multiplying by Master Volume and mute flags.
 */
export function computeEffectiveGain(settings: AudioSettings, channel: AudioChannel): number {
  const master = getMasterGain(settings);
  if (master <= 0) return 0;
  return master * computeSubGain(settings, channel);
}

/**
 * Computes rain bed gain strictly hitting 0 when rainIntensity is 0, rain slider is 0,
 * rain is muted, or master is 0 / muted.
 */
export function computeRainBedGain(settings: AudioSettings, rainIntensity: number): number {
  const intensity = clampVolume(rainIntensity, 0);
  if (intensity <= 0.005) return 0;
  const sub = computeSubGain(settings, 'rain');
  if (sub <= 0) return 0;
  return sub * (0.08 + intensity * 0.58);
}

export interface YouTubeAudioTarget {
  volumePercent: number; // 0..100 integer for YouTube IFrame API setVolume()
  shouldMute: boolean; // true only when user muted master/video or set volume to 0
  effectiveGain: number; // 0..1
}

/**
 * Computes the target YouTube IFrame Player audio state purely from user audio settings.
 * Never intentionally starts muted unless the user explicitly muted or dragged volume to 0.
 */
export function computeYouTubeAudioTarget(settings: AudioSettings): YouTubeAudioTarget {
  const effectiveGain = computeEffectiveGain(settings, 'video');
  const volumePercent = Math.round(effectiveGain * 100);
  const shouldMute =
    settings.masterMuted ||
    settings.muted ||
    settings.videoMuted ||
    volumePercent <= 0;

  return {
    volumePercent: shouldMute ? 0 : volumePercent,
    shouldMute,
    effectiveGain,
  };
}
