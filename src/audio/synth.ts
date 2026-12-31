import type { HubType } from '../core/types';

// Joyful D-major pentatonic crystal/marimba scale (harmonizes with 124 BPM D-major BGM)
const SHARD_SCALE_HZ: readonly number[] = [
  587.33, // D5
  659.25, // E5
  739.99, // F#5
  880.0, // A5
  987.77, // B5
  1174.66, // D6
  1318.51, // E6
  1479.98, // F#6
  1760.0, // A6
];

const MASTER_GAIN_LEVEL = 0.85;

export class SynthAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;

  // Soft crystalline fifth pad for tether orbit (pure sine + triangle, zero buzz)
  private tetherRootOsc: OscillatorNode | null = null;
  private tetherFifthOsc: OscillatorNode | null = null;
  private tetherFilter: BiquadFilterNode | null = null;
  private tetherGain: GainNode | null = null;
  private lastReelTickTime = 0;
  private reelTickStep = 0;

  // Airy magnetic wind whoosh + rhythmic pentatonic sparkle chimes for Mag-Rail
  private railAirFilter: BiquadFilterNode | null = null;
  private railAirGain: GainNode | null = null;
  private lastRailChimeTime = 0;
  private railChimeStep = 0;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this.initMasterBus(this.ctx);
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public getContext(): AudioContext | null {
    return this.ctx;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : MASTER_GAIN_LEVEL, now, 0.02);
    }
    if (this.muted && this.ctx) {
      const now = this.ctx.currentTime;
      if (this.tetherGain) {
        this.tetherGain.gain.setTargetAtTime(0.0001, now, 0.025);
      }
      if (this.railAirGain) {
        this.railAirGain.gain.setTargetAtTime(0.0001, now, 0.025);
      }
    }
    return this.muted;
  }

  public updateTetherHum(active: boolean, normalizedSpin: number, reeling: boolean): void {
    if (!this.ctx || !this.masterGain) return;

    const now = this.ctx.currentTime;
    const spin = Math.max(0, Math.min(1, Number.isFinite(normalizedSpin) ? normalizedSpin : 0));

    if (active && !this.muted) {
      if (!this.tetherRootOsc || !this.tetherFifthOsc || !this.tetherFilter || !this.tetherGain) {
        const rootOsc = this.ctx.createOscillator();
        const fifthOsc = this.ctx.createOscillator();
        const fifthGain = this.ctx.createGain();
        const filter = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();

        // Silky warm crystalline fifth pad — strictly sine + triangle, zero buzz
        rootOsc.type = 'sine';
        fifthOsc.type = 'triangle';
        fifthGain.gain.value = 0.35;

        filter.type = 'lowpass';
        filter.frequency.value = 1200;
        filter.Q.value = 0.7;

        gain.gain.value = 0.0001;

        rootOsc.connect(filter);
        fifthOsc.connect(fifthGain);
        fifthGain.connect(filter);
        filter.connect(gain);
        gain.connect(this.masterGain);

        rootOsc.start(now);
        fifthOsc.start(now);

        this.tetherRootOsc = rootOsc;
        this.tetherFifthOsc = fifthOsc;
        this.tetherFilter = filter;
        this.tetherGain = gain;
      }

      // Smooth D4 -> A4 warm musical glide, kept strictly gentle (<= 0.022 gain)
      const rootHz = 293.66 + spin * 146.34 + (reeling ? 44 : 0);
      const targetCutoff = 950 + spin * 850 + (reeling ? 300 : 0);
      const targetGain = Math.min(0.022, 0.011 + spin * 0.007 + (reeling ? 0.004 : 0));

      this.tetherRootOsc.frequency.setTargetAtTime(rootHz, now, 0.05);
      this.tetherFifthOsc.frequency.setTargetAtTime(rootHz * 1.5, now, 0.05);
      this.tetherFilter.frequency.setTargetAtTime(targetCutoff, now, 0.05);
      this.tetherGain.gain.setTargetAtTime(targetGain, now, 0.05);

      // Subtle rhythmic sparkle ticks while actively reeling in
      if (reeling && now - this.lastReelTickTime >= 0.115) {
        this.lastReelTickTime = now;
        const idx = Math.min(SHARD_SCALE_HZ.length - 1, (this.reelTickStep % 6) + Math.floor(spin * 2));
        this.reelTickStep++;
        this.bellTone(SHARD_SCALE_HZ[idx], 0.08, 0.028, { modRatio: 2.0, modIndex: 0.35 });
      }
    } else {
      this.reelTickStep = 0;
      if (this.tetherGain) {
        this.tetherGain.gain.setTargetAtTime(0.0001, now, 0.04);
      }
    }
  }

  public updateRailGrind(active: boolean, speedNorm: number, overclocked: boolean): void {
    if (!this.ctx || !this.masterGain) return;

    const now = this.ctx.currentTime;
    const speed = Math.max(0, Math.min(1, Number.isFinite(speedNorm) ? speedNorm : 0));

    if (active && !this.muted) {
      // Soft airy magnetic wind-whoosh (zero buzzing oscillators)
      if (!this.railAirFilter || !this.railAirGain) {
        const airFilter = this.ctx.createBiquadFilter();
        airFilter.type = 'bandpass';
        airFilter.frequency.value = 1400;
        airFilter.Q.value = 1.1;

        const airGain = this.ctx.createGain();
        airGain.gain.value = 0.0001;

        if (this.noiseBuffer) {
          const src = this.ctx.createBufferSource();
          src.buffer = this.noiseBuffer;
          src.loop = true;
          src.connect(airFilter);
          airFilter.connect(airGain);
          airGain.connect(this.masterGain);
          src.start(now);
        }

        this.railAirFilter = airFilter;
        this.railAirGain = airGain;
      }

      const airHz = 1000 + speed * 1900 + (overclocked ? 900 : 0);
      const airVol = 0.014 + speed * 0.022 + (overclocked ? 0.014 : 0);
      this.railAirFilter.frequency.setTargetAtTime(airHz, now, 0.04);
      this.railAirGain.gain.setTargetAtTime(airVol, now, 0.04);

      // Joyful Sonic/pinball ascending D-major pentatonic sparkle chimes
      const interval = overclocked ? 0.072 : 0.105 - speed * 0.025;
      if (now - this.lastRailChimeTime >= interval) {
        this.lastRailChimeTime = now;
        const speedOffset = Math.floor(speed * 3);
        const idx = Math.min(SHARD_SCALE_HZ.length - 1, (this.railChimeStep % 6) + speedOffset);
        const hz = SHARD_SCALE_HZ[idx];
        this.railChimeStep++;

        this.bellTone(hz, 0.095, overclocked ? 0.052 : 0.04, {
          modRatio: 2.0,
          modIndex: overclocked ? 0.55 : 0.35,
        });
        if (overclocked) {
          const sparkleHz = Math.min(hz * 2, 3520);
          this.tone('sine', sparkleHz, sparkleHz * 1.01, 0.075, 0.026, { delay: 0.01 });
        }
      }
    } else {
      this.railChimeStep = 0;
      if (this.railAirGain) {
        this.railAirGain.gain.setTargetAtTime(0.0001, now, 0.035);
      }
    }
  }

  public playLatch(hubType: HubType): void {
    if (!this.canPlay()) return;

    if (hubType === 'elastic') {
      // Playful rubbery pure-sine BOING!
      this.playElasticBoing();
      return;
    }

    if (hubType === 'capacitor') {
      // Sparkling D-major fifth bell lock
      this.bellTone(587.33, 0.12, 0.1, { modRatio: 2.0, modIndex: 0.5 });
      this.bellTone(880.0, 0.14, 0.085, { delay: 0.015, modRatio: 3.0, modIndex: 0.4 });
      this.noiseBurst(0.028, 0.03, 'highpass', 4200, 6200, 0.9);
      return;
    }

    // Standard crisp magnetic bell-pop
    this.tone('sine', 340, 587.33, 0.055, 0.1);
    this.bellTone(880.0, 0.09, 0.065, { delay: 0.006, modRatio: 2.0, modIndex: 0.35 });
  }

  public playRelease(apex: boolean): void {
    if (!this.canPlay()) return;

    if (apex) {
      // Silky airy whoosh + warm round launch pop + uplifting D-major chord chime
      this.noiseBurst(0.24, 0.12, 'bandpass', 750, 3800, 1.1);
      this.tone('sine', 150, 56, 0.17, 0.21);

      const chord = [587.33, 739.99, 880.0, 1174.66]; // D5, F#5, A5, D6
      chord.forEach((hz, i) => {
        this.bellTone(hz, 0.24, 0.072, {
          delay: i * 0.015,
          modRatio: 2.0,
          modIndex: 0.45,
        });
      });
    } else {
      // Soft breezy release pop
      this.tone('sine', 320, 493.88, 0.08, 0.075);
      this.noiseBurst(0.065, 0.038, 'bandpass', 1100, 2400, 1.0);
    }
  }

  public playReleaseCue(): void {
    if (!this.canPlay()) return;
    // Crisp, gentle harmonic ping signaling the exact tangent release window
    this.bellTone(1046.5, 0.085, 0.055, { modRatio: 2.0, modIndex: 0.25 });
    this.tone('sine', 1318.5, 1396.9, 0.055, 0.025, { delay: 0.012 });
  }

  public playPerkPick(): void {
    if (!this.canPlay()) return;
    const notes = [587.33, 739.99, 880.0, 1174.66]; // D5 -> F#5 -> A5 -> D6
    notes.forEach((hz, i) => {
      this.bellTone(hz, 0.2, 0.075, {
        delay: i * 0.045,
        modRatio: 2.0,
        modIndex: 0.42,
      });
    });
  }

  public playShard(combo: number): void {
    if (!this.canPlay()) return;

    const clampedCombo = Math.max(1, combo);
    const idx = Math.min(clampedCombo - 1, SHARD_SCALE_HZ.length - 1);
    const freq = SHARD_SCALE_HZ[idx];

    // Bright joyful D-major pentatonic crystal/marimba chime
    this.bellTone(freq, 0.16, 0.115, { modRatio: 2.0, modIndex: 0.45 });
    this.tone('triangle', freq, freq * 1.005, 0.09, 0.045);

    if (clampedCombo >= 3) {
      // Soft sparkling octave bell shimmer
      const oct = Math.min(freq * 2, 3520);
      this.bellTone(oct, 0.17, 0.055, { delay: 0.018, modRatio: 2.0, modIndex: 0.25 });
    }

    if (clampedCombo >= 5) {
      // Sweet major-fifth shimmer + airy crystal glitter
      const fifth = Math.min(freq * 1.5, 3520);
      this.tone('sine', fifth, fifth * 1.008, 0.18, 0.045, { delay: 0.032 });
      this.noiseBurst(0.032, 0.028, 'highpass', 5000, 7800, 0.9, 0.01);
    }

    if (clampedCombo >= 8) {
      // Euphoric double-octave prism sparkle pair
      const high = Math.min(freq * 2, 3520);
      this.tone('sine', high - 5, high, 0.22, 0.036, { delay: 0.044 });
      this.tone('sine', high + 5, high + 10, 0.22, 0.036, { delay: 0.048 });
    }
  }

  public playBumper(): void {
    if (!this.canPlay()) return;

    // Classic fun arcade pinball BOING-DING!
    this.tone('sine', 145, 56, 0.14, 0.23);
    this.playPinballBoing();
    this.bellTone(1174.66, 0.22, 0.095, { delay: 0.01, modRatio: 2.0, modIndex: 0.6 });
    this.tone('triangle', 1760.0, 1768.0, 0.14, 0.045, { delay: 0.016 });
  }

  public playWallBounce(hazard: boolean): void {
    if (!this.canPlay()) return;

    if (hazard) {
      // Clean musical shield-drop sweep (warm sine + triangle, zero grating buzz)
      this.tone('triangle', 329.63, 110.0, 0.22, 0.14, {
        filterType: 'lowpass',
        filterStartHz: 950,
        filterEndHz: 240,
        filterQ: 1.0,
      });
      this.tone('sine', 233.08, 78.0, 0.24, 0.16);
      this.noiseBurst(0.12, 0.075, 'bandpass', 900, 320, 1.2);
    } else {
      // Soft rubbery vector wall bounce
      this.tone('sine', 240, 132, 0.068, 0.085);
      this.tone('triangle', 587.33, 440.0, 0.034, 0.038);
    }
  }

  public playPulse(): void {
    if (!this.canPlay()) return;

    // Warm cosmic sonar/EMP ring
    this.tone('sine', 587.33, 196.0, 0.19, 0.12);
    this.tone('triangle', 293.66, 98.0, 0.22, 0.13);
    this.noiseBurst(0.16, 0.075, 'bandpass', 1800, 420, 1.3);
  }

  public playCapacitorBurst(): void {
    if (!this.canPlay()) return;

    // Joyful overcharged plasma bloom
    this.tone('sine', 150, 50, 0.24, 0.23);
    this.tone('triangle', 293.66, 1174.66, 0.22, 0.11, {
      filterType: 'lowpass',
      filterStartHz: 700,
      filterEndHz: 3600,
      filterQ: 1.2,
    });
    const bloom = [587.33, 880.0, 1174.66, 1479.98];
    bloom.forEach((hz, i) => {
      this.bellTone(hz, 0.24, 0.072, { delay: 0.012 + i * 0.016, modRatio: 2.0, modIndex: 0.45 });
    });
    this.noiseBurst(0.2, 0.095, 'bandpass', 1100, 4200, 1.1);
  }

  public playDeath(): void {
    if (!this.canPlay()) return;

    // Musical arcade power-down cascade (warm sine + triangle, zero harsh buzz)
    const notes = [440.0, 349.23, 293.66, 196.0];
    notes.forEach((hz, i) => {
      this.tone('triangle', hz, hz * 0.88, 0.13, 0.11, {
        delay: i * 0.065,
        filterType: 'lowpass',
        filterStartHz: 1100,
        filterEndHz: 320,
        filterQ: 0.9,
      });
    });
    this.tone('sine', 180, 44, 0.38, 0.18);
    this.noiseBurst(0.28, 0.1, 'lowpass', 1600, 180, 0.9);
  }

  public playClear(): void {
    if (!this.canPlay()) return;

    // Joyful D-major arcade victory fanfare
    const run = [587.33, 659.25, 739.99, 880.0, 987.77, 1174.66];
    run.forEach((hz, i) => {
      const delay = i * 0.072;
      const isFinal = i === run.length - 1;
      this.bellTone(hz, isFinal ? 0.5 : 0.2, isFinal ? 0.13 : 0.095, {
        delay,
        modRatio: 2.0,
        modIndex: 0.5,
      });
    });

    // Shimmering D-major triumph chord on the finale
    const finaleDelay = (run.length - 1) * 0.072;
    [739.99, 880.0, 1479.98].forEach((hz) => {
      this.bellTone(hz, 0.46, 0.065, { delay: finaleDelay + 0.015, modRatio: 2.0, modIndex: 0.3 });
    });
    this.noiseBurst(0.22, 0.045, 'highpass', 4400, 7600, 0.9, finaleDelay);
  }

  public playUiClick(): void {
    if (!this.canPlay()) return;

    // Crisp playful UI bubble-blip
    this.tone('sine', 880, 1318.51, 0.028, 0.065);
    this.bellTone(1760.0, 0.035, 0.04, { delay: 0.004, modRatio: 2.0, modIndex: 0.25 });
  }

  public playRailStart(): void {
    if (!this.canPlay()) return;

    // Punchy fun magnetic rail lock-on snap
    this.tone('sine', 175, 440, 0.058, 0.14);
    this.bellTone(880.0, 0.09, 0.09, { modRatio: 2.0, modIndex: 0.45 });
    this.bellTone(1318.51, 0.1, 0.065, { delay: 0.014, modRatio: 2.0, modIndex: 0.35 });
    this.noiseBurst(0.022, 0.045, 'highpass', 3400, 5600, 1.0);
  }

  public playRailLaunch(overclocked: boolean): void {
    if (!this.canPlay()) return;

    // Exhilarating silky air-turbine whoosh + uplifting D-major chord burst
    this.tone('sine', 155, 50, overclocked ? 0.22 : 0.18, overclocked ? 0.25 : 0.2);
    this.tone('triangle', 293.66, overclocked ? 1174.66 : 880.0, overclocked ? 0.26 : 0.2, 0.095, {
      filterType: 'lowpass',
      filterStartHz: 800,
      filterEndHz: overclocked ? 4800 : 3400,
      filterQ: 1.2,
    });
    this.noiseBurst(
      overclocked ? 0.34 : 0.24,
      overclocked ? 0.15 : 0.11,
      'bandpass',
      700,
      overclocked ? 5400 : 3800,
      1.15
    );

    const chord = overclocked
      ? [587.33, 739.99, 880.0, 987.77, 1174.66, 1479.98]
      : [587.33, 739.99, 880.0];
    chord.forEach((hz, i) => {
      const delay = 0.014 + i * 0.014;
      const dur = overclocked ? 0.32 : 0.22;
      this.bellTone(hz, dur, overclocked ? 0.072 : 0.08, {
        delay,
        modRatio: 2.0,
        modIndex: overclocked ? 0.5 : 0.4,
      });
    });

    if (overclocked) {
      this.noiseBurst(0.22, 0.075, 'highpass', 3200, 7400, 0.9, 0.02);
    }
  }

  public playBoostRing(): void {
    if (!this.canPlay()) return;

    // Euphoric sci-fi ring-chime sweep
    this.tone('sine', 440.0, 1318.51, 0.19, 0.11);
    const sparkle = [587.33, 739.99, 880.0, 1174.66];
    sparkle.forEach((hz, i) => {
      this.bellTone(hz, 0.18, 0.072, {
        delay: 0.01 + i * 0.02,
        modRatio: 2.0,
        modIndex: 0.45,
      });
    });
    this.noiseBurst(0.18, 0.08, 'bandpass', 1400, 5200, 1.25);
  }

  public playPrismShatter(sliced: boolean): void {
    if (!this.canPlay()) return;

    // Warm round sub thump + crisp glassy crystalline chime burst
    this.tone('sine', 165, 50, 0.16, sliced ? 0.19 : 0.24);

    const shards = [1174.66, 1479.98, 1760.0, 1975.53, 2349.32];
    shards.forEach((hz, i) => {
      this.bellTone(hz, 0.12 + (i % 2) * 0.05, 0.068 - i * 0.006, {
        delay: i * 0.012,
        modRatio: 3.0,
        modIndex: 0.4,
      });
    });
    this.noiseBurst(0.13, 0.075, 'highpass', 4400, 7800, 1.0);

    if (sliced) {
      // Silky crystalline plasma tether slice shimmer (pure sine + triangle, zero buzz)
      this.tone('sine', 880.0, 2349.32, 0.12, 0.085);
      this.tone('triangle', 1318.51, 2959.96, 0.11, 0.05, { delay: 0.008 });
      this.noiseBurst(0.11, 0.07, 'bandpass', 3000, 7400, 1.6);
    }
  }

  private initMasterBus(ctx: AudioContext): void {
    const masterGain = ctx.createGain();
    masterGain.gain.value = this.muted ? 0 : MASTER_GAIN_LEVEL;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 18;
    compressor.ratio.value = 8;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.14;

    masterGain.connect(compressor);
    compressor.connect(ctx.destination);

    this.masterGain = masterGain;
    this.noiseBuffer = this.createNoiseBuffer(ctx, 1.0);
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

  private canPlay(): boolean {
    return Boolean(this.ctx && this.masterGain && !this.muted);
  }

  private playElasticBoing(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    // Playful rubbery pure-sine + soft-triangle BOING! (zero harsh buzz)
    const osc = this.ctx.createOscillator();
    const body = this.ctx.createOscillator();
    const bodyGain = this.ctx.createGain();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    body.type = 'triangle';
    bodyGain.gain.value = 0.28;

    osc.frequency.setValueAtTime(250, now);
    osc.frequency.exponentialRampToValueAtTime(580, now + 0.045);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.105);
    osc.frequency.exponentialRampToValueAtTime(490, now + 0.155);
    osc.frequency.exponentialRampToValueAtTime(390, now + 0.215);

    body.frequency.setValueAtTime(500, now);
    body.frequency.exponentialRampToValueAtTime(1160, now + 0.045);
    body.frequency.exponentialRampToValueAtTime(640, now + 0.105);
    body.frequency.exponentialRampToValueAtTime(980, now + 0.155);
    body.frequency.exponentialRampToValueAtTime(780, now + 0.215);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.15, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.23);

    osc.connect(gain);
    body.connect(bodyGain);
    bodyGain.connect(gain);
    gain.connect(this.masterGain);

    osc.start(now);
    body.start(now);
    osc.stop(now + 0.25);
    body.stop(now + 0.25);
  }

  private playPinballBoing(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    // Bouncy sine pop-bend for arcade pinball bumpers
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';

    osc.frequency.setValueAtTime(175, now);
    osc.frequency.exponentialRampToValueAtTime(460, now + 0.042);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.105);
    osc.frequency.exponentialRampToValueAtTime(330, now + 0.145);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  public playMagnetPickup(): void {
    this.bellTone(523.25, 0.22, 0.12, { modRatio: 2.0, modIndex: 0.45 });
    this.bellTone(659.25, 0.24, 0.12, { delay: 0.055, modRatio: 2.0, modIndex: 0.5 });
    this.bellTone(783.99, 0.34, 0.14, { delay: 0.11, modRatio: 3.0, modIndex: 0.55 });
  }

  private bellTone(
    freq: number,
    duration: number,
    volume: number,
    opts?: {
      delay?: number;
      modRatio?: number;
      modIndex?: number;
    }
  ): void {
    if (!this.ctx || !this.masterGain || this.muted) return;

    const startTime = this.ctx.currentTime + (opts?.delay ?? 0);
    const safeFreq = Math.max(40, freq);
    const modRatio = opts?.modRatio ?? 2.0;
    const modIndex = opts?.modIndex ?? 0.4;

    // Pure sine-to-sine FM marimba/bell/kalimba chime — silky attack, glassy pure tail
    const carrier = this.ctx.createOscillator();
    const modulator = this.ctx.createOscillator();
    const modGain = this.ctx.createGain();
    const env = this.ctx.createGain();

    carrier.type = 'sine';
    modulator.type = 'sine';
    carrier.frequency.setValueAtTime(safeFreq, startTime);
    modulator.frequency.setValueAtTime(safeFreq * modRatio, startTime);

    const modDepth = safeFreq * modIndex;
    const modDecay = Math.min(0.065, duration * 0.45);
    modGain.gain.setValueAtTime(modDepth, startTime);
    modGain.gain.exponentialRampToValueAtTime(0.01, startTime + modDecay);

    const attack = Math.min(0.005, duration * 0.15);
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(volume, startTime + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    modulator.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(env);
    env.connect(this.masterGain);

    carrier.start(startTime);
    modulator.start(startTime);
    carrier.stop(startTime + duration + 0.025);
    modulator.stop(startTime + duration + 0.025);
  }

  private tone(
    type: 'sine' | 'triangle',
    startHz: number,
    endHz: number,
    duration: number,
    volume: number,
    opts?: {
      delay?: number;
      filterType?: BiquadFilterType;
      filterStartHz?: number;
      filterEndHz?: number;
      filterQ?: number;
    }
  ): void {
    if (!this.ctx || !this.masterGain || this.muted) return;

    const startTime = this.ctx.currentTime + (opts?.delay ?? 0);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, startHz), startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endHz), startTime + duration);

    const attack = Math.min(0.006, duration * 0.2);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    if (opts?.filterType) {
      const filter = this.ctx.createBiquadFilter();
      filter.type = opts.filterType;
      filter.Q.value = opts.filterQ ?? 1.0;
      const fStart = Math.max(40, opts.filterStartHz ?? 1200);
      const fEnd = Math.max(40, opts.filterEndHz ?? fStart);
      filter.frequency.setValueAtTime(fStart, startTime);
      filter.frequency.exponentialRampToValueAtTime(fEnd, startTime + duration);

      osc.connect(filter);
      filter.connect(gain);
    } else {
      osc.connect(gain);
    }

    gain.connect(this.masterGain);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.025);
  }

  private noiseBurst(
    duration: number,
    volume: number,
    filterType: BiquadFilterType,
    startHz: number,
    endHz: number,
    q: number,
    delay = 0
  ): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;

    const startTime = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(40, startHz), startTime);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, endHz), startTime + duration);

    const gain = this.ctx.createGain();
    const attack = Math.min(0.006, duration * 0.2);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    const maxOffset = Math.max(0, this.noiseBuffer.duration - duration - 0.05);
    const offset = maxOffset > 0 ? Math.random() * maxOffset : 0;
    src.start(startTime, offset, duration + 0.02);
  }
}
