// Sound Toy — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT.
import { VOICES, type Voice } from './drums';

/**
 * A step sequencer: a bar of sixteen steps for each voice, each on or off, played on a grid of
 * sixteenths, scheduled ahead on the audio clock. It plays while there's a grid (the transport running)
 * and rests while there isn't.
 *
 * Part of the audio engine: it knows nothing of the page; it plays through `hit`, and says each step as
 * it's scheduled.
 */

export const STEPS = 16;

export type Pattern = Record<Voice, boolean[]>;

export const emptyPattern = (): Pattern =>
  Object.fromEntries(VOICES.map((v) => [v, Array<boolean>(STEPS).fill(false)])) as Pattern;

/** The step a time falls on, on a grid of `length`-long steps from `origin`. */
export const stepAt = (t: number, origin: number, length: number): number =>
  ((Math.round((t - origin) / length) % STEPS) + STEPS) % STEPS;

/** The step times due in [from, until), on a grid of `length`-long steps from `origin`. */
export function stepsBetween(origin: number, length: number, from: number, until: number): number[] {
  const out: number[] = [];
  let n = Math.max(0, Math.ceil((from - origin) / length - 1e-9));
  for (let t = origin + n * length; t < until; t = origin + ++n * length) out.push(t);
  return out;
}

export class Sequencer {
  pattern: Pattern = emptyPattern();
  private timer = 0;
  /** Scheduled up to here (0 while resting). */
  private until = 0;
  /** Hears each step as it's scheduled, and when. */
  onStep: (step: number, t: number) => void = () => {};

  constructor(
    private readonly ctx: AudioContext,
    /** Plays a hit. */
    private readonly hit: (voice: Voice, t: number) => void,
    /** The grid: where step 0 falls while the transport runs, else null. */
    private readonly grid: () => number | null,
    /** A step's length, in seconds. */
    private readonly length: () => number,
    /** How far ahead it schedules, and how often it looks, in seconds. */
    private readonly ahead = 0.12,
    tick = 0.025,
  ) {
    this.timer = globalThis.setInterval(() => this.tick(), tick * 1000) as unknown as number;
  }

  toggle(voice: Voice, step: number): void {
    this.pattern[voice][step] = !this.pattern[voice][step];
  }

  /** Sets a step on or off. */
  set(voice: Voice, step: number, on: boolean): void {
    this.pattern[voice][step] = on;
  }

  clear(voice?: Voice): void {
    if (voice) this.pattern[voice].fill(false);
    else this.pattern = emptyPattern();
  }

  dispose(): void {
    globalThis.clearInterval(this.timer);
  }

  tick(): void {
    const origin = this.grid();
    if (origin === null) {
      this.until = 0;
      return;
    }
    const now = this.ctx.currentTime;
    const length = this.length();
    if (!this.until) this.until = Math.max(origin, now);
    const until = now + this.ahead;
    for (const t of stepsBetween(origin, length, this.until, until)) {
      const step = stepAt(t, origin, length);
      for (const v of VOICES) if (this.pattern[v][step]) this.hit(v, t);
      this.onStep(step, t);
    }
    this.until = Math.max(this.until, until);
  }
}
