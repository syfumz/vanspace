import type { AudioSettings, TimeOfDay } from '../shared/types';
import {
  DEFAULT_AUDIO_SETTINGS,
  computeEffectiveGain,
  computeRainBedGain,
  computeSubGain,
  getMasterGain,
} from '../shared/audioMixer';
import { RADIO_STATIONS } from '../shared/validation';

export type SfxKind = 'switch' | 'mug' | 'wipe' | 'sit' | 'soft' | 'button' | 'notify';

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const CHORD_PROGRESSIONS: number[][][] = [
  // Rainy Rhodes (Fmaj7 - Em7 - Dm7 - Cmaj7)
  [[0, 4, 7, 11], [-1, 2, 6, 9], [-3, 0, 4, 7], [-5, -1, 2, 6]],
  // Midnight Vinyl (Dm9 - G13 - Cmaj9 - A7alt)
  [[0, 3, 7, 10, 14], [5, 9, 11, 16], [-2, 2, 5, 9, 12], [7, 11, 13, 17]],
  // Warm Acoustic (Gmaj7 - F#m7 - Em7 - Dmaj7)
  [[0, 4, 7, 11], [-1, 2, 6, 9], [-3, 0, 4, 7], [-5, -1, 2, 6]],
  // Ambient Drift (open suspended fifths)
  [[0, 7, 12, 14], [5, 12, 17, 19], [-2, 5, 10, 14], [3, 10, 15, 17]],
];

export class VanAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private nightGain: GainNode | null = null;
  private radioGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambientSources: Array<AudioScheduledSourceNode> = [];
  private radioTimer: number | null = null;
  private thunderTimers: number[] = [];
  private chordStep = 0;
  private unlocked = false;
  private bedsStarted = false;
  private settings: AudioSettings = { ...DEFAULT_AUDIO_SETTINGS };
  private rainIntensity = 0.72;
  private timeOfDay: TimeOfDay = 'night';
  private radioPlaying = false;
  private stationIndex = 0;

  public unlock(): void {
    if (this.unlocked && this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      if (this.radioPlaying && this.radioTimer === null) {
        this.startRadioLoop();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.rainGain = this.ctx.createGain();
      this.ambientGain = this.ctx.createGain();
      this.windGain = this.ctx.createGain();
      this.nightGain = this.ctx.createGain();
      this.radioGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();

      // Decoupled channel graph: every category feeds independently into masterGain
      this.rainGain.connect(this.masterGain);
      this.windGain.connect(this.ambientGain);
      this.nightGain.connect(this.ambientGain);
      this.ambientGain.connect(this.masterGain);
      this.radioGain.connect(this.masterGain);
      this.sfxGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.startAmbientBeds();
      this.unlocked = true;
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      this.applyVolumes(true);
      if (this.radioPlaying) {
        this.startRadioLoop();
      }
    } catch {
      // Browser blocked audio creation
    }
  }

  private createNoiseBuffer(seconds: number, pink: boolean): AudioBuffer {
    const ctx = this.ctx!;
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        if (pink) {
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.045;
          b6 = white * 0.115926;
        } else {
          data[i] = white * 0.2;
        }
      }
    }
    return buffer;
  }

  private startAmbientBeds(): void {
    if (!this.ctx || !this.rainGain || !this.windGain || !this.nightGain || this.bedsStarted) return;
    this.bedsStarted = true;

    const ctx = this.ctx;
    const pinkBuf = this.createNoiseBuffer(4, true);

    // Rain bed (soft low-passed + gentle roof resonance)
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = pinkBuf;
    rainSrc.loop = true;
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'lowpass';
    rainFilter.frequency.value = 1850;
    const rainHigh = ctx.createBiquadFilter();
    rainHigh.type = 'highpass';
    rainHigh.frequency.value = 220;
    rainSrc.connect(rainFilter);
    rainFilter.connect(rainHigh);
    rainHigh.connect(this.rainGain);
    rainSrc.start();
    this.ambientSources.push(rainSrc);

    // Soft wind bed (modulated bandpass)
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = pinkBuf;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 340;
    windFilter.Q.value = 2.8;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.11;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 120;
    lfo.connect(lfoGain);
    lfoGain.connect(windFilter.frequency);
    windSrc.connect(windFilter);
    windFilter.connect(this.windGain);
    windSrc.start();
    lfo.start();
    this.ambientSources.push(windSrc, lfo);

    // Subtle interior / night tone (warm fifth drone)
    const nightOsc = ctx.createOscillator();
    nightOsc.type = 'sine';
    nightOsc.frequency.value = 98;
    const nightSub = ctx.createOscillator();
    nightSub.type = 'triangle';
    nightSub.frequency.value = 146.8;
    const nightFilter = ctx.createBiquadFilter();
    nightFilter.type = 'lowpass';
    nightFilter.frequency.value = 210;
    nightOsc.connect(nightFilter);
    nightSub.connect(nightFilter);
    nightFilter.connect(this.nightGain);
    nightOsc.start();
    nightSub.start();
    this.ambientSources.push(nightOsc, nightSub);
  }

  public setSettings(settings: AudioSettings): void {
    this.settings = settings;
    this.applyVolumes(false);
  }

  public setEnvironment(rainIntensity: number, timeOfDay: TimeOfDay): void {
    this.rainIntensity = Math.max(0, Math.min(1, Number.isFinite(rainIntensity) ? rainIntensity : 0));
    this.timeOfDay = timeOfDay;
    if (this.rainIntensity <= 0.02) {
      this.clearThunderTimers();
    }
    this.applyVolumes(false);
  }

  private clearThunderTimers(): void {
    for (const id of this.thunderTimers) {
      window.clearTimeout(id);
    }
    this.thunderTimers = [];
  }

  public scheduleThunder(delayMs: number, intensity = 0.85): void {
    const safeDelay = Math.max(0, Math.min(6000, Math.round(delayMs)));
    const timerId = window.setTimeout(() => {
      this.thunderTimers = this.thunderTimers.filter((id) => id !== timerId);
      this.playThunder(intensity);
    }, safeDelay);
    this.thunderTimers.push(timerId);
  }

  private playThunder(intensity: number): void {
    if (!this.unlocked || !this.ctx || !this.rainGain || this.ctx.state !== 'running') return;
    if (this.rainIntensity <= 0.02) return;
    if (computeEffectiveGain(this.settings, 'rain') <= 0) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const duration = 3.2 + Math.random() * 1.4;
    const len = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(2, len, ctx.sampleRate);

    // Filtered brown-ish noise roll with organic secondary crackle modulation
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lastOut = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.028 * white) / 1.028;
        const t = i / ctx.sampleRate;
        const swell =
          Math.exp(-t * 0.85) * (0.65 + 0.35 * Math.sin(t * 7.2 + ch * 0.9)) +
          0.35 * Math.exp(-Math.pow((t - 0.95) * 1.8, 2));
        data[i] = Math.max(-1, Math.min(1, lastOut * 5.2 * swell));
      }
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(240, now);
    lp.frequency.exponentialRampToValueAtTime(68, now + duration);

    const env = ctx.createGain();
    const peak = Math.max(0.05, Math.min(1, intensity)) * 0.95;
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.14);
    env.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(lp);
    lp.connect(env);
    // Routed strictly through rainGain -> masterGain so Rain 0%/Mute & Master 0%/Mute silence thunder
    env.connect(this.rainGain);
    src.start(now);
    src.stop(now + duration + 0.05);
  }

  public setRadio(isPlaying: boolean, stationIndex: number): void {
    const safeIdx = Math.max(0, Math.min(RADIO_STATIONS.length - 1, stationIndex));
    const changed = this.radioPlaying !== isPlaying || this.stationIndex !== safeIdx;
    this.radioPlaying = isPlaying;
    this.stationIndex = safeIdx;
    this.applyVolumes(false);

    if (!this.unlocked) return;
    if (isPlaying && (changed || this.radioTimer === null)) {
      this.startRadioLoop();
    } else if (!isPlaying) {
      this.stopRadioLoop();
    }
  }

  private applyVolumes(immediate: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const masterVal = getMasterGain(this.settings);
    const rainVal = computeRainBedGain(this.settings, this.rainIntensity);
    const ambientVal = computeSubGain(this.settings, 'ambient');
    const windBedVal = this.timeOfDay === 'evening' ? 0.28 : 0.19;
    const nightBedVal = this.timeOfDay === 'night' ? 0.055 : this.timeOfDay === 'evening' ? 0.025 : 0.012;
    const radioVal = this.radioPlaying ? computeSubGain(this.settings, 'radio') * 0.9 : 0;
    const sfxVal = computeSubGain(this.settings, 'sfx') * 0.52;

    if (immediate) {
      this.masterGain.gain.setValueAtTime(masterVal, now);
      this.rainGain?.gain.setValueAtTime(rainVal, now);
      this.ambientGain?.gain.setValueAtTime(ambientVal, now);
      this.windGain?.gain.setValueAtTime(windBedVal, now);
      this.nightGain?.gain.setValueAtTime(nightBedVal, now);
      this.radioGain?.gain.setValueAtTime(radioVal, now);
      this.sfxGain?.gain.setValueAtTime(sfxVal, now);
      return;
    }

    this.masterGain.gain.setTargetAtTime(masterVal, now, 0.04);
    this.rainGain?.gain.setTargetAtTime(rainVal, now, rainVal === 0 ? 0.06 : 0.14);
    this.ambientGain?.gain.setTargetAtTime(ambientVal, now, ambientVal === 0 ? 0.06 : 0.14);
    this.windGain?.gain.setTargetAtTime(windBedVal, now, 0.2);
    this.nightGain?.gain.setTargetAtTime(nightBedVal, now, 0.22);
    this.radioGain?.gain.setTargetAtTime(radioVal, now, radioVal === 0 ? 0.05 : 0.1);
    this.sfxGain?.gain.setTargetAtTime(sfxVal, now, 0.03);
  }

  private stopRadioLoop(): void {
    if (this.radioTimer !== null) {
      window.clearInterval(this.radioTimer);
      this.radioTimer = null;
    }
  }

  private startRadioLoop(): void {
    this.stopRadioLoop();
    if (!this.ctx || !this.radioGain) return;
    const station = RADIO_STATIONS[this.stationIndex];
    const barMs = Math.round((60 / station.bpm) * 4 * 1000);
    if (this.ctx.state === 'running') {
      this.playRadioBar();
    }
    this.radioTimer = window.setInterval(() => {
      if (this.radioPlaying && this.ctx && this.ctx.state === 'running') {
        this.playRadioBar();
      }
    }, barMs);
  }

  private playRadioBar(): void {
    if (!this.ctx || !this.radioGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const station = RADIO_STATIONS[this.stationIndex];
    const prog = CHORD_PROGRESSIONS[this.stationIndex % CHORD_PROGRESSIONS.length];
    const chord = prog[this.chordStep % prog.length];
    this.chordStep += 1;
    const barSec = (60 / station.bpm) * 4;

    // Warm electric piano / pad chord
    chord.forEach((semi, idx) => {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      osc.type = this.stationIndex === 3 ? 'sine' : 'triangle';
      osc.frequency.value = midiToFreq(station.baseMidi + semi);
      osc.detune.value = idx % 2 === 0 ? -4 : 4;

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(this.stationIndex === 1 ? 820 : 1250, now);
      filter.frequency.exponentialRampToValueAtTime(420, now + barSec);

      const start = now + idx * 0.035;
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime((0.085 / chord.length) * 1.9, start + 0.09);
      env.gain.exponentialRampToValueAtTime(0.0008, start + barSec * 0.96);

      osc.connect(filter);
      filter.connect(env);
      env.connect(this.radioGain!);
      osc.start(start);
      osc.stop(start + barSec);
    });

    // Soft lo-fi melody pluck on stations 0-2
    if (this.stationIndex !== 3) {
      const beatSec = 60 / station.bpm;
      [0.5, 1.5, 2.75].forEach((beat, i) => {
        const note = chord[(i + this.chordStep) % chord.length] + 12;
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = midiToFreq(station.baseMidi + note);
        const t = now + beat * beatSec;
        env.gain.setValueAtTime(0.0001, t);
        env.gain.linearRampToValueAtTime(0.045, t + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0008, t + beatSec * 1.3);
        osc.connect(env);
        env.connect(this.radioGain!);
        osc.start(t);
        osc.stop(t + beatSec * 1.4);
      });
    }

    // Gentle muted kick pulse on beat 1 and 3
    if (this.stationIndex < 2) {
      const beatSec = 60 / station.bpm;
      [0, 2].forEach((beat) => {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'sine';
        const t = now + beat * beatSec;
        osc.frequency.setValueAtTime(92, t);
        osc.frequency.exponentialRampToValueAtTime(42, t + 0.14);
        env.gain.setValueAtTime(0.09, t);
        env.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
        osc.connect(env);
        env.connect(this.radioGain!);
        osc.start(t);
        osc.stop(t + 0.24);
      });
    }
  }

  public playSfx(kind: SfxKind): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain) return;
    if (computeEffectiveGain(this.settings, 'sfx') <= 0) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;

    if (kind === 'switch') {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(190, now + 0.055);
      env.gain.setValueAtTime(0.22, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
      osc.connect(env);
      env.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.07);
    } else if (kind === 'button') {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(580, now);
      osc.frequency.exponentialRampToValueAtTime(420, now + 0.045);
      env.gain.setValueAtTime(0.11, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      osc.connect(env);
      env.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.06);
    } else if (kind === 'notify') {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(540, now);
      osc.frequency.setValueAtTime(760, now + 0.06);
      env.gain.setValueAtTime(0.12, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(env);
      env.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.24);
    } else if (kind === 'mug') {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1260, now);
      env.gain.setValueAtTime(0.14, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(env);
      env.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.24);
    } else if (kind === 'wipe') {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.linearRampToValueAtTime(620, now + 0.14);
      env.gain.setValueAtTime(0.06, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(env);
      env.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.18);
    } else if (kind === 'sit') {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(150, now);
      osc.frequency.exponentialRampToValueAtTime(68, now + 0.18);
      env.gain.setValueAtTime(0.2, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.connect(env);
      env.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.22);
    } else {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(680, now);
      env.gain.setValueAtTime(0.08, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc.connect(env);
      env.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.1);
    }
  }

  public dispose(): void {
    this.stopRadioLoop();
    this.clearThunderTimers();
    for (const src of this.ambientSources) {
      try {
        src.stop();
      } catch {
        // already stopped
      }
      try {
        src.disconnect();
      } catch {
        // ignore
      }
    }
    this.ambientSources = [];
    this.bedsStarted = false;
    this.unlocked = false;
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.rainGain = null;
    this.ambientGain = null;
    this.windGain = null;
    this.nightGain = null;
    this.radioGain = null;
    this.sfxGain = null;
  }
}
