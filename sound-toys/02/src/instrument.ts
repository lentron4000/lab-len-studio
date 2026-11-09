// Sound Toy — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT.
import { Arp, MODES, RATES } from './arp';
import { audio, setVolume, volume } from './audio';
import { PRESETS, Synth, type Preset } from './synth';

/**
 * The instrument: the synth, its arpeggiator and Hold, and everything about how it's played: the sound
 * and its settings, the octave and velocity the computer keys play at. The computer keys, a MIDI
 * controller and the drawer's controls all play it the same way.
 *
 * It sounds only while the tunnel runs: stopped, it falls silent (Hold keeps its notes for the start).
 */

/** Middle C: C3, as Ableton names it. */
export const C3 = 60;
const VELOCITIES = [20, 40, 60, 80, 100, 127];
const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const nameOf = (midi: number): string => `${NAMES[midi % 12]}${Math.floor(midi / 12) - 2}`;

/** A setting a knob can turn: read and written as 0 to 1 across its range. */
export interface Param {
  id: string;
  label: string;
  get: (p: Preset) => number;
  set: (p: Preset, v: number) => void;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** A range that's even in octaves (or any ratio), from `lo` to `hi`. */
const ratio = (lo: number, hi: number) => ({
  to: (x: number) => clamp01(Math.log(x / lo) / Math.log(hi / lo)),
  from: (v: number) => lo * (hi / lo) ** v,
});
const CUTOFF = ratio(40, 16000);
const RES = ratio(0.5, 24);
const DECAY = ratio(0.02, 2.5);

export const PARAMS: Param[] = [
  { id: 'cutoff', label: 'Cutoff', get: (p) => CUTOFF.to(p.cutoff), set: (p, v) => (p.cutoff = CUTOFF.from(v)) },
  { id: 'res', label: 'Resonance', get: (p) => RES.to(p.res), set: (p, v) => (p.res = RES.from(v)) },
  { id: 'env', label: 'Envelope', get: (p) => p.env / 6, set: (p, v) => (p.env = v * 6) },
  {
    id: 'decay',
    label: 'Decay',
    get: (p) => DECAY.to(p.fD),
    set: (p, v) => {
      // The filter's decay, and the amp's with it (as long, at least, for the plucky sounds).
      p.fD = DECAY.from(v);
      p.aD = Math.max(p.aD, p.fD);
    },
  },
  { id: 'glide', label: 'Glide', get: (p) => p.glide / 0.3, set: (p, v) => (p.glide = v * 0.3) },
  { id: 'delay', label: 'Delay', get: (p) => p.delay, set: (p, v) => (p.delay = v) },
  { id: 'reverb', label: 'Reverb', get: (p) => p.reverb, set: (p, v) => (p.reverb = v) },
];

export class Instrument {
  octave = 0;
  private velocityStep = 4;
  presetIndex = 0;
  /** The sound as it is now: the preset, as the knobs have turned it. */
  sound: Preset = { ...PRESETS[0] };
  arpOn = false;
  mode = 0;
  rate = 0;
  hold = false;
  /** Whether the tunnel is running (it sounds only then). */
  private running = false;
  /** The keys down (computer keys, MIDI keys, pointers), in the order pressed, and the note each started. */
  private pressed: { id: string; midi: number }[] = [];
  /** The notes Hold is keeping. */
  private latched: number[] = [];
  sounding: number | null = null;
  private synth: Synth | null = null;
  private arp: Arp | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(
    /** The tunnel's beat grid while it runs, else null. */
    private readonly grid: () => number | null,
  ) {}

  /** Hears every change: notes, sound, settings. */
  listen(fn: () => void): void {
    this.listeners.add(fn);
  }

  private changed(): void {
    for (const fn of this.listeners) fn();
  }

  get velocity(): number {
    return VELOCITIES[this.velocityStep];
  }

  get modeName(): string {
    return MODES[this.mode];
  }

  get rateName(): string {
    return RATES[this.rate].name;
  }

  /** The notes held (or kept by Hold), to light. */
  held(): Set<number> {
    return new Set([...this.pressed.map((p) => p.midi), ...(this.hold ? this.latched : [])]);
  }

  /** The sound, made on first use (a browser lets sound start only on a key or a tap). */
  private ensure(): { synth: Synth; arp: Arp } {
    if (!this.synth || !this.arp) {
      const a = audio();
      const synth = new Synth(a);
      synth.preset = this.sound;
      synth.onSound = (midi) => {
        this.sounding = midi;
        this.changed();
      };
      const arp = new Arp(a.ctx, synth, () => (this.running ? this.notes() : []), () => this.velocity, this.grid);
      arp.mode = MODES[this.mode];
      arp.rate = this.rate;
      if (this.arpOn) arp.start();
      this.synth = synth;
      this.arp = arp;
    }
    return { synth: this.synth, arp: this.arp };
  }

  /** The notes the arp plays: those held, or Hold's. */
  private notes(): number[] {
    return this.hold ? this.latched : [...new Set(this.pressed.map((p) => p.midi))];
  }

  /** The tunnel started or stopped: the sound with it. */
  setRunning(on: boolean): void {
    this.running = on;
    if (!this.synth || !this.arp) return;
    if (on) this.arp.tick();
    else this.synth.release(this.synth.now());
  }

  noteDown(id: string, midi: number, velocity = this.velocity): void {
    if (this.pressed.some((p) => p.id === id)) return;
    const { synth, arp } = this.ensure();
    const fresh = this.pressed.length === 0;
    this.pressed.push({ id, midi });
    if (this.hold) {
      // A new chord (from no keys down) replaces what Hold was keeping; added keys join it.
      if (fresh) this.latched = [midi];
      else if (!this.latched.includes(midi)) this.latched.push(midi);
    }
    if (this.arpOn) arp.tick();
    else if (this.running) synth.play(midi, synth.now(), velocity, !fresh);
    this.changed();
  }

  noteUp(id: string): void {
    const i = this.pressed.findIndex((p) => p.id === id);
    if (i < 0) return;
    this.pressed.splice(i, 1);
    const { synth } = this.ensure();
    if (!this.arpOn && !this.hold && this.running) {
      const last = this.pressed[this.pressed.length - 1];
      // Back to the key still down, legato; or let go.
      if (last) {
        if (last.midi !== this.sounding) synth.play(last.midi, synth.now(), this.velocity, true);
      } else synth.release(synth.now());
    }
    this.changed();
  }

  /** Lets go of every key down (the page lost focus, so their ups won't come). */
  allUp(): void {
    for (const { id } of [...this.pressed]) this.noteUp(id);
  }

  setHold(on: boolean): void {
    if (on === this.hold) return;
    this.hold = on;
    if (on) this.latched = [...new Set(this.pressed.map((p) => p.midi))];
    else {
      this.latched = [];
      if (this.synth && !this.arpOn && !this.pressed.length) this.synth.release(this.synth.now());
    }
    this.changed();
  }

  toggleArp(): void {
    const { synth, arp } = this.ensure();
    this.arpOn = !this.arpOn;
    if (this.arpOn) {
      synth.release(synth.now());
      arp.start();
    } else {
      arp.stop();
      // Back to playing the key still down, if there is one.
      const last = this.hold ? this.latched[this.latched.length - 1] : this.pressed[this.pressed.length - 1]?.midi;
      if (last !== undefined && this.running) synth.play(last, synth.now() + 0.01, this.velocity);
    }
    this.changed();
  }

  stepMode(): void {
    this.mode = (this.mode + 1) % MODES.length;
    if (this.arp) this.arp.mode = MODES[this.mode];
    this.changed();
  }

  stepRate(): void {
    this.rate = (this.rate + 1) % RATES.length;
    if (this.arp) this.arp.rate = this.rate;
    this.changed();
  }

  stepOctave(by: number): void {
    this.octave = Math.max(-3, Math.min(3, this.octave + by));
    this.changed();
  }

  stepVelocity(by: number): void {
    this.velocityStep = Math.max(0, Math.min(VELOCITIES.length - 1, this.velocityStep + by));
    this.changed();
  }

  /** Another sound: the preset as it was made (the knobs' changes to the last one are let go). */
  stepPreset(by: number): void {
    this.presetIndex = (this.presetIndex + by + PRESETS.length) % PRESETS.length;
    this.sound = { ...PRESETS[this.presetIndex] };
    if (this.synth) this.synth.preset = this.sound;
    this.changed();
  }

  param(id: string): number {
    if (id === 'volume') return volume();
    const p = PARAMS.find((q) => q.id === id);
    return p ? clamp01(p.get(this.sound)) : 0;
  }

  setParam(id: string, v: number): void {
    if (id === 'volume') setVolume(v);
    else {
      const p = PARAMS.find((q) => q.id === id);
      if (!p) return;
      p.set(this.sound, clamp01(v));
      if (this.synth) this.synth.preset = this.sound;
    }
    this.changed();
  }
}
