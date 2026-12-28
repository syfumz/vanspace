import type { AudioSettings, TimeOfDay } from '../shared/types';
import {
  DEFAULT_AUDIO_SETTINGS,
  computeEffectiveGain,
  computeRainBedGain,
  computeSubGain,
  getMasterGain,
} from '../shared/audioMixer';
import { RADIO_STATIONS } from '../shared/validation';
import type { RelaxSoundscape } from '../shared/restMode';
import type { CampingAudioTrack } from '../shared/camping';

export type SfxKind =
  | 'switch'
  | 'mug'
  | 'wipe'
  | 'sit'
  | 'soft'
  | 'button'
  | 'notify'
  | 'doorOpen'
  | 'doorClose'
  | 'windowOpen'
  | 'windowClose'
  | 'drawerOpen'
  | 'drawerClose'
  | 'fridgeOpen'
  | 'fridgeClose'
  | 'acOn'
  | 'acOff'
  | 'cup'
  | 'engineStart'
  | 'engineStop'
  | 'campfireIgnite'
  | 'campGear';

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
  private rainMuffleFilter: BiquadFilterNode | null = null;
  private tunnelEchoGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private nightGain: GainNode | null = null;
  private radioGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private relaxMasterGain: GainNode | null = null;
  private relaxBusGains: Partial<Record<RelaxSoundscape, GainNode>> = {};
  private campingMasterGain: GainNode | null = null;
  private campingBusGains: Partial<Record<CampingAudioTrack, GainNode>> = {};
  private campfireGain: GainNode | null = null;
  private ambientSources: Array<AudioScheduledSourceNode> = [];
  private radioTimer: number | null = null;
  private thunderTimers: number[] = [];
  private chordStep = 0;
  private unlocked = false;
  private bedsStarted = false;
  private settings: AudioSettings = { ...DEFAULT_AUDIO_SETTINGS };
  private rainIntensity = 0.72;
  private tunnelFactor = 0;
  private timeOfDay: TimeOfDay = 'night';
  private radioPlaying = false;
  private stationIndex = 0;
  private relaxEnabled = false;
  private relaxSoundscape: RelaxSoundscape = 'rain';
  private relaxVolume = 0.48;
  private campingActive = false;
  private campingTrack: CampingAudioTrack = 'mountain_wind';
  private campfireOn = false;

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
      this.tunnelEchoGain = this.ctx.createGain();
      this.ambientGain = this.ctx.createGain();
      this.windGain = this.ctx.createGain();
      this.nightGain = this.ctx.createGain();
      this.radioGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.relaxMasterGain = this.ctx.createGain();
      this.campingMasterGain = this.ctx.createGain();
      this.campfireGain = this.ctx.createGain();

      // Decoupled channel graph: every category feeds independently into masterGain
      this.rainGain.connect(this.masterGain);
      this.tunnelEchoGain.connect(this.ambientGain);
      this.windGain.connect(this.ambientGain);
      this.nightGain.connect(this.ambientGain);
      this.ambientGain.connect(this.masterGain);
      this.radioGain.connect(this.masterGain);
      this.sfxGain.connect(this.masterGain);
      this.relaxMasterGain.connect(this.masterGain);
      this.campfireGain.connect(this.campingMasterGain);
      this.campingMasterGain.connect(this.masterGain);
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
    this.rainMuffleFilter = rainFilter;
    const rainHigh = ctx.createBiquadFilter();
    rainHigh.type = 'highpass';
    rainHigh.frequency.value = 220;
    rainSrc.connect(rainFilter);
    rainFilter.connect(rainHigh);
    rainHigh.connect(this.rainGain);
    rainSrc.start();
    this.ambientSources.push(rainSrc);

    // Subtle concrete tunnel hollow rumble/echo bed (silent outside tunnel)
    if (this.tunnelEchoGain) {
      const tunSrc = ctx.createBufferSource();
      tunSrc.buffer = pinkBuf;
      tunSrc.loop = true;
      const tunRes = ctx.createBiquadFilter();
      tunRes.type = 'bandpass';
      tunRes.frequency.value = 158;
      tunRes.Q.value = 1.9;
      tunSrc.connect(tunRes);
      tunRes.connect(this.tunnelEchoGain);
      tunSrc.start();
      this.ambientSources.push(tunSrc);
    }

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

    // Dedicated Sleep & Relax procedural soundscapes (strictly ONE active at a time!)
    if (this.relaxMasterGain) {
      const mkGain = (id: RelaxSoundscape) => {
        const g = ctx.createGain();
        g.gain.value = 0;
        g.connect(this.relaxMasterGain!);
        this.relaxBusGains[id] = g;
        return g;
      };

      // 1. Rain Sounds (warm rooftop patter)
      const rBus = mkGain('rain');
      const rSrc = ctx.createBufferSource();
      rSrc.buffer = pinkBuf;
      rSrc.loop = true;
      const rLp = ctx.createBiquadFilter();
      rLp.type = 'lowpass';
      rLp.frequency.value = 1480;
      const rHp = ctx.createBiquadFilter();
      rHp.type = 'highpass';
      rHp.frequency.value = 190;
      rSrc.connect(rLp);
      rLp.connect(rHp);
      rHp.connect(rBus);
      rSrc.start();
      this.ambientSources.push(rSrc);

      // 2. Forest Sounds (soft rustling leaves + hushed woodland air)
      const fBus = mkGain('forest');
      const fSrc = ctx.createBufferSource();
      fSrc.buffer = pinkBuf;
      fSrc.loop = true;
      const fBp = ctx.createBiquadFilter();
      fBp.type = 'bandpass';
      fBp.frequency.value = 920;
      fBp.Q.value = 0.85;
      const fLfo = ctx.createOscillator();
      fLfo.frequency.value = 0.16;
      const fLfoG = ctx.createGain();
      fLfoG.gain.value = 260;
      fLfo.connect(fLfoG);
      fLfoG.connect(fBp.frequency);
      fSrc.connect(fBp);
      fBp.connect(fBus);
      fSrc.start();
      fLfo.start();
      // Subtle woodland shimmer harmonic
      const birdOsc = ctx.createOscillator();
      birdOsc.type = 'sine';
      birdOsc.frequency.value = 2480;
      const birdGate = ctx.createGain();
      birdGate.gain.value = 0.008;
      const birdLfo = ctx.createOscillator();
      birdLfo.frequency.value = 0.23;
      const birdLfoG = ctx.createGain();
      birdLfoG.gain.value = 0.007;
      birdLfo.connect(birdLfoG);
      birdLfoG.connect(birdGate.gain);
      birdOsc.connect(birdGate);
      birdGate.connect(fBus);
      birdOsc.start();
      birdLfo.start();
      this.ambientSources.push(fSrc, fLfo, birdOsc, birdLfo);

      // 3. Ocean Waves (slow rolling shoreline surf)
      const oBus = mkGain('ocean');
      const oSrc = ctx.createBufferSource();
      oSrc.buffer = pinkBuf;
      oSrc.loop = true;
      const oLp = ctx.createBiquadFilter();
      oLp.type = 'lowpass';
      oLp.frequency.value = 540;
      const oMod = ctx.createGain();
      oMod.gain.value = 0.52;
      const oLfo = ctx.createOscillator();
      oLfo.frequency.value = 0.125; // ~8s calm ocean wave cycle
      const oLfoG = ctx.createGain();
      oLfoG.gain.value = 0.42;
      oLfo.connect(oLfoG);
      oLfoG.connect(oMod.gain);
      const oFreqG = ctx.createGain();
      oFreqG.gain.value = 340;
      oLfo.connect(oFreqG);
      oFreqG.connect(oLp.frequency);
      oSrc.connect(oLp);
      oLp.connect(oMod);
      oMod.connect(oBus);
      oSrc.start();
      oLfo.start();
      this.ambientSources.push(oSrc, oLfo);

      // 4. Night Ambience (warm hush + soft distant crickets)
      const nBus = mkGain('night');
      const nOsc = ctx.createOscillator();
      nOsc.type = 'sine';
      nOsc.frequency.value = 110;
      const nSub = ctx.createOscillator();
      nSub.type = 'triangle';
      nSub.frequency.value = 165;
      const nLp = ctx.createBiquadFilter();
      nLp.type = 'lowpass';
      nLp.frequency.value = 220;
      const nHumG = ctx.createGain();
      nHumG.gain.value = 0.22;
      nOsc.connect(nLp);
      nSub.connect(nLp);
      nLp.connect(nHumG);
      nHumG.connect(nBus);
      const crOsc = ctx.createOscillator();
      crOsc.type = 'sine';
      crOsc.frequency.value = 3920;
      const crG = ctx.createGain();
      crG.gain.value = 0.012;
      const crLfo = ctx.createOscillator();
      crLfo.frequency.value = 2.4;
      const crLfoG = ctx.createGain();
      crLfoG.gain.value = 0.01;
      crLfo.connect(crLfoG);
      crLfoG.connect(crG.gain);
      crOsc.connect(crG);
      crG.connect(nBus);
      nOsc.start();
      nSub.start();
      crOsc.start();
      crLfo.start();
      this.ambientSources.push(nOsc, nSub, crOsc, crLfo);

      // 5. Wind Sounds (smooth sweeping canyon/meadow breeze)
      const wBus = mkGain('wind');
      const wSrc = ctx.createBufferSource();
      wSrc.buffer = pinkBuf;
      wSrc.loop = true;
      const wBp = ctx.createBiquadFilter();
      wBp.type = 'bandpass';
      wBp.frequency.value = 290;
      wBp.Q.value = 3.2;
      const wLfo = ctx.createOscillator();
      wLfo.frequency.value = 0.095;
      const wLfoG = ctx.createGain();
      wLfoG.gain.value = 185;
      wLfo.connect(wLfoG);
      wLfoG.connect(wBp.frequency);
      wSrc.connect(wBp);
      wBp.connect(wBus);
      wSrc.start();
      wLfo.start();
      this.ambientSources.push(wSrc, wLfo);
    }

    // Dedicated Camping location soundscapes + crackling campfire (strictly ONE location bed active at a time!)
    if (this.campingMasterGain) {
      const mkCampBus = (id: CampingAudioTrack) => {
        const g = ctx.createGain();
        g.gain.value = 0;
        g.connect(this.campingMasterGain!);
        this.campingBusGains[id] = g;
        return g;
      };

      // A. Mountain Wind
      const mwBus = mkCampBus('mountain_wind');
      const mwSrc = ctx.createBufferSource();
      mwSrc.buffer = pinkBuf;
      mwSrc.loop = true;
      const mwBp = ctx.createBiquadFilter();
      mwBp.type = 'bandpass';
      mwBp.frequency.value = 320;
      mwBp.Q.value = 2.6;
      const mwLfo = ctx.createOscillator();
      mwLfo.frequency.value = 0.085;
      const mwLfoG = ctx.createGain();
      mwLfoG.gain.value = 165;
      mwLfo.connect(mwLfoG);
      mwLfoG.connect(mwBp.frequency);
      mwSrc.connect(mwBp);
      mwBp.connect(mwBus);
      mwSrc.start();
      mwLfo.start();
      this.ambientSources.push(mwSrc, mwLfo);

      // B. Lakeside gentle shoreline lapping
      const lkBus = mkCampBus('lake_water');
      const lkSrc = ctx.createBufferSource();
      lkSrc.buffer = pinkBuf;
      lkSrc.loop = true;
      const lkLp = ctx.createBiquadFilter();
      lkLp.type = 'lowpass';
      lkLp.frequency.value = 620;
      const lkMod = ctx.createGain();
      lkMod.gain.value = 0.45;
      const lkLfo = ctx.createOscillator();
      lkLfo.frequency.value = 0.19;
      const lkLfoG = ctx.createGain();
      lkLfoG.gain.value = 0.34;
      lkLfo.connect(lkLfoG);
      lkLfoG.connect(lkMod.gain);
      lkSrc.connect(lkLp);
      lkLp.connect(lkMod);
      lkMod.connect(lkBus);
      lkSrc.start();
      lkLfo.start();
      this.ambientSources.push(lkSrc, lkLfo);

      // C. Forest canopy & subtle woodland birds / crickets
      const fbBus = mkCampBus('forest_birds');
      const fbSrc = ctx.createBufferSource();
      fbSrc.buffer = pinkBuf;
      fbSrc.loop = true;
      const fbBp = ctx.createBiquadFilter();
      fbBp.type = 'bandpass';
      fbBp.frequency.value = 1040;
      fbBp.Q.value = 0.9;
      fbSrc.connect(fbBp);
      fbBp.connect(fbBus);
      const bOsc = ctx.createOscillator();
      bOsc.type = 'sine';
      bOsc.frequency.value = 2640;
      const bGate = ctx.createGain();
      bGate.gain.value = 0.008;
      const bLfo = ctx.createOscillator();
      bLfo.frequency.value = 0.31;
      const bLfoG = ctx.createGain();
      bLfoG.gain.value = 0.007;
      bLfo.connect(bLfoG);
      bLfoG.connect(bGate.gain);
      bOsc.connect(bGate);
      bGate.connect(fbBus);
      fbSrc.start();
      bOsc.start();
      bLfo.start();
      this.ambientSources.push(fbSrc, bOsc, bLfo);

      // D. Countryside open meadow breeze & evening crickets
      const cnBus = mkCampBus('country_nature');
      const cnSrc = ctx.createBufferSource();
      cnSrc.buffer = pinkBuf;
      cnSrc.loop = true;
      const cnLp = ctx.createBiquadFilter();
      cnLp.type = 'lowpass';
      cnLp.frequency.value = 780;
      const cnG = ctx.createGain();
      cnG.gain.value = 0.42;
      cnSrc.connect(cnLp);
      cnLp.connect(cnG);
      cnG.connect(cnBus);
      const crkOsc = ctx.createOscillator();
      crkOsc.type = 'sine';
      crkOsc.frequency.value = 4180;
      const crkG = ctx.createGain();
      crkG.gain.value = 0.009;
      const crkLfo = ctx.createOscillator();
      crkLfo.frequency.value = 2.8;
      const crkLfoG = ctx.createGain();
      crkLfoG.gain.value = 0.008;
      crkLfo.connect(crkLfoG);
      crkLfoG.connect(crkG.gain);
      crkOsc.connect(crkG);
      crkG.connect(cnBus);
      cnSrc.start();
      crkOsc.start();
      crkLfo.start();
      this.ambientSources.push(cnSrc, crkOsc, crkLfo);

      // E. Realistic Campfire Crackle (active independently only when campfire is lit!)
      if (this.campfireGain) {
        const crackleLen = Math.floor(ctx.sampleRate * 3.0);
        const crackleBuf = ctx.createBuffer(2, crackleLen, ctx.sampleRate);
        for (let ch = 0; ch < 2; ch++) {
          const d = crackleBuf.getChannelData(ch);
          let low = 0;
          for (let i = 0; i < crackleLen; i++) {
            const w = Math.random() * 2 - 1;
            low = (low + 0.04 * w) / 1.04;
            const pop = Math.random() > 0.9991 ? (Math.random() * 2 - 1) * 0.95 : 0;
            d[i] = Math.max(-1, Math.min(1, low * 0.8 + pop * 0.55));
          }
        }
        const cfSrc = ctx.createBufferSource();
        cfSrc.buffer = crackleBuf;
        cfSrc.loop = true;
        const cfHp = ctx.createBiquadFilter();
        cfHp.type = 'highpass';
        cfHp.frequency.value = 180;
        const cfLp = ctx.createBiquadFilter();
        cfLp.type = 'lowpass';
        cfLp.frequency.value = 2400;
        cfSrc.connect(cfHp);
        cfHp.connect(cfLp);
        cfLp.connect(this.campfireGain);
        cfSrc.start();
        this.ambientSources.push(cfSrc);
      }
    }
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

  public setTunnelAcoustic(factor: number): void {
    const next = Math.max(0, Math.min(1, Number.isFinite(factor) ? factor : 0));
    if (Math.abs(next - this.tunnelFactor) < 0.015) return;
    this.tunnelFactor = next;
    this.applyVolumes(false);
  }

  public setRelaxSound(enabled: boolean, soundscape: RelaxSoundscape, volume: number): void {
    const clampedVol = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0));
    this.relaxEnabled = enabled;
    this.relaxSoundscape = soundscape;
    this.relaxVolume = clampedVol;
    if (enabled) this.unlock();
    this.applyVolumes(false);
  }

  public setCampingAudio(active: boolean, track: CampingAudioTrack, campfireOn: boolean): void {
    this.campingActive = active;
    this.campingTrack = track;
    this.campfireOn = active && campfireOn;
    if (active) this.unlock();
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
    const rainMuffleGain = 1 - this.tunnelFactor * 0.72;
    // Avoid doubling rain sound when Relax soundscape is already playing Rain Sounds
    const avoidRainDouble = this.relaxEnabled && this.relaxSoundscape === 'rain' && this.relaxVolume > 0.04 ? 0.35 : 1;
    const rainVal = computeRainBedGain(this.settings, this.rainIntensity) * rainMuffleGain * avoidRainDouble;
    const ambientVal = computeSubGain(this.settings, 'ambient') * (this.relaxEnabled ? 0.55 : 1);
    const windBedVal = (this.timeOfDay === 'evening' ? 0.28 : 0.19) * (1 - this.tunnelFactor * 0.55);
    const tunnelEchoVal = this.tunnelFactor * 0.36;
    const nightBedVal = this.timeOfDay === 'night' ? 0.055 : this.timeOfDay === 'evening' ? 0.025 : 0.012;
    const radioVal = this.radioPlaying ? computeSubGain(this.settings, 'radio') * 0.9 : 0;
    const sfxVal = computeSubGain(this.settings, 'sfx') * 0.52;
    const targetRainCutoff = 1850 - this.tunnelFactor * 1360;
    const relaxMasterVal = this.relaxEnabled ? this.relaxVolume * 0.78 : 0;
    const campingMasterVal = this.campingActive ? computeSubGain(this.settings, 'ambient') * 0.95 : 0;
    const duckForRelax = this.relaxEnabled ? 0.36 : 1.0;
    const campfireVal = this.campingActive && this.campfireOn ? 0.42 : 0;

    if (immediate) {
      this.masterGain.gain.setValueAtTime(masterVal, now);
      this.rainGain?.gain.setValueAtTime(rainVal, now);
      this.rainMuffleFilter?.frequency.setValueAtTime(targetRainCutoff, now);
      this.tunnelEchoGain?.gain.setValueAtTime(tunnelEchoVal, now);
      this.ambientGain?.gain.setValueAtTime(ambientVal, now);
      this.windGain?.gain.setValueAtTime(windBedVal, now);
      this.nightGain?.gain.setValueAtTime(nightBedVal, now);
      this.radioGain?.gain.setValueAtTime(radioVal, now);
      this.sfxGain?.gain.setValueAtTime(sfxVal, now);
      this.relaxMasterGain?.gain.setValueAtTime(relaxMasterVal, now);
      this.campingMasterGain?.gain.setValueAtTime(campingMasterVal, now);
      this.campfireGain?.gain.setValueAtTime(campfireVal, now);
      (Object.keys(this.relaxBusGains) as RelaxSoundscape[]).forEach((k) => {
        const g = this.relaxBusGains[k];
        if (g) g.gain.setValueAtTime(this.relaxEnabled && k === this.relaxSoundscape ? 1 : 0, now);
      });
      (Object.keys(this.campingBusGains) as CampingAudioTrack[]).forEach((k) => {
        const g = this.campingBusGains[k];
        if (g) g.gain.setValueAtTime(this.campingActive && k === this.campingTrack ? 0.65 * duckForRelax : 0, now);
      });
      return;
    }

    this.masterGain.gain.setTargetAtTime(masterVal, now, 0.04);
    this.rainGain?.gain.setTargetAtTime(rainVal, now, rainVal === 0 ? 0.06 : 0.14);
    this.rainMuffleFilter?.frequency.setTargetAtTime(targetRainCutoff, now, 0.16);
    this.tunnelEchoGain?.gain.setTargetAtTime(tunnelEchoVal, now, 0.18);
    this.ambientGain?.gain.setTargetAtTime(ambientVal, now, ambientVal === 0 ? 0.06 : 0.14);
    this.windGain?.gain.setTargetAtTime(windBedVal, now, 0.2);
    this.nightGain?.gain.setTargetAtTime(nightBedVal, now, 0.22);
    this.radioGain?.gain.setTargetAtTime(radioVal, now, radioVal === 0 ? 0.05 : 0.1);
    this.sfxGain?.gain.setTargetAtTime(sfxVal, now, 0.03);
    this.relaxMasterGain?.gain.setTargetAtTime(relaxMasterVal, now, 0.25);
    this.campingMasterGain?.gain.setTargetAtTime(campingMasterVal, now, 0.28);
    this.campfireGain?.gain.setTargetAtTime(campfireVal, now, 0.24);
    (Object.keys(this.relaxBusGains) as RelaxSoundscape[]).forEach((k) => {
      const g = this.relaxBusGains[k];
      if (g) {
        const active = this.relaxEnabled && k === this.relaxSoundscape ? 1 : 0;
        g.gain.setTargetAtTime(active, now, 0.28);
      }
    });
    (Object.keys(this.campingBusGains) as CampingAudioTrack[]).forEach((k) => {
      const g = this.campingBusGains[k];
      if (g) {
        const active = this.campingActive && k === this.campingTrack ? 0.65 * duckForRelax : 0;
        g.gain.setTargetAtTime(active, now, 0.3);
      }
    });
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
    } else if (kind === 'doorOpen' || kind === 'doorClose') {
      // Soft automotive latch click + muffled panel thud (strictly one-shot)
      const opening = kind === 'doorOpen';
      const clickOsc = ctx.createOscillator();
      const clickEnv = ctx.createGain();
      clickOsc.type = 'triangle';
      clickOsc.frequency.setValueAtTime(opening ? 620 : 280, now);
      clickOsc.frequency.exponentialRampToValueAtTime(opening ? 180 : 95, now + 0.055);
      clickEnv.gain.setValueAtTime(0.24, now);
      clickEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      clickOsc.connect(clickEnv);
      clickEnv.connect(this.sfxGain);
      clickOsc.start(now);
      clickOsc.stop(now + 0.08);

      const thudOsc = ctx.createOscillator();
      const thudEnv = ctx.createGain();
      thudOsc.type = 'sine';
      const t = now + (opening ? 0.05 : 0.02);
      thudOsc.frequency.setValueAtTime(opening ? 135 : 112, t);
      thudOsc.frequency.exponentialRampToValueAtTime(48, t + (opening ? 0.14 : 0.18));
      thudEnv.gain.setValueAtTime(opening ? 0.16 : 0.28, t);
      thudEnv.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      thudOsc.connect(thudEnv);
      thudEnv.connect(this.sfxGain);
      thudOsc.start(t);
      thudOsc.stop(t + 0.24);
    } else if (kind === 'windowOpen' || kind === 'windowClose') {
      // Smooth filtered rail slide swoosh (single short envelope)
      const opening = kind === 'windowOpen';
      const len = Math.floor(ctx.sampleRate * 0.26);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * 0.22;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 3.2;
      bp.frequency.setValueAtTime(opening ? 760 : 420, now);
      bp.frequency.exponentialRampToValueAtTime(opening ? 380 : 880, now + 0.24);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(0.24, now + 0.045);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      src.connect(bp);
      bp.connect(env);
      env.connect(this.sfxGain);
      src.start(now);
      src.stop(now + 0.26);
    } else if (kind === 'drawerOpen' || kind === 'drawerClose') {
      // Warm wood slide + soft stopper knock
      const opening = kind === 'drawerOpen';
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(opening ? 220 : 280, now);
      osc.frequency.exponentialRampToValueAtTime(opening ? 130 : 95, now + 0.12);
      env.gain.setValueAtTime(0.16, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(env);
      env.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.15);
    } else if (kind === 'fridgeOpen' || kind === 'fridgeClose') {
      // Rubber magnetic gasket suction release / seal pop
      const opening = kind === 'fridgeOpen';
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(opening ? 260 : 190, now);
      osc.frequency.exponentialRampToValueAtTime(opening ? 480 : 72, now + 0.11);
      env.gain.setValueAtTime(opening ? 0.16 : 0.22, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(env);
      env.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.15);
    } else if (kind === 'acOn' || kind === 'acOff') {
      // Subtle chime + brief air vent puff on AC enable
      const on = kind === 'acOn';
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(on ? 520 : 620, now);
      osc.frequency.setValueAtTime(on ? 780 : 390, now + 0.055);
      env.gain.setValueAtTime(0.1, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(env);
      env.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.19);
    } else if (kind === 'cup') {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(980, now);
      osc.frequency.exponentialRampToValueAtTime(640, now + 0.09);
      env.gain.setValueAtTime(0.13, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc.connect(env);
      env.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.12);
    } else if (kind === 'engineStart' || kind === 'engineStop') {
      const starting = kind === 'engineStart';
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sawtooth';
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 180;
      osc.frequency.setValueAtTime(starting ? 46 : 74, now);
      osc.frequency.exponentialRampToValueAtTime(starting ? 78 : 34, now + 0.28);
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(0.2, now + 0.05);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      osc.connect(lp);
      lp.connect(env);
      env.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.36);
    } else if (kind === 'campfireIgnite') {
      const len = Math.floor(ctx.sampleRate * 0.28);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * 0.4;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(280, now);
      bp.frequency.exponentialRampToValueAtTime(980, now + 0.22);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(0.28, now + 0.04);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      src.connect(bp);
      bp.connect(env);
      env.connect(this.sfxGain);
      src.start(now);
      src.stop(now + 0.28);
    } else if (kind === 'campGear') {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(190, now + 0.09);
      env.gain.setValueAtTime(0.14, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc.connect(env);
      env.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.12);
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
    this.rainMuffleFilter = null;
    this.tunnelEchoGain = null;
    this.ambientGain = null;
    this.windGain = null;
    this.nightGain = null;
    this.radioGain = null;
    this.sfxGain = null;
    this.relaxMasterGain = null;
    this.relaxBusGains = {};
    this.campingMasterGain = null;
    this.campingBusGains = {};
    this.campfireGain = null;
  }
}
