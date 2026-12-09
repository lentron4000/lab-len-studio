// Sound Toy — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT.
import { audio } from './audio';
import { Drums, VOICES, VOICE_NAMES, type Voice } from './engine/drums';
import { Sequencer, STEPS } from './engine/sequencer';
import { BEAT } from './kick';

/**
 * The drums, as the page plays them: the kit and its sequencer (src/engine), the voice being edited, and
 * the step playing, for the keybed to show. The sequencer plays while the tunnel runs, on its beat.
 */
export class DrumMachine {
  /** The voice whose steps show, and that the pads select. */
  voice: Voice = 'kick';
  /** The step playing now (null while stopped). */
  step: number | null = null;
  readonly drums: Drums;
  readonly sequencer: Sequencer;
  private readonly ctx: AudioContext;
  private readonly listeners = new Set<() => void>();
  /** Hears each hit, and when (on the audio clock). */
  onHit: (voice: Voice, t: number) => void = () => {};

  constructor(grid: () => number | null) {
    const a = audio();
    this.ctx = a.ctx;
    this.drums = new Drums(a.ctx, { dry: a.input, delay: a.delay, reverb: a.reverb });
    this.sequencer = new Sequencer(
      a.ctx,
      (v, t) => this.hit(v, t),
      grid,
      () => BEAT / 4,
    );
    this.sequencer.onStep = (step, t) => {
      window.setTimeout(() => {
        this.step = step;
        this.changed();
      }, Math.max(0, (t - this.ctx.currentTime) * 1000));
    };
  }

  listen(fn: () => void): void {
    this.listeners.add(fn);
  }

  private changed(): void {
    for (const fn of this.listeners) fn();
  }

  get voiceName(): string {
    return VOICE_NAMES[this.voice];
  }

  /** The steps of the voice showing. */
  steps(): readonly boolean[] {
    return this.sequencer.pattern[this.voice];
  }

  /** Whether any voice plays on step `i` (for a faint mark). */
  busy(i: number): boolean {
    return VOICES.some((v) => this.sequencer.pattern[v][i]);
  }

  toggleStep(i: number): void {
    if (i < 0 || i >= STEPS) return;
    this.sequencer.toggle(this.voice, i);
    this.changed();
  }

  /** Sets step `i` of the chosen voice on or off (for painting along the row). */
  setStep(i: number, on: boolean): void {
    if (i < 0 || i >= STEPS || this.steps()[i] === on) return;
    this.sequencer.set(this.voice, i, on);
    this.changed();
  }

  clear(): void {
    this.sequencer.clear(this.voice);
    this.changed();
  }

  select(voice: Voice): void {
    this.voice = voice;
    this.changed();
  }

  stepVoice(by: number): void {
    const i = VOICES.indexOf(this.voice);
    this.select(VOICES[(i + by + VOICES.length) % VOICES.length]);
  }

  /** A pad: the voice now, selected. */
  pad(voice: Voice, velocity = 1): void {
    audio(); // (wakes the sound)
    this.select(voice);
    this.hit(voice, this.ctx.currentTime + 0.005, velocity);
  }

  private hit(voice: Voice, t: number, velocity = 1): void {
    this.drums.play(voice, t, velocity);
    this.onHit(voice, t);
  }

  /** Stopped: no step playing. */
  setRunning(on: boolean): void {
    if (!on) {
      this.step = null;
      this.changed();
    }
  }
}
