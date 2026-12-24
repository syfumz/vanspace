import type { AudioSettings, TimeOfDay } from '../shared/types';
import { RADIO_STATIONS } from '../shared/validation';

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
  private envGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private nightGain: GainNode | null = null;
  private radioGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private radioTimer: number | null = null;
  private chordStep = 0;
  private unlocked = false;
  private settings: AudioSettings = {
    environment: 0.6,
    music: 0.45,
    radio: 0.55,
    video: 0.7,
    voice: 0.85,
    sfx: 0.55,
    muted: false,
  };
  private rainIntensity = 0.72;
  private timeOfDay: TimeOfDay = 'night';
  private radioPlaying = false;
  private stationIndex = 0;
  private roomRadioVol = 0.55;

  public unlock(): void {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.envGain = this.ctx.createGain();
      this.rainGain = this.ctx.createGain();
      this.windGain = this.ctx.createGain();
      this.nightGain = this.ctx.createGain();
      this.radioGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();

      this.envGain.connect(this.masterGain);
      this.rainGain.connect(this.envGain);
      this.windGain.connect(this.envGain);
      this.nightGain.connect(this.envGain);
      this.radioGain.connect(this.masterGain);
      this.sfxGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.startAmbientBeds();
      this.unlocked = true;
      this.applyVolumes();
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
    const ctx = this.ctx!;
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
    rainHigh.connect(this.rainGain!);
    rainSrc.start();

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
    windFilter.connect(this.windGain!);
    windSrc.start();
    lfo.start();

    // Subtle night hum (warm fifth drone)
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
    nightFilter.connect(this.nightGain!);
    nightOsc.start();
    nightSub.start();
  }

  public setSettings(settings: AudioSettings): void {
    this.settings = settings;
    this.applyVolumes();
  }

  public setEnvironment(rainIntensity: number, timeOfDay: TimeOfDay): void {
    this.rainIntensity = rainIntensity;
    this.timeOfDay = timeOfDay;
    this.applyVolumes();
  }

  public setRadio(isPlaying: boolean, stationIndex: number, roomVolume: number): void {
    const changed = this.radioPlaying !== isPlaying || this.stationIndex !== stationIndex;
    this.radioPlaying = isPlaying;
    this.stationIndex = Math.max(0, Math.min(RADIO_STATIONS.length - 1, stationIndex));
    this.roomRadioVol = roomVolume;
    this.applyVolumes();

    if (!this.unlocked) return;
    if (isPlaying && changed) {
      this.startRadioLoop();
    } else if (!isPlaying) {
      this.stopRadioLoop();
    }
  }

  private applyVolumes(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const master = this.settings.muted ? 0 : 1;
    this.masterGain.gain.setTargetAtTime(master, now, 0.08);
    this.envGain?.gain.setTargetAtTime(this.settings.environment, now, 0.12);
    this.rainGain?.gain.setTargetAtTime(0.12 + this.rainIntensity * 0.55, now, 0.18);
    this.windGain?.gain.setTargetAtTime(0.14 + (this.timeOfDay === 'evening' ? 0.14 : 0.06), now, 0.25);
    this.nightGain?.gain.setTargetAtTime(this.timeOfDay === 'night' ? 0.045 : 0.012, now, 0.3);
    this.radioGain?.gain.setTargetAtTime(
      this.radioPlaying ? this.settings.radio * this.settings.music * this.roomRadioVol * 0.9 : 0,
      now,
      0.15,
    );
    this.sfxGain?.gain.setTargetAtTime(this.settings.sfx * 0.45, now, 0.05);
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
    this.playRadioBar();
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
      osc.detune.value = (idx % 2 === 0 ? -4 : 4);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(this.stationIndex === 1 ? 820 : 1250, now);
      filter.frequency.exponentialRampToValueAtTime(420, now + barSec);

      const start = now + idx * 0.035;
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(0.085 / chord.length * 1.9, start + 0.09);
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

  public playSfx(kind: 'switch' | 'mug' | 'wipe' | 'sit' | 'soft'): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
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
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
