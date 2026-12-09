// Sound Toy — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT.
import { AHEAD, BEAT, TICK_MS, beatsBetween } from './kick';
import type { Synth } from './synth';

/**
 * The arpeggiator: plays the notes held (or held by Hold) one after another on a beat grid, scheduled
 * ahead on the audio clock. While the tunnel runs it keeps the tunnel's grid, so the notes land with the
 * rings; otherwise it keeps its own, from the first note.
 */

/** The patterns: first, the order the keys went down in (as Ableton's Play Order); then by pitch. */
export const MODES = ['order', 'up', 'down', 'up-down', 'random'] as const;
export type Mode = (typeof MODES)[number];

/** Rates, slowest first: how many notes a beat, and what to call it. */
export const RATES = [
  { perBeat: 1, name: '1/4' },
  { perBeat: 2, name: '1/8' },
  { perBeat: 3, name: '1/8T' },
  { perBeat: 4, name: '1/16' },
] as const;
/** The rate it starts on: eighths. */
export const START_RATE = 1;

/** How much of each step a note lasts. */
const GATE = 0.5;

/** The note the arp plays at step `i` of the pattern, from `notes` (in the order the keys went down). */
export function arpNote(notes: readonly number[], mode: Mode, i: number, random: () => number = Math.random): number {
  if (mode === 'order') return notes[i % notes.length];
  const s = [...notes].sort((a, b) => a - b);
  const n = s.length;
  if (mode === 'down') return s[n - 1 - (i % n)];
  if (mode === 'random') return s[Math.floor(random() * n)];
  if (mode === 'up-down') {
    if (n < 2) return s[0];
    const period = 2 * n - 2; // up then down, without playing the top and bottom twice
    const k = i % period;
    return s[k < n ? k : period - k];
  }
  return s[i % n];
}

export class Arp {
  on = false;
  mode: Mode = 'order';
  rate = START_RATE;
  private timer = 0;
  /** Scheduled up to here (0 while idle). */
  private until = 0;
  /** Its own grid, when the tunnel isn't keeping one. */
  private anchor = 0;
  private step = 0;
  /** Hears each note it plays, and when (on the audio clock). */
  onNote: (midi: number, t: number, velocity: number) => void = () => {};

  constructor(
    private readonly ctx: AudioContext,
    private readonly synth: Synth,
    /** The notes to play, now. */
    private readonly notes: () => readonly number[],
    private readonly velocity: () => number,
    /** The tunnel's beat grid while it runs, else null. */
    private readonly grid: () => number | null,
  ) {}

  start(): void {
    this.on = true;
    this.until = 0;
    window.clearInterval(this.timer);
    this.timer = window.setInterval(() => this.tick(), TICK_MS);
    this.tick();
  }

  stop(): void {
    this.on = false;
    window.clearInterval(this.timer);
    this.synth.release(this.ctx.currentTime);
  }

  /** Picks up the notes at once (a key down), rather than at the next look. */
  tick(): void {
    if (!this.on) return;
    const notes = this.notes();
    const now = this.ctx.currentTime;
    if (!notes.length) {
      this.until = 0; // idle: the next note starts it afresh
      return;
    }
    const length = BEAT / RATES[this.rate].perBeat;
    if (!this.until) {
      this.until = now;
      this.anchor = now + 0.01;
      this.step = 0;
    }
    const origin = this.grid() ?? this.anchor;
    const until = now + AHEAD;
    for (const t of beatsBetween(origin, length, this.until, until)) {
      const midi = arpNote(notes, this.mode, this.step++);
      this.synth.play(midi, t, this.velocity());
      this.onNote(midi, t, this.velocity());
      this.synth.release(t + length * GATE);
    }
    this.until = Math.max(this.until, until);
  }
}
