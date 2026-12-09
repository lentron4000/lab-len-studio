// Sound Toy — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT.
import { Arp, MODES, RATES, START_RATE } from './arp';
import { audio, setVolume, volume } from './audio';
import { PRESETS, Synth, WAVES, type Preset } from './synth';

/**
 * The instrument: the synth, its arpeggiator and Hold, and everything about how it's played: the sound
 * and its settings, the octave and velocity the computer keys play at. The computer keys, a MIDI
 * controller and the drawer's controls all play it the same way.
 *
 * The keys play whenever they're pressed, and so does the arp, on its own time while the tunnel's stopped.
 * The arp with Hold is a start: it starts the tunnel, and plays on its beat. Stopped, Hold's notes wait.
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
/**
 * How long the notes ring (← and →), 0 to 1 (0 to 10 on screen): at the middle, the sound's decay and release
 * as it was made; down to a quarter as long at 0, up to four times at 1. The filter's decay and release
 * stretch with the amp's, so a pluck stays a pluck, only shorter or longer.
 */
const LENGTH_RANGE = 4;
const lengthFactor = (length: number) => LENGTH_RANGE ** ((length - 0.5) * 2);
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
  /** The waveform every sound plays on (WAVES): sine to begin with. */
  waveIndex = 0;
  /** Drum mode: the keys play the drums, and edit their sequencer, rather than the synth. */
  drumMode = false;
  /** The sound as it is now: the preset, as the knobs have turned it, on the waveform chosen. */
  sound: Preset = this.onWave({ ...PRESETS[0], delay: 0, reverb: 0 });
  arpOn = true;
  mode = 0;
  rate = START_RATE;
  hold = false;
  /** Whether the tunnel is running (Hold's notes play only then). */
  private running = false;
  /** The keys down (computer keys, MIDI keys, pointers), in the order pressed, and the note each started. */
  private pressed: { id: string; midi: number; shifts?: boolean }[] = [];
  /** The notes Hold is keeping. */
  private latched: number[] = [];
  /**
   * Transpose: while it's on, a key moves the arp's pattern (its first note, the root) to start there,
   * rather than joining it. `root` is where the pattern started, `offset` how far it's been moved.
   */
  transpose = false;
  root: number | null = null;
  private offset = 0;
  sounding: number | null = null;
  private synth: Synth | null = null;
  private arp: Arp | null = null;
  private readonly listeners = new Set<() => void>();
  /** Hears each note as it's played (a key, or the arp), and when, on the audio clock. */
  onNote: (midi: number, t: number, velocity: number) => void = () => {};
  /** Asked to start the tunnel: a note played with the arp on, while it's stopped. */
  onStart: () => void = () => {};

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
    return new Set([...this.pressed.map((p) => p.midi), ...(this.hold ? this.notes() : [])]);
  }

  /** The sound: made as the page loads (to be ready for the first key), and woken on each use. */
  ensure(): { synth: Synth; arp: Arp } {
    const a = audio(); // (and wakes it, on the first key)
    if (!this.synth || !this.arp) {
      const synth = new Synth(a);
      synth.preset = this.sound;
      synth.onSound = (midi) => {
        this.sounding = midi;
        this.changed();
      };
      // Running, it plays the keys down or Hold's; stopped, only the keys down (Hold's wait for the start).
      const arp = new Arp(
        a.ctx,
        synth,
        () => (this.running ? this.notes() : this.hold ? [] : this.notes()),
        () => this.velocity,
        this.grid,
      );
      arp.onNote = (midi, t, v) => this.onNote(midi, t, v);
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
    return this.pattern().map((n) => n + this.offset);
  }

  /** The pattern, as played (before Transpose moves it). */
  private pattern(): number[] {
    return this.hold ? this.latched : [...new Set(this.pressed.filter((p) => !p.shifts).map((p) => p.midi))];
  }

  /** The tunnel started or stopped: the sound with it. */
  setRunning(on: boolean): void {
    this.running = on;
    if (!this.synth || !this.arp) return;
    if (on) this.arp.tick();
    else if (this.arpOn) this.synth.release(this.synth.now());
  }

  noteDown(id: string, midi: number, velocity = this.velocity): void {
    if (this.pressed.some((p) => p.id === id)) return;
    const { synth, arp } = this.ensure();
    // Transpose: the key moves the pattern there (its root to this note) and stays out of it.
    if (this.transpose && this.arpOn && this.root !== null && this.pattern().length) {
      this.pressed.push({ id, midi, shifts: true });
      this.offset = midi - this.root;
      this.changed();
      return;
    }
    const fresh = this.pressed.length === 0;
    this.pressed.push({ id, midi });
    if (this.hold) {
      // A new chord (from no keys down) replaces what Hold was keeping; added keys join it.
      if (fresh) {
        this.latched = [midi];
        this.offset = 0;
        if (this.transpose) this.root = midi;
      }
      else if (!this.latched.includes(midi)) this.latched.push(midi);
    }
    // (Transpose on with nothing to move yet: this note is where the pattern starts.)
    if (this.transpose && this.root === null) this.root = midi;
    if (this.arpOn) {
      // The arp with Hold: a note starts it all.
      if (this.hold && !this.running) this.onStart();
      arp.tick();
    } else {
      const t = synth.now();
      synth.play(midi, t, velocity, !fresh);
      this.onNote(midi, t, velocity);
    }
    this.changed();
  }

  noteUp(id: string): void {
    const i = this.pressed.findIndex((p) => p.id === id);
    if (i < 0) return;
    this.pressed.splice(i, 1);
    const { synth } = this.ensure();
    if (!this.arpOn && !this.hold) {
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
    if (on) {
      this.latched = [...new Set(this.pressed.map((p) => p.midi))];
      // Hold, with the arp playing keys down: that's a start too.
      if (this.arpOn && this.latched.length && !this.running) this.onStart();
    }
    else {
      this.latched = [];
      if (this.synth && !this.arpOn && !this.pressed.length) this.synth.release(this.synth.now());
    }
    this.changed();
  }

  setTranspose(on: boolean): void {
    this.transpose = on;
    this.offset = 0;
    this.root = on ? (this.pattern()[0] ?? null) : null;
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
      if (last !== undefined) synth.play(last, synth.now() + 0.01, this.velocity);
    }
    this.changed();
  }

  stepMode(): void {
    this.mode = (this.mode + 1) % MODES.length;
    if (this.arp) this.arp.mode = MODES[this.mode];
    this.changed();
  }

  stepRate(): void {
    this.setRate((this.rate + 1) % RATES.length);
  }

  /** The arp's time division, by its place in RATES. */
  setRate(i: number): void {
    this.rate = i;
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

  /** Another sound: the preset as it was made (the knobs' changes to the last one are let go, but for the delay and reverb). */
  stepPreset(by: number): void {
    this.setPreset(this.presetIndex + by);
  }

  setPreset(index: number): void {
    this.presetIndex = (index + PRESETS.length) % PRESETS.length;
    // (The delay and reverb stay as they're set: they're the room, not the sound; and so does the length.)
    this.sound = this.onWave({ ...PRESETS[this.presetIndex], delay: this.sound.delay, reverb: this.sound.reverb });
    this.lengthen(this.sound);
    if (this.synth) this.synth.preset = this.sound;
    this.changed();
  }

  /** The waveform: every sound's oscillators take it (the sub keeps its own). */
  setWave(index: number): void {
    this.waveIndex = ((index % WAVES.length) + WAVES.length) % WAVES.length;
    this.sound = this.onWave(this.sound);
    if (this.synth) this.synth.preset = this.sound;
    this.changed();
  }

  get waveName(): string {
    return WAVES[this.waveIndex].name;
  }

  /** How long the notes ring: 0 to 1, the middle as the sound was made. */
  length = 0.5;

  /** The decay and release, from the sound as it was made, stretched to the length. */
  private lengthen(p: Preset): void {
    const made = PRESETS[this.presetIndex];
    const f = lengthFactor(this.length);
    p.aD = made.aD * f;
    p.aR = made.aR * f;
    p.fD = made.fD * f;
    p.fR = made.fR * f;
  }

  /** A sound on the waveform chosen. */
  private onWave(p: Preset): Preset {
    const type = WAVES[this.waveIndex ?? 0].type;
    return { ...p, wave1: type, wave2: type };
  }

  setDrumMode(on: boolean): void {
    if (on === this.drumMode) return;
    this.allUp();
    this.drumMode = on;
    this.changed();
  }

  param(id: string): number {
    if (id === 'volume') return volume();
    if (id === 'length') return this.length;
    const p = PARAMS.find((q) => q.id === id);
    return p ? clamp01(p.get(this.sound)) : 0;
  }

  setParam(id: string, v: number): void {
    if (id === 'volume') setVolume(v);
    else if (id === 'length') {
      this.length = clamp01(v);
      this.lengthen(this.sound);
      if (this.synth) this.synth.preset = this.sound;
    } else {
      const p = PARAMS.find((q) => q.id === id);
      if (!p) return;
      p.set(this.sound, clamp01(v));
      if (this.synth) this.synth.preset = this.sound;
    }
    this.changed();
  }
}
