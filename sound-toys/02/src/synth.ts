// Sound Toy — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT.
import type { Audio } from './audio';

/**
 * A monosynth: two oscillators and a sub an octave down, through a resonant 24 dB low-pass filter with
 * its own envelope, into an amp envelope. One note at a time, the last played. Played legato (a new key
 * down while another is held) it doesn't start the envelopes again, and glides to the new pitch if the
 * preset has glide: the slide of an acid line.
 *
 * Everything is scheduled on the audio clock, so the arpeggiator can play it ahead of time, in time.
 */

export interface Preset {
  name: string;
  wave1: OscillatorType;
  wave2: OscillatorType;
  /** The second oscillator's level (0 to 1) and how far it's tuned up, in cents. */
  mix2: number;
  detune: number;
  /** The sub oscillator's level, an octave down. */
  sub: number;
  subWave: OscillatorType;
  /** The filter: its cutoff (Hz), resonance (Q), and how far its envelope opens it, in octaves. */
  cutoff: number;
  res: number;
  env: number;
  /** The filter envelope: attack, decay and release in seconds, sustain as a share of `env`. */
  fA: number;
  fD: number;
  fS: number;
  fR: number;
  /** The amp envelope. */
  aA: number;
  aD: number;
  aS: number;
  aR: number;
  /** Glide time between legato notes, in seconds (0 for none). */
  glide: number;
  /** How much goes to the delay and the reverb. */
  delay: number;
  reverb: number;
  /** Overall level. */
  level: number;
}

/** The waveforms the oscillators can take, chosen on the right: every sound plays on the one chosen. */
export const WAVES: { type: OscillatorType; name: string }[] = [
  { type: 'sine', name: 'Sine' },
  { type: 'square', name: 'Square' },
  { type: 'sawtooth', name: 'Saw' },
];

export const PRESETS: Preset[] = [
  {
    name: 'Acid',
    wave1: 'sawtooth',
    wave2: 'square',
    mix2: 0,
    detune: 0,
    sub: 0.15,
    subWave: 'square',
    cutoff: 260,
    res: 13,
    env: 4.2,
    fA: 0.002,
    fD: 0.2,
    fS: 0,
    fR: 0.08,
    aA: 0.002,
    aD: 0.4,
    aS: 0.75,
    aR: 0.06,
    glide: 0.07,
    delay: 0.28,
    reverb: 0.08,
    level: 0.55,
  },
  {
    name: 'Sub bass',
    wave1: 'square',
    wave2: 'sawtooth',
    mix2: 0.25,
    detune: 5,
    sub: 0.9,
    subWave: 'sine',
    cutoff: 420,
    res: 1.5,
    env: 1.6,
    fA: 0.003,
    fD: 0.22,
    fS: 0.2,
    fR: 0.1,
    aA: 0.004,
    aD: 0.3,
    aS: 1,
    aR: 0.1,
    glide: 0.04,
    delay: 0.05,
    reverb: 0.04,
    level: 0.6,
  },
  {
    name: 'Lead',
    wave1: 'sawtooth',
    wave2: 'sawtooth',
    mix2: 0.85,
    detune: 11,
    sub: 0.2,
    subWave: 'square',
    cutoff: 1100,
    res: 3,
    env: 2.2,
    fA: 0.01,
    fD: 0.45,
    fS: 0.35,
    fR: 0.3,
    aA: 0.01,
    aD: 0.5,
    aS: 0.9,
    aR: 0.25,
    glide: 0.09,
    delay: 0.35,
    reverb: 0.25,
    level: 0.42,
  },
  {
    name: 'Pluck',
    wave1: 'square',
    wave2: 'sawtooth',
    mix2: 0.6,
    detune: 7,
    sub: 0.1,
    subWave: 'sine',
    cutoff: 480,
    res: 6,
    env: 4.5,
    fA: 0.001,
    fD: 0.13,
    fS: 0,
    fR: 0.15,
    aA: 0.001,
    aD: 0.28,
    aS: 0,
    aR: 0.2,
    glide: 0,
    delay: 0.42,
    reverb: 0.32,
    level: 0.5,
  },
  {
    name: 'Drift',
    wave1: 'sawtooth',
    wave2: 'sawtooth',
    mix2: 1,
    detune: 17,
    sub: 0.25,
    subWave: 'sine',
    cutoff: 650,
    res: 2,
    env: 1.6,
    fA: 0.5,
    fD: 1.2,
    fS: 0.55,
    fR: 0.9,
    aA: 0.35,
    aD: 1,
    aS: 0.9,
    aR: 0.9,
    glide: 0.16,
    delay: 0.3,
    reverb: 0.6,
    level: 0.4,
  },
];

/** A MIDI note's frequency (69 is the A above middle C, 440 Hz). */
export const frequency = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

/** Stops a parameter's scheduled changes from time `t`, holding the value it has then. */
function hold(p: AudioParam, t: number): void {
  if (typeof p.cancelAndHoldAtTime === 'function') p.cancelAndHoldAtTime(t);
  else {
    p.cancelScheduledValues(t);
    p.setValueAtTime(p.value, t);
  }
}

export class Synth {
  private readonly ctx: AudioContext;
  private readonly oscs: { osc: OscillatorNode; ratio: number }[];
  private readonly osc1: OscillatorNode;
  private readonly osc2: OscillatorNode;
  private readonly sub: OscillatorNode;
  private readonly level2: GainNode;
  private readonly subLevel: GainNode;
  private readonly filters: BiquadFilterNode[];
  /** The filter envelope, in cents, added to both filters' cutoff. */
  private readonly sweep: ConstantSourceNode;
  private readonly amp: GainNode;
  private readonly delaySend: GainNode;
  private readonly reverbSend: GainNode;
  private p: Preset = PRESETS[0];
  /** Hears which note is sounding, as it sounds (null when it's let go). */
  onSound: (midi: number | null) => void = () => {};

  constructor(a: Audio) {
    const { ctx } = a;
    this.ctx = ctx;
    const mix = ctx.createGain();
    mix.gain.value = 0.5;
    this.osc1 = ctx.createOscillator();
    this.osc2 = ctx.createOscillator();
    this.sub = ctx.createOscillator();
    this.level2 = ctx.createGain();
    this.subLevel = ctx.createGain();
    this.osc1.connect(mix);
    this.osc2.connect(this.level2).connect(mix);
    this.sub.connect(this.subLevel).connect(mix);
    this.oscs = [
      { osc: this.osc1, ratio: 1 },
      { osc: this.osc2, ratio: 1 },
      { osc: this.sub, ratio: 0.5 },
    ];

    // Two low-passes in a row (24 dB an octave), the resonance on the first.
    this.filters = [ctx.createBiquadFilter(), ctx.createBiquadFilter()];
    for (const f of this.filters) f.type = 'lowpass';
    this.filters[1].Q.value = 0.5;
    this.sweep = ctx.createConstantSource();
    this.sweep.offset.value = 0;
    for (const f of this.filters) this.sweep.connect(f.detune);

    this.amp = ctx.createGain();
    this.amp.gain.value = 0;
    mix.connect(this.filters[0]).connect(this.filters[1]).connect(this.amp);
    this.amp.connect(a.input);
    this.delaySend = ctx.createGain();
    this.reverbSend = ctx.createGain();
    this.amp.connect(this.delaySend).connect(a.delay);
    this.amp.connect(this.reverbSend).connect(a.reverb);

    for (const { osc } of this.oscs) {
      osc.frequency.value = frequency(48);
      osc.start();
    }
    this.sweep.start();
    this.preset = PRESETS[0];
  }

  /** The audio clock. */
  now(): number {
    return this.ctx.currentTime;
  }

  get preset(): Preset {
    return this.p;
  }

  /** Changes the sound (smoothly, so a change mid-note doesn't click). */
  set preset(p: Preset) {
    this.p = p;
    const t = this.ctx.currentTime;
    const glide = (param: AudioParam, v: number) => param.setTargetAtTime(v, t, 0.03);
    this.osc1.type = p.wave1;
    this.osc2.type = p.wave2;
    this.sub.type = p.subWave;
    glide(this.osc2.detune, p.detune);
    glide(this.level2.gain, p.mix2);
    glide(this.subLevel.gain, p.sub);
    for (const f of this.filters) glide(f.frequency, p.cutoff);
    glide(this.filters[0].Q, p.res);
    glide(this.delaySend.gain, p.delay);
    // (Gentle low down, a wash by the top: 10 is drenched.)
    glide(this.reverbSend.gain, 2.2 * p.reverb ** 1.6);
  }

  /**
   * Plays `midi` at time `t`, `velocity` 1 to 127 (louder, and the filter opens further). Legato, it
   * carries on from the note sounding: no new attack, and a glide to the new pitch if the preset has one.
   */
  play(midi: number, t: number, velocity: number, legato = false): void {
    const { p } = this;
    const f = frequency(midi);
    for (const { osc, ratio } of this.oscs) {
      hold(osc.frequency, t);
      if (legato && p.glide > 0) osc.frequency.setTargetAtTime(f * ratio, t, p.glide / 3);
      else osc.frequency.setValueAtTime(f * ratio, t);
    }
    if (!legato) {
      const v = velocity / 127;
      const peak = p.level * (0.35 + 0.65 * v);
      hold(this.amp.gain, t);
      this.amp.gain.linearRampToValueAtTime(peak, t + p.aA);
      this.amp.gain.setTargetAtTime(peak * p.aS, t + p.aA, p.aD / 3);
      const open = p.env * 1200 * (0.5 + 0.5 * v);
      const sweep = this.sweep.offset;
      hold(sweep, t);
      sweep.linearRampToValueAtTime(open, t + p.fA);
      sweep.setTargetAtTime(open * p.fS, t + p.fA, p.fD / 3);
    }
    this.at(t, () => this.onSound(midi));
  }

  /** Lets the note go at time `t`. */
  release(t: number): void {
    const { p } = this;
    hold(this.amp.gain, t);
    this.amp.gain.setTargetAtTime(0, t, p.aR / 3);
    hold(this.sweep.offset, t);
    this.sweep.offset.setTargetAtTime(0, t, p.fR / 3);
    this.at(t, () => this.onSound(null));
  }

  /** Runs `fn` when the audio clock reaches `t` (about: on the next tick of the page's clock after). */
  private at(t: number, fn: () => void): void {
    const ms = (t - this.ctx.currentTime) * 1000;
    if (ms <= 4) fn();
    else window.setTimeout(fn, ms);
  }
}
