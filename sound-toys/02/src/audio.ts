// Sound Toy — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT.
import { BEAT } from './kick';

/**
 * The one audio context everything plays through, made on the first key or tap (browsers allow sound to
 * start only then). Instruments play into `input`, dry, and send to a tempo-synced delay and a reverb:
 * the delay a dotted eighth, its repeats darkening as they fade; the reverb a generated tail of noise, so
 * there's nothing to load. All of it meets in a gentle limiter.
 */
export interface Audio {
  ctx: AudioContext;
  /** Dry. */
  input: GainNode;
  /** Sends. */
  delay: GainNode;
  reverb: GainNode;
}

let made: Audio | null = null;
let master: GainNode | null = null;
/** The volume, 0 to 1 (kept from before there's any sound). */
let level = 0.8;

export const volume = (): number => level;

export function setVolume(v: number): void {
  level = Math.min(1, Math.max(0, v));
  if (master && made) master.gain.setTargetAtTime(level * level, made.ctx.currentTime, 0.02);
}

/** The audio context and its buses, made the first time it's asked for. */
export function audio(): Audio {
  if (made) {
    if (made.ctx.state === 'suspended') void made.ctx.resume();
    return made;
  }
  const ctx = new AudioContext({ latencyHint: 'interactive' });
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.knee.value = 6;
  limiter.ratio.value = 8;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.15;
  master = ctx.createGain();
  master.gain.value = level * level; // (squared: even to the ear)
  master.connect(limiter).connect(ctx.destination);

  const input = ctx.createGain();
  input.connect(master);

  // The delay: a dotted eighth, each repeat through a band of filtering, so they soften as they go.
  const delay = ctx.createGain();
  const line = ctx.createDelay(2);
  line.delayTime.value = 0.75 * BEAT;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.42;
  const dark = ctx.createBiquadFilter();
  dark.type = 'lowpass';
  dark.frequency.value = 3200;
  const thin = ctx.createBiquadFilter();
  thin.type = 'highpass';
  thin.frequency.value = 220;
  delay.connect(line);
  line.connect(dark).connect(thin).connect(feedback).connect(line);
  thin.connect(master);

  // The reverb: about two and a half seconds of stereo noise, dying away.
  const reverb = ctx.createGain();
  const convolver = ctx.createConvolver();
  const seconds = 2.6;
  const length = Math.round(ctx.sampleRate * seconds);
  const ir = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = ir.getChannelData(c);
    for (let i = 0; i < length; i++) {
      const t = i / ctx.sampleRate;
      const onset = Math.min(1, t / 0.01); // a soft start, no click
      data[i] = (Math.random() * 2 - 1) * Math.exp(-t * 2.6) * onset;
    }
  }
  convolver.buffer = ir;
  const air = ctx.createBiquadFilter();
  air.type = 'highpass';
  air.frequency.value = 180;
  const wet = ctx.createGain();
  wet.gain.value = 0.6;
  reverb.connect(air).connect(convolver).connect(wet).connect(master);

  made = { ctx, input, delay, reverb };
  return made;
}

/** The audio clock, in seconds (0 before there's any sound). */
export const audioNow = (): number => made?.ctx.currentTime ?? 0;
