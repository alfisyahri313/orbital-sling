// 124 BPM D-Major Cosmic Nu-Disco / Arcade Synth-Pop Reactive Music Engine
// Zero external audio dependencies — 100% warm sine/triangle + soft filtered air percussion.

const BPM = 124;
const STEPS_PER_BEAT = 4; // 16th-note resolution
const STEP_DURATION_SEC = 60 / BPM / STEPS_PER_BEAT; // ~0.12097s
const STEPS_PER_BAR = 16;
const TOTAL_BARS = 4;
const TOTAL_STEPS = STEPS_PER_BAR * TOTAL_BARS; // 64 steps

const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD_SEC = 0.12;
const MUSIC_MASTER_LEVEL = 0.2; // Balanced headroom (0.16–0.22) so joyful SFX pop clearly

// Upbeat 4-bar D-major arcade groove progression: D -> A -> Bm7 -> Gmaj7
const BAR_BASS_ROOT_HZ: readonly number[] = [
  73.42, // Bar 0: D2
  55.0, // Bar 1: A1
  61.74, // Bar 2: B1
  49.0, // Bar 3: G1
];

// Warm electric-piano / marimba chord voicings (Hz)
const BAR_CHORDS_HZ: readonly (readonly [number, number, number])[] = [
  [293.66, 369.99, 440.0], // D (D4, F#4, A4)
  [277.18, 329.63, 440.0], // A (C#4, E4, A4)
  [293.66, 369.99, 493.88], // Bm7 (D4, F#4, B4)
  [293.66, 392.0, 493.88], // Gmaj7 (D4, G4, B4)
];

// Cheerful sparkly bell arpeggio phrases per bar (8 steps repeated twice per bar)
const BAR_ARPS_HZ: readonly (readonly number[])[] = [
  [587.33, 739.99, 880.0, 987.77, 880.0, 739.99, 659.25, 739.99], // D
  [659.25, 880.0, 1108.73, 987.77, 880.0, 659.25, 739.99, 659.25], // A
  [587.33, 739.99, 987.77, 880.0, 739.99, 587.33, 659.25, 739.99], // Bm
  [783.99, 987.77, 1174.66, 987.77, 880.0, 783.99, 739.99, 659.25], // G
];

// Groovy nu-disco octave bass rhythm across 16 steps (0 = rest, 1 = root, 2 = bouncy octave)
const BASS_GROOVE_PATTERN: readonly number[] = [
  1, 0, 2, 0, 1, 0, 2, 1, 1, 0, 2, 0, 1, 2, 1, 2,
];

export class ReactiveMusicEngine {
  private ctx: AudioContext | null = null;
  private busGain: GainNode | null = null;
  private masterFilter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private running = false;
  private muted = false;
  private timerId: number | null = null;

  private nextNoteTime = 0;
  private currentStep = 0;

  // Reactive gameplay state
  private targetSpeedNorm = 0;
  private targetCombo = 0;
  private active = false;
  private smoothedEnergy = 0.14;

  public start(ctx: AudioContext): void {
    if (this.running && this.ctx === ctx) {
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      return;
    }

    if (this.running) {
      this.stop();
    }

    this.ctx = ctx;
    this.initAudioGraph(ctx);

    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    this.running = true;
    this.currentStep = 0;
    this.nextNoteTime = ctx.currentTime + 0.05;

    this.timerId = window.setInterval(() => this.schedulerTick(), LOOKAHEAD_MS);
  }

  public stop(): void {
    this.running = false;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }

    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(0.0001, now, 0.04);
    }

    this.busGain = null;
    this.masterFilter = null;
    this.masterGain = null;
    this.noiseBuffer = null;
    this.ctx = null;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : MUSIC_MASTER_LEVEL, now, 0.03);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public isRunning(): boolean {
    return this.running;
  }

  public setIntensity(speedNorm: number, combo: number, active: boolean): void {
    this.targetSpeedNorm = Math.max(0, Math.min(1, Number.isFinite(speedNorm) ? speedNorm : 0));
    this.targetCombo = Math.max(0, Number.isFinite(combo) ? combo : 0);
    this.active = active;

    const comboNorm = Math.min(1, this.targetCombo / 10);
    const targetEnergy = this.active
      ? Math.max(0.24, Math.min(1, 0.24 + this.targetSpeedNorm * 0.46 + comboNorm * 0.35))
      : 0.14;

    this.smoothedEnergy += (targetEnergy - this.smoothedEnergy) * 0.08;

    if (this.ctx && this.masterFilter && this.running) {
      const now = this.ctx.currentTime;
      const targetCutoff = this.active ? 2200 + this.smoothedEnergy * 10800 : 1200;
      this.masterFilter.frequency.setTargetAtTime(targetCutoff, now, 0.12);
    }
  }

  private initAudioGraph(ctx: AudioContext): void {
    const busGain = ctx.createGain();
    busGain.gain.value = 1.0;

    const masterFilter = ctx.createBiquadFilter();
    masterFilter.type = 'lowpass';
    masterFilter.frequency.value = this.active ? 3200 : 1200;
    masterFilter.Q.value = 0.6;

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.muted ? 0 : MUSIC_MASTER_LEVEL;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 16;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.16;

    busGain.connect(masterFilter);
    masterFilter.connect(masterGain);
    masterGain.connect(compressor);
    compressor.connect(ctx.destination);

    this.busGain = busGain;
    this.masterFilter = masterFilter;
    this.masterGain = masterGain;
    this.noiseBuffer = this.createNoiseBuffer(ctx, 0.5);
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private schedulerTick(): void {
    if (!this.running || !this.ctx) return;

    const now = this.ctx.currentTime;

    // Recover cleanly after tab backgrounding
    if (this.nextNoteTime < now - 0.25) {
      this.nextNoteTime = now + 0.05;
    }

    while (this.nextNoteTime < now + SCHEDULE_AHEAD_SEC) {
      this.scheduleStep(this.currentStep, this.nextNoteTime);
      this.nextNoteTime += STEP_DURATION_SEC;
      this.currentStep = (this.currentStep + 1) % TOTAL_STEPS;
    }
  }

  private scheduleStep(stepIndex: number, time: number): void {
    if (!this.ctx || !this.busGain || this.muted) return;

    const bar = Math.floor(stepIndex / STEPS_PER_BAR);
    const stepInBar = stepIndex % STEPS_PER_BAR;
    const energy = this.smoothedEnergy;
    const isActive = this.active;
    const chord = BAR_CHORDS_HZ[bar];

    // 1. Bouncy electric-piano / marimba chord stabs (sunny nu-disco groove)
    if (isActive) {
      if (stepInBar === 0 || stepInBar === 6 || stepInBar === 10 || (energy > 0.58 && stepInBar === 14)) {
        const stabVol = stepInBar === 0 ? 0.075 : 0.058;
        this.triggerElectricPianoChord(chord, time, stabVol + energy * 0.03, stepInBar === 0 ? 0.34 : 0.19);
      }
    } else if (stepInBar === 0) {
      // Warm gentle cosmic Rhodes chord on bar downbeat during ready/clear screen
      this.triggerElectricPianoChord(chord, time, 0.06, STEP_DURATION_SEC * 12);
    }

    // 2. Round plucky sine/triangle nu-disco octave bassline
    const bassStep = BASS_GROOVE_PATTERN[stepInBar];
    if (bassStep > 0) {
      const rootHz = BAR_BASS_ROOT_HZ[bar];
      const allowStep = isActive ? stepInBar % 2 === 0 || energy > 0.34 : stepInBar === 0 || stepInBar === 8;
      if (allowStep) {
        const hz = bassStep === 2 ? rootHz * 2 : rootHz;
        const isPop = bassStep === 2;
        this.triggerPluckBass(hz, time, energy, isActive, isPop);
      }
    }

    // 3. Cheerful sparkly bell arpeggios (opens with speed & combo)
    const arpPattern = BAR_ARPS_HZ[bar];
    const arpHz = arpPattern[stepInBar % arpPattern.length];
    if (isActive) {
      const playArp = stepInBar % 2 === 0 || energy > 0.36;
      if (playArp) {
        const isAccent = stepInBar % 4 === 0 || (this.targetCombo >= 4 && stepInBar % 4 === 2);
        const pitch = this.targetCombo >= 5 && stepInBar % 8 === 6 ? arpHz * 2 : arpHz;
        this.triggerSparkleArp(Math.min(pitch, 3200), time, energy, isAccent);
      }
    } else if (stepInBar % 4 === 0) {
      this.triggerSparkleArp(arpHz, time, 0.16, false);
    }

    // 4. Soft tight four-on-the-floor disco kick (beats 1, 2, 3, 4)
    if (stepInBar % 4 === 0 && isActive) {
      const kickVol = 0.18 + energy * 0.14;
      this.triggerKick(time, kickVol);
    }

    // 5. Airy hi-hat & light cosmic shaker groove
    if (isActive && energy > 0.18) {
      if (stepInBar % 4 === 2) {
        this.triggerHiHat(time, 0.036 + energy * 0.042, true);
      } else if (energy > 0.45 && stepInBar % 2 === 1) {
        this.triggerHiHat(time, 0.016 + (energy - 0.45) * 0.03, false);
      }
    }

    // 6. Crisp soft rim/clap bounce on beats 2 & 4 as speed/combo pick up
    if (isActive && energy > 0.38 && (stepInBar === 4 || stepInBar === 12)) {
      const clapVol = Math.min(0.095, (energy - 0.38) * 0.15);
      this.triggerSoftClap(time, clapVol);
    }
  }

  private triggerPluckBass(
    freq: number,
    time: number,
    energy: number,
    isActive: boolean,
    isOctavePop: boolean
  ): void {
    if (!this.ctx || !this.busGain) return;

    const dur = isOctavePop ? STEP_DURATION_SEC * 0.95 : STEP_DURATION_SEC * 1.45;
    const sub = this.ctx.createOscillator();
    const tri = this.ctx.createOscillator();
    const triGain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();

    // Pure round sine + warm lowpass triangle — bouncy, funky, zero buzz
    sub.type = 'sine';
    tri.type = 'triangle';
    sub.frequency.setValueAtTime(freq, time);
    tri.frequency.setValueAtTime(freq * 2, time);
    triGain.gain.value = isOctavePop ? 0.42 : 0.32;

    filter.type = 'lowpass';
    const peakHz = isActive ? 320 + energy * 620 + (isOctavePop ? 240 : 0) : 260;
    filter.Q.value = 1.1;
    filter.frequency.setValueAtTime(peakHz, time);
    filter.frequency.exponentialRampToValueAtTime(Math.max(140, peakHz * 0.42), time + dur);

    const vol = (isActive ? 0.2 + energy * 0.07 : 0.14) * (isOctavePop ? 0.85 : 1.0);
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(vol, time + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    sub.connect(filter);
    tri.connect(triGain);
    triGain.connect(filter);
    filter.connect(env);
    env.connect(this.busGain);

    sub.start(time);
    tri.start(time);
    sub.stop(time + dur + 0.02);
    tri.stop(time + dur + 0.02);
  }

  private triggerElectricPianoChord(
    chord: readonly [number, number, number],
    time: number,
    volume: number,
    duration: number
  ): void {
    if (!this.ctx || !this.busGain) return;

    const perVoiceVol = volume / chord.length;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2200, time);
    filter.frequency.exponentialRampToValueAtTime(900, time + duration);
    filter.Q.value = 0.6;
    filter.connect(this.busGain);

    for (const hz of chord) {
      const osc = this.ctx.createOscillator();
      const tine = this.ctx.createOscillator();
      const tineGain = this.ctx.createGain();
      const env = this.ctx.createGain();

      // Warm electric-piano / marimba tone (pure sine + brief 2x sine tine)
      osc.type = 'sine';
      tine.type = 'triangle';
      osc.frequency.setValueAtTime(hz, time);
      tine.frequency.setValueAtTime(hz * 2, time);

      tineGain.gain.setValueAtTime(0.32, time);
      tineGain.gain.exponentialRampToValueAtTime(0.001, time + Math.min(0.07, duration * 0.4));

      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(perVoiceVol, time + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0001, time + duration);

      osc.connect(env);
      tine.connect(tineGain);
      tineGain.connect(env);
      env.connect(filter);

      osc.start(time);
      tine.start(time);
      osc.stop(time + duration + 0.03);
      tine.stop(time + duration + 0.03);
    }
  }

  private triggerSparkleArp(freq: number, time: number, energy: number, accent: boolean): void {
    if (!this.ctx || !this.busGain) return;

    const dur = STEP_DURATION_SEC * (accent ? 1.25 : 0.9);
    const carrier = this.ctx.createOscillator();
    const mod = this.ctx.createOscillator();
    const modGain = this.ctx.createGain();
    const env = this.ctx.createGain();

    // Silky FM sine-bell / celesta plink — cheerful, bubbly, zero buzz
    carrier.type = 'sine';
    mod.type = 'sine';
    carrier.frequency.setValueAtTime(freq, time);
    mod.frequency.setValueAtTime(freq * 2, time);

    modGain.gain.setValueAtTime(freq * (accent ? 0.45 : 0.25), time);
    modGain.gain.exponentialRampToValueAtTime(0.01, time + 0.045);

    const vol = (0.035 + energy * 0.055) * (accent ? 1.2 : 0.85);
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(vol, time + 0.005);
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(env);
    env.connect(this.busGain);

    carrier.start(time);
    mod.start(time);
    carrier.stop(time + dur + 0.02);
    mod.stop(time + dur + 0.02);
  }

  private triggerKick(time: number, volume: number): void {
    if (!this.ctx || !this.busGain) return;

    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(128, time);
    osc.frequency.exponentialRampToValueAtTime(48, time + 0.055);
    osc.frequency.exponentialRampToValueAtTime(38, time + 0.14);

    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(volume, time + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.15);

    osc.connect(env);
    env.connect(this.busGain);

    osc.start(time);
    osc.stop(time + 0.17);
  }

  private triggerHiHat(time: number, volume: number, offbeat: boolean): void {
    if (!this.ctx || !this.busGain || !this.noiseBuffer) return;

    const dur = offbeat ? 0.042 : 0.022;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(offbeat ? 7600 : 8800, time);
    filter.Q.value = 0.8;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(volume, time + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.busGain);

    src.start(time, Math.random() * 0.25, dur + 0.015);
  }

  private triggerSoftClap(time: number, volume: number): void {
    if (!this.ctx || !this.busGain || !this.noiseBuffer) return;

    // Airy soft handclap/snare snap
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2200, time);
    filter.Q.value = 1.0;

    const noiseEnv = this.ctx.createGain();
    noiseEnv.gain.setValueAtTime(0.0001, time);
    noiseEnv.gain.linearRampToValueAtTime(volume, time + 0.003);
    noiseEnv.gain.exponentialRampToValueAtTime(0.0001, time + 0.095);

    src.connect(filter);
    filter.connect(noiseEnv);
    noiseEnv.connect(this.busGain);
    src.start(time, Math.random() * 0.2, 0.11);

    // Subtle warm woodblock/rim pop
    const rim = this.ctx.createOscillator();
    const rimEnv = this.ctx.createGain();
    rim.type = 'sine';
    rim.frequency.setValueAtTime(360, time);
    rim.frequency.exponentialRampToValueAtTime(190, time + 0.045);

    rimEnv.gain.setValueAtTime(0.0001, time);
    rimEnv.gain.linearRampToValueAtTime(volume * 0.45, time + 0.002);
    rimEnv.gain.exponentialRampToValueAtTime(0.0001, time + 0.055);

    rim.connect(rimEnv);
    rimEnv.connect(this.busGain);
    rim.start(time);
    rim.stop(time + 0.07);
  }
}
