// Sound Toy — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT.
import { audio, audioNow } from './audio';

/** The tempo everything keeps: the kicks, the rings, the morphs and the turns. */
export const BPM = 80;
export const BEAT = 60 / BPM;
/** The delay's repeat time: a dotted eighth. */
export const ECHO_TIME = 0.75 * BEAT;
/** How far ahead notes and kicks are scheduled on the audio clock, and how often the schedulers look. */
export const AHEAD = 0.12;
export const TICK_MS = 25;

/** The next beat times due in the window [from, until), beats falling on start + n·beat. */
export function beatsBetween(start: number, beat: number, from: number, until: number): number[] {
  const out: number[] = [];
  let n = Math.max(0, Math.ceil((from - start) / beat - 1e-9));
  for (let t = start + n * beat; t < until; t = start + ++n * beat) out.push(t);
  return out;
}

/** One kick at `when`: a sine falling from 150 Hz to 45 Hz, with a short click on top. */
function playKick(ctx: AudioContext, out: AudioNode, when: number): void {
  const body = ctx.createOscillator();
  const bodyGain = ctx.createGain();
  body.frequency.setValueAtTime(150, when);
  body.frequency.exponentialRampToValueAtTime(45, when + 0.12);
  bodyGain.gain.setValueAtTime(0.0001, when);
  bodyGain.gain.exponentialRampToValueAtTime(1, when + 0.004);
  bodyGain.gain.exponentialRampToValueAtTime(0.0001, when + 0.45);
  body.connect(bodyGain).connect(out);
  body.start(when);
  body.stop(when + 0.5);

  const click = ctx.createOscillator();
  const clickGain = ctx.createGain();
  click.type = 'triangle';
  click.frequency.setValueAtTime(1200, when);
  click.frequency.exponentialRampToValueAtTime(200, when + 0.02);
  clickGain.gain.setValueAtTime(0.25, when);
  clickGain.gain.exponentialRampToValueAtTime(0.0001, when + 0.025);
  click.connect(clickGain).connect(out);
  click.start(when);
  click.stop(when + 0.03);
}

/**
 * A kick at BPM, toggled on and off. Kicks are scheduled ahead on the audio clock (so they keep time
 * however busy the page is), and `onKick` hears each one's time on that clock, for the picture to meet.
 */
export class Kick {
  private ctx: AudioContext | null = null;
  private timer = 0;
  private start = 0;
  private scheduledUntil = 0;
  running = false;
  /** When the first kick landed, on the audio clock (0 before then). */
  origin = 0;
  /** Whether the kick is heard (Shift+K); off, the beat still drives the rings, silently. */
  sound = false;
  /** The level of the kick's own channel. */
  private out: GainNode | null = null;

  constructor(private readonly onKick: (when: number) => void) {}

  /** The audio clock, in seconds (0 before there's any sound). */
  now(): number {
    return audioNow();
  }

  /** The beat grid while it's running (beats fall on this plus whole beats), else null. */
  grid(): number | null {
    return this.running ? this.start : null;
  }

  toggle(): void {
    if (this.running) this.stop();
    else this.begin();
  }

  private begin(): void {
    const { ctx, input } = audio();
    if (!this.out) {
      this.out = ctx.createGain();
      this.out.gain.value = 0.9;
      this.out.connect(input);
    }
    this.ctx = ctx;
    this.running = true;
    // The first kick lands right away (just ahead, so it isn't clipped).
    this.start = this.ctx.currentTime + 0.03;
    if (!this.origin) this.origin = this.start;
    this.scheduledUntil = this.start;
    this.schedule();
    this.timer = window.setInterval(() => this.schedule(), TICK_MS);
  }

  private stop(): void {
    this.running = false;
    window.clearInterval(this.timer);
  }

  private schedule(): void {
    const { ctx, out } = this;
    if (!ctx || !out || !this.running) return;
    const until = ctx.currentTime + AHEAD;
    for (const when of beatsBetween(this.start, BEAT, this.scheduledUntil, until)) {
      if (this.sound) playKick(ctx, out, when);
      this.onKick(when);
    }
    this.scheduledUntil = Math.max(this.scheduledUntil, until);
  }
}
