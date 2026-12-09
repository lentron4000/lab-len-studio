// Sound Toy — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT.
import { ECHO_TIME } from './kick';

/**
 * The one audio context everything plays through. It's made as the page loads, waiting (browsers let
 * sound start only on a key or a tap), so the first key only has to wake it rather than build it all. Instruments play into `input`, dry, and send to a tempo-synced delay and a reverb:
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

/** How much of each of the delay's repeats comes back for the next. */
export const FEEDBACK = 0.42;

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
  line.delayTime.value = ECHO_TIME;
  const feedback = ctx.createGain();
  feedback.gain.value = FEEDBACK;
  const dark = ctx.createBiquadFilter();
  dark.type = 'lowpass';
  dark.frequency.value = 3200;
  const thin = ctx.createBiquadFilter();
  thin.type = 'highpass';
  thin.frequency.value = 220;
  delay.connect(line);
  line.connect(dark).connect(thin).connect(feedback).connect(line);
  thin.connect(master);

  // The reverb: a long, soft hall. Seven seconds of stereo noise dying away, a moment after the note
  // (a short pre-delay) and swelling in rather than striking, each side its own, and growing darker as it
  // fades, the way air takes the top off a big room's tail.
  const reverb = ctx.createGain();
  const convolver = ctx.createConvolver();
  convolver.buffer = hall(ctx); // (a few hundredths of a second, as the page loads)
  const air = ctx.createBiquadFilter();
  air.type = 'highpass';
  air.frequency.value = 200;
  const soft = ctx.createBiquadFilter();
  soft.type = 'lowpass';
  soft.frequency.value = 6500;
  const wet = ctx.createGain();
  wet.gain.value = 0.35;
  reverb.connect(air).connect(convolver).connect(soft).connect(wet).connect(master);

  made = { ctx, input, delay, reverb };
  return made;
}

/** The reverb's impulse: seven seconds of stereo noise, dying away, swelling in, darkening. */
function hall(ctx: AudioContext): AudioBuffer {
  const seconds = 7;
  const rate = ctx.sampleRate;
  const length = Math.round(rate * seconds);
  const ir = ctx.createBuffer(2, length, rate);
  const pre = 0.025;
  const swell = 0.12;
  const decay = Math.log(1000) / seconds; // down 60 dB by the end
  for (let c = 0; c < 2; c++) {
    const data = ir.getChannelData(c);
    let y = 0;
    for (let i = 0; i < length; i++) {
      const t = i / rate - pre;
      if (t < 0) continue;
      // Darker as it goes: a one-pole low-pass closing from bright to dull, its loss made up.
      const a = 0.2 + 0.75 * Math.min(1, t / 4);
      y = (1 - a) * (Math.random() * 2 - 1) + a * y;
      const level = Math.sqrt((1 + a) / (1 - a));
      const onset = 1 - Math.exp(-t / swell);
      data[i] = y * level * Math.exp(-t * decay) * onset;
    }
  }
  return ir;
}

/** Wakes the sound, on a key or a tap (the only times a browser lets it start). */
export function wake(): void {
  audio();
}

/** The audio clock, in seconds (0 before there's any sound). */
export const audioNow = (): number => made?.ctx.currentTime ?? 0;
